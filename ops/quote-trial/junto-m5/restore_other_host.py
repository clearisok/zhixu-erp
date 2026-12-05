"""New-only M5 restore on the OTHER host, reusing reviewed dump/S3 verifiers.

No source project command, public port, migration, Worker or business write
probe. A failed partial SQL restore is retained and cannot be overwritten.
"""
import argparse
import datetime as dt
import hashlib
import ipaddress
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import sys
import tarfile

PROJECT='zhixu-quote-trial-m5r-20261205'
FORMAL='zhixu-quote-trial-junto-c20261203'
ROOT=Path('/home/jackson/weaveops-m5-restore-20261205')
ARCHIVE_SHA='9660524d38acc06be9b5a65631abd315355fc2420bd137ad9aba5e28118347b0'
SUBNET='10.253.240.192/28'
APP='sha256:763369c4e8e82de81c84d6a2b599f8e852af2cbcecd575d973667a38d61e60c6'
PG='sha256:721873c34ceb9f8d8fc265984940dc982404c105f19ad51be9fdc5970a6080ea'
S3='sha256:6dabb4a2088c9a79908de3bc05f4586c23ad2182c8908e7e3acbf61c1467fb20'


def require(ok,code):
    if not ok:raise RuntimeError(code)


def sha(path):
    h=hashlib.sha256()
    with Path(path).open('rb') as f:
        for chunk in iter(lambda:f.read(1024*1024),b''):h.update(chunk)
    return h.hexdigest()


def safe_member(member):
    p=PurePosixPath(member.name)
    require(not p.is_absolute() and '..' not in p.parts and '\\' not in member.name and bool(p.parts),'unsafe_archive_path')
    require(member.isfile() or member.isdir(),'archive_links_or_special_files_forbidden')


def isolate(rendered,root,policy):
    value=json.loads(json.dumps(rendered))
    require(value.get('name')==FORMAL and set(value['services'])=={'app','gateway','database','objects','objects-tls'},'unexpected_source_compose')
    value['name']=PROJECT
    require(set(value['volumes'])=={'data','objects','appsecrets','objectsecrets'},'unexpected_volumes')
    for name,v in value['volumes'].items():
        require(not v.get('external'),'external_volume_forbidden')
        v['name']=PROJECT+'_'+name
    value['networks']={'default':{'name':PROJECT+'_default','internal':True,'enable_ipv6':False,'ipam':{'config':[{'subnet':SUBNET}]}}}
    expected={'app':APP,'gateway':APP,'objects-tls':APP,'database':PG,'objects':S3}
    for name,s in value['services'].items():
        require(not s.get('network_mode') and not s.get('privileged') and not s.get('container_name'),'unsafe_service_configuration')
        s['image']=expected[name];s['ports']=[];s['networks']={'default':None};s['restart']='no'
        for mount in s.get('volumes',[]):
            require(mount['type'] in ('bind','volume'),'unexpected_mount_type')
            if mount['type']=='volume':
                require(mount['source'] in value['volumes'],'unknown_named_volume')
            else:
                original=mount['source']
                if mount['target']=='/bundle':target=root/'package/bundle/object-bundle'
                elif original in policy['files']:
                    target=root/'package/bundle/recovery'/str(Path(original).relative_to(policy['runtimeRoot']))
                elif original in policy.get('externalFiles',{}):target=root/'package/bundle/recovery/stagec-verify-api.mjs'
                else:raise RuntimeError('unmapped_host_bind_forbidden')
                mount['source']=target.as_posix();mount['read_only']=True
                mount['bind']={'create_host_path':False}
    return value


def normalized(value):
    # Same ACL-order normalization used by the accepted Stage C verifier.
    if isinstance(value,dict):return {k:sorted(v[1:-1].split(',')) if k=='acl' and isinstance(v,str) and v.startswith('{') and v.endswith('}') else normalized(v) for k,v in value.items()}
    if isinstance(value,list):return [normalized(v) for v in value]
    return value


