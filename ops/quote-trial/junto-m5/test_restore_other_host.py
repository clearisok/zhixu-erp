import copy
import importlib.util
from pathlib import Path
import tarfile
import unittest

s=importlib.util.spec_from_file_location('other_restore',Path(__file__).with_name('restore_other_host.py'))
m=importlib.util.module_from_spec(s);s.loader.exec_module(m)


class IsolatedRestoreTests(unittest.TestCase):
    def fixture(self):
        return {'name':m.FORMAL,'services':{x:{'image':'original','ports':['18444:8443'],'networks':{'ingress':None},'volumes':[{'type':'volume','source':'data','target':'/data'}]} for x in ['app','gateway','database','objects','objects-tls']},'volumes':{x:{'name':m.FORMAL+'_'+x} for x in ['data','objects','appsecrets','objectsecrets']}}
    def test_all_ports_removed_network_internal_and_all_volumes_new(self):
        a=self.fixture();v=m.isolate(a,Path('/new'),{'files':{}})
        self.assertEqual(v['name'],m.PROJECT);self.assertTrue(v['networks']['default']['internal'])
        for s in v['services'].values():self.assertEqual(s['ports'],[]);self.assertEqual(s['networks'],{'default':None});self.assertEqual(s['restart'],'no')
        for name,volume in v['volumes'].items():self.assertEqual(volume['name'],m.PROJECT+'_'+name)
        self.assertEqual(a['name'],m.FORMAL)
        self.assertFalse(v['networks']['default']['enable_ipv6'])
        self.assertEqual(v['networks']['default']['ipam'],{'config':[{'subnet':m.SUBNET}]})
    def test_subnet_rejects_existing_network_overlap(self):
        with self.assertRaisesRegex(RuntimeError,'overlaps_existing_network'):m.allocation_safe([{'IPAM':{'Config':[{'Subnet':'10.253.240.0/24'}]}}],[])
    def test_subnet_rejects_broader_host_route(self):
        with self.assertRaisesRegex(RuntimeError,'overlaps_host_route'):m.allocation_safe([],[{'dst':'10.253.0.0/16'}])
    def test_subnet_allows_default_ipv6_and_separate_routes(self):
        m.allocation_safe([{'IPAM':{'Config':[{'Subnet':'10.253.240.176/28'},{'Subnet':'fd00::/64'}]}}],[{'dst':'default'},{'dst':'0.0.0.0/0'},{'dst':'100.64.0.0/10'},{'dst':'::/0'}])
    def test_external_volume_forbidden(self):
        a=self.fixture();a['volumes']['data']['external']=True
        with self.assertRaisesRegex(RuntimeError,'external_volume'):m.isolate(a,Path('/new'),{'files':{}})
    def test_unknown_host_bind_never_mounts_source_server(self):
        a=self.fixture();a['services']['app']['volumes']=[{'type':'bind','source':'/var/run/docker.sock','target':'/docker'}]
        with self.assertRaisesRegex(RuntimeError,'unmapped_host_bind'):m.isolate(a,Path('/new'),{'files':{}})
    def test_known_bind_is_relocated_read_only(self):
        a=self.fixture();a['services']['app']['volumes']=[{'type':'bind','source':'/data/old/key','target':'/key'}]
        v=m.isolate(a,Path('/new'),{'files':{'/data/old/key':'hash'},'runtimeRoot':'/data'})['services']['app']['volumes'][0]
        self.assertEqual(v['source'],'/new/package/bundle/recovery/old/key');self.assertTrue(v['read_only'])
    def test_host_network_and_privileged_are_forbidden(self):
        for key,value in [('network_mode','host'),('privileged',True),('container_name','old-database')]:
            a=self.fixture();a['services']['database'][key]=value
            with self.assertRaisesRegex(RuntimeError,'unsafe_service'):m.isolate(a,Path('/new'),{'files':{}})
    def test_worker_service_is_forbidden(self):
        a=self.fixture();a['services']['worker']={}
        with self.assertRaisesRegex(RuntimeError,'unexpected_source'):m.isolate(a,Path('/new'),{'files':{}})
    def test_archive_escape_links_and_special_files_are_forbidden(self):
        for name,kind in [('../escape',tarfile.REGTYPE),('/root/file',tarfile.REGTYPE),('link',tarfile.SYMTYPE),('hard',tarfile.LNKTYPE),('device',tarfile.CHRTYPE)]:
            t=tarfile.TarInfo(name);t.type=kind
            with self.assertRaises(RuntimeError):m.safe_member(t)
    def test_regular_archive_file_allowed(self):m.safe_member(tarfile.TarInfo('bundle/database.dump'))
    def test_acl_order_only_is_normalized(self):
        self.assertEqual(m.normalized({'acl':'{b,a}'}),m.normalized({'acl':'{a,b}'}))
        self.assertNotEqual(m.normalized({'acl':'{a}'}),m.normalized({'acl':'{b}'}))
    def test_business_sequence_change_is_rejected(self):
        old={'business':{'sha256':'x'},'sequences':{'values':[{'sequencename':'business_id_seq','last_value':5}]}};new=copy.deepcopy(old);new['sequences']['values'][0]['last_value']=6
        with self.assertRaisesRegex(RuntimeError,'business_sequence_changed'):m.post_auth_snapshot(old,new)
    def test_known_auth_sequence_can_only_move_forward(self):
        old={'business':{'sha256':'x'},'sequences':{'values':[{'sequencename':'app_users_id_seq','last_value':5}]}};new=copy.deepcopy(old);new['sequences']['values'][0]['last_value']=6;m.post_auth_snapshot(old,new)
        new['sequences']['values'][0]['last_value']=4
        with self.assertRaisesRegex(RuntimeError,'auth_sequence_changed'):m.post_auth_snapshot(old,new)
    def test_business_row_change_is_rejected_after_reads(self):
        with self.assertRaisesRegex(RuntimeError,'post_start_business_change'):m.post_auth_snapshot({'orders':1,'sequences':{'values':[]}}, {'orders':2,'sequences':{'values':[]}})
    def test_unused_gateway_can_have_no_endpoint_but_never_public_ports(self):
        row={'Config':{'Labels':{'com.docker.compose.service':'gateway'}},'State':{'Running':False},'HostConfig':{'NetworkMode':m.PROJECT+'_default','PortBindings':{}},'NetworkSettings':{'Networks':{}}}
        m.network_safe(row);row['HostConfig']['PortBindings']={'8443/tcp':[{'HostPort':'18444'}]}
        with self.assertRaisesRegex(RuntimeError,'public_port'):m.network_safe(row)
    def test_running_app_without_verified_network_is_rejected(self):
        row={'Config':{'Labels':{'com.docker.compose.service':'app'}},'State':{'Running':True},'HostConfig':{'NetworkMode':m.PROJECT+'_default','PortBindings':{}},'NetworkSettings':{'Networks':{}}}
        with self.assertRaisesRegex(RuntimeError,'external_network'):m.network_safe(row)


if __name__=='__main__':unittest.main()
