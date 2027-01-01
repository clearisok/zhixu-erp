"""One reviewed PP command. Only the intranet owner constructs ERP requests."""
import hashlib
import json
import os
from pathlib import Path
import sys
import time

from . import edge_guard
from .edge_reads import describe, build, require
from .plan_draft import payment_header, process_plan_draft, valid_request_id, validate_plan

CLAIMS = Path("/edge-state/plan-drafts")


def _engine():
    # No standalone listener, login, account store or background queue.
    from .personal_tools import check_engine
    root = Path(os.environ["TOOL_SOURCE"])
    require(root.is_absolute() and root.resolve() == root)
    check_engine(root)
    if str(root) not in sys.path:
        sys.path.insert(0, str(root))
    import erp
    import draft_remote
    import draft_form
    import draft_action
    import confirmation
    import invoice
    import review_remote
    import billing_remote
    for module in (erp, draft_remote, draft_form, draft_action, confirmation, invoice,
                   review_remote, billing_remote):
        require(Path(module.__file__).resolve().parent == root)
    return erp


def _claim(path):
    # Only a one-way request-id digest, never business data. A crash or lease
    # change after reservation cannot give the same request a second attempt.
    path.parent.mkdir(mode=0o700, exist_ok=True)
    require(not path.parent.is_symlink())
    with path.open("xb") as stream:
        os.fsync(stream.fileno())
    for parent in (path.parent, path.parent.parent):
        fd = os.open(parent, os.O_DIRECTORY | os.O_RDONLY | os.O_NOFOLLOW)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)


def _deny(*args, **kwargs):
    raise ValueError("edge_plan_closed")


