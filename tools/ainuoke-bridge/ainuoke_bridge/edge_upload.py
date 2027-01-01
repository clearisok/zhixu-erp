"""One approved, non-replace document. The intranet rebuilds every ERP request."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import threading
import time
from uuid import UUID, uuid4

from . import edge_guard, removed_contract
from .tool_grants import permitted
from .edge_plan import _claim, _deny, _engine
from .edge_reads import build, describe, require
from .plan_draft import valid_id, valid_request_id

CLAIMS = Path("/edge-state/uploads")
LIMIT = 16 * 1024 * 1024


def _hash(records):
    return hashlib.sha256(json.dumps(records, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def _digest(text):
    return type(text) is str and re.fullmatch("[0-9a-f]{64}", text)


def _validate(doc):
    keys = {"kind", "number", "pdf", "sha", "recordsHash"}
    require(type(doc) is dict and _digest(doc["sha"]) and _digest(doc["recordsHash"])
            and type(doc["number"]) is str and type(doc["pdf"]) is str
            and 0 < len(doc["pdf"]) < LIMIT)
    if doc["kind"] == "contract":
        require(re.fullmatch("[MF][0-9]{7,8}", doc["number"]) and (
            set(doc) == keys or (set(doc) == keys | {"removedReview"}
                                 and doc["number"].startswith("M") and _digest(doc["removedReview"]))))
        return
    require(doc["kind"] == "invoice" and set(doc) == keys | {
        "ids", "supplier", "buyer", "items", "total", "choices", "group", "singleReview"
    } and re.fullmatch("(?:[0-9]{8}|[0-9]{20})", doc["number"]))
    ids = doc["ids"]
    require(type(ids) is list and 1 <= len(ids) <= 60 and all(map(valid_id, ids))
            and len(set(ids)) == len(ids) and type(doc["items"]) is list
            and len(ids) == len(doc["items"]) and type(doc["buyer"]) is str
            and type(doc["group"]) is bool and type(doc["singleReview"]) is bool
            and not (doc["group"] and doc["singleReview"]) and len(doc["buyer"]) <= 256
            and (doc["buyer"].strip() or (doc["singleReview"] and doc["buyer"] == ""))
            and type(doc["choices"]) is list and (doc["choices"] or not doc["group"]))
    for row in doc["items"]:
        require(type(row) is dict and set(row) == {"name", "unit", "qty", "total"})
    if doc["choices"]:
        for key, choice in zip(ids, doc["choices"], strict=True):
            require(type(choice) is dict and set(choice) == {"id", "fields"} and choice["id"] == key
                    and type(choice["fields"]) is list and 2 <= len(choice["fields"]) <= 4
                    and set(choice["fields"]) <= {"name", "unit", "qty", "total"}
                    and len(set(choice["fields"])) == len(choice["fields"]))


def _permitted_mode(mode):
    return mode in ("review", "batch", "group") or (
        mode == "auto" and os.getenv("TOOL_EDGE_AUTO_UPLOADS") == "1"
    )


def _reserve(task, epoch, doc):
    import batch
    import erp
    import queue_db as q
    job, number, sha = task["id"], task["number"], doc["sha"]
    with q.db(True) as c:
        permit = batch.assert_scope(c, task, epoch)
        require(_permitted_mode(permit["mode"]))
        if "removedReview" in doc:
            require(permit["mode"] == "review")
        rows = json.loads(permit["record"])
        require(_hash(rows) == doc["recordsHash"] and permit["file_sha"] is None)
        started = q.now()
        try:
            if task["kind"] == "contract":
                c.execute("INSERT INTO fabric_attempts(number,job,main_id,sha,started) VALUES(?,?,?,?,?)",
                          (number, job, batch.contract_key(number, rows[0]["主单 ID"]), sha, started))
            else:
                require(doc["singleReview"] == (permit["mode"] == "review"))
                c.executemany("INSERT INTO invoice_attempts(job,number,business_id,sha,started) VALUES(?,?,?,?,?)",
                              [(job, number, rid, sha, started) for rid in doc["ids"]])
        except sqlite3.IntegrityError:
            raise erp.Stop("单据已有提交记录，禁止重传") from None
        c.execute("UPDATE delivery SET file_sha=? WHERE job=?", (sha, job))
        q.change(c, job, "writing", "已核实授权，正在内网复查并上传")
        return started


def _not_dispatched(task, epoch, doc, started):
    """Only release this call's untouched reservation. A mismatch rolls back all rows."""
    import batch
    import queue_db as q
    job, number, sha = task["id"], task["number"], doc["sha"]
    with q.db(True) as c:
        permit = batch.assert_scope(c, task, epoch, writing=True)
        q.get(c, job, task["revision"] + 1)
        records = json.loads(permit["record"])
        require(permit["file_sha"] == sha and _hash(records) == doc["recordsHash"]
                and 0 <= q.now() - started < 180_000)
        if task["kind"] == "contract":
            main = batch.contract_key(number, records[0]["主单 ID"])
            affected = c.execute(
                """DELETE FROM fabric_attempts WHERE job=? AND number=? AND sha=? AND started=?
                   AND main_id=? AND verified IS NULL
                   AND NOT EXISTS (SELECT 1 FROM contract_receipts WHERE job=?)
                   AND NOT EXISTS (SELECT 1 FROM fabric_confirmations WHERE job=?)
                   AND NOT EXISTS (SELECT 1 FROM contract_repairs WHERE job=?)""",
                (job, number, sha, started, main, job, job, job))
            require(affected.rowcount == 1)
        else:
            for rid in doc["ids"]:
                affected = c.execute(
                    """DELETE FROM invoice_attempts WHERE job=? AND number=? AND sha=? AND started=?
                       AND business_id=? AND stage='reserved' AND file_received IS NULL AND saved IS NULL
                       AND proof IS NULL AND acknowledged IS NULL AND verified IS NULL""",
                    (job, number, sha, started, rid))
                require(affected.rowcount == 1)
        c.execute("UPDATE delivery SET file_sha=NULL WHERE job=?", (job,))
        q.change(c, job, "failed", "内网未受理，未上传。请重新核对后再确认。", action="")


