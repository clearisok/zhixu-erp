"""Explicit one-shot source-host network-namespace test. NEVER alters host rules.

No Docker, DB, HTTP, Worker, HBA, scheduler or live-network writes. All veths,
addresses, routes, sysctls and test firewall mutations occur inside owned netns.
"""
import argparse
import datetime as dt
import hashlib
import json
import os
import re
from pathlib import Path
import signal
import subprocess
import sys
import time
import uuid

from fence_rules import CHAIN,rules,digest


def configuration(text):
    # iptables-save emits built-in policy counters even without -c. Preserve
    # all verdicts, matches and rule order; exclude ONLY timestamps/counters.
    return '\n'.join(re.sub(r'^(\:\S+\s+\S+)\s+\[\d+:\d+\]$',r'\1 [COUNTERS]',line)
                     for line in text.splitlines() if not line.startswith('#'))

SERVER=r'''
import socket,threading,json,time
def serve(port):
 s=socket.socket();s.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1);s.bind(('0.0.0.0',port));s.listen()
 def echo(c):
  try:
   while True:
    b=c.recv(100)
    if not b:break
    c.sendall(b)
  except OSError:pass
  finally:c.close()
 def accept():
  while True:
   c,_=s.accept();threading.Thread(target=echo,args=(c,),daemon=True).start()
 threading.Thread(target=accept,daemon=True).start()
for port in (18080,2222):serve(port)
print('READY',flush=True)
while True:time.sleep(1)
'''
CLIENT=r'''
import socket,sys,json,errno
p=json.loads(sys.argv[1]);s=socket.socket(socket.AF_INET,socket.SOCK_DGRAM if p.get('udp') else socket.SOCK_STREAM);s.settimeout(2)
if p.get('bind'):s.bind((p['bind'],0))
try:
 s.connect((p['dst'],p.get('port',18080)))
 if p.get('persistent'):
  print('CONNECTED',flush=True)
  for line in sys.stdin:
   if line.strip()=='close':break
   s.sendall(b'probe');print(json.dumps({'echo':s.recv(100)==b'probe'}),flush=True)
 else:s.send(b'probe');print(json.dumps({'echo':s.recv(100)==b'probe'}),flush=True)
except OSError as e:print(json.dumps({'echo':False,'errno':e.errno,'error':type(e).__name__}),flush=True)
finally:s.close()
'''


