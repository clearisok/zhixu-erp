"""Offline assertions; never invokes SSH, Docker, firewall or business APIs."""
import copy
import json
import shlex
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import fence_rules as f
import source_hold as h
import verify_gate as gates
from netns_negative_test import configuration


class Rules(unittest.TestCase):
    def setUp(self):self.commands=f.rules(['198.18.0.12','198.18.0.11','198.18.0.11'],'192.0.2.10','192.0.2.11')
    def state(self,count):
        applied=self.commands[:count]
        chain='\n'.join(shlex.join(c) for c in applied if c[0] in ('-N','-A'))
        parents={p:'\n'.join('-A '+p+' -j '+f.CHAIN for c in applied if c[0]=='-I' and c[1]==p) for p in ('OUTPUT','DOCKER-USER')}
        return chain,parents
    def test_rule_order_and_unique_destinations(self):
        self.assertEqual(self.commands[1],['-A',f.CHAIN,'-m','conntrack','--ctstate','ESTABLISHED,RELATED','-j','RETURN'])
        self.assertEqual([c[c.index('-d')+1] for c in self.commands if '-d' in c],['198.18.0.11','198.18.0.12'])
        self.assertEqual(self.commands[-2:],[['-I','OUTPUT','1','-j',f.CHAIN],['-I','DOCKER-USER','1','-j',f.CHAIN]])
    def test_empty_and_ipv6_refused(self):
        for addresses in ([],['::1']):
            with self.assertRaises(RuntimeError):f.rules(addresses,'192.0.2.10','192.0.2.11')
    def test_every_exact_partial_prefix(self):
        for count in range(len(self.commands)+1):
            with self.subTest(count=count):self.assertEqual(f.ownership(self.commands,count,None,*self.state(count))['appliedCount'],count)
    def test_timeout_last_applied_or_not(self):
        for count in range(len(self.commands)):
            for applied in (count,count+1):
                with self.subTest(count=count,applied=applied):self.assertEqual(f.ownership(self.commands,count,count,*self.state(applied))['appliedCount'],applied)
    def test_foreign_chain_rule_refused(self):
        chain,parents=self.state(len(self.commands))
        with self.assertRaisesRegex(RuntimeError,'foreign'):f.ownership(self.commands,len(self.commands),None,chain+'\n-A '+f.CHAIN+' -j ACCEPT',parents)
    def test_duplicate_or_foreign_hook_refused(self):
        chain,parents=self.state(len(self.commands))
        for hook in ('-A OUTPUT -j '+f.CHAIN,'-A OUTPUT -s 192.0.2.99 -j '+f.CHAIN):
            changed=copy.deepcopy(parents);changed['OUTPUT']+='\n'+hook
            with self.assertRaisesRegex(RuntimeError,'foreign'):f.ownership(self.commands,len(self.commands),None,chain,changed)
    def test_canonical_only_equivalent_defaults(self):
        self.assertEqual(f.canonical('-A X -s 192.0.2.1/32 -m conntrack --ctstate RELATED,ESTABLISHED -j REJECT --reject-with icmp-port-unreachable'),
                         f.canonical('-A X -s 192.0.2.1 -m conntrack --ctstate ESTABLISHED,RELATED -j REJECT'))
        self.assertNotEqual(f.canonical('-A X -j REJECT --reject-with tcp-reset'),f.canonical('-A X -j REJECT'))
    def test_snapshot_counter_normalization(self):
        a='# Generated now\n:OUTPUT ACCEPT [1:24]\n-A OUTPUT -p tcp --dport 22 -j ACCEPT\n'
        b=a.replace('now','later').replace('[1:24]','[100:2400]')
        self.assertEqual(configuration(a),configuration(b))
        for changed in (b.replace('ACCEPT [','DROP ['),b.replace('--dport 22','--dport 23'),b+'-A OUTPUT -j DROP\n'):
            self.assertNotEqual(configuration(a),configuration(changed))


