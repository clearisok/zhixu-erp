"""Junto Next cost reader. One fixed read-only child per requested style."""
import hashlib
import json
import os
from pathlib import Path
import re
import select
import socket
import socketserver
import stat
import struct
import subprocess
import sys
import threading
import time
import unicodedata

import read_style

PRIVATE = Path("/private")
FEED = Path("/material-feed")
CHANNEL = Path("/cost-channel")
COMMAND = (sys.executable, "-B", str(Path(read_style.__file__)), str(PRIVATE))
LIMIT = 230
MAX_BYTES = 12_000_000


class Unavailable(Exception):
    pass


def digest(value):
    # Same canonical form as server/ainuoke-source/contract.ts for these inputs.
    body = json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(body.encode()).hexdigest()


def private(path):
    info = path.lstat()
    if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
            or info.st_mode & 0o077 or not 0 < info.st_size <= 32768):
        raise ValueError()
    return path.read_text().strip()


def relay_binding(root):
    install = json.loads(private(root / "install.json"))
    pins = json.loads(private(root / "pins.json"))
    if (install["target"] != "next.weaveops.top" or not install["id"]
            or not re.fullmatch("[a-f0-9]{64}", pins["accountFingerprint"])):
        raise ValueError()
    return digest(["next-material.v1", install["id"], pins])


def installation(root):
    install = json.loads(private(root / "install.json"))
    pins = json.loads(private(root / "pins.json"))
    username = unicodedata.normalize("NFKC", private(root / "username")).strip()
    fingerprint = digest({"origin": read_style.APPROVED_HTTP_ORIGIN, "username": username})
    if (not username or not private(root / "password")
            or pins["accountFingerprint"] != fingerprint
            or install["target"] != "next.weaveops.top" or not install["id"]):
        raise ValueError()
    return digest(["next-material.v1", install["id"], pins])


def window(feed, binding, previous=None):
    """Use only the idle interval between scheduled, successful Next rounds."""
    try:
        now = time.time() * 1000
        if os.path.lexists(feed / "paused"):
            raise Unavailable("paused")
        try:
            cooldown = json.loads(private(feed / "next-material-retry.json"))
            if (cooldown["binding"] != binding or type(cooldown["until"]) is not int
                    or not 0 < cooldown["until"] <= now):
                raise Unavailable("paused")
        except FileNotFoundError:
            pass
        saved = json.loads(private(feed / "next-schedule.json"))
        plan = saved["plan"]
        if (saved["binding"] != binding or saved["digest"] != digest([binding, plan])
                or set(plan) != {"directory", "material", "freight"}):
            raise Unavailable("paused")
        for slot in plan.values():
            if (slot["failures"] != 0 or slot.get("bounded") or type(slot["due"]) is not int
                    or slot["due"] > now + 31 * 60000):
                raise Unavailable("paused")
            if slot["due"] - now <= (10000 if previous else 240000):
                raise Unavailable("busy")
        if previous and saved["digest"] != previous:
            raise Unavailable("busy")
        return saved["digest"]
    except (ValueError, AttributeError, KeyError, TypeError, OSError):
        raise Unavailable("paused") from None


def request_style(stream):
    line = stream.readline(1025)
    if len(line) > 1024 or not line.endswith(b"\n") or stream.read(1):
        raise ValueError()
    data = json.loads(line)
    if not isinstance(data, dict) or set(data) != {"style"} or not isinstance(data["style"], str):
        raise ValueError()
    style = read_style.norm(data["style"])
    if not 1 <= len(style) <= 100 or any(
        c not in " ./\\()+_&-" and unicodedata.category(c)[0] not in "LN" for c in style
    ):
        raise ValueError()
    return style


