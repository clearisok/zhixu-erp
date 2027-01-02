"""A closed PP read on the intranet. No client-supplied locations or file IDs."""
import base64
import json
import os
import re
import secrets
import time

from . import edge_guard
from .edge_plan import _deny, _engine
from .edge_reads import describe, require, REPORT
from .payment_source import collect, valid_pp, fingerprint, report_request

CHUNK = 2 * 1024 * 1024
TTL = 300


class PaymentRead:
    """Single-use authority for one HTTP read inside a single-threaded reader."""
    def __init__(self, owner, pp, remaining, transfer):
        self.owner = owner
        self.pp = pp
        self.transfer = transfer
        self.deadline = time.monotonic() + remaining
        self.pending = None
        self.raw_limit = 0
        self.export = self.file = self.payment_id = None

    def consume(self, method, path, body):
        require(self.pending is not None and self.pending == (method, path, body)
                and self.owner.valid() and time.monotonic() < self.deadline)
        self.pending = None
        return "personal-payment"

    def exchange(self, method, path, headers, *, decode=None, limit=None, **kwargs):
        import billing_remote as bill
        import erp
        import queue_db as queue
        require(self.owner.valid() and headers["Token"] == headers["Authorization"] == self.owner.session.jwt_token)
        require(set(kwargs) in ((set(), {"params"}) if method == "GET" else ({"data"},)))
        body = kwargs.get("params", {}) if method == "GET" else json.loads(kwargs["data"])
        self.raw_limit = 0
        if decode is bytes:
            require(method == "GET")
            if self.export and path == bill.EXPORT:
                head, operator = self.export
                require(limit == 512 * 1024 and body["dataId"] == bill.ident(head)
                        and body["billNo"] == self.pp and body["rpx"] == "10基本报表/柬凯付款单.rpx"
                        and body["userid"] == operator["userId"] and body["deptid"] == operator["deptId"]
                        and body["userAccount"] == operator["userName"])
            elif self.export:
                require(self.file == (path, None) and not body and limit == queue.MAX_FILE)
                self.file = None
            else:
                location, fid = self.file
                require(limit == queue.MAX_FILE and bill.FILE.fullmatch(location) and ".." not in location)
                if path == "/kaijin/ajax/download":
                    require(fid and body == dict(fileId=fid, filePath=location, token=self.owner.session.jwt_token))
                else:
                    require(not body and path == "/kaijin" + location)
            self.raw_limit = limit
        elif path == erp.FILES_PATH and body.get("entId") == str(bill.PAY_FORM):
            require(self.payment_id and method == "GET" and body == dict(
                entType="2", entId=str(bill.PAY_FORM), keyValue=self.payment_id))
        elif path == REPORT and body.get("reportId") in (bill.PAY_REPORT, erp.INVOICE):
            require(method == "POST" and body == report_request(body["reportId"], self.pp, body["sqlCdtn"]["currentPage"]))
        else:
            # The pre-existing reader proves all request fields for profile, forms and contracts.
            describe(method, path, body)
        remaining = self.deadline - time.monotonic()
        require(remaining > 1)
        self.pending = (method, path, body)
        try:
            raw = self.transfer(self.owner, method, path, body, remaining, payment=self)
            require(self.pending is None)
        finally:
            self.pending = None
        if path == bill.EXPORT:
            self.file = (bill.export_path(raw.decode("utf8")), None)
        result = (decode or erp.loads)(raw)
        if path == REPORT and body["reportId"] == bill.PAY_REPORT:
            rows, count = erp.page_rows(result, 1)
            require(count == len(rows) == 1 and bill.field(rows[0], "BillNo") == self.pp)
            self.payment_id = bill.ident(rows[0])
        return result


class Packet:
    """One ordered pass over the references derived from this PP, scoped by the reader."""
    def __init__(self, pp, session):
        require(valid_pp(pp))
        self.pp = pp
        self.data, self.files, self.head, self.profile = collect(pp, session)
        self.digest = fingerprint(self.data)
        self.ticket = secrets.token_hex(24)
        self.expires = time.monotonic() + TTL
        self.index = self.seq = self.offset = self.total = 0
        self.buffer = b""

    def next(self, context, session):
        import billing_remote as bill
        import erp
        index = self.index
        self.seq += 1
        if index == len(self.files):
            # A transfer cannot close over an edited PP or changes to the references.
            latest, *_ = collect(self.pp, session)
            require(fingerprint(latest) == self.digest)
            return {"complete": self.digest}
        if not self.buffer:
            path, fid = self.files[index]
            try:
                if path == "payment":
                    context.export = self.head, self.profile
                    raw = bill.payment_pdf(session, self.head, self.profile)
                else:
                    context.file = path, fid
                    raw = bill.attachment(session, path, fid)
            except erp.Expired:
                raise
            except (KeyError, ValueError, TypeError, OSError, erp.Stop, ArithmeticError):
                self.index += 1
                return {"index": index, "unreadable": True}
            self.total += len(raw)
            require(0 < self.total <= bill.MAX_TOTAL)
            self.buffer = raw
        start = self.offset
        part = self.buffer[start:start + CHUNK]
        self.offset += len(part)
        end = self.offset == len(self.buffer)
        if end:
            self.buffer = b""
            self.offset = 0
            self.index += 1
        return dict(index=index, offset=start, last=end, chunk=base64.b64encode(part).decode("ascii"))


def read(packets, owner, generation, op, args, seconds, transfer):
    require(os.environ.get(edge_guard.ROLE) == "personal" and owner.valid()
            and owner.identity[0] == edge_guard.origin() and type(args) is dict)
    packet = packets.pop(generation, None)
    if op == "payment-open":
        require(set(args) == {"pp"} and valid_pp(args["pp"]))
        pp = args["pp"]
    else:
        require(op == "payment-next" and packet and set(args) == {"ticket", "seq"}
                and type(args["seq"]) is int and args["seq"] == packet.seq
                and type(args["ticket"]) is str and re.fullmatch("[a-f0-9]{48}", args["ticket"])
                and secrets.compare_digest(packet.ticket, args["ticket"]))
        pp = packet.pp
    erp = _engine()
    context = PaymentRead(owner, pp, seconds, transfer)
    erp.ORIGIN = edge_guard.origin()
    erp._exchange = context.exchange
    session = {"token": owner.session.jwt_token, "account": edge_guard.account(owner.identity[1])}
    try:
        if op == "payment-open":
            packet = Packet(pp, session)
            result = dict(ticket=packet.ticket, data=packet.data)
            require(len(json.dumps(result).encode()) <= 4 * 1024 * 1024)
        else:
            result = packet.next(context, session)
            # An interrupted large transfer must not lock out other readers.
            require(len(packet.buffer) + sum(len(p.buffer) for p in packets.values()) <= 96 * 1024 * 1024)
        require(owner.valid() and time.monotonic() < min(packet.expires, context.deadline))
        if "complete" not in result:
            packets[generation] = packet
        return result
    except erp.Expired:
        from .edge_personal import Expired
        raise Expired() from None
    finally:
        erp._exchange = _deny