class FreezeGuards(unittest.TestCase):
    def setUp(self):
        self.rows={'app':{'Id':'app','HostConfig':{'RestartPolicy':{'Name':'no'},'PortBindings':{}},'NetworkSettings':{'Networks':{'test':{'GlobalIPv6Address':'','IPAMConfig':None}}}}}
    def response(self,args):
        if args[:3]==['docker','network','inspect']:return json.dumps([{'EnableIPv6':False,'IPAM':{'Config':[{'Subnet':'198.18.0.0/24'}]}}]).encode()
        if args[0]=='sysctl':return b'1'
        return b''
    def test_missing_bridge_rejected_before_mutation(self):
        with patch.object(h,'run',side_effect=self.response) as run,patch.object(h.subprocess,'run',return_value=subprocess.CompletedProcess([],1,b'',b'missing')):
            with self.assertRaisesRegex(RuntimeError,'same_bridge_filtering_unavailable'):h.network_preconditions(self.rows)
            self.assertTrue(all(c.args[0][0] in ('docker','sysctl') for c in run.call_args_list))
    def test_ipv6_container_or_host_binding_refused(self):
        for location in ('container','binding'):
            rows=copy.deepcopy(self.rows)
            if location=='container':rows['app']['NetworkSettings']['Networks']['test']['GlobalIPv6Address']='fd00::1'
            else:rows['app']['HostConfig']['PortBindings']={'443/tcp':[{'HostIp':'::','HostPort':'443'}]}
            with patch.object(h,'run') as run:
                with self.assertRaisesRegex(RuntimeError,'ipv6'):h.network_preconditions(rows)
                run.assert_not_called()
    def test_ipv6_network_refused(self):
        with patch.object(h,'run',return_value=b'[{"EnableIPv6":true}]'):
            with self.assertRaisesRegex(RuntimeError,'ipv6_network'):h.network_preconditions(self.rows)
    def test_restart_policy_preserved(self):
        rows=copy.deepcopy(self.rows);rows['app']['HostConfig']['RestartPolicy']['Name']='always'
        with patch.object(h,'inspect',return_value=rows),patch.object(h,'sha') as sha:
            with self.assertRaisesRegex(RuntimeError,'restart_policy'):h.pinned({'sourceIds':{'app':'app'}})
            sha.assert_not_called()
    def test_partial_failure_journal_preserved(self):
        commands=f.rules(['198.18.0.11'],'192.0.2.10','192.0.2.11');s={};saved=[]
        def record(state,phase):state['phase']=phase;saved.append(copy.deepcopy(state))
        with patch.object(h,'record',side_effect=record),patch.object(h,'run',side_effect=[b'',subprocess.TimeoutExpired('iptables',5)]):
            with self.assertRaises(subprocess.TimeoutExpired):h.apply_firewall(s,commands)
        self.assertEqual(s['phase'],'FENCE_PARTIAL_REQUIRES_RECONCILIATION')
        self.assertEqual(s['firewall']['completed'],1);self.assertEqual(s['firewall']['intent'],1)
        self.assertTrue(s['firewall']['chainCreationAcknowledged']);self.assertGreaterEqual(len(saved),4)
    def test_unacknowledged_creation_and_pending_rollback_refused(self):
        commands=f.rules(['198.18.0.11'],'192.0.2.10','192.0.2.11')
        journal={'commands':commands,'rulesSha256':f.digest(commands),'chainPreviouslyAbsent':True,'completed':0,'intent':0}
        with patch.object(h.subprocess,'run',return_value=subprocess.CompletedProcess([],0,'-N '+f.CHAIN,'')),patch.object(h,'run') as run:
            with self.assertRaisesRegex(RuntimeError,'unacknowledged'):h.owned_firewall({'firewall':journal})
            run.assert_not_called()
        journal['rollbackIntent']=['-I',f.CHAIN,'1','-j','RETURN']
        with self.assertRaisesRegex(RuntimeError,'pending_rollback'):h.owned_firewall({'firewall':journal})
    def test_cold_gate_rejects_missing_live_probe(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory);(root/'hold.json').write_text('{"phase":"SEALED"}')
            with patch.object(gates,'hostname',return_value='weaveops-server'),patch.object(gates,'ROOT',root),patch.object(gates,'inspect') as inspect:
                with self.assertRaisesRegex(RuntimeError,'live_output_and_docker_forward_probe_missing'):gates.source_cold({})
                inspect.assert_not_called()


if __name__=='__main__':unittest.main(verbosity=2)
