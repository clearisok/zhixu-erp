import importlib.util
import pathlib
import sys
import types
import unittest
import ast
from unittest.mock import patch, Mock, call


def load(name):
    spec = importlib.util.spec_from_file_location(name, pathlib.Path(__file__).with_name(name + '.py'))
    module = importlib.util.module_from_spec(spec)
    with patch.dict(sys.modules, {'fcntl': sys.modules.get('fcntl', types.SimpleNamespace()),
                                 'pwd': sys.modules.get('pwd', types.SimpleNamespace())}):
        spec.loader.exec_module(module)
    return module


class SudoBoundaryTests(unittest.TestCase):
    def test_exact_actions_only(self):
        operator = load('sudo_operator')
        for action in operator.ACTIONS:
            self.assertEqual(operator.validate_args([action]), action)
        for args in ([], ['sh'], ['status', ';id'], ['status --shell'], ['proof', '/etc/shadow'], ['revoke', 'all']):
            with self.assertRaises(RuntimeError): operator.validate_args(args)

    def test_no_sudo_passthrough(self):
        install = load('install_sudo_operator')
        rule = install.sudoers_text()
        self.assertIn('NOPASSWD: NOSETENV:', rule)
        self.assertNotIn('NOPASSWD: ALL', rule)
        self.assertNotIn('*', rule)
        self.assertNotIn('+', rule)
        self.assertEqual(rule.count(install.WRAPPER.as_posix() + ' '), 7)
        for forbidden in ('/usr/bin/docker', '/bin/sh', '/usr/bin/python', '/home/jackson'):
            self.assertNotIn(forbidden, rule)

    def test_sanitized_environment_and_isolated_imports(self):
        operator = load('sudo_operator')
        self.assertNotIn('PYTHONPATH', operator.SAFE_ENV)
        self.assertEqual(operator.SAFE_ENV['HOME'], '/root')
        argv = operator.tool('direct_hold.py', 'proof')
        self.assertEqual(argv[:3], ['/usr/bin/python3', '-I', '-B'])
        self.assertNotIn('/home/jackson', ' '.join(argv))
        with self.assertRaises(RuntimeError): operator.tool('/tmp/arbitrary.py')

    def test_backup_dependency_pinning_is_before_uid_drop(self):
        text = pathlib.Path(__file__).with_name('backup_held.py').read_text()
        self.assertLess(text.index('backup_copy_changed'), text.index('spec.loader.exec_module'))
        main = next(n for n in ast.parse(text).body if isinstance(n, ast.FunctionDef) and n.name == 'main')
        self.assertLess(text.index('spec.loader.exec_module'),
                        text.index('drop_backup_identity(policy)', text.index('def main')))

    def test_install_has_no_business_actions(self):
        text = pathlib.Path(__file__).with_name('install_sudo_operator.py').read_text()
        self.assertNotIn("'docker',", text)
        self.assertIn("[str(WRAPPER), 'status']", text)
        self.assertIn("['/usr/sbin/visudo', '-cf'", text)
        self.assertIn("['/usr/sbin/visudo', '-c']", text)

    def test_drop_restores_existing_groups_before_changing_uid(self):
        module = load('backup_held')
        account = types.SimpleNamespace(pw_uid=1000, pw_gid=1000, pw_name='jackson', pw_dir='/home/jackson')
        sequence = Mock()
        with patch.object(module.pwd,'getpwnam',return_value=account,create=True), \
             patch.object(module.os,'initgroups',sequence.initgroups,create=True), \
             patch.object(module.os,'setgid',sequence.setgid,create=True), \
             patch.object(module.os,'setuid',sequence.setuid,create=True), \
             patch.object(module.os,'umask',sequence.umask), \
             patch.object(module.os,'chdir',sequence.chdir), \
             patch.dict(module.os.environ,{}):
            module.drop_backup_identity({'uid':1000})
            self.assertEqual(module.os.environ['HOME'],'/home/jackson')
        self.assertEqual(sequence.mock_calls[:3],[call.initgroups('jackson',1000),call.setgid(1000),call.setuid(1000)])
        self.assertEqual(sequence.mock_calls[-1],call.chdir(module.ROOT/'bundle'))

    def test_changed_account_is_rejected_before_privilege_change(self):
        module = load('backup_held')
        account = types.SimpleNamespace(pw_uid=1001,pw_gid=1000)
        with patch.object(module.pwd,'getpwnam',return_value=account,create=True), \
             patch.object(module.os,'initgroups',create=True) as init:
            with self.assertRaisesRegex(RuntimeError,'backup_account_changed'):
                module.drop_backup_identity({'uid':1000})
            init.assert_not_called()


if __name__ == '__main__': unittest.main()
