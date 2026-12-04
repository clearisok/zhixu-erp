"""Source-host privileged READ-ONLY inventory; no firewall or service changes."""
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import subprocess

PROJECT='zhixu-quote-trial-i174-v2b'


def collect():
    commands=[]
    def call(argv):
        p=subprocess.run(argv,capture_output=True,text=True,timeout=30)
        commands.append({'argv':argv,'exitCode':p.returncode,'stdout':p.stdout,'stderr':p.stderr})
        return p
    host=call(['hostname']);user=call(['whoami']);uid=call(['id','-u'])
    if host.stdout.strip()!='weaveops-server' or user.stdout.strip()!='root' or uid.stdout.strip()!='0':
        raise RuntimeError('source_root_identity_required')
    for command in [
        ['uname','-r'],['iptables','--version'],['readlink','-f','/usr/sbin/iptables'],
        ['ip6tables','--version'],['readlink','-f','/usr/sbin/ip6tables'],
        ['iptables','-S','OUTPUT'],['iptables','-S','DOCKER-USER'],
        ['iptables','-S','FORWARD'],['iptables','-t','nat','-S'],['iptables','-S','WO_C_20261203'],
        ['sysctl','net.ipv4.ip_forward'],['sysctl','net.bridge.bridge-nf-call-iptables'],
        ['ip','route','get','100.80.138.58'],['ip','-j','address','show','dev','tailscale0'],
        ['ip','netns','list'],['iptables-save'],['ip6tables-save']]:call(command)
    ids=call(['docker','ps','-aq','--filter','label=com.docker.compose.project='+PROJECT]).stdout.split()
    if not ids:raise RuntimeError('source_project_missing')
    # Never save Config.Env, credentials, mounts' file contents or business rows.
    raw=subprocess.run(['docker','inspect',*ids],capture_output=True,text=True,timeout=30)
    if raw.returncode:raise RuntimeError('source_inspect_failed')
    services=[];networks=set()
    for row in json.loads(raw.stdout):
        labels=row['Config']['Labels']
        services.append({'service':labels['com.docker.compose.service'],'id':row['Id'],'image':row['Image'],
            'running':row['State']['Running'],'health':row['State'].get('Health',{}).get('Status'),
            'restart':row['HostConfig']['RestartPolicy'],'ports':row['HostConfig'].get('PortBindings'),
            'networks':row['NetworkSettings']['Networks']})
        networks.update(row['NetworkSettings']['Networks'])
    topology=[]
    for n in sorted(networks):
        p=call(['docker','network','inspect',n,'--format','{{json .}}'])
        if p.returncode==0:
            x=json.loads(p.stdout);topology.append({k:x.get(k) for k in ['Name','Id','Driver','Internal','EnableIPv6','IPAM','Options']})
    return {'contract':'weaveops-source-root-preflight.v1','at':dt.datetime.now(dt.timezone.utc).isoformat(),
        'rootAuth':'PASS','host':host.stdout.strip(),'user':user.stdout.strip(),'uid':0,
        'services':services,'dockerNetworks':topology,'commands':commands,'mutations':0}


def write(path,data):
    with Path(path).open('x',encoding='utf8') as f:
        os.chmod(path,0o600);json.dump(data,f,indent=2)
    os.chown(path,1000,1000)
