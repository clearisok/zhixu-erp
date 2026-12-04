import importlib.util
import pathlib
import sys
import types
import unittest
from unittest.mock import patch


def load(name):
    spec = importlib.util.spec_from_file_location(name, pathlib.Path(__file__).with_name(name + '.py'))
    module = importlib.util.module_from_spec(spec)
    with patch.dict(sys.modules, {'fcntl': sys.modules.get('fcntl', types.SimpleNamespace())}):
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
        self.assertLess(text.index('runtime_copy_not_root_protected'), text.index('os.setgid'))
        self.assertLess(text.index('backup_copy_changed'), text.index('spec.loader.exec_module'))

    def test_install_has_no_business_actions(self):
        text = pathlib.Path(__file__).with_name('install_sudo_operator.py').read_text()
        self.assertNotIn("'docker',", text)
        self.assertIn("[str(WRAPPER), 'status']", text)
        self.assertIn("['/usr/sbin/visudo', '-cf'", text)
        self.assertIn("['/usr/sbin/visudo', '-c']", text)


if __name__ == '__main__': unittest.main()