class Draft:
    # Independently validated draft types also reuse this transport. Only
    # the plan-draft constructor below may opt into an existing PP update.
    existing = None

    def __init__(self, owner, cmd, seconds, authorize):
        require(set(cmd) == {"actor", "generation", "action", "requestId", "plan"}
                and cmd["action"] == "plan-draft" and valid_request_id(cmd["requestId"])
                and valid_request_id(cmd["generation"]) and owner.valid() and seconds > 0)
        self.plan = cmd["plan"]
        validate_plan(self.plan)
        self.request_id = cmd["requestId"]
        self.claim = CLAIMS / hashlib.sha256(self.request_id.encode("ascii")).hexdigest()
        self.owner = owner
        self.session = owner.session
        self.deadline = time.monotonic() + min(seconds, 180)
        self.authorize = authorize
        self.profile = {}
        self.form = None
        self.rid = None
        self.checked = False
        self.existing = self.plan.get("existing")
        self.stage = "save" if self.existing else "generate"
        self.pending = None

    def consume(self, method, path, body, lease):
        # Called once per HTTP attempt, after the last-hop grant/lease checks.
        require(self.pending is not None)
        step, verb, target, packet = self.pending
        self.pending = None
        require(method == verb and path == target and body is packet and self.owner.valid()
                and lease["role"] == "personal" and self.owner.session is self.session
                and self.owner.identity[0] == edge_guard.origin()
                and time.monotonic() < self.deadline)
        if step == "generate" or (step == "save" and self.existing):
            _claim(self.claim)
        if step != "read":
            self.stage = {"generate": "save", "save": "finish", "finish": "done"}[step]
        return step

    def _save(self, body):
        import billing_remote as bill
        import draft_form
        import erp
        require(self.stage == "save" and self.form)
        # Rebuild from the intranet's own latest read, joining detail IDs by
        # DocumentID. A caller cannot supply a saved form or choose its fields.
        data = self.form
        main, = erp.loads(data["dataList"])["rows"]
        child, = data["childData"]
        rows = erp.loads(child["dataList"])["rows"]
        require(bill.ident(main, "creatorId") == self.profile["userId"])
        amounts = {r["id"]: r["adjustment"] for r in self.plan["scope"]}
        require(len(rows) == len(amounts) and {bill.ident(r, "DocumentID") for r in rows} == set(amounts))
        changes = {bill.ident(r): amounts[bill.ident(r, "DocumentID")] for r in rows}
        require(len(changes) == len(rows))
        if self.existing:
            from .plan_existing import save_packet
            fixed = save_packet(self.plan, main, rows, data["formObj"], child["formObj"])
            self.checked = True
        else:
            header = payment_header(main, self.plan)
            fixed = draft_form.build_payment_save(data["formObj"], child["formObj"], header, rows,
                                                  changes, self.plan["domestic"])
        # The engine timestamps the main and child envelopes at serialization.
        stamp = body["beginTime"]
        fixed["beginTime"] = fixed["childList"][0]["beginTime"] = stamp
        require(json.dumps(fixed, sort_keys=True) == json.dumps(body, sort_keys=True))
        self.rid = str(main["id"])
        return "save", fixed

    def _command(self, method, path, body):
        import confirmation
        import draft_action
        import invoice
        if method == "POST" and path == confirmation.PATH:
            require(self.stage in ("generate", "finish") and self.checked)
            create = self.stage == "generate"
            ids = ",".join(self.plan["ids"]) if create else self.rid
            require(ids)
            fixed = draft_action._act_payload(self.profile, ids, generate=create)
            require(json.dumps(fixed, sort_keys=True) == json.dumps(body, sort_keys=True))
            return self.stage, fixed
        if method == "POST" and path == invoice.SAVE:
            return self._save(body)
        op, args = describe(method, path, body)
        if op == "report":
            require(args["report"] in (6086359, 6086934))
            if self.existing:
                require(args["report"] == 6086359)
                if args["field"] == "BillNo":
                    require(args["terms"] == [self.existing["pp"]])
            if args["field"] != "BillNo":
                require(args["terms"] == [self.plan["supplier"]])
        elif op == "form":
            require(args["form"] == "6087488")
        else:
            require(op in ("profile", "department"))
        return "read", build(op, args)[2]

    def exchange(self, method, path, headers, *, decode=None, **kwargs):
        import erp
        from .edge_reads import PROFILE, DEPARTMENT, REPORT, FORM
        require(self.owner.valid() and headers["Token"] == headers["Authorization"] ==
                self.owner.session.jwt_token and set(kwargs) == ({"params"} if method == "GET" else {"data"}))
        body = kwargs["params"] if method == "GET" else json.loads(kwargs["data"])
        step, packet = self._command(method, path, body)
        self.authorize(step)
        remaining = self.deadline - time.monotonic()
        require(remaining > 1)
        self.pending = (step, method, path, packet)
        try:
            raw = self.transfer(self.owner, method, path, packet, remaining, draft=self)
            require(self.pending is None)
        finally:
            self.pending = None
        reply = (decode or erp.loads)(raw)
        if path == PROFILE:
            profile = reply["data"] if reply.get("code") and isinstance(reply.get("data"), dict) else reply
            self.profile = {key: erp.value(profile, key) for key in ("userId", "userName", "realName", "deptId")}
        elif path == DEPARTMENT:
            self.profile["deptName"] = reply
        elif path == REPORT and body["reportId"] == 6086934:
            self.checked = True
        elif path == FORM and self.stage == "save":
            self.form = reply
        return reply

    def run(self, transfer):
        require(os.environ.get(edge_guard.ROLE) == "personal" and
                os.environ.get("WEAVEOPS_PLAN_DRAFTS") == "1" and
                self.owner.identity[0] == edge_guard.origin())
        if self.claim.exists():
            return dict(state="uncertain", pp="", message="此申请已发起，请回查原单。")
        try:
            erp = _engine()
        except Exception:
            return dict(state="rejected", pp="", message="内网开票组件未就绪，请联系管理员。")
        self.transfer = transfer
        # This dedicated, single-threaded process never uses the assistant's
        # original HTTP implementation, including on initialization failure.
        erp.ORIGIN = edge_guard.origin()
        erp._exchange = self.exchange
        try:
            result = process_plan_draft({"token": self.session.jwt_token}, self.plan, self.request_id)
            initial = "save" if self.existing else "generate"
            if self.existing:
                require(result["pp"] in ("", self.existing["pp"]))
            require((result["state"] != "draft" or self.stage == "done" or
                     (self.existing and self.stage == "save" and self.form)) and
                    (result["state"] != "rejected" or self.stage == initial))
            return result
        finally:
            erp._exchange = _deny