class Test:
    def __init__(self,output):
        self.output=Path(output);self.created=[];self.processes=[];self.commands=[];self.results=[]
        self.names={k:'woc-'+uuid.uuid4().hex[:8]+'-'+k for k in ('r','c','s')}
        self.host_ns=os.readlink('/proc/self/ns/net');self.inodes={}
    def call(self,args,timeout=15,check=True):
        p=subprocess.run(args,capture_output=True,text=True,timeout=timeout)
        self.commands.append({'argv':args,'exitCode':p.returncode})
        if check and p.returncode:raise RuntimeError('test_command_failed:'+args[0])
        return p
    def ns(self,key,args,**kwargs):
        if self.names[key] not in self.created:raise RuntimeError('unowned_namespace')
        return self.call(['ip','netns','exec',self.names[key],*args],**kwargs)
    def firewall(self,key,args):
        # Every MUTATING iptables command is structurally confined to this path.
        return self.ns(key,['iptables','-w','5',*args])
    def snapshot(self):
        p=self.call(['iptables-save']) # host READ ONLY; omit generated timestamps
        return p.stdout
    def start(self,key,code,args=()):
        p=subprocess.Popen(['ip','netns','exec',self.names[key],'python3','-u','-c',code,*args],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
        self.processes.append(p);return p
    def probe(self,key,bind,dst,port=18080,udp=False):
        return json.loads(self.ns(key,['python3','-c',CLIENT,json.dumps({'bind':bind,'dst':dst,'port':port,'udp':udp})],timeout=5).stdout)
    def expect(self,name,ok,detail=None):
        self.results.append({'name':name,'pass':bool(ok),'detail':detail})
        if not ok:raise RuntimeError('assertion_failed:'+name)
    def main(self):
        if os.getuid()!=0 or self.call(['hostname']).stdout.strip()!='weaveops-server':raise RuntimeError('source_root_required')
        self.before=self.snapshot();backend=self.call(['iptables','--version']).stdout.strip()
        self.kernel=self.call(['uname','-r']).stdout.strip()
        self.backend=backend
        for key in self.names:
            n=self.names[key];self.call(['ip','netns','add',n]);self.created.append(n)
            self.inodes[n]=os.stat('/run/netns/'+n).st_ino
            self.ns(key,['ip','link','set','lo','up'])
            self.expect('same_backend_'+key,self.ns(key,['iptables','--version']).stdout.strip()==backend)
        # Both ends are created in test namespaces; no host-side veth/bridge.
        for peer,local,remote in [('c','rc','cr'),('s','rs','sr')]:
            self.ns('r',['ip','link','add',local,'type','veth','peer','name',remote,'netns',self.names[peer]])
            self.ns('r',['ip','link','set',local,'up']);self.ns(peer,['ip','link','set',remote,'up'])
        for key,dev,address in [('r','rc','192.0.2.1/24'),('r','rs','198.18.0.1/24'),('c','cr','192.0.2.20/24')]:
            self.ns(key,['ip','address','add',address,'dev',dev])
        for address in ['192.0.2.10/24','192.0.2.11/24','100.64.0.2/32']:
            self.ns('c',['ip','address','add',address,'dev','cr'])
        services=['198.18.0.'+str(x) for x in range(11,16)]
        for address in [x+'/24' for x in services]+['100.64.0.1/32']:
            self.ns('s',['ip','address','add',address,'dev','sr'])
        self.ns('c',['ip','route','add','default','via','192.0.2.1'])
        self.ns('s',['ip','route','add','default','via','198.18.0.1'])
        self.ns('r',['ip','route','add','100.64.0.2/32','via','192.0.2.20','dev','rc'])
        self.ns('r',['ip','route','add','100.64.0.1/32','via','198.18.0.11','dev','rs'])
        self.ns('r',['sysctl','-qw','net.ipv4.ip_forward=1'])
        for key in ('r','c','s'):
            self.ns(key,['sysctl','-qw','net.ipv4.conf.all.rp_filter=0'])
            self.ns(key,['sysctl','-qw','net.ipv4.conf.default.rp_filter=0'])
        server=self.start('s',SERVER);self.expect('synthetic_server_ready',server.stdout.readline().strip()=='READY')
        self.firewall('r',['-N','DOCKER-USER']);self.firewall('r',['-A','FORWARD','-j','DOCKER-USER'])
        # Passive no-verdict instrumentation to distinguish RELATED from ESTABLISHED.
        self.firewall('r',['-I','FORWARD','1','-m','conntrack','--ctstate','RELATED','-m','comment','--comment','woc-related-counter'])
        baseline=self.ns('r',['iptables-save']).stdout
        for service in services:
            self.expect('baseline_output_'+service,self.probe('r',None,service)['echo'])
            self.expect('baseline_forward_'+service,self.probe('c','192.0.2.20',service)['echo'])
        established=[]
        for key,bind in [('r',None),('c','192.0.2.20')]:
            p=self.start(key,CLIENT,[json.dumps({'bind':bind,'dst':services[0],'persistent':True})])
            self.expect('established_before_'+key,p.stdout.readline().strip()=='CONNECTED');established.append((key,p))
        commands=rules(services,'192.0.2.10','192.0.2.11')
        self.rule_digest=digest(commands)
        for command in commands:self.firewall('r',command)
        for service in services:
            result=self.probe('r',None,service);self.expect('output_new_rejected_'+service,result.get('errno')==111,result)
            result=self.probe('c','192.0.2.20',service);self.expect('docker_user_new_rejected_'+service,result.get('errno')==111,result)
            self.expect('helper_allowed_'+service,self.probe('c','192.0.2.10',service)['echo'])
            self.expect('objects_tls_allowed_'+service,self.probe('c','192.0.2.11',service)['echo'])
        for key,p in established:
            p.stdin.write('echo\n');p.stdin.flush()
            self.expect('established_survives_'+key,json.loads(p.stdout.readline()).get('echo'))
        related=self.probe('c','192.0.2.10',services[-1],34999,udp=True)
        self.expect('related_icmp_received',related.get('errno')==111,related)
        counters=self.ns('r',['iptables','-nvx','-L','FORWARD']).stdout
        related_lines=[l for l in counters.splitlines() if 'woc-related-counter' in l]
        self.expect('related_conntrack_counter',bool(related_lines) and int(related_lines[0].split()[0])>0)
        self.expect('simulated_tailnet_management_unaffected',self.probe('c','100.64.0.2','100.64.0.1',2222)['echo'])
        # Remove ONLY this test's own hooks/chain. Baseline (including unrelated
        # passive instrumentation) must remain identical, ignoring timestamps.
        for parent in ['OUTPUT','DOCKER-USER']:self.firewall('r',['-D',parent,'-j',CHAIN])
        self.firewall('r',['-F',CHAIN]);self.firewall('r',['-X',CHAIN])
        self.namespace_before=baseline;self.namespace_after=self.ns('r',['iptables-save']).stdout
        self.expect('namespace_rollback_exact',configuration(baseline)==configuration(self.namespace_after))
        # A Docker peer on the SAME bridge is a distinct packet path. Routed
        # FORWARD success alone must never be accepted as Docker compatibility.
        self.ns('r',['ip','link','add','brtest','type','bridge'])
        for dev in ['rc','rs']:
            self.ns('r',['ip','address','flush','dev',dev])
            self.ns('r',['ip','link','set',dev,'master','brtest'])
        self.ns('r',['ip','link','set','brtest','up'])
        self.ns('r',['ip','address','add','198.18.0.1/24','dev','brtest'])
        self.ns('c',['ip','address','flush','dev','cr'])
        for address in ['198.18.0.20/24','198.18.0.10/24','198.18.0.9/24']:
            self.ns('c',['ip','address','add',address,'dev','cr'])
        self.ns('c',['ip','route','replace','default','via','198.18.0.1'])
        time.sleep(3) # bridge forwarding state, in the isolated topology only
        for service in services:self.expect('bridge_baseline_'+service,self.probe('c','198.18.0.20',service)['echo'])
        self.bridge_sysctl=self.ns('r',['sysctl','net.bridge.bridge-nf-call-iptables'],check=False).stdout.strip()
        bridge_rules=rules(services,'198.18.0.10','198.18.0.9')
        for command in bridge_rules:self.firewall('r',command)
        self.bridge_results=[]
        for service in services:
            result=self.probe('c','198.18.0.20',service)
            self.bridge_results.append({'service':service,'rejected':result.get('errno')==111,'result':result})
        self.bridge_counters=self.ns('r',['iptables','-nvx','-L',CHAIN]).stdout
        for parent in ['OUTPUT','DOCKER-USER']:self.firewall('r',['-D',parent,'-j',CHAIN])
        self.firewall('r',['-F',CHAIN]);self.firewall('r',['-X',CHAIN])
        self.expect('same_bridge_new_connections_rejected',all(v['rejected'] for v in self.bridge_results),self.bridge_results)
    def cleanup(self):
        errors=[]
        for p in self.processes:
            if p.poll() is None:
                p.terminate()
                try:p.wait(timeout=3)
                except subprocess.TimeoutExpired:p.kill();p.wait(timeout=3)
        for n in reversed(self.created):
            try:
                if os.stat('/run/netns/'+n).st_ino!=self.inodes[n]:raise RuntimeError('namespace_identity_changed')
                pids=self.call(['ip','netns','pids',n]).stdout.split()
                for pid in pids:os.kill(int(pid),signal.SIGTERM)
                self.call(['ip','netns','delete',n])
            except Exception as e:errors.append(type(e).__name__)
        self.cleanup_errors=errors
        self.after=self.snapshot()
        self.host_unchanged=(os.readlink('/proc/self/ns/net')==self.host_ns
            and configuration(self.after)==configuration(getattr(self,'before','')))
        self.names_removed=all(not Path('/run/netns',n).exists() for n in self.created)
    def execute(self):
        error=None
        try:self.main()
        except Exception as e:error=str(e) if isinstance(e,RuntimeError) else type(e).__name__
        finally:
            try:self.cleanup()
            except Exception as e:self.cleanup_errors=[type(e).__name__];self.host_unchanged=False;self.names_removed=False
        result={'contract':'weaveops-netns-negative.v1','state':'PASS' if error is None and self.host_unchanged and self.names_removed and not self.cleanup_errors else 'FAIL_OR_UNKNOWN',
                'at':dt.datetime.now(dt.timezone.utc).isoformat(),
                'error':error,'backend':getattr(self,'backend',None),'kernel':getattr(self,'kernel',None),
                'rulesSha256':getattr(self,'rule_digest',None),'checks':self.results,'commands':self.commands,
                'hostFirewallUnchanged':self.host_unchanged,'temporaryNamespacesRemoved':self.names_removed,'cleanupErrors':self.cleanup_errors,
                'hostRulesBefore':getattr(self,'before',None),'hostRulesAfter':getattr(self,'after',None),
                'namespaceRulesBeforeRollback':getattr(self,'namespace_before',None),'namespaceRulesAfterRollback':getattr(self,'namespace_after',None),
                'sameBridgeSysctl':getattr(self,'bridge_sysctl',None),'sameBridgeResults':getattr(self,'bridge_results',None),
                'sameBridgeCounters':getattr(self,'bridge_counters',None),
                'liveDockerUserRulesTested':False,'tailnetManagement':'synthetic path tested; real SSH independently verified',
                'businessWrites':0,'ainuokeRequests':0}
        with self.output.open('x',encoding='utf8') as f:os.chmod(self.output,0o600);json.dump(result,f,indent=2)
        print(json.dumps({k:v for k,v in result.items() if k in ['state','error','backend','kernel','rulesSha256','hostFirewallUnchanged','temporaryNamespacesRemoved','cleanupErrors','businessWrites','ainuokeRequests']}),flush=True)
        return 0 if result['state']=='PASS' else 1


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--output',required=True);p.add_argument('--execute-isolated',action='store_true')
    a=p.parse_args()
    if not a.execute_isolated:raise SystemExit('explicit isolated execution required')
    raise SystemExit(Test(a.output).execute())
