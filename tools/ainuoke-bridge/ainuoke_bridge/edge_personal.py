"""Private intranet session owner. Read operations and separately granted draft commands."""
import base64
import json
import os
import re
import sys
import time
from urllib.error import HTTPError
from urllib.parse import quote, urlencode
from urllib.request import Request, ProxyHandler, build_opener
from uuid import UUID

from .edge_channel import message_limit
from .edge_guard import account, check, origin, ROLE
from .edge_reads import build, require, SYSTEM
from .personal_session import PersonalSessions
from .server_source import NoRedirect

LIMIT = 4 * 1024 * 1024


class Expired(Exception):
    pass


def fetch(owner, op, args, timeout):
    method, path, payload = build(op, args)
    raw = transfer(owner, method, path, payload, timeout)
    if op != "department":
        require(isinstance(json.loads(raw.decode("utf-8-sig")), dict))
    return {"body": base64.b64encode(raw).decode("ascii")}


def transfer(owner, method, path, payload, timeout, *, draft=None, mime=None, payment=None):
    base = origin()
    timeout = check(base + path, method, payload, min(20, timeout), draft=draft, payment=payment)
    binary = payment.raw_limit if payment else 0
    token = owner.session.jwt_token
    headers = {"Referer": base + "/kaijin/main2.html?systemId=" + SYSTEM,
               "Authorization": token, "Token": token,
               "Cookie": "kaijin_my_token=" + token + "; rungingSysId=" + SYSTEM,
               "Accept": "application/json, text/javascript, */*; q=0.01",
               "X-Requested-With": "XMLHttpRequest"}
    url, data = base + (quote(path, safe="/") if binary else path), None
    if method == "GET":
        if payload:
            url += "?" + urlencode(payload)
    elif mime is not None:
        from .edge_upload import Upload
        require(type(draft) is Upload and method == "POST" and isinstance(payload, bytes)
                and re.fullmatch(r"multipart/form-data; *boundary=[-a-zA-Z0-9_]{1,100}", mime))
        headers.update({"Content-Type": mime, "Origin": base})
        # The pinned multipart endpoint requires the intranet session here.
        # It is assembled on this final hop only, never in the relay message.
        url += "?" + urlencode({"token": token})
        data = payload
    else:
        headers.update({"Content-Type": "application/json;charset=utf-8", "Origin": base})
        data = json.dumps(payload, ensure_ascii=False).encode()
    try:
        opener = build_opener(NoRedirect(), ProxyHandler({}))
        with opener.open(Request(url, data, headers, method=method), timeout=timeout) as response:
            require(response.status == 200)
            raw = response.read((binary or LIMIT) + 1)
    except HTTPError as e:
        e.close()
        if binary and e.code == 404:
            import erp
            raise erp.NotFound("not_found") from None
        if e.code in (401, 403):
            raise Expired() from None
        raise ValueError("edge_transport") from None
    require(0 < len(raw) <= (binary or LIMIT))
    if binary:
        require(all(not secret or secret.encode() not in raw for secret in (token, owner.session.session_id)))
        return raw
    # Preserve the original bytes for the engine's exact Decimal decoder.
    text = raw.decode("utf-8-sig")
    for secret in (token, owner.session.session_id, owner.identity[2]):
        if secret:
            require(secret not in text and json.dumps(secret)[1:-1] not in text)
    require(not re.search(r'"(?:jwtToken|password|sessionId|authorization)"\s*:', text, re.I))
    return raw


def permit(step):
    # Only a permit for the caller's still-pending job may reach the next hop.
    print(json.dumps({"permit": step}), flush=True)
    require(sys.stdin.buffer.readline(64) == b'{"allowed":true}\n')


