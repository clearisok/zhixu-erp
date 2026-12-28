"""Junto Next personal connections. Only the local owner sees upstream sessions."""
import json
import os
import re
import sys
import time
from .capture_session import CaptureSession
from .ainuoke_client import AinuokeClient, InvalidCredentialError, AuthExpiredError
from .server_source import APPROVED_HTTP_ORIGIN, ProtectedTransport


def personal_origin():
    if os.environ.get("WEAVEOPS_EDGE_ROLE") == "personal":
        from .edge_guard import origin
        return origin()
    if os.environ.get("WEAVEOPS_EDGE_ONLY") == "1":
        raise ValueError("relay_only")
    return APPROVED_HTTP_ORIGIN


def local_sessions():
    if os.environ.get("WEAVEOPS_EDGE_ONLY") == "1":
        from .edge_sessions import RemoteSessions
        return RemoteSessions()
    return PersonalSessions()


class LoginTransport(ProtectedTransport):
    seats_full = False

    def request(self, **request):
        if request['method'] != 'GET' or request['url'] != personal_origin() + AinuokeClient.LOGIN_PATH:
            raise ValueError("invalid_personal_operation")
        value = super().request(**request)
        data = value.get('data')
        if isinstance(data, dict) and data.get('isOk') is False:
            self.seats_full = any(word in str(data.get(k, '')) for k in
                                  ('text1', 'message', 'msg', 'errorMsg')
                                  for word in ('用户数', '上限', '席位'))
        return value


class PersonalSessions:
    """Each user owns one in-memory session. A failed replacement never authenticates."""
    def __init__(self, clock=time.time, transport=None):
        self.clock = clock
        self.owners = {}
        self.transport = transport or (lambda: LoginTransport(max_response_bytes=256 * 1024))

    def drop(self, actor):
        owner = self.owners.pop(actor, None)
        if owner:
            owner.stop()

    def connect(self, actor, username, password):
        transport = self.transport()
        client = AinuokeClient(base_url=personal_origin(), transport=transport,
                               timeout_seconds=12, network_retries=0)
        self.drop(actor)
        try:
            owner = CaptureSession(self.clock)
            owner.bind({'baseUrl': personal_origin(), 'username': username, 'password': password})
            result = client.login(username, password)
            if not re.fullmatch(r'[^;\s\x00-\x1f\x7f]{1,8192}', result.jwt_token):
                return 'unavailable'
            owner.accept(result)
            if not owner.valid():
                return 'rejected'
            self.owners[actor] = owner
            return 'connected'
        except (InvalidCredentialError, AuthExpiredError):
            return 'seats' if getattr(transport, 'seats_full', False) else 'rejected'
        except Exception:
            return 'unavailable'

    def dispatch(self, message):
        actor = message['actor']
        if not re.fullmatch(r'[a-f0-9-]{36}', actor):
            raise ValueError('invalid_actor')
        action = message['action']
        if action == 'drop':
            self.drop(actor)
            return 'idle'
        if action == 'view':
            if actor in self.owners and self.owners[actor].valid():
                return 'connected'
            self.drop(actor)
            return 'idle'
        if action == 'login':
            return self.connect(actor, message['username'], message['password'])
        raise ValueError('unsupported_operation')


def main():
    sessions = local_sessions()
    while True:
        line = sys.stdin.buffer.readline(16385)
        if not line:
            return
        if len(line) > 16384 or not line.endswith(b'\n'):
            return
        try:
            status = sessions.dispatch(json.loads(line))
        except Exception:
            return
        # A status code is the only allowed output. Never return the login response.
        print(status, flush=True)


if __name__ == '__main__':
    main()