def post_auth_snapshot(expected,after):
    require(set(after)==set(expected),'post_start_schema_changed')
    require(all(after[k]==v for k,v in expected.items() if k not in {'app_roles','app_users','app_sessions','login_attempts','sequences'}),'post_start_business_change')
    old={v['sequencename']:v for v in expected['sequences']['values']};new={v['sequencename']:v for v in after['sequences']['values']}
    require(old.keys()==new.keys(),'post_start_sequences_changed')
    for name,v in old.items():
        n=new[name]
        if name in {'login_attempts_id_seq','app_users_id_seq'}:
            require({k:x for k,x in n.items() if k!='last_value'}=={k:x for k,x in v.items() if k!='last_value'} and (n['last_value'] or 0)>=(v['last_value'] or 0),'auth_sequence_changed_invalidly')
        else:require(n==v,'business_sequence_changed')


def network_safe(row):
    require(not row['HostConfig'].get('PortBindings'),'public_port_or_external_network')
    expected=PROJECT+'_default';networks=set(row['NetworkSettings']['Networks'])
    if row['Config']['Labels']['com.docker.compose.service']=='gateway' and not row['State']['Running']:
        require(row['HostConfig']['NetworkMode']==expected and networks in (set(),{expected}),'unused_gateway_network_changed')
    else:require(networks=={expected},'public_port_or_external_network')


def allocation_safe(networks,routes):
    candidate=ipaddress.ip_network(SUBNET)
    for value in networks:
        for config in value.get('IPAM',{}).get('Config',[]) or []:
            if config.get('Subnet'):
                existing=ipaddress.ip_network(config['Subnet'],strict=False)
                require(existing.version!=4 or not candidate.overlaps(existing),'restore_subnet_overlaps_existing_network')
    for row in routes:
        destination=row.get('dst','default')
        if destination=='default':continue
        existing=ipaddress.ip_network(destination,strict=False)
        if existing.version==4 and existing.prefixlen:
            require(not candidate.overlaps(existing),'restore_subnet_overlaps_host_route')


def save(name,value):
    path=ROOT/name;tmp=path.with_suffix('.next');tmp.write_text(json.dumps(value,indent=2));os.chmod(tmp,0o600);os.replace(tmp,path)