class Intranet:
    def __init__(self, sessions=None, reader=fetch, authorize=None):
        self.authorize = authorize
        self.sessions = sessions or PersonalSessions()
        self.reader = reader
        self.bindings = {}
        self.payments = {}

    def drop(self, actor):
        self.sessions.drop(actor)
        binding = self.bindings.pop(actor, None)
        if binding:
            self.payments.pop(binding[0], None)

    def purge(self, allowed=None):
        for generation, packet in list(self.payments.items()):
            if packet.expires <= time.monotonic():
                self.payments.pop(generation)
        for actor, (key, _) in list(self.bindings.items()):
            owner = self.sessions.owners.get(actor)
            if not owner or not owner.valid() or (allowed is not None and key not in allowed):
                self.drop(actor)

    def handle(self, msg, seconds):
        actor, key, action = msg["actor"], msg["generation"], msg["action"]
        require(str(UUID(actor)) == actor and str(UUID(key, version=4)) == key and seconds > 0)
        self.purge()
        if action == "login":
            require(set(msg) == {"actor", "generation", "action", "username", "password"})
            require(0 < len(msg["username"]) <= 128 and 0 < len(msg["password"]) <= 512)
            self.drop(actor)
            name = account(msg["username"])
            if len(self.bindings) >= 64 or any(i[1] == name or i[0] == key for i in self.bindings.values()):
                return {"status": "rejected"}
            result = self.sessions.dispatch(msg)
            if result == "connected":
                self.bindings[actor] = key, name
            return {"status": result}
        if actor not in self.bindings or self.bindings[actor][0] != key:
            return {"status": "idle", "error": "expired"}
        if action == "drop":
            self.drop(actor)
            return {"status": "idle"}
        if action == "view":
            return {"status": "connected"}
        if action in ("upload", "review-draft"):
            from .edge_upload import Upload
            from .edge_review import ReviewDraft
            permission, command = (("WEAVEOPS_EDGE_UPLOADS", Upload) if action == "upload"
                                   else ("WEAVEOPS_EDGE_REVIEW_DRAFTS", ReviewDraft))
            require(self.authorize and os.getenv(ROLE) == "personal" and os.getenv(permission) == "1")
            return command(self.sessions.owners[actor], msg, seconds, self.authorize).run(transfer)
        if action == "plan-draft":
            from .edge_plan import Draft
            require(self.authorize and os.environ.get(ROLE) == "personal" and
                    os.environ.get("WEAVEOPS_PLAN_DRAFTS") == "1")
            return Draft(self.sessions.owners[actor], msg, seconds, self.authorize).run(transfer)
        require(action == "read" and set(msg) == {"actor", "generation", "action", "op", "args"})
        try:
            if msg["op"] in ("payment-open", "payment-next"):
                from .edge_payment import read
                return read(self.payments, self.sessions.owners[actor], key, msg["op"], msg["args"], seconds, transfer)
            return self.reader(self.sessions.owners[actor], msg["op"], msg["args"], seconds)
        except Expired:
            self.drop(actor)
            return {"error": "expired"}


def main():
    require(os.environ.get(ROLE) == "personal" and os.getuid() == 10002)
    agent = Intranet(authorize=permit)
    limit = max([65536] + [message_limit(action) + 1024 for action, key in (
        ("plan-draft", "WEAVEOPS_PLAN_DRAFTS"), ("review-draft", "WEAVEOPS_EDGE_REVIEW_DRAFTS"),
        ("upload", "WEAVEOPS_EDGE_UPLOADS")) if os.getenv(key) == "1"])
    while True:
        raw = sys.stdin.buffer.readline(limit + 1)
        if not raw or len(raw) > limit or not raw.endswith(b"\n"):
            return
        command = None
        try:
            command = json.loads(raw)
            if len(raw) > 65536:
                action = command["input"]["action"]
                require(action in ("plan-draft", "upload", "review-draft")
                        and len(raw) <= message_limit(action) + 1024)
            if set(command) == {"keep"}:
                agent.purge(command["keep"])
                result = {"ok": True}
            else:
                remaining = (command["until"] - time.time_ns() // 1000000) / 1000
                result = agent.handle(command["input"], remaining)
        except Exception:
            result = {"error": "unavailable"}
        print(json.dumps(result, separators=(",", ":")), flush=True)
        del command, raw, result


if __name__ == "__main__":
    main()
