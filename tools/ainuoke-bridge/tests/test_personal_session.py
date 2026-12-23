import base64
import json
import unittest
from ainuoke_bridge.personal_session import PersonalSessions, LoginTransport
from ainuoke_bridge.ainuoke_client import NetworkAinuokeError


class PersonalSessionTest(unittest.TestCase):
    a, b = 'a' * 36, 'b' * 36

    def setUp(self):
        self.now = 1000
        self.calls = 0
        self.transport = self
        self.sessions = PersonalSessions(lambda: self.now, lambda: self.transport)
        self.payload = {'data': {'isOk': True, 'jwtToken': 'sample', 'sessionId': 'sid'}}

    def request(self, **kwargs):
        self.calls += 1
        self.assertEqual(kwargs['body']['isCoverLogin'], 'false')
        self.assertEqual(kwargs['method'], 'GET')
        if isinstance(self.payload, Exception):
            raise self.payload
        return self.payload

    def login(self, actor):
        return self.sessions.dispatch(dict(actor=actor, action='login', username='sample', password='demo'))

    def status(self, actor):
        return self.sessions.dispatch(dict(actor=actor, action='view'))

    def test_no_eight_hour_timeout_and_no_cross_account_session(self):
        self.assertEqual(self.login(self.a), 'connected')
        self.now += 100 * 3600
        self.assertEqual(self.status(self.a), 'connected')
        self.assertEqual(self.status(self.b), 'idle')
        self.assertEqual(self.calls, 1)
        self.login(self.b)
        self.sessions.drop(self.a)
        self.assertEqual(self.status(self.b), 'connected')
        self.assertEqual(self.status(self.a), 'idle')

    def test_upstream_exp_is_respected_without_background_login(self):
        payload = base64.urlsafe_b64encode(json.dumps({'exp': 1010}).encode()).decode()
        self.payload['data']['jwtToken'] = 'a.' + payload + '.demo'
        self.assertEqual(self.login(self.a), 'connected')
        self.now = 1010
        self.assertEqual(self.status(self.a), 'idle')
        self.assertEqual(self.calls, 1)
        self.assertEqual(self.login(self.a), 'rejected')
        self.assertEqual(self.calls, 2)

    def test_refusal_and_timeout_are_not_retried(self):
        self.payload = {'data': {'isOk': False}}
        self.assertEqual(self.login(self.a), 'rejected')
        self.payload = NetworkAinuokeError('synthetic')
        self.assertEqual(self.login(self.b), 'unavailable')
        self.assertEqual(self.calls, 2)
        self.assertEqual(self.status(self.b), 'idle')

    def test_reject_missing_session_and_foreign_action(self):
        del self.payload['data']['sessionId']
        self.assertEqual(self.login(self.a), 'unavailable')
        with self.assertRaises(ValueError):
            self.sessions.dispatch(dict(actor=self.a, action='token'))
        with self.assertRaises(ValueError):
            LoginTransport().request(url='https://invalid.example', method='GET')
        self.assertEqual(self.calls, 1)
