import base64
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch


def load():
    spec=importlib.util.spec_from_file_location('signed_update',Path(__file__).with_name('signed_update.py'))
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m


class SignedPackageTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.crypto=tempfile.TemporaryDirectory();cls.keys=Path(cls.crypto.name)
        cls.openssl=shutil.which('openssl') or 'C:/Program Files/Git/usr/bin/openssl.exe'
        subprocess.run([cls.openssl,'genpkey','-algorithm','RSA','-pkeyopt','rsa_keygen_bits:3072',
            '-out',str(cls.keys/'private.pem')],check=True,capture_output=True)
        subprocess.run([cls.openssl,'pkey','-in',str(cls.keys/'private.pem'),'-pubout',
            '-out',str(cls.keys/'public.pem')],check=True,capture_output=True)

    @classmethod
    def tearDownClass(cls): cls.crypto.cleanup()

    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
        self.m=load();self.m.BASE=Path(self.temp.name);self.m.OPENSSL=self.openssl
        (self.m.BASE/'generations').mkdir()
        shutil.copyfile(self.keys/'public.pem',self.m.BASE/'signing-public.pem')
        self.current={'sequence':0,'manifestSha256':'a'*64}
        self.files={n:(b'x=1\n' if n.endswith('.py') else b'fixed') for n in self.m.FILES}
        immutable={n:self.m.sha(self.files[n]) for n in self.files if n.startswith('runtime/') or n.endswith('plan.private.json')}
        self.trust={'immutableFiles':immutable,'planSha256':'b'*64,'expiresAt':'2099-01-01T00:00:00+00:00',
            'wrapperSha256':'c'*64,'sudoers':'exact'}
        self.m.replace_pointer(self.current)

    def package(self,mutate=None,files=None):
        files=self.files if files is None else files
        m={'contract':'weaveops-stagec-signed-update.v1','sequence':1,'previous':self.current['manifestSha256'],
           'planSha256':self.trust['planSha256'],'files':{n:{'sha256':self.m.sha(d),'bytes':len(d)} for n,d in files.items()}}
        if mutate:mutate(m)
        raw=json.dumps(m,sort_keys=True,separators=(',',':')).encode()
        message=self.m.BASE/'test-message';message.write_bytes(raw)
        p=subprocess.run([self.openssl,'dgst','-sha256','-sign',str(self.keys/'private.pem'),str(message)],
            check=True,capture_output=True)
        return json.dumps({'manifest':base64.b64encode(raw).decode(),'signature':base64.b64encode(p.stdout).decode(),
            'files':{n:base64.b64encode(d).decode() for n,d in files.items()}}).encode()

    def reject(self,raw,code):
        with self.assertRaisesRegex(RuntimeError,code):self.m.decode(raw,self.trust,self.current)
        self.assertEqual(json.loads((self.m.BASE/'active.json').read_text()),self.current)
        self.assertFalse(any((self.m.BASE/'generations').iterdir()))

    def test_real_signature_complete_update(self):
        result=self.m.activate(self.package(),self.trust,self.current,lambda d:None)
        self.assertEqual(result['sequence'],1)
        self.assertEqual(json.loads((self.m.BASE/'active.json').read_text()),result)
        conf=json.loads((self.m.BASE/'generations'/result['manifestSha256']/'installed.json').read_text())
        self.assertEqual(set(conf['files']),self.m.FILES)
        self.assertFalse((self.m.BASE/'pending.json').exists())

    def test_invalid_signature(self):
        e=json.loads(self.package());e['signature']=base64.b64encode(bytes(384)).decode()
        self.reject(json.dumps(e).encode(),'signature_rejected')

    def test_unsigned_manifest_tampering(self):
        e=json.loads(self.package());m=json.loads(base64.b64decode(e['manifest']));m['sequence']=2
        e['manifest']=base64.b64encode(json.dumps(m).encode()).decode()
        self.reject(json.dumps(e).encode(),'signature_rejected')

    def test_payload_sha_tampering(self):
        e=json.loads(self.package());e['files']['tools/common.py']=base64.b64encode(b'evil').decode()
        self.reject(json.dumps(e).encode(),'file_integrity')

    def test_path_traversal_signed_is_rejected(self):
        self.reject(self.package(files={**self.files,'../sudoers':b'bad'}),'file_allowlist')

    def test_verifier_update_is_rejected_even_signed(self):
        self.reject(self.package(files={**self.files,'signed_update.py':b'bad'}),'file_allowlist')

    def test_missing_dependency(self):
        self.reject(self.package(files={n:d for n,d in self.files.items() if n!='tools/common.py'}),'file_allowlist')

    def test_immutable_plan_even_signed(self):
        self.reject(self.package(files={**self.files,'tools/plan.private.json':b'changed'}),'immutable_dependency_changed')

    def test_immutable_runtime_even_signed(self):
        self.reject(self.package(files={**self.files,'runtime/paired-backup.py':b'x=2'}),'immutable_dependency_changed')

    def test_sequence_replay(self):self.reject(self.package(lambda m:m.update(sequence=0)),'sequence_replay')
    def test_wrong_previous(self):self.reject(self.package(lambda m:m.update(previous='f'*64)),'previous_generation_changed')
    def test_oversized(self):self.reject(b'x'*(self.m.MAX_BYTES+1),'package_size')
    def test_duplicate_keys(self):
        with self.assertRaisesRegex(RuntimeError,'duplicate_json_key'):self.m.loads('{"a":1,"a":2}')

    def test_failed_new_status_rolls_back_old(self):
        def fail(dest):
            self.assertNotEqual(json.loads((self.m.BASE/'active.json').read_text()),self.current)
            raise RuntimeError('preflight_failed')
        with self.assertRaisesRegex(RuntimeError,'preflight_failed'):
            self.m.activate(self.package(),self.trust,self.current,fail)
        self.assertEqual(json.loads((self.m.BASE/'active.json').read_text()),self.current)
        self.assertFalse((self.m.BASE/'pending.json').exists())
        self.assertEqual(len(list((self.m.BASE/'generations').iterdir())),1) # preserve failed evidence

    def test_interrupted_update_recovers_old(self):
        next_value={'sequence':1,'manifestSha256':'d'*64}
        self.m.replace_pointer(next_value)
        self.m.write(self.m.BASE/'pending.json',json.dumps({'previous':self.current,'next':next_value}).encode())
        self.m.recover()
        self.assertEqual(json.loads((self.m.BASE/'active.json').read_text()),self.current)

    def test_committed_update_crash_keeps_new(self):
        v=self.m.activate(self.package(),self.trust,self.current,lambda d:None)
        self.m.write(self.m.BASE/'pending.json',json.dumps({'previous':self.current,'next':v}).encode())
        self.m.recover()
        self.assertEqual(json.loads((self.m.BASE/'active.json').read_text()),v)

    def test_installer_exact_sudo_rule(self):
        p=Path(__file__).with_name('install_signed_operator.py')
        spec=importlib.util.spec_from_file_location('installer',p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
        rule=m.sudoers_text()
        self.assertEqual(rule.count('/usr/local/sbin/weaveops-stagec-operator '),7)
        self.assertIn('/usr/local/sbin/weaveops-stagec-update apply',rule)
        for forbidden in ('*','NOPASSWD: ALL','/usr/bin/docker','/bin/sh','/home/jackson'):self.assertNotIn(forbidden,rule)


if __name__=='__main__':unittest.main()
