"""Personal-only PP check and paired delivery. Keep no cached business documents."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import tempfile
import threading
import time

from .edge_reads import require
from .payment_source import valid_pp, fingerprint
from .payment_check import verify


def receive(pp, folder, read):
    import billing_remote
    import queue_db
    packet = read("payment-open", {"pp": pp})
    require(set(packet) == {"ticket", "data"} and re.fullmatch("[a-f0-9]{48}", packet["ticket"]))
    data = packet["data"]
    require(data["header"]["pp"] == pp and type(data["count"]) is int and 0 <= data["count"] <= 512)
    paths = []
    size = 0
    for seq in range(1025):
        piece = read("payment-next", dict(ticket=packet["ticket"], seq=seq))
        index = len(paths)
        if index == data["count"]:
            require(piece == {"complete": fingerprint(data)})
            return verify(data, paths)
        path = folder / f"part-{index}.pdf"
        offset = path.stat().st_size if path.is_file() else 0
        if piece == {"index": index, "unreadable": True} and not offset:
            paths.append(None)
            continue
        require(set(piece) == {"index", "offset", "last", "chunk"} and piece["index"] == index
                and piece["offset"] == offset and type(piece["last"]) is bool)
        block = base64.b64decode(piece["chunk"], validate=True)
        size += len(block)
        require(0 < len(block) <= 2 * 1024 * 1024 and size <= billing_remote.MAX_TOTAL
                and offset + len(block) <= queue_db.MAX_FILE)
        with path.open("ab" if offset else "xb") as output:
            output.write(block)
        if piece["last"]:
            expected = data["sizes"].get(str(index))
            paths.append(path if expected is None or path.stat().st_size == expected else None)
    raise ValueError("incomplete_read")


def pair(bill, folder):
    import billing_pdf
    import pymupdf as pdf
    result = billing_pdf.render([bill], folder)
    parts = []
    for name in ("a5", "a4"):
        originals = ([v["path"] for v in bill["invoices"]] if name == "a5" else
                     [bill["payment"], *(v["path"] for v in bill["contracts"])])
        expected, pages = [], 0
        for original in originals:
            with original.open("rb") as stream:
                digest = hashlib.file_digest(stream, "sha256").digest()
            if digest not in expected:
                expected.append(digest)
                with pdf.open(original) as src:
                    pages += len(src) * (2 if name == "a5" else 1)
        path = folder / (name + ".pdf")
        with pdf.open(path) as doc, path.open("rb") as stream:
            require(doc.is_pdf and not doc.needs_pass and not doc.is_repaired
                    and len(doc) == result[name] == pages > 0)
            require([hashlib.sha256(doc.embfile_get(i)).digest() for i in range(doc.embfile_count())]
                    == expected)
            parts.append(dict(kind=name, bytes=path.stat().st_size, pages=len(doc),
                              sha256=hashlib.file_digest(stream, "sha256").hexdigest()))
    # The browser checks both lengths and hashes before creating either download.
    # This length-prefixed HTTP response is never offered as a third file.
    return json.dumps(dict(pp=bill["pp"], parts=parts), separators=(",", ":")).encode("ascii")


def mount(api, desk, directory, bound_session):
    from flask import request, Response
    from .edge_sessions import RemoteSessions
    import erp
    import queue_db as q
    active = threading.Lock()
    preview = None

    def current():
        try:
            return bound_session()
        except ValueError:
            raise q.Problem("本人连接已变化，请重新连接后核对。", 409) from None

    def handle(download):
        nonlocal preview
        scope = request.headers.get("X-Payment-Scope")
        if (not isinstance(desk.sessions, RemoteSessions) or os.getenv("WEAVEOPS_EDGE_ONLY") != "1"
                or os.getenv("TOOL_READ_ONLY") != "1" or not scope or len(scope) > 64
                or any(name in request.headers for name in
                       ("X-Tool-Upload", "X-Tool-Review", "X-Tool-Writes", "X-Tool-Grant", "X-Plan-Drafts"))):
            raise q.Problem("付款资料仅可通过本人内网只读连接核对。", 403)
        body = request.get_json(silent=True) if 0 < (request.content_length or 0) <= 512 else None
        if (request.args or type(body) is not dict or set(body) != ({"pp", "snapshot"} if download else {"pp"})
                or not valid_pp(body["pp"])):
            raise q.Problem("请输入一个完整的 PP 单号，保留前导零。", 400)
        if not active.acquire(blocking=False):
            raise q.Problem("已有付款资料正在核对，请稍后重试。", 409)
        tmp = None
        try:
            previous, preview = preview, None
            pp = body["pp"]
            session, generation = current()
            key = (desk.actor, generation, scope, pp)
            if download and (not previous or previous[0] != key or previous[1] <= time.monotonic()
                             or not isinstance(body["snapshot"], str)
                             or not re.fullmatch("[a-f0-9]{48}", body["snapshot"])
                             or not secrets.compare_digest(previous[2], body["snapshot"])):
                raise q.Problem("核对记录已失效，请重新核对。", 409)

            def read(op, args):
                return desk.sessions.payment(desk.actor, generation, op, args)

            tmp = tempfile.TemporaryDirectory(prefix=".payment-", dir=directory)
            folder = Path(tmp.name)
            view, bill, digest = receive(pp, folder, read)
            if current() != (session, generation):
                raise q.Problem("本人连接已变化，请重新核对。", 409)
            if not download:
                if bill:
                    token = secrets.token_hex(24)
                    preview = key, time.monotonic() + 600, token, digest
                    view["snapshot"] = token
                return view
            if not bill or previous[3] != digest:
                raise q.Problem("付款单或附件已变化，请重新核对。", 409)
            manifest = pair(bill, folder)
            if current() != (session, generation):
                raise q.Problem("本人连接已变化，请重新核对。", 409)

            def stream():
                yield len(manifest).to_bytes(4, "big") + manifest
                for name in ("a5.pdf", "a4.pdf"):
                    with (folder / name).open("rb") as src:
                        while block := src.read(256 * 1024):
                            with desk.lock:
                                if desk.generation != generation:
                                    return
                            yield block

            response = Response(stream(), content_type="application/octet-stream")
            response.headers["Cache-Control"] = "private, no-store"
            response.call_on_close(tmp.cleanup)
            tmp = None
            return response
        except q.Problem:
            raise
        except erp.Expired:
            desk.expire_if_current(session, generation)
            raise q.Problem("本人连接已失效，请重新连接后核对。", 409) from None
        except Exception:
            # Parser exceptions can contain intranet paths and real document identifiers.
            raise q.Problem("无法核实完整付款资料。请检查单号、本人权限和内网连接，再重新核对。", 422) from None
        finally:
            if tmp is not None:
                tmp.cleanup()
            active.release()

    api.add_url_rule("/api/payment/check", "payment_check", lambda: handle(False), methods=["POST"])
    api.add_url_rule("/api/payment/download", "payment_download", lambda: handle(True), methods=["POST"])