def _receipt(session, task, epoch, doc, result):
    import batch
    import erp
    import queue_db as q
    job = task["id"]
    size = len(doc.get("ids", [None]))
    require(set(result) == {"state", "proofs", "attachment", "confirmed"}
            and result["state"] == "verified" and type(result["confirmed"]) is bool
            and type(result["proofs"]) is list and len(result["proofs"]) == size
            and all(map(_digest, result["proofs"])) and len(set(result["proofs"])) == size)
    now = q.now()
    with q.db(True) as c:
        batch.assert_scope(c, task, epoch, writing=True)
        if doc["kind"] == "contract":
            require(re.fullmatch("[1-9][0-9]{0,19}", result["attachment"]))
            c.execute("INSERT INTO contract_receipts(job,received,proof,attachment) VALUES(?,?,?,?)",
                      (job, now, result["proofs"][0], result["attachment"]))
            if result["confirmed"]:
                c.execute("INSERT INTO fabric_confirmations(job,started,acknowledged) VALUES(?,?,1)", (job, now))
        else:
            require(result["attachment"] == "" and not result["confirmed"])
            for rid, proof in zip(doc["ids"], result["proofs"], strict=True):
                updated = c.execute(
                    """UPDATE invoice_attempts SET proof=?,stage='readback',file_received=?,saved=?,acknowledged=1
                    WHERE job=? AND business_id=? AND sha=? AND stage='reserved'""",
                    (proof, now, now, job, rid, doc["sha"]))
                require(updated.rowcount == 1)
    # Reuse the pinned recovery checks. A receipt alone cannot make a document done.
    erp.execute(session, dict(task, action="verify"), epoch=epoch)