def collect(style, send, check):
    plan = check()
    deadline = time.monotonic() + LIMIT
    with subprocess.Popen(COMMAND, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, env={"PYTHONUTF8": "1"}) as child:
        try:
            child.stdin.write(json.dumps({"style": style}, ensure_ascii=False).encode() + b"\n")
            child.stdin.close()
            body = bytearray()
            size = 0
            terminal = None
            while True:
                check(plan)
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise Unavailable("network")
                if not select.select([child.stdout], [], [], min(remaining, 0.5))[0]:
                    continue
                data = os.read(child.stdout.fileno(), 65536)
                if not data:
                    break
                size += len(data)
                if size > MAX_BYTES:
                    raise Unavailable("limit")
                start = len(body)
                body.extend(data)
                while (end := body.find(b"\n", start)) >= 0:
                    if terminal is not None:
                        raise ValueError()
                    line = bytes(body[:end + 1])
                    del body[:end + 1]
                    start = 0
                    if line.startswith((b'{"result":', b'{"error":')):
                        terminal = line
                    elif re.fullmatch(rb'{"done":[0-9]{1,2},"total":[0-9]{1,2}}\n', line):
                        send(line)
                    else:
                        raise ValueError()
            if body or not terminal or child.wait(timeout=max(0, deadline - time.monotonic())):
                raise Unavailable("source")
            check(plan)
            send(terminal)
        finally:
            if child.poll() is None:
                child.kill()


def remote(style, send, check):
    from ainuoke_bridge.edge_channel import call
    plan = check()
    response = call({"action": "cost", "style": style}, LIMIT)
    check(plan)
    lines = response.get("lines")
    if not isinstance(lines, list) or not 1 <= len(lines) <= 100:
        raise Unavailable("busy" if response.get("error") == "busy" else "network")
    encoded = []
    for i, item in enumerate(lines):
        line = json.dumps(item, ensure_ascii=False, separators=(",", ":")).encode() + b"\n"
        if i == len(lines) - 1:
            if not line.startswith((b'{"result":', b'{"error":')):
                raise ValueError()
        elif not re.fullmatch(rb'{"done":[0-9]{1,2},"total":[0-9]{1,2}}\n', line):
            raise ValueError()
        encoded.append(line)
    if sum(map(len, encoded)) > MAX_BYTES:
        raise Unavailable("limit")
    check(plan)
    for line in encoded:
        send(line)


class Handler(socketserver.StreamRequestHandler):
    timeout = 3

    def handle(self):
        # Only the web service shares this mount as a client. A health probe
        # from the reader container simply connects and closes.
        peer = self.connection.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12)
        _, uid, gid = struct.unpack("3i", peer)
        if (uid, gid) != (65534, 65534):
            return
        try:
            style = request_style(self.rfile)
            if not self.server.idle.acquire(blocking=False):
                raise Unavailable("busy")
            try:
                self.server.collector(style, self.wfile.write, self.server.check)
            finally:
                self.server.idle.release()
            return
        except Unavailable as exc:
            code = exc.args[0]
        except Exception:
            code = "source"
        self.wfile.write(json.dumps({"error": code}).encode() + b"\n")


class Server(socketserver.ThreadingUnixStreamServer):
    daemon_threads = True

    def handle_error(self, request, client_address):
        # Never send request details or exception text to container logs.
        pass


def serve():
    info = CHANNEL.lstat()
    build = json.loads(Path("dist/client/build-info.json").read_text())
    revision = os.environ["WEAVEOPS_REVISION"]
    if (os.getuid() != 10001 or os.getgid() != 65534
            or not stat.S_ISDIR(info.st_mode) or info.st_uid != 10001 or info.st_gid != 65534
            or stat.S_IMODE(info.st_mode) != 0o750
            or not re.fullmatch("[0-9a-f]{40}", revision)
            or build["gitCommit"] != revision[:8] or build["buildId"] != "weaveops-next-junto-v5"
            or build["environment"] != "production" or build["identityMode"] != "session"):
        raise ValueError()
    edge = os.environ.get("WEAVEOPS_EDGE_ONLY") == "1"
    if (edge and (os.path.lexists(PRIVATE / "username") or os.path.lexists(PRIVATE / "password"))) or (
            not edge and os.path.lexists("/edge-link")):
        raise ValueError()
    binding = relay_binding(PRIVATE) if edge else installation(PRIVATE)
    path = CHANNEL / "reader.sock"
    # The container entrypoint holds channel/owner.lock for the full lifetime.
    if path.is_socket() and not path.is_symlink():
        path.unlink()
    os.umask(0o117)
    with Server(str(path), Handler) as server:
        server.idle = threading.Lock()
        server.collector = remote if edge else collect
        server.check = lambda previous=None: window(FEED, binding, previous)
        server.serve_forever()


if __name__ == "__main__":
    try:
        serve()
    except Exception:
        sys.exit("cost_reader_unavailable")
