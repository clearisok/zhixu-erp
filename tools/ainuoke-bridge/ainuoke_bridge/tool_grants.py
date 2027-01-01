"""Check only the action and grant version originally confirmed on the website."""
import os
import socket
from uuid import UUID


def permitted(actor, action, revision):
    path = os.environ.get("TOOL_GRANT_SOCKET")
    if path is None:
        return revision is None  # Unmanaged installations use the original scope checks.
    if not path or action not in ("upload", "review"):
        return False
    try:
        if not all(isinstance(v, str) and str(UUID(v)) == v for v in (actor, revision)):
            return False
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
            client.settimeout(3)
            client.connect(path)
            client.sendall(f"{actor} {action} {revision}".encode("ascii"))
            client.shutdown(socket.SHUT_WR)
            answer = b""
            while len(answer) <= 3:
                chunk = client.recv(4)
                if not chunk:
                    return answer == b"yes"
                answer += chunk
    except (OSError, ValueError, TypeError):
        return False
    return False