def install(desk, connection):
    """Install only in the per-employee interpreter with the locked engine."""
    import batch
    import confirmation
    import delivery
    import erp
    import invoice
    import queue_db as q

    from app import app
    from flask import request
    # The queue has one writer. Stop/pause must also revoke its distributed
    # permit without revoking this employee's session or anyone else's job.
    guard = threading.Lock()
    flight = None
    original_stop = app.view_functions["stop_batch"]
    original_pause = app.view_functions["pause"]

    def cancel(bid=None):
        with guard:
            current = flight
        if current and (bid is None or bid == current[0]):
            # No DB, worker or login lock is held across a socket request.
            desk.sessions.cancel_upload(desk.actor, current[1], current[2])

    def stop_batch(bid):
        result = original_stop(bid)
        cancel(bid)
        return result

    def pause():
        result = original_pause()
        if request.get_json().get("paused") is True:
            cancel()
        return result

    def deliver(session, task, epoch):
        nonlocal flight
        active, generation = connection.get()

        def current():
            with desk.lock:
                if (not generation or generation != desk.generation or active != session
                        or desk.session() != active):
                    raise erp.Expired("本人连接已变更，请核对原单。")

        require(desk.remote and os.environ.get("TOOL_EDGE_UPLOADS") == "1"
                and os.environ.get("WEAVEOPS_EDGE_ONLY") == "1" and task["action"] == "deliver")
        current()
        with q.db() as c:
            grant = batch.assert_scope(c, task, epoch)
            if not _permitted_mode(grant["mode"]):
                raise erp.Stop("当前只允许手动上传。请重新核对后再确认。")
        managed = "TOOL_GRANT_SOCKET" in os.environ
        identity, revision = desk.upload_grants.pop(task["id"], (None, None)) if managed else (None, None)
        if managed and (grant["mode"] == "auto" or identity != (
                grant["epoch"], grant["revision"], grant["granted"])):
            raise erp.Stop("本次上传授权已过期，请重新核对并确认。")
        if not permitted(desk.actor, "upload", revision):
            raise erp.Stop("上传权限已变化或暂不可用，未上传。")
        info = json.loads(task["info"])
        number, records = task["number"], info["api"]["records"]
        content, sha = delivery.artifact(task)
        doc = dict(kind=task["kind"], number=number, recordsHash=_hash(records), sha=sha,
                   pdf=base64.b64encode(content).decode("ascii"))
        if task["kind"] == "invoice":
            selection = info["api"].get("selection", {})
            doc.update(supplier=info["supplier"], buyer=info.get("buyer", ""), total=info["total"],
                       singleReview=grant["mode"] == "review",
                       items=[{k: row[k] for k in ("name", "qty", "unit", "total")} for row in info["items"]],
                       ids=[r["业务行 ID"] for r in records], choices=selection.get("choices", []),
                       group=bool(selection.get("group")))
        special = (task["kind"] == "contract" and info["api"].get("attachment_status") == "conflict"
                   and managed and grant["mode"] == "review")
        if special:
            permit = removed_contract.approval(desk.actor, number, info["api"])
            if not permit:
                raise erp.Stop("单份授权已失效，未上传。")
            doc["removedReview"] = _hash(permit)
        if len(json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode()) + 256 > LIMIT:
            raise erp.Stop("本份 PDF 超出内网单次传输上限，未上传。请分开办理。")
        _validate(doc)
        actor = confirmation.operator(session)
        fresh = (erp.contract_lookup(session, number, operator=actor) if task["kind"] == "contract"
                 else invoice.report(session, task, info, actor))
        if special:
            if not removed_contract.authorize(desk.actor, actor, doc, fresh, doc["removedReview"]):
                raise erp.Stop("单份授权、盖章件或附件清单已变化，未上传。")
        elif not fresh["matched"] or fresh["records"] != records:
            raise erp.Stop("原单或附件已变更，未上传，请重新核对。")
        current()
        request_id = str(uuid4())
        with guard:
            require(flight is None)
            flight = grant["batch"], generation, request_id
        try:
            if not permitted(desk.actor, "upload", revision):
                raise erp.Stop("上传权限已变化或暂不可用，未上传。")
            started = _reserve(task, epoch, doc)
            try:
                current()
                if not permitted(desk.actor, "upload", revision):
                    return _not_dispatched(task, epoch, doc, started)
                result = desk.sessions.tool_write(desk.actor, generation, "upload", doc, request_id=request_id)
                current()
                if (type(result) is dict and result.get("confirmed") is False and
                        result == dict(state="rejected", proofs=[], attachment="", confirmed=False)):
                    return _not_dispatched(task, epoch, doc, started)
                _receipt(session, task, epoch, doc, result)
            except Exception:
                # After handoff, retain the original claim even on a lost reply.
                q.interrupt(task["id"], "未能核实内网上传结果，请先只读回查，禁止重传。")
        finally:
            with guard:
                flight = None

    app.view_functions.update(stop_batch=stop_batch, pause=pause)
    delivery.deliver = deliver


