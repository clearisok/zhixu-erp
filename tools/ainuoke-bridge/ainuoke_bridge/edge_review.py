"""One confirmed, reconciled set of VAT invoices → one ordinary PP draft."""
from decimal import Decimal
import hashlib
import json
import os
from pathlib import Path
import re
import time
from uuid import UUID

from . import edge_guard, edge_plan
from .edge_reads import REPORT, build, describe, require
from .plan_draft import valid_id, valid_request_id

CLAIMS = Path("/edge-state/review-drafts")
PP = re.compile(r"PP[0-9]{7}")
DIGEST = re.compile(r"[a-f0-9]{64}")
MONEY = re.compile(r"[0-9]{1,18}\.[0-9]{2}")


def _digest(row):
    # Fingerprint all fields used in the approved preview, not a raw ERP row.
    data = json.dumps(row, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(data.encode()).hexdigest()


def _matches(pattern, value):
    return isinstance(value, str) and pattern.fullmatch(value)


def _validate(payload):
    require(type(payload) is dict and set(payload) == {
        "supplier", "numbers", "domestic", "operator", "expected", "scope"})
    numbers, scope = payload["numbers"], payload["scope"]
    require(type(payload["supplier"]) is str
            and re.fullmatch(r"[a-zA-Z0-9㐀-鿿（）()·&.\- ]{2,70}", payload["supplier"])
            and _matches(DIGEST, payload["operator"]) and type(payload["domestic"]) is bool
            and _matches(MONEY, payload["expected"]) and type(numbers) is list
            and 1 <= len(numbers) <= 30 and all(type(n) is str and
                re.fullmatch(r"(?:[0-9]{8}|[0-9]{20})", n) for n in numbers)
            and len(set(numbers)) == len(numbers)
            and type(scope) is list and len(numbers) <= len(scope) <= 1000)
    ids, total = set(), Decimal(0)
    for item in scope:
        require(type(item) is dict and set(item) == {"id", "digest", "adjustment", "pay"}
                and valid_id(item["id"]) and item["id"] not in ids
                and _matches(DIGEST, item["digest"]) and type(item["adjustment"]) is str
                and re.fullmatch(r"-?[0-9]{1,18}\.[0-9]{2}", item["adjustment"])
                and _matches(MONEY, item["pay"]) and Decimal(item["pay"]) > 0)
        ids.add(item["id"])
        total += Decimal(item["pay"])
    require(total == Decimal(payload["expected"]))


def _payload(plan):
    scope = [dict(id=key, digest=_digest(item["row"]), adjustment=item["adjustment"], pay=item["pay"])
             for key, item in plan["selected"].items()]
    payload = {key: plan[key] for key in ("supplier", "numbers", "operator", "expected", "domestic")}
    payload["scope"] = scope
    _validate(payload)
    return payload


def _uncertain(located=""):
    return dict(state="uncertain", located=located, pp=located,
                message="未完整确认生成、保存或回查结果，请先核对原单，勿重复生成。")


def _blocked(message):
    return dict(state="blocked", located="", pp="", message=message)


def submit(desk, generation, plan, progress):
    """Only the engine can consume the preview and persist invoice/source claims."""
    if (os.environ.get("TOOL_EDGE_REVIEW_DRAFTS") != "1" or
            os.environ.get("WEAVEOPS_EDGE_ONLY") != "1" or desk.generation != generation):
        return _blocked("未开通对账草稿或本人连接已变化，请重新核对。")
    try:
        payload = _payload(plan)
    except (TypeError, KeyError, ValueError, ArithmeticError):
        return _blocked("实票或待应付明细不完整，请重新对账。")
    if "TOOL_GRANT_SOCKET" in os.environ:
        from flask import request
        from .tool_grants import permitted
        if not permitted(desk.actor, "review", request.headers.get("X-Tool-Grant")):
            return _blocked("建单权限已变化或暂不可用，未生成草稿。")
    reply = desk.sessions.tool_write(desk.actor, generation, "review-draft", payload)
    if type(reply) is not dict:
        return _uncertain()
    if (set(reply) == {"state", "pp", "message"} and reply["state"] == "rejected"
            and reply["pp"] == "" and isinstance(reply["message"], str)):
        return _blocked("内网暂不能生成收票草稿，请稍后重新对账。")
    located = reply.get("located")
    # This is the independent generation callback, not the PP on the save receipt.
    if _matches(PP, located):
        progress(located)
    elif (set(reply) == {"state", "pp", "message", "located"}
          and located == "" and reply.get("pp") == "" and reply.get("state") == "blocked"
          and type(reply.get("message")) is str and len(reply["message"]) <= 300):
        return _blocked(reply["message"])
    else:
        return _uncertain()
    if (set(reply) != {"state", "pp", "message", "located", "status", "payment", "rows", "header", "expected"}
            or desk.generation != generation or reply.get("state") != "verified" or reply.get("pp") != located
            or reply.get("header") != plan["expected"] or reply.get("expected") != plan["expected"]
            or reply.get("status") != "草拟" or reply.get("payment") != "电汇"
            or type(reply.get("rows")) is not int or reply["rows"] != len(plan["selected"])):
        return _uncertain(located)
    return dict(state="verified", pp=located, header=plan["expected"], expected=plan["expected"],
                rows=reply["rows"], status="草拟", payment="电汇",
                message="已重新读取申请单，表头和逐行调整均与确认内容一致。")


class ReviewDraft(edge_plan.Draft):
    """Reuse PP command reconstruction, one-use consumption and the pinned transport."""

    def __init__(self, owner, cmd, seconds, authorize):
        require(type(cmd) is dict and set(cmd) == {"action", "actor", "generation", "requestId", "payload"}
                and cmd["action"] == "review-draft" and type(cmd["actor"]) is str
                and str(UUID(cmd["actor"])) == cmd["actor"]
                and valid_request_id(cmd["requestId"]) and valid_request_id(cmd["generation"])
                and owner.valid() and seconds > 0)
        _validate(cmd["payload"])
        self.plan = dict(cmd["payload"])
        self.claim = CLAIMS / hashlib.sha256(cmd["requestId"].encode("ascii")).hexdigest()
        self.owner = owner
        self.session = owner.session
        self.authorize = authorize
        self.deadline = time.monotonic() + min(seconds, 180)
        self.profile = {}
        self.form = self.rid = self.pending = None
        self.checked = self.invoices_checked = False
        self.stage = "generate"
        self.located = ""

    def _command(self, method, path, body):
        import confirmation
        import invoice
        # The only additional report is for the exact VAT numbers in this preview.
        if path == REPORT and body.get("reportId") == 6086970:
            op, args = describe(method, path, body)
            require(self.stage == "generate" and op == "report" and args["field"] == "fpno"
                    and args["terms"] == self.plan["numbers"])
            self.invoices_checked = True
            return "read", build(op, args)[2]
        if path == confirmation.PATH and self.stage == "generate":
            require(self.invoices_checked and self.checked and self.plan.get("ids"))
        if path == invoice.SAVE:
            require(self.located and self.form)
        return super()._command(method, path, body)

    def _progress(self, pp):
        require(self.stage == "save" and not self.located and _matches(PP, pp))
        self.located = pp

    def _active(self):
        require(self.owner.valid() and self.owner.session is self.session
                and self.owner.identity[0] == edge_guard.origin())
        return {"token": self.session.jwt_token}

    def _rebuild(self):
        import confirmation
        import billing_remote as bill
        import review_remote as review
        session = self._active()
        actor = confirmation.operator(session)
        require(self.plan["operator"] == review.operator_key(actor))
        wanted = {entry["id"]: entry for entry in self.plan["scope"]}
        selected = {}
        for raw in review._query(session, actor, review.PAYABLES, [self.plan["supplier"]]):
            key = bill.ident(raw)
            if key not in wanted:
                continue
            row = review._line(raw)
            entry = wanted[key]
            require(_digest(row) == entry["digest"] and not row["other"]
                    and row["source"] and row["item"] and row["contract"] and row["declaration"]
                    and row["bgName"] and row["bgUnit"] and row["invoiced"])
            selected[key] = dict(row=row, adjustment=entry["adjustment"], pay=entry["pay"])
        require(selected.keys() == wanted.keys())
        # The original engine subsequently rereads history, permissions, real
        # invoice usage and the complete payable group before it can generate.
        self.checked = False
        self.plan["ids"] = list(selected)
        return {**{k: self.plan[k] for k in ("operator", "supplier", "expected", "numbers", "domestic")},
                "selected": selected}

    def run(self, transfer):
        require(os.environ.get(edge_guard.ROLE) == "personal"
                and os.environ.get("WEAVEOPS_EDGE_REVIEW_DRAFTS") == "1")
        if self.claim.exists():
            return _uncertain()
        try:
            erp = edge_plan._engine()
            import billing_remote as bill
            import draft_remote
        except Exception:
            return _blocked("内网对账组件未就绪，请联系管理员。")
        self.transfer = transfer
        erp.ORIGIN = edge_guard.origin()
        erp._exchange = self.exchange
        bill.saved_session = self._active
        try:
            plan = self._rebuild()
            result = draft_remote.process_payment_draft(self._active(), plan, self._progress)
            if (result["state"] == "verified" and self.stage == "done" and self.located
                    and result["pp"] == self.located and result["expected"] == result["header"] == plan["expected"]
                    and result["rows"] == len(plan["selected"]) and result["status"] == "草拟"
                    and result["payment"] == "电汇"):
                self._active()
                return dict(result, located=self.located)
            if result["state"] == "blocked" and self.stage == "generate" and not self.claim.exists():
                return _blocked(result["message"])
            return _uncertain(self.located)
        except Exception:
            if self.stage == "generate" and not self.claim.exists():
                return _blocked("未能核实本人连接、来源或待应付，请重新对账。")
            return _uncertain(self.located)
        finally:
            erp._exchange = bill.saved_session = edge_plan._deny
