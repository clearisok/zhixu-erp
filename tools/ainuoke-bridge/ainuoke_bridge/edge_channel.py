"""Local client of a private per-role mount. One request, one response, no replay."""
import json
import os
import socket
import struct


# Operations name only a business intent. All ordinary read requests keep
# their original 64 KiB budget, including in a write-enabled installation.
PERMISSIONS = {"plan-draft": "TOOL_PLAN_DRAFTS", "review-draft": "TOOL_EDGE_REVIEW_DRAFTS",
               "upload": "TOOL_EDGE_UPLOADS"}


def message_limit(action):
    if action == "upload":
        return 16 * 1024 * 1024
    return 512 * 1024 if action in PERMISSIONS else 65536


def call(message, timeout):
    body = json.dumps(message, ensure_ascii=False, separators=(",", ":")).encode()
    action = message.get("action")
    permission = PERMISSIONS.get("upload" if action == "cancel-upload" else action)
    if len(body) > message_limit(action) or os.getuid() not in (10001, 10002):
        raise ValueError("edge_input")
    if permission and (os.getuid() != 10002 or os.environ.get(permission) != "1"):
        raise ValueError("edge_input")
    with socket.socket(socket.AF_UNIX) as client:
        client.settimeout(timeout)
        client.connect("/edge-link/read.sock")
        _, uid, gid = struct.unpack("3i", client.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))
        if (uid, gid) != (10001, 65534):
            raise ValueError("edge_identity")
        client.sendall(body)
        client.shutdown(socket.SHUT_WR)
        with client.makefile("rb") as reply:
            line = reply.readline(16 * 1024 * 1024 + 2)
            if not line.endswith(b"\n") or reply.read(1):
                raise ValueError("edge_response")
    message = json.loads(line)
    if not isinstance(message, dict):
        raise ValueError("edge_response")
    return message
