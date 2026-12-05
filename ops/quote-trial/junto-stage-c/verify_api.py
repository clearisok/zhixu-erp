"""Prepared local-auth/GET acceptance. Never calls Ainuoke or business mutations."""
import argparse
import datetime as dt
import json
import sys
from pathlib import Path
from common import ROOT, TARGET_PROJECT, REHEARSAL_PROJECT, load_plan, require, hostname, inspect, run, sha, sql, verify_bundle


def assert_post_start_snapshot(expected,after):
    require(set(after)==set(expected),'post_start_schema_changed')
    auth_tables={'app_roles','app_users','app_sessions','login_attempts'}
    require(all(after[k]==v for k,v in expected.items() if k not in auth_tables|{'sequences'}),'post_start_business_or_source_data_changed')
    seq_before={v['sequencename']:v for v in expected['sequences']['values']}
    seq_after={v['sequencename']:v for v in after['sequences']['values']}
    require(seq_before.keys()==seq_after.keys(),'post_start_sequences_changed')
    for name,original in seq_before.items():
        current=seq_after[name]
        if name in {'login_attempts_id_seq','app_users_id_seq'}:
            require({k:v for k,v in current.items() if k!='last_value'}=={k:v for k,v in original.items() if k!='last_value'}
                and (current['last_value'] or 0)>=(original['last_value'] or 0),'auth_sequence_changed_invalidly')
        else:require(current==original,'business_sequence_changed')


def main():
    p=argparse.ArgumentParser();p.add_argument('--plan',required=True);p.add_argument('--bundle',required=True)
    p.add_argument('--manifest-sha256',required=True);p.add_argument('--database-proof',required=True);p.add_argument('--login-file',required=True)
    a=p.parse_args();plan=load_plan(a.plan);require(hostname()=='junto-weaveops','junto_required')
    verify_bundle(a.bundle,a.manifest_sha256)
    db=json.loads(Path(a.database_proof).read_text());require(db['state']=='FINAL_DATABASE_AND_REFERENCE_ACCEPTANCE_PASS'
        and db['manifestSha256']==a.manifest_sha256 and db['targetProject']==TARGET_PROJECT,'database_proof_mismatch')
    rows=inspect(TARGET_PROJECT);require(rows['app']['State']['Running'] and not rows['gateway']['State']['Running']
        and rows['gateway']['State']['StartedAt'].startswith('0001-'),'gateway_must_never_have_started')
    baseline=json.loads((Path(a.bundle)/'t0-baseline.private.json').read_text())
    attachments=json.loads(sql(TARGET_PROJECT,"""BEGIN READ ONLY; SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]'::jsonb) FROM (
 SELECT DISTINCT ON(a.id) a.id::text,r.quote_id,r.revision_id,a.byte_size::text bytes,a.sha256
 FROM quote_attachments a JOIN quote_revision_attachments r ON r.attachment_id=a.id WHERE a.lifecycle='available' ORDER BY a.id,r.revision_id) x; COMMIT;"""))
    require(len(attachments)==baseline['attachments'],'unlinked_attachment_requires_separate_review')
    payload={'login':json.loads(Path(a.login_file).read_text()),'orders':baseline['orders'],'attachments':attachments}
    # Script is mounted read-only by the reviewed new-target override.
    probe=json.loads(run(['docker','exec','-i',rows['app']['Id'],'node','/trial/stagec-verify-api.mjs'],json.dumps(payload).encode(),timeout=180))
    require(probe['state']=='INTERNAL_API_AND_AUTHENTICATED_DOWNLOAD_PASS','api_or_attachment_failure')
    # Assert the absence of business writes; a GET-only probe alone would not
    # prove that startup/login side effects were confined to known auth fields.
    sys.path.insert(0,str(Path(plan['opsSource'])/'scripts'))
    from issue174_storage_restore_verify import fenced_snapshot_sql
    expected=json.loads((Path(a.bundle)/'database-snapshot.json').read_text())
    after={v['table']:v for v in map(json.loads,sql(TARGET_PROJECT,fenced_snapshot_sql(),timeout=600).splitlines()) if v}
    assert_post_start_snapshot(expected,after)
    invariants=json.loads(sql(TARGET_PROJECT,"""BEGIN READ ONLY; SELECT jsonb_build_object(
 'usersInvariant',(SELECT jsonb_agg(to_jsonb(u)-'last_login_at' ORDER BY id) FROM app_users u),
 'rolesInvariant',(SELECT jsonb_agg(to_jsonb(r)-'updated_at' ORDER BY id) FROM app_roles r)); COMMIT;"""))
    require(all(invariants[k]==baseline[k] for k in invariants),'account_or_permission_changed')
    health=json.loads(sql(TARGET_PROJECT,"BEGIN READ ONLY; SELECT jsonb_build_object('cleanup',(SELECT count(*) FROM ainuoke_sync_controls WHERE storage_cleanup_enabled),'unknown',(SELECT count(*) FROM ainuoke_sync_jobs WHERE status='unknown'),'running',(SELECT count(*) FROM ainuoke_sync_jobs WHERE status='running')); COMMIT;"))
    require(all(v==0 for v in health.values()),'worker_or_cleanup_state_changed')
    require(not run(['docker','ps','-q','--filter','name=weaveops-catalog-sync-junto-c20261203']).strip(),'worker_running')
    receipt={'state':'ALL_REQUIRED_ACCEPTANCE_PASS','at':dt.datetime.now(dt.timezone.utc).isoformat(),
        'planSha256':sha(a.plan),'targetProject':TARGET_PROJECT,'manifestSha256':a.manifest_sha256,
        'databaseProofSha256':sha(a.database_proof),'database':True,'objects':True,'authenticatedDownloads':True,
        'api':True,'workerStopped':True,'cleanupOff':True,'businessWrites':0,'probe':probe,
        'postStartupBusinessTablesExact':True,'passwordRolesAndPermissionsUnchanged':True,
        'authenticationExceptions':['app_users.last_login_at','app_roles.updated_at','app_sessions','login_attempts','login_attempts_id_seq.last_value','app_users_id_seq.last_value'],
        'historicalAuthRowsPreservedInFinalPair':True}
    print(json.dumps(receipt))


if __name__=='__main__':
    try:main()
    except Exception as e:
        print(json.dumps({'state':'FAIL_KEEP_GATE_CLOSED','code':str(e) if isinstance(e,RuntimeError) else type(e).__name__}));raise SystemExit(1)