def run(args,data=None,timeout=120,stdin=None):
    p=subprocess.run(args,input=data,stdin=stdin,capture_output=True,timeout=timeout)
    if p.returncode:
        if ROOT.exists():
            stamp=dt.datetime.now(dt.timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
            evidence=ROOT/('command-failure-'+stamp+'.private.log');evidence.write_bytes(p.stdout+b'\nSTDERR\n'+p.stderr);os.chmod(evidence,0o600)
            save('last-command-failure.private.json',{'at':dt.datetime.now(dt.timezone.utc).isoformat(),'command':Path(args[0]).name,'exitCode':p.returncode,'evidence':evidence.name})
        raise RuntimeError('command_failed:'+Path(args[0]).name)
    return p.stdout


def sql(query,timeout=600):
    return run(['docker','exec','-i',PROJECT+'-database-1','psql','-XqAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','quote_trial'],query.encode(),timeout).decode()


def verify_package(package):
    m=json.loads((package/'package-manifest.private.json').read_bytes())
    actual={str(p.relative_to(package)) for p in package.rglob('*') if p.is_file()}
    require(actual==set(m['files'])|{'package-manifest.private.json'},'package_inventory_mismatch')
    for name,item in m['files'].items():
        p=package/name;require(package in p.resolve().parents and not p.is_symlink() and p.stat().st_size==item['bytes'] and sha(p)==item['sha256'],'package_file_mismatch')
    bundle=package/'bundle';require(sha(bundle/'manifest.json')==m['pairedManifestSha256'],'pair_manifest_mismatch')
    b=json.loads((bundle/'manifest.json').read_bytes());require(b['state']=='BACKUP_VERIFIED' and b['cleanup']['verified'] is True and b['originalServicesResumed'] is True,'pair_not_verified')
    require(b['tables']==147 and b['objects']>=16,'pair_inventory_changed')
    return m,b


def main():
    p=argparse.ArgumentParser();p.add_argument('--package',required=True);p.add_argument('--execute',required=True);p.add_argument('--login-file',required=True);a=p.parse_args()
    require(a.execute==PROJECT and run(['hostname']).strip()==b'weaveops-server' and os.getuid()==1000,'other_host_exact_target_required')
    os.umask(0o077);archive=Path(a.package);require(sha(archive)==ARCHIVE_SHA,'archive_sha_mismatch')
    require(shutil.disk_usage('/var/lib/docker').free>6*1024**3,'insufficient_free_space_no_cleanup')
    state_path=ROOT/'state.private.json'
    if not ROOT.exists():
        require(not run(['docker','ps','-aq','--filter','label=com.docker.compose.project='+PROJECT]).strip(),'existing_target_containers')
        require(not run(['docker','volume','ls','-q','--filter','label=com.docker.compose.project='+PROJECT]).strip(),'existing_target_volumes')
        ROOT.mkdir(mode=0o700);package=ROOT/'package';package.mkdir(mode=0o700)
        with tarfile.open(archive) as tar:
            members=tar.getmembers();require(len(members)<400,'archive_inventory_excessive')
            for member in members:safe_member(member)
            tar.extractall(package,members=members,filter='data')
        for path in package.rglob('*'):os.chmod(path,0o700 if path.is_dir() else 0o600)
        meta,b=verify_package(package);policy=json.loads((package/'bundle/recovery/target-policy.json').read_bytes())
        rendered=isolate(json.loads((package/'rendered-compose.private.json').read_bytes()),ROOT,policy)
        for service in rendered['services'].values():
            for v in service.get('volumes',[]):
                if v['type']=='bind':require(Path(v['source']).exists(),'missing_recovery_bind')
        save('compose.private.json',rendered);save('state.private.json',{'phase':'PREPARED','archiveSha256':ARCHIVE_SHA})
    require(state_path.exists(),'partial_preparation_requires_review')
    state=json.loads(state_path.read_bytes());require(state['archiveSha256']==ARCHIVE_SHA,'checkpoint_package_changed')
    package=ROOT/'package';meta,b=verify_package(package);bundle=package/'bundle'
    policy=json.loads((bundle/'recovery/target-policy.json').read_bytes())
    require(json.loads((ROOT/'compose.private.json').read_bytes())==isolate(json.loads((package/'rendered-compose.private.json').read_bytes()),ROOT,policy),'isolated_compose_changed')
    if state['phase']=='APP_VERIFIED':
        require((ROOT/'restore-result.private.json').is_file(),'completed_state_missing_receipt_requires_review')
        print((ROOT/'restore-result.private.json').read_text());return
    compose=['docker','compose','-f',str(ROOT/'compose.private.json'),'-p',PROJECT]
    phases=['PREPARED','SECRETS_READY','DATABASE_STARTED','ROLES_READY','DUMP_RESTORED','DATABASE_VERIFIED','OBJECTS_VERIFIED','APP_VERIFIED']
    require(state['phase'] in phases,'unknown_restore_phase')
    def before(phase):return phases.index(state['phase'])<phases.index(phase)
    def mark(phase):state.update({'phase':phase,'at':dt.datetime.now(dt.timezone.utc).isoformat()});save('state.private.json',state)
    if before('SECRETS_READY'):
        for name in ('data','objects','appsecrets','objectsecrets'):
            require(not run(['docker','volume','ls','-q','--filter','name=^'+PROJECT+'_'+name+'$']).strip(),'existing_volume_do_not_reinitialize')
            run(['docker','volume','create','--label','com.docker.compose.project='+PROJECT,'--label','com.docker.compose.volume='+name,PROJECT+'_'+name])
        helper="const fs=require('fs');if(fs.readdirSync('/out').length)throw Error('nonempty');for(const name of fs.readdirSync('/in')){if(!fs.statSync('/in/'+name).isFile())throw Error('not_file');fs.copyFileSync('/in/'+name,'/out/'+name);fs.chownSync('/out/'+name,Number(process.argv[1]),Number(process.argv[2]));fs.chmodSync('/out/'+name,0o600)}"
        for volume,secret,uid,gid in [('appsecrets','app-secrets',1000,1000),('objectsecrets','objects-secrets',1001,0)]:
            run(['docker','run','--rm','--network','none','--user','0:0','--mount','type=bind,src='+str(bundle/'recovery'/secret)+',dst=/in,readonly','--mount','type=volume,src='+PROJECT+'_'+volume+',dst=/out','--entrypoint','node',APP,'-e',helper,str(uid),str(gid)])
        run(['docker','run','--rm','--network','none','--user','0:0','--mount','type=volume,src='+PROJECT+'_objects,dst=/out','--entrypoint','node',APP,'-e',"const fs=require('fs');if(fs.readdirSync('/out').length)throw Error('nonempty');fs.chownSync('/out',1001,0);fs.chmodSync('/out',0o700)"])
        mark('SECRETS_READY')
    if before('DATABASE_STARTED'):
        ids=run(['docker','network','ls','-q']).decode().split()
        networks=json.loads(run(['docker','network','inspect',*ids]))
        own=[n for n in networks if n['Name']==PROJECT+'_default']
        if own:
            require(len(own)==1 and own[0]['Internal'] and own[0]['Labels'].get('com.docker.compose.project')==PROJECT and [c.get('Subnet') for c in own[0]['IPAM']['Config']]==[SUBNET],'existing_restore_network_changed')
        routes=json.loads(run(['ip','-j','route','show','table','all']))
        own_bridge='br-'+own[0]['Id'][:12] if own else None
        allocation_safe([n for n in networks if n not in own],[r for r in routes if r.get('dev')!=own_bridge])
        save('network-allocation.private.json',{'subnet':SUBNET,'internal':True,'overlapCheck':'PASS','existingNetworksChanged':False,'daemonConfigurationChanged':False})
        run(compose+['up','-d','--wait','--pull','never','database']);mark('DATABASE_STARTED')
    if before('ROLES_READY'):
        require(json.loads(sql("SELECT json_build_object('tables',(SELECT count(*) FROM pg_tables WHERE schemaname='public'),'bootstrap',(SELECT rolname FROM pg_roles WHERE oid=10));"))=={'tables':0,'bootstrap':'postgres'},'new_empty_database_required')
        cfg=json.loads((ROOT/'compose.private.json').read_bytes());password=cfg['services']['app']['environment']['DB_PASSWORD'];require(re.fullmatch('[A-Za-z0-9_-]{40,}',password),'password_encoding_changed')
        sql("CREATE ROLE quote_trial LOGIN NOSUPERUSER NOINHERIT NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '"+password+"'; CREATE ROLE ainuoke_storage_maintenance NOLOGIN NOSUPERUSER NOINHERIT NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS; GRANT CONNECT ON DATABASE quote_trial TO quote_trial;")
        mark('ROLES_READY')
    if before('DUMP_RESTORED'):
        require(json.loads(sql("SELECT count(*) FROM pg_tables WHERE schemaname='public';"))==0,'partial_restore_do_not_overwrite')
        with (bundle/'database.dump').open('rb') as stream:run(['docker','exec','-i',PROJECT+'-database-1','pg_restore','--exit-on-error','--no-owner','-U','postgres','-d','quote_trial'],stdin=stream,timeout=600)
        mark('DUMP_RESTORED')
    deps=Path(__file__).parent/'dependencies';sys.path.insert(0,str(deps))
    from issue174_storage_restore_verify import fenced_snapshot_sql,compare_snapshot
    recovery=bundle/'recovery/weaveops-m5-20261205/runtime'
    expected=json.loads((bundle/'database-snapshot.json').read_bytes())
    if before('DATABASE_VERIFIED'):
        sql("BEGIN; ALTER SCHEMA public OWNER TO pg_database_owner; ALTER FUNCTION public.ainuoke_storage_prune(text,boolean,integer) OWNER TO ainuoke_storage_maintenance; ALTER FUNCTION public.ainuoke_storage_resolve_failure(text,text,uuid,boolean,text,jsonb) OWNER TO ainuoke_storage_maintenance; ALTER FUNCTION public.ainuoke_storage_rollup(text,integer) OWNER TO ainuoke_storage_maintenance; ALTER FUNCTION public.hold_ainuoke_attribution_evidence() OWNER TO ainuoke_storage_maintenance; ALTER ROLE quote_trial IN DATABASE quote_trial SET enable_presorted_aggregate=off; COMMIT;")
        actual=compare_snapshot(sql(fenced_snapshot_sql()),expected);require(len(actual)==148 and len(actual['sequences']['values'])==5,'table_or_sequence_inventory_changed')
        catalog=json.loads(sql((recovery/'catalog-proof.sql').read_text()));require(normalized(catalog)==normalized(json.loads((bundle/'source-catalog.private.json').read_bytes())),'catalog_acl_owner_index_or_constraint_mismatch')
        ledger=json.loads(sql("SELECT json_agg(json_build_object('filename',filename,'checksum',checksum) ORDER BY version) FROM schema_migrations;"));require(ledger==json.loads((bundle/'migration-checksums.json').read_bytes()) and len(ledger)==66,'ledger_mismatch')
        require({x['filename']:x['checksum'] for x in ledger}=={p.name:sha(p) for p in (package/'migration-source').glob('*.sql')},'migration_byte_mismatch')
        closure=json.loads(sql((recovery/'reference-closure.sql').read_text()));require(all(v==0 for v in closure.values()),'reference_closure_failure')
        auth=json.loads(sql("SELECT jsonb_build_object('users',(SELECT jsonb_agg(to_jsonb(u)-'last_login_at' ORDER BY id) FROM app_users u),'roles',(SELECT jsonb_agg(to_jsonb(r)-'updated_at' ORDER BY id) FROM app_roles r));"));save('auth-before.private.json',auth)
        save('database-proof.private.json',{'state':'RESTORED_DATABASE_EXACT','tables':147,'sequences':5,'migrationChecksums':66,'catalogAclOwnersConstraintsIndexes':True,'referenceChecks':closure});mark('DATABASE_VERIFIED')
    if before('OBJECTS_VERIFIED'):
        run(compose+['up','-d','--wait','--pull','never','objects','objects-tls'])
        run(compose+['run','--rm','--no-deps','-T','--pull','never','app','node','/trial/local-object-control.mjs','init','--execute'])
        objects=json.loads(run(compose+['run','--rm','--no-deps','-T','--pull','never','app','node','/trial/object-bundle.mjs','restore','--execute'],timeout=240))
        require(objects['integrity']=='PASS' and objects['bundleReadOnly'] is True and objects['referencedObjects']==b['objects'],'object_restore_not_verified')
        inventory=json.loads(run(compose+['run','--rm','--no-deps','-T','--pull','never','app','node','--input-type=module','-'],b'const m5Deadline=setTimeout(()=>process.exit(124),25000);m5Deadline.unref();\n'+(recovery/'full-object-inventory.mjs').read_bytes(),45))
        original=json.loads((bundle/'full-object-inventory.private.json').read_bytes())
        def content_inventory(v):return [{k:x[k] for k in ('bucket','key','bytes','etag')} for x in v['objects']]
        require(inventory['buckets']==original['buckets'] and content_inventory(inventory)==content_inventory(original) and inventory['allObjectsExactlyReferenced'] is True and inventory['multipart']==0 and inventory['versioning'] is False,'full_storage_inventory_mismatch')
        objects['allBucketObjectKeysBytesEtagsExact']=True;save('objects-proof.private.json',objects);mark('OBJECTS_VERIFIED')
    if before('APP_VERIFIED'):
        run(compose+['create','--no-recreate','--pull','never','gateway'])
        run(compose+['up','-d','--wait','--pull','never','app'])
        attachments=json.loads(sql("SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]'::jsonb) FROM (SELECT DISTINCT ON(a.id) a.id::text,r.quote_id,r.revision_id,a.byte_size::text bytes,a.sha256 FROM quote_attachments a JOIN quote_revision_attachments r ON r.attachment_id=a.id WHERE a.lifecycle='available' ORDER BY a.id,r.revision_id) x;"));require(len(attachments)==b['objects'],'unlinked_attachment_requires_review')
        payload={'login':json.loads(Path(a.login_file).read_bytes()),'orders':expected['sales_orders']['count'],'attachments':attachments}
        probe=json.loads(run(['docker','exec','-i',PROJECT+'-app-1','node','/trial/stagec-verify-api.mjs'],json.dumps(payload).encode(),180));require(probe['state']=='INTERNAL_API_AND_AUTHENTICATED_DOWNLOAD_PASS','core_api_read_failure')
        after={x['table']:x for x in map(json.loads,sql(fenced_snapshot_sql()).splitlines()) if x}
        post_auth_snapshot(expected,after)
        auth=json.loads(sql("SELECT jsonb_build_object('users',(SELECT jsonb_agg(to_jsonb(u)-'last_login_at' ORDER BY id) FROM app_users u),'roles',(SELECT jsonb_agg(to_jsonb(r)-'updated_at' ORDER BY id) FROM app_roles r));"));require(auth==json.loads((ROOT/'auth-before.private.json').read_bytes()),'account_password_or_permissions_changed')
        controls=json.loads(sql("SELECT jsonb_build_object('cleanup',(SELECT count(*) FROM ainuoke_sync_controls WHERE storage_cleanup_enabled),'unknown',(SELECT count(*) FROM ainuoke_sync_jobs WHERE status='unknown'),'running',(SELECT count(*) FROM ainuoke_sync_jobs WHERE status='running'),'queued',(SELECT count(*) FROM ainuoke_sync_jobs WHERE status='queued'));"));require(controls=={'cleanup':0,'unknown':0,'running':0,'queued':5},'sync_or_cleanup_changed')
        ids=run(['docker','ps','-aq','--filter','label=com.docker.compose.project='+PROJECT]).decode().split();rows=json.loads(run(['docker','inspect',*ids]));require(len(rows)==5,'unexpected_isolated_service')
        for row in rows:network_safe(row)
        net=json.loads(run(['docker','network','inspect',PROJECT+'_default']))[0];require(net['Internal'] is True,'restore_network_not_internal')
        gateway=next(x for x in rows if x['Config']['Labels']['com.docker.compose.service']=='gateway');require(not gateway['State']['Running'],'gateway_must_stay_stopped')
        save('api-proof.private.json',probe);mark('APP_VERIFIED')
    result={'state':'OTHER_HOST_PAIRED_RESTORE_VERIFIED','at':dt.datetime.now(dt.timezone.utc).isoformat(),'project':PROJECT,'archiveSha256':ARCHIVE_SHA,'pairedManifestSha256':meta['pairedManifestSha256'],'tables':147,'sequences':5,'migrationChecksums':66,'objects':b['objects'],'allRowsExactBeforeStartup':True,'businessRowsExactAfterReads':True,'aclAndCatalogExact':True,'apiAndAuthenticatedDownloads':True,'publicPorts':0,'networkInternal':True,'workerStarted':False,'cleanup':False,'upstreamRequests':0,'formalBusinessWrites':0,'newBusinessMutationTests':0,'isolatedRestoreDDLAndCopy':True,'authenticationWrites':'isolated login/session only','oldSourceProjectTouched':False}
    save('restore-result.private.json',result);print(json.dumps(result))


if __name__=='__main__':
    try:main()
    except Exception as e:
        print(json.dumps({'state':'RESTORE_STOP_PRESERVE_NEW_TARGET','code':str(e) if isinstance(e,RuntimeError) else type(e).__name__}));raise SystemExit(1)