class Upload:
    def __init__(self, owner, msg, seconds, authorize):
        require(set(msg) == {"actor", "generation", "action", "requestId", "payload"}
                and msg["action"] == "upload" and str(UUID(msg["actor"])) == msg["actor"]
                and valid_request_id(msg["generation"]) and valid_request_id(msg["requestId"])
                and owner.valid() and seconds > 0
                and len(json.dumps(msg, ensure_ascii=False, separators=(",", ":")).encode()) <= LIMIT)
        doc = self.doc = msg["payload"]
        _validate(doc)
        self.employee = msg["actor"]
        self.number = doc["number"]
        self.contract = doc["kind"] == "contract"
        self.claim = CLAIMS / _hash(msg["requestId"])
        self.document = CLAIMS / _hash([doc["kind"], self.number])
        self.owner = owner
        self.session = owner.session
        self.deadline = time.monotonic() + min(seconds, 180)
        self.authorize = authorize
        self.pending = self.intent = None
        self.started = self.file_requested = False

    def consume(self, method, path, body, lease):
        require(self.pending is not None)
        step, verb, target, packet = self.pending
        self.pending = None
        require(method == verb and path == target and body is packet and self.owner.valid()
                and lease["role"] == "personal" and self.owner.session is self.session
                and self.owner.identity[0] == edge_guard.origin() and time.monotonic() < self.deadline)
        if step == "file" and not self.started:
            if "removedReview" in self.doc:
                require(removed_contract.authorize(self.employee, self.operator, self.doc,
                                                   self.before, self.doc["removedReview"]))
            self.started = True
            _claim(self.claim)
            _claim(self.document)
        return step

    def _write(self, step, path, fn, *args):
        # Each reviewed engine function may send exactly its own single POST.
        require(self.intent is None)
        self.intent = step, path
        try:
            result = fn(*args)
            require(self.intent is None)
            return result
        finally:
            self.intent = None

    def exchange(self, method, path, headers, *, decode=None, **kwargs):
        import erp
        token, mime = self.session.jwt_token, None
        if self.intent:
            step, target = self.intent
            self.intent = None
            require(method == "POST" and path == target and (step == "file" or self.started))
        else:
            step = "read"
        if step == "file":
            require(set(kwargs) == {"params", "data"} and kwargs["params"] == {"token": token}
                    and type(kwargs["data"]) is bytes)
            body, mime = kwargs["data"], headers["Content-Type"]
            require(re.fullmatch("multipart/form-data; boundary=[0-9a-f]{32}", mime))
        else:
            require(headers["Token"] == headers["Authorization"] == token
                    and set(kwargs) == ({"params"} if method == "GET" else {"data"}))
            body = kwargs["params"] if method == "GET" else json.loads(kwargs["data"])
            if step == "read":
                op, args = describe(method, path, body)
                if op == "report":
                    rid = erp.CONTRACT[self.number[0]] if self.contract else erp.INVOICE
                    require(args["report"] == rid
                            and args["terms"] == [self.number if self.contract else self.doc["supplier"]])
                elif op == "form":
                    require(not self.contract and args["form"] == "6087824" and str(args["id"]) in self.doc["ids"])
                elif op == "attachments":
                    require(self.contract and args["form"] == erp.CONTRACT_FORMS[self.number[0]])
                else:
                    require(op in ("department", "profile"))
                body = build(op, args)[2]
        if step == "file":
            # Even a missing permit response must not appear as a safe rejection.
            self.file_requested = True
        self.authorize(step)
        remaining = self.deadline - time.monotonic()
        require(remaining > 1)
        self.pending = (step, method, path, body)
        try:
            extra = {"mime": mime} if mime else {}
            raw = self.transfer(self.owner, method, path, body, remaining, draft=self, **extra)
            require(self.pending is None)
        finally:
            self.pending = None
        return (decode or erp.loads)(raw)

    def _contract(self, session, actor, pdf):
        import batch
        import confirmation
        import erp
        import fabric
        files = [] if "removedReview" in self.doc else None
        before = erp.contract_lookup(session, self.number, operator=actor, evidence=files)
        require(_hash(before["records"]) == self.doc["recordsHash"])
        row, = before["records"]
        require(row["业务状态"] == "生效" and row["供应商"] and row["币种"]
                and batch.amount_equal(row["合同总额"], row["合同总额"]))
        view = before
        if "removedReview" in self.doc:
            require(not files and removed_contract.authorize(
                self.employee, actor, self.doc, before, self.doc["removedReview"]))
            self.before, self.operator = before, actor
            view = removed_contract.validation_copy(before)
        mime, body = fabric.specimen(self.number, view, pdf)
        receipt = self._write("file", fabric.UPLOAD_PATH, fabric._send_once, session, mime, body)

        def verify():
            files = []
            result = erp.contract_lookup(session, self.number, evidence=files, operator=actor)
            require(fabric._receipt_matches(receipt, row, result, files))
            return result["records"][0]["报表附件标记"], files[0]

        mark, file = verify()
        confirmed = mark == "未返回明确状态"
        if confirmed:
            require(self._write("confirm", confirmation.PATH, confirmation.submit,
                                session, row["主单 ID"], actor, self.number[0]) is True)
            mark, file = verify()
        require(mark == "已上传")
        return dict(state="verified", proofs=[fabric.file_proof(row, file)],
                    attachment=erp.value(file, "id"), confirmed=confirmed)

    def _invoice(self, session, actor, pdf):
        import batch
        import confirmation
        import erp
        import invoice
        import invoice_review
        import validation
        doc = self.doc
        ids, items = doc["ids"], doc["items"]
        validation.reviewed({"kind": "invoice", "info": "{}"}, doc)
        selection = None
        if doc["choices"]:
            options = erp.invoice_lookup(session, doc["supplier"], items, self.number,
                                         operator=actor, form_context=True, review_buyer=doc["buyer"])
            selection = invoice_review.prepare({"api": options, "items": items}, doc["choices"])
            if doc["group"]:
                selection["group"] = True

        def report(bound=None):
            report = erp.invoice_lookup(session, doc["supplier"], items, self.number, operator=actor,
                                        form_context=True, bound_ids=bound, selection=selection)
            records = report["records"]
            require(report["matched"] and [r["业务行 ID"] for r in records] == ids
                    and not batch.buyer_conflict(doc["buyer"], records))
            return records

        rows = report()
        require(_hash(rows) == doc["recordsHash"])
        work = []
        for line, row in zip(items, rows, strict=True):
            require((doc["singleReview"] or row.get("购方"))
                    and row["附件状态"] == "未上传" and not row.get("增值税发票号")
                    and (selection or not invoice_review.difference(line, row)))
            form = invoice.read_form(session, row, actor)
            path = invoice.storage(self.number)
            work.append((form, path, invoice.build(form, row, self.number, path)))
        require(len({path for _, path, _ in work}) == len(ids))

        def check_rows(done):
            current = report(ids)
            require(current[done:] == rows[done:])
            for before, rec in zip(rows[:done], current[:done], strict=True):
                require(rec["附件状态"] == "已上传" and rec["增值税发票号"] == self.number
                        and all(rec.get(k) == before.get(k) for k in invoice.KEYS))

        for i, (form, path, payload) in enumerate(work):
            if i:
                check_rows(i)
            rid = invoice.identifier(rows[i])
            self._write("file", invoice.UPLOAD, invoice.upload_file, session,
                        form["control"], self.number, pdf, path)
            require(invoice.read_form(session, rows[i], actor) == form)
            self._write("save", invoice.SAVE, invoice.save_form, session, payload, rid)
            self._write("finish", confirmation.PATH, invoice.after_save, session, rid, actor)
            restored = invoice.read_form(session, rows[i], actor)["row"]
            require(erp.value(restored, "fpNo") == self.number and erp.value(restored, "Attachment") == path)
        check_rows(len(work))
        return dict(state="verified", attachment="", confirmed=False,
                    proofs=[invoice.proof(path) for _, path, _ in work])

    def run(self, transfer):
        require(os.environ.get(edge_guard.ROLE) == "personal"
                and os.environ.get("WEAVEOPS_EDGE_UPLOADS") == "1"
                and self.owner.identity[0] == edge_guard.origin())
        refused = dict(state="uncertain", proofs=[], attachment="", confirmed=False)
        if self.claim.exists() or self.document.exists():
            return refused
        try:
            pdf = base64.b64decode(self.doc["pdf"], validate=True)
            require(pdf.startswith(b"%PDF-") and hashlib.sha256(pdf).hexdigest() == self.doc["sha"])
            erp = _engine()
            import fabric
            import invoice_review
            import validation
            root = Path(os.environ["TOOL_SOURCE"])
            require(all(Path(module.__file__).resolve().parent == root
                        for module in (fabric, invoice_review, validation)))
            self.transfer = transfer
            erp.ORIGIN = edge_guard.origin()
            erp._exchange = self.exchange
            try:
                import confirmation
                session = {"token": self.session.jwt_token}
                actor = confirmation.operator(session)
                return (self._contract if self.contract else self._invoice)(session, actor, pdf)
            finally:
                erp._exchange = _deny
        except Exception:
            if not self.file_requested:
                refused["state"] = "rejected"
            return refused
