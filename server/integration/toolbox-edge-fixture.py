"""Disposable browser fixture. Real queues, relay and inner worker, no IP sockets."""
import hashlib
from io import BytesIO
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import threading
import time
from urllib.parse import parse_qsl, urlsplit


def offline(event, args):
    if event == "socket.getaddrinfo" and args[0] not in (None, "0.0.0.0", "::", "127.0.0.1"):
        raise AssertionError("network disabled")
    if event == "socket.connect" and args[0].family != socket.AF_UNIX:
        raise AssertionError("network disabled")


sys.addaudithook(offline)
project = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(project / "tools" / "ainuoke-bridge"))
from ainuoke_bridge import edge_guard, edge_personal, edge_plan, edge_review, edge_sessions, edge_upload
from ainuoke_bridge import personal_session, personal_tools, removed_contract
from toolbox_offline_erp import OfflineERP

# Disposable workers share only this synthetic grant. The real case commitment
# cannot match a random test batch. Keep every other grant and relay check.
removed_contract.PERMIT = Path(os.environ["DATA_DIR"]) / "offline-removal.json"
read_permit = removed_contract._read


def fixture_permit():
    value = read_permit()
    if value:
        removed_contract.CASE = removed_contract.digest([value["batch"], "M2600102", "94"])
    return value


removed_contract._read = fixture_permit


class SyntheticLogin:
    def request(self, **request):
        name = request["body"]["userName"]
        if name not in ("sample-one", "sample-two"):
            return {"data": {"isOk": False}}
        return {"data": {"isOk": True, "jwtToken": "test-" + name, "sessionId": "disposable"}}


class SyntheticHttp:
    def __init__(self):
        self.erp = OfflineERP()
        self.erp.start()

    def open(self, req, timeout):
        target = urlsplit(req.full_url)
        assert target.netloc == "example.invalid" and 0 < timeout <= 20
        query = dict(parse_qsl(target.query))
        headers = {**req.headers, "Content-Type": req.get_header("Content-type")}
        kwargs = {}
        if req.data:
            kwargs["data"] = req.data
        if query:
            kwargs["params"] = query
        if "token" in query:
            assert query["token"] == headers["Token"]
        from flask import request
        if not request.path.startswith("/api/review"):
            kwargs["decode"] = lambda raw: raw
        reply = self.erp.exchange(req.get_method(), target.path, headers, **kwargs)
        packet = BytesIO(reply if isinstance(reply, bytes) else (reply if isinstance(reply, str) else json.dumps(reply)).encode())
        packet.status = 200
        return packet


def worker():
    from flask import Flask
    base = "http://example.invalid"
    root = Path(os.environ["DATA_DIR"])
    os.environ.update(WEAVEOPS_EDGE_ROLE="personal", WEAVEOPS_EDGE_GRANT="e"*64)
    edge_guard.origin = edge_personal.origin = lambda: base
    edge_guard.PIN = hashlib.sha256(base.encode()).hexdigest()
    edge_guard.AUDIT = root
    edge_guard.LEASE = root / "lease"
    edge_guard.UPLOAD_GRANT = root / "upload-grant"
    edge_guard.REVIEW_GRANT = root / "review-grant"
    edge_review.CLAIMS = root / "review-claims"
    edge_upload.CLAIMS = root / "upload-claims"
    for flag, path in (("WEAVEOPS_EDGE_UPLOADS", edge_guard.UPLOAD_GRANT),
                       ("WEAVEOPS_EDGE_REVIEW_DRAFTS", edge_guard.REVIEW_GRANT)):
        if os.environ.get(flag) == "1":
            path.write_text("e"*64)
    edge_plan._engine()
    http = SyntheticHttp()
    edge_personal.build_opener = lambda *_: http
    app = Flask("edge-test")
    site = edge_personal.Intranet(personal_session.PersonalSessions(transport=SyntheticLogin),
                                  authorize=edge_personal.permit)
    while raw := sys.stdin.buffer.readline():
        job = json.loads(raw)
        try:
            now = int(time.time()*1000)
            edge_guard.LEASE.write_text(json.dumps(dict(grant="e"*64, publicUser="a"*64,
                                                        role="personal", issued=now, until=now+80000)))
            if "keep" in job:
                site.purge(job["keep"])
                result = {"ok": True}
            else:
                path = "/api/review/draft" if job["review"] else "/api/batches"
                with app.test_request_context(path, method="POST"):
                    result = site.handle(job["input"], (job["until"]-now)/1000)
        except Exception:
            result = {"error": "unavailable"}
        print(json.dumps(result), flush=True)


def host():
    from flask import has_request_context, request
    os.environ["WEAVEOPS_EDGE_ONLY"] = "1"
    assert os.environ["TOOL_READ_ONLY"] == "1"
    channel = subprocess.Popen(["node", "--import", "tsx", "server/integration/toolbox-edge-pipe.mjs",
                                sys.executable], cwd=project, stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    lock = threading.Lock()

    def call(msg, _seconds):
        review = has_request_context() and request.path.startswith("/api/review")
        with lock:
            channel.stdin.write(json.dumps(dict(input=msg, review=review)).encode()+b"\n")
            channel.stdin.flush()
            return json.loads(channel.stdout.readline())

    edge_sessions.call = call
    try:
        personal_tools.main(edge_sessions.RemoteSessions())
    finally:
        channel.stdin.close()
        channel.wait(timeout=5)


if __name__ == "__main__":
    worker() if sys.argv[1:] == ["--worker"] else host()
