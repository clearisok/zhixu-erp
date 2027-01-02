"""Opt-in private tool host. One account owner, one interpreter and one data root.

Only the account daemon can reach this Unix socket. The existing standalone
assistant and its credential store, network server and shared queue never run
here. Only import the reviewed, read-only installation of the document engine.
"""
from contextlib import contextmanager, nullcontext
from contextvars import ContextVar
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys
import threading

from .personal_session import PersonalSessions, local_sessions
from .edge_sessions import RemoteSessions
from .tool_grants import permitted
from .contract_queue import AMOUNT_PROBLEM, ContractQueue, amount_note, compare_amounts
from .plan_limits import mount_plan, parse_rule
from .plan_draft import check_plan, process_plan_draft, rejected, valid_request_id, validate_plan
from .plan_readback import readback
from .server_source import APPROVED_HTTP_ORIGIN


ENGINE_VERSION = "45c7a056d45c22dce458314df6d4d7daf428a209b8c8c523c4849913c16cbd12"


def supplier_gap(info, reason):
    """Explain one unambiguous omitted Han character, never supply OCR evidence."""
    if reason != "供方文字与主单有差异，请核对":
        return None
    names = info.get("scan", {}).get("suppliers")
    api = info.get("api", {})
    rows = api.get("records")
    if not (api.get("matched") is True and isinstance(rows, list) and len(rows) == 1
            and isinstance(rows[0], dict) and isinstance(names, list)
            and len(names) == 1 and isinstance(names[0], str)):
        return None
    master, scan = rows[0].get("供应商"), names[0]
    if not isinstance(master, str) or not 4 <= len(scan) < 96 or len(master) != len(scan) + 1:
        return None
    index = next((i for i, char in enumerate(scan) if char != master[i]), len(scan))
    char = master[index]
    if (not re.fullmatch(r"[\u3400-\u9fff]", char)
            or master[index+1:] != scan[index:] or (index and master[index-1] == char)):
        return None
    return {"index": index, "note": f"供方疑似漏识别「{char}」（主单第 {index + 1} 字），请核对原件"}


def check_engine(root):
    digest = hashlib.sha256()
    for path in sorted(root.glob("*.py")):
        if path.is_symlink() or not path.is_file():
            raise ValueError("invalid_module")
        data = path.read_bytes()
        digest.update(f"{path.name}\0{len(data)}\0".encode())
        digest.update(data)
    if digest.hexdigest() != ENGINE_VERSION:
        raise ValueError("incompatible_tool_engine")


def private_root(directory):
    attrs = directory.lstat()
    if not stat.S_ISDIR(attrs.st_mode) or attrs.st_uid != os.getuid() or attrs.st_mode & 0o077:
        raise ValueError("unsafe_private_directory")


class PersonalDesk:
    def __init__(self, actor, sessions):
        self.actor = actor
        self.sessions = sessions
        self.generation = None
        self.service = None
        self.server = None
        self.remote = isinstance(sessions, RemoteSessions)
        self.read_only = self.remote or os.environ["TOOL_READ_ONLY"] != "0"
        self.lock = threading.RLock()
        self.upload_grants = {}  # only live, manually confirmed jobs in this employee's session
        self.checked = {}  # local job -> (connection generation, checked revision)
        self.contracts = ContractQueue()

    def invalidate(self):
        self.generation = None
        self.checked.clear()
        self.upload_grants.clear()
        self.contracts.pending.clear()
        if self.service:
            with self.service.lock:
                self.service.disconnect()
            import review
            with review._lock:
                review._snapshots.clear()
        self.sessions.drop(self.actor)

    def session(self):
        # Only the in-process, fixed business operations use this value. No
        # tokens in the protocol with the website or the OCR subprocesses.
        import erp
        if self.remote:
            if self.generation and self.sessions.active.get(self.actor) == self.generation:
                return {"token": self.generation}
            raise erp.Expired("本人连接已失效，请重新连接。")
        bound = self.sessions.owners.get(self.actor)
        if not bound or not bound.valid():
            raise erp.Expired("本人连接已失效，请检查系统设置中的艾诺科账号。")
        return {"token": bound.session.jwt_token}

    def expire_if_current(self, session, generation):
        with self.lock:
            if self.remote:
                if self.generation == session["token"] == generation:
                    self.invalidate()
                return
            owner = self.sessions.owners.get(self.actor)
            if (self.generation == generation and owner and owner.session and
                    owner.session.jwt_token == session["token"]):
                self.invalidate()

    def command(self, msg):
        if msg["actor"] != self.actor:
            raise ValueError("wrong_actor")
        if msg["action"] == "prepare":
            if not self.server:
                self.prepare()
            return "ready"
        with self.lock:
            if msg["action"] in ("login", "drop"):
                self.invalidate()
            result = self.sessions.dispatch(msg)
            if msg["action"] == "login" and result == "connected":
                self.generation = msg["generation"]
            if result == "idle" and self.service and self.service.session:
                self.invalidate()
            return result

    def prepare(self, *, exchange=None):
        from flask import Flask, g, request
        from werkzeug.exceptions import HTTPException
        from waitress import create_server
        root, directory = Path(os.environ["TOOL_SOURCE"]), Path(os.environ["DATA_DIR"])
        socket = Path(os.environ["TOOL_SOCKET"])
        private_root(directory)
        private_root(socket.parent)
        if directory.name != self.actor or directory.parent != socket.parent or root == directory:
            raise ValueError("invalid_binding")
        self.file_lock = (directory / "service.lock").open("a")
        fcntl.flock(self.file_lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        check_engine(root)
        # The original reader renders thumbnails and split PDFs with python -c.
        # Such children do not inherit sys.path. Give this private process's
        # children only the verified engine path, never the working directory.
        if not root.is_absolute() or os.pathsep in str(root):
            raise ValueError("invalid_engine_path")
        os.environ.update(PYTHONPATH=str(root), PYTHONSAFEPATH="1", PYTHONDONTWRITEBYTECODE="1")
        sys.path.insert(0, str(root))
        # The engine has a standalone mode and a hosted relay mode. Import
        # local handlers only. Never start its listener or load its accounts.
        import app as source
        import erp
        import queue_db as queue
        import worker
        import review
        import review_remote
        import invoice_plan
        import draft_service
        import billing_remote
        import draft_remote
        import batch
        import contract_repair

        if (source.hosted or source.owner or source.service.account or
                erp.ORIGIN != APPROVED_HTTP_ORIGIN or queue.ROOT != directory.resolve()):
            raise ValueError("invalid_tool_environment")
        queue.init()
        service = self.service = source.service
        source.owner = self.actor
        original_run = worker.run
        original_scope = source.scope
        original_snapshot = review._snapshot
        original_grant = batch.grant
        original_repair = contract_repair.authorize
        original_exchange = exchange or erp._exchange
        connection = ContextVar("personal_operation")

        @contextmanager
        def connected(active, generation):
            mark = connection.set((active, generation))
            try:
                with erp.task_connection():
                    yield
            finally:
                connection.reset(mark)

        def guarded_exchange(*args, **kwargs):
            # Recheck at each upstream boundary, including after a slow preflight
            # and between an upload and a save. Never adopt a replacement login.
            active, generation = connection.get()
            with self.lock:
                if not generation or generation != self.generation or self.session() != active:
                    raise erp.Expired("本人连接已变化，操作已停止，请核对结果。")
            if self.remote:
                return self.sessions.exchange(self.actor, generation, *args, **kwargs)
            return original_exchange(*args, **kwargs)

        @contextmanager
        def write_slot(*, wait=True):
            # Serialize final checks and mutations without sharing any records.
            # Uploads already have a queue. Interactive drafts must never wait
            # behind that queue and start after the user has left the preview.
            with (directory.parent / "writing.lock").open("a") as stream:
                try:
                    fcntl.flock(stream, fcntl.LOCK_EX | (0 if wait else fcntl.LOCK_NB))
                except BlockingIOError:
                    if wait:
                        raise
                    yield False
                    return
                yield True

        def can_write():
            return not self.read_only and request.headers.get("X-Tool-Writes") == "1"

        restricted = (self.remote and os.getenv("WEAVEOPS_EDGE_ONLY") == "1"
                      and os.getenv("TOOL_READ_ONLY") == "1")
        uploads = restricted and os.getenv("TOOL_EDGE_UPLOADS") == "1"
        managed = "TOOL_GRANT_SOCKET" in os.environ
        auto_uploads = uploads and not managed and os.getenv("TOOL_EDGE_AUTO_UPLOADS") == "1"
        reviews = restricted and os.getenv("TOOL_EDGE_REVIEW_DRAFTS") == "1"

        def edge_authorized():
            # No generic override. Capabilities are issued by both services and
            # scoped to the exact request. Queue grants retain their own epoch.
            if request.method != "POST" or any(key in request.headers for key in (
                    "X-Tool-Writes", "X-Plan-Drafts", "X-Plan-Check", "X-Plan-Readback", "X-Plan-Existing")):
                return False
            upload = request.headers.get("X-Tool-Upload") == "1"
            review_cap = request.headers.get("X-Tool-Review") == "1"
            if upload == review_cap or not permitted(
                    self.actor, "upload" if upload else "review", request.headers.get("X-Tool-Grant")):
                return False
            if review_cap:
                return reviews and request.path == "/api/review/draft"
            if not uploads:
                return False
            if request.path == "/api/batches":
                return auto_uploads and request.get_json().get("mode") == "auto"
            return bool(re.fullmatch(r"/api/batches/[0-9a-f]{32}/(?:contract-review|(?:invoice-review/)?submit)", request.path))

        def check_login():
            if not self.generation or request.headers.get("X-Tool-Generation") != self.generation:
                raise queue.Problem("本人连接已改变，请重新核对。", 409)

        def scope():
            # The original route already holds service.lock here. The generation
            # may have changed between Flask before_request and this transaction.
            check_login()
            if (service.session or {}).get("generation") != self.generation:
                raise queue.Problem("本人连接已变化，请重新核对。", 409)
            return original_scope()

        def snapshot(key, value=None):
            # A result finishing after a settings change must not repopulate the
            # next account's preview cache.
            with self.lock:
                check_login()
                return original_snapshot(key, value)

        def current_check(job):
            return bool(self.generation) and self.checked.get(job["id"]) == (self.generation, job["revision"])

        def require_check(job):
            check_login()
            if not (can_write() or edge_authorized()):
                raise queue.Problem("上传权限已变化，请刷新后核实。", 403)
            if not current_check(job):
                raise queue.Problem("本次未上传。核对结果已过期，请点「重新核对本批」后再确认。", 409)

        def grant(c, b, job, info, epoch, mode):
            if mode == "auto" and self.remote and not auto_uploads:
                # A batch created under an older grant can finish checking,
                # but must never schedule an upload on the new connection.
                return
            if mode != "auto":
                require_check(job)
                if uploads and job["kind"] == "contract":
                    mode = self.contracts.submission_mode(
                        job, b["id"], self.generation, request.headers.get("X-Tool-Grant"),
                        mode, getattr(g, "batch_choices", {}))
            result = original_grant(c, b, job, info, epoch, mode)
            if managed and mode != "auto":
                row = c.execute("SELECT epoch, revision, granted FROM delivery WHERE job=?", (job["id"],)).fetchone()
                self.upload_grants[job["id"]] = (tuple(row), request.headers.get("X-Tool-Grant"))
            return result

        def repair(c, job, data, epoch):
            require_check(job)
            return original_repair(c, job, data, epoch)

        def run_task(message, timeout):
            if message["op"] in ("intake", "read", "compare_contracts"):
                if "session" in message:
                    raise ValueError("invalid_child")
                return original_run(message, timeout)
            if message["op"] not in ("lookup", "erp"):
                raise ValueError("unsupported_tool_operation")
            task = message.get("task")
            action = task["action"] if task else None
            writing = action in ("deliver", "repair")
            if task and not (action in ("check", "verify", "batch_check") or
                             (uploads and action == "deliver") or
                             (not self.read_only and (writing or action == "inspect_replacement"))):
                queue.interrupt(task["id"], "当前环境未开放该操作")
                return {"error": "当前环境未开放该操作"}
            with self.lock:
                if message["op"] == "lookup":
                    check_login()
                if message.get("session") is not service.session or not service.session:
                    raise ValueError("stale_tool_operation")
                generation = self.generation
                try:
                    active = self.session()
                except erp.Expired:
                    self.invalidate()
                    raise
            # Never hold the login pipe during a potentially slow ERP query.
            # A late response cannot invalidate the next user's connection.
            with write_slot() if writing else nullcontext(), connected(active, generation):
                result = worker._child({**message, "session": active})
            if result.get("expired"):
                self.expire_if_current(active, generation)
            elif task and not writing and not result.get("error") and (uploads or not self.read_only):
                with queue.db() as c:
                    current = queue.get(c, task["id"])
                with self.lock:
                    if self.generation == generation and current["state"] in ("checked", "uncertain"):
                        self.contracts.pending.pop(task["id"], None)
                        self.checked[task["id"]] = (generation, current["revision"])
            return result

        def review_query(query):
            with self.lock:
                check_login()
                active = self.session()
                generation = self.generation
            with connected(active, generation):
                try:
                    result = review_remote.collect_review(active, query)
                    with self.lock:
                        check_login()
                        if self.session() != active:
                            raise queue.Problem("本人连接已改变，请重新核对。", 409)
                    return result
                except erp.Expired:
                    self.expire_if_current(active, generation)
                    raise queue.Problem("本人连接已失效，请重新核对。", 409) from None
                except (erp.Stop, billing_remote.Issue):
                    raise queue.Problem("未能完成个人对账查询，请核对单据和权限。", 422) from None

        def bound_session():
            with self.lock:
                try:
                    check_login()
                    return self.session(), self.generation
                except (queue.Problem, erp.Expired):
                    raise ValueError("本人连接已变化，未生成草稿。请重新对账。") from None

        class PersonalSource:
            def ensure_session(inner, _progress):
                bound_session()

        def save_draft(plan, progress):
            if not (can_write() or edge_authorized()):
                raise ValueError("未开放写入")
            with write_slot(wait=False) as acquired:
                # Only preflight rejections can release the engine's claim.
                # After dispatch, keep the original unknown-result safeguards.
                if not acquired:
                    return {"state": "blocked", "message": "有单据正在提交，未生成草稿。请稍后重新对账。"}
                try:
                    active, generation = bound_session()
                except ValueError as exc:
                    return {"state": "blocked", "message": str(exc)}
                if self.remote:
                    from .edge_review import submit
                    return submit(self, generation, plan, progress)
                with connected(active, generation):
                    return draft_remote.process_payment_draft(active, plan, progress)

        # Adapt only the installed library's transport hooks in this private
        # interpreter. Keep its receipt, duplicate and confirmation logic.
        erp._exchange = guarded_exchange
        if uploads:
            from .edge_upload import install
            install(self, connection)
        source.scope = scope
        batch.grant = grant
        contract_repair.authorize = repair
        review._snapshot = snapshot
        worker.run = run_task
        review.fetch = review_query
        draft_service.ApiSource = PersonalSource
        draft_service.draft_query = save_draft
        billing_remote.saved_session = self.session
        api = Flask("personal_documents", static_folder=None)
        from .payment_task import mount as mount_payment
        mount_payment(api, self, directory, bound_session)
        api.json.ensure_ascii = False
        api.config.update(MAX_CONTENT_LENGTH=queue.MAX_FILE + 512*1024, MAX_FORM_PARTS=6)
        for rule in source.app.url_map.iter_rules():
            if (rule.rule in ("/api/lookup", "/api/pause") or
                    rule.rule.startswith(("/api/batches", "/api/jobs"))):
                api.url_map.add(rule.empty())
                api.view_functions[rule.endpoint] = source.app.view_functions[rule.endpoint]
        if uploads:
            # Use the existing reviewed/ready controls. A saved report isn't
            # evidence of an online check in the current employee session.
            # Project this only for live views, never rewrite history or exports.
            from flask import has_request_context
            import reports
            original_row = reports.row

            def stale_contract(job):
                return job["kind"] == "contract" and not current_check(job)

            def live_row(c, job, detail=False):
                row = original_row(c, job, detail)
                if not (has_request_context() and request.endpoint == "batch_detail" and row["kind"] == "contract"):
                    return row
                info = json.loads(job["info"])
                if (row["state"] == "ready" or row["can_review"]) and stale_contract(row):
                    info.pop("api", None)
                    row.update(state="review", status="待复核", can_review=False,
                               note="核对已过期，请复核本份或点「重新核对本批」。")
                row["amounts"] = compare_amounts(info)
                if row["can_review"]:
                    gap = supplier_gap(info, row["note"])
                    if gap:
                        row["note"] = gap["note"]
                    elif row["note"] == AMOUNT_PROBLEM:
                        row["note"] = amount_note(row["amounts"])
                    decision = self.contracts.current(job, self.generation)
                    if decision:
                        row.update(state="ready", status="待上传", can_review=False,
                                   note="已人工复核，等待统一确认")
                return row

            def live_item(job):
                data = source.item(job)
                if data["batch_review"] and stale_contract(data):
                    # A previous "no attachments" snapshot must not look like a
                    # live green light. Only change this response, not the job.
                    data["info"].pop("api", None)
                    data.update(state="review", batch_review=False, batch_ready=False,
                                can_upload=False, with_confirmation=False, single_trial=False,
                                note="核对已过期，请点「加入核对队列」，核对完成后再确认上传。")
                elif data["kind"] == "contract" and data["batch_review"] and not data["batch_ready"]:
                    gap = supplier_gap(data["info"], data["batch_reason"])
                    if gap:
                        data.update(supplier_gap=gap, note=gap["note"], batch_reason=gap["note"])
                    elif data["batch_reason"] == AMOUNT_PROBLEM:
                        reason = amount_note(compare_amounts(data["info"]))
                        data.update(note=reason, batch_reason=reason)
                    entry = self.contracts.current(data, self.generation)
                    if entry:
                        data["reviewId"] = entry.key
                if data["kind"] == "contract":
                    data["amounts"] = compare_amounts(data["info"])
                return data

            def live_selection(bid):
                with service.lock:
                    return self.contracts.selection(bid, self.generation, current_check)

            @api.post("/api/batches/<bid>/contract-review")
            def contract_review(bid):
                # No delivery record, write grant, worker wake-up or ERP call.
                with service.lock, queue.db() as c:
                    if not scope():
                        raise queue.Problem("本人连接已过期，请重新核对。", 409)
                    c.execute("BEGIN")
                    return self.contracts.change(c, bid, source.payload(), self.generation,
                                                 request.headers.get("X-Tool-Grant"), require_check)

            def submit_batch(bid):
                data = source.payload()
                items = data.get("jobs")
                if (not isinstance(items, list) or not 1 <= len(items) <= 3000
                        or any(not isinstance(i, dict) or not isinstance(i.get("id"), str) for i in items)):
                    raise queue.Problem("请核实待上传清单。", 409)
                g.batch_choices = {i["id"]: i.get("reviewId") for i in items}
                if len(g.batch_choices) != len(items):
                    raise queue.Problem("清单存在重复单据，请刷新。", 409)
                result = source.submit_batch(bid)
                for key in g.batch_choices:
                    self.contracts.pending.pop(key, None)
                return result

            reports.row = live_row
            api.view_functions["item"] = live_item
            api.view_functions["batch_selection"] = live_selection
            api.view_functions["submit_batch"] = submit_batch

        review.mount(api)
        if restricted:
            from .uploaded_review import mount_uploaded_review
            mount_uploaded_review(api)
        mount_plan(api, invoice_plan)

        @api.post("/api/plan-existing")
        @api.post("/api/plan-readback")
        @api.post("/api/plan-check")
        def plan_check():
            existing = request.path == "/api/plan-existing"
            reading = request.path == "/api/plan-readback"
            granted, excluded = (("X-Plan-Readback", "X-Plan-Check") if reading else
                                 ("X-Plan-Check", "X-Plan-Readback"))
            if existing:
                granted, excluded = "X-Plan-Existing", "X-Plan-Check"
            if ((existing and "X-Plan-Readback" in request.headers) or
                    (not existing and "X-Plan-Existing" in request.headers)):
                raise queue.Problem("核算请求不匹配。", 403)
            # Unlike the draft route, all traffic goes through the existing
            # read adapter. No request id, writing slot, permit or form action.
            remote = self.remote and os.environ.get("WEAVEOPS_EDGE_ONLY") == "1"
            simulation = not self.remote and exchange is not None and os.environ.get("WEAVEOPS_EDGE_ONLY") != "1"
            if (os.environ.get("TOOL_READ_ONLY") != "1" or os.environ.get("TOOL_PLAN_DRAFTS") != "1"
                    or request.headers.get(granted) != "1" or excluded in request.headers or not (remote or simulation)
                    or "X-Plan-Drafts" in request.headers or "X-Tool-Writes" in request.headers):
                raise queue.Problem("未开放建单前检查。", 403)
            if not request.content_length or request.content_length > 512 * 1024:
                raise queue.Problem("请核实待应付明细数量。", 400)
            body = request.get_json(silent=True)
            if existing:
                from .plan_existing import preview
                from .plan_draft import PlanError
                try:
                    active, generation = bound_session()
                    with connected(active, generation):
                        result = preview(active, body, request.headers.get("X-Plan-Rule"))
                    with self.lock:
                        check_login()
                        if self.session() != active:
                            raise queue.Problem("本人连接已变化，请重新核算。", 409)
                    return result
                except erp.Expired:
                    self.expire_if_current(active, generation)
                    raise queue.Problem("本人连接已失效，请重新连接。", 409) from None
                except PlanError as exc:
                    raise queue.Problem(str(exc), 422) from None
                except (erp.Stop, ValueError, TypeError, KeyError, ArithmeticError):
                    raise queue.Problem("无法核实本人草稿的状态、来源或金额。", 422) from None
            if type(body) is not dict or set(body) != ({"plan", "pp"} if reading else {"plan"}):
                raise queue.Problem("请重新核对开票记录。", 400)
            plan = body["plan"]
            try:
                version, factor = parse_rule(request.headers.get("X-Plan-Rule"))
                validate_plan(plan, factor)
                if version != plan["version"]:
                    raise ValueError
            except (ValueError, TypeError, KeyError, ArithmeticError):
                raise queue.Problem("开票明细或上限已变化，请重新核算。", 409) from None
            try:
                active, generation = bound_session()
                with connected(active, generation):
                    result = readback(active, plan, body["pp"]) if reading else check_plan(active, plan)
                with self.lock:
                    check_login()
                    if self.session() != active:
                        raise queue.Problem("本人连接已变化，请重新检查。", 409)
                return result
            except erp.Expired:
                self.expire_if_current(active, generation)
                raise queue.Problem("本人连接已失效，请重新连接。", 409) from None
            except (erp.Stop, ValueError, TypeError, KeyError, ArithmeticError):
                raise queue.Problem("未能核实建单条件，请稍后重试。", 422) from None

        @api.post("/api/plan-draft")
        def plan_draft():
            # Independent capability. General writes stay disabled and this
            # route never falls back to the standalone assistant transport.
            remote = self.remote and os.environ.get("WEAVEOPS_EDGE_ONLY") == "1"
            simulation = not self.remote and exchange is not None and os.environ.get("WEAVEOPS_EDGE_ONLY") != "1"
            if (os.environ.get("TOOL_READ_ONLY") != "1" or os.environ.get("TOOL_PLAN_DRAFTS") != "1"
                    or request.headers.get("X-Plan-Drafts") != "1" or "X-Plan-Readback" in request.headers
                    or "X-Plan-Check" in request.headers or "X-Plan-Existing" in request.headers
                    or "X-Tool-Writes" in request.headers
                    or not (remote or simulation)):
                return rejected("未启用开票付款单专用通道。")
            if not request.content_length or request.content_length > 512 * 1024:
                return rejected("开票来源明细过多或为空，请核对办理范围。")
            body = request.get_json(silent=True)
            if (type(body) is not dict or set(body) != {"plan", "requestId"}
                    or not valid_request_id(body["requestId"])):
                return rejected("开票确认已失效，请重新核算。")
            plan, request_id = body["plan"], body["requestId"]
            try:
                version, factor = parse_rule(request.headers.get("X-Plan-Rule"))
                validate_plan(plan, factor)
                if version != plan["version"]:
                    return rejected("上限规则已更新，请重新核算。")
            except ValueError:
                return rejected("开票明细或上限规则异常，请重新核算。")
            with write_slot(wait=False) as acquired:
                if not acquired:
                    return rejected("有单据正在提交，请稍后重新确认。")
                try:
                    active, generation = bound_session()
                except ValueError:
                    return rejected("本人连接已变化，请重新核对。")
                if remote:
                    return self.sessions.plan_draft(self.actor, generation, request_id, plan)
                with connected(active, generation):
                    return process_plan_draft(active, plan, request_id)

        api.register_error_handler(queue.Problem, source.known)
        api.register_error_handler(HTTPException, source.invalid)
        api.register_error_handler(Exception, source.unexpected)

        @api.before_request
        def guard():
            if request.method not in ("GET", "POST"):
                raise queue.Problem("不支持的请求", 405)
            if (request.path in ("/api/plan-draft", "/api/plan-check", "/api/plan-readback", "/api/plan-existing")
                    and ("X-Tool-Upload" in request.headers or "X-Tool-Review" in request.headers)):
                raise queue.Problem("开票操作与工具权限不匹配。", 403)
            if request.method == "GET" or request.path in ("/api/instructions", "/api/plan-draft"):
                return
            path = request.path
            if not (can_write() or edge_authorized()):
                if (path.endswith(("/draft", "/submit", "/contract-review")) or
                        (path == "/api/batches" and request.get_json().get("mode") != "check") or
                        (path.startswith("/api/jobs/") and request.get_json().get("op") not in
                         {"use_copy", "reclassify", "invoice_match", "check", "save",
                          "verify", "retry", "cancel", "ignore", "restore", "split", "merge"})):
                    raise queue.Problem("当前环境未开放写入", 403)
            if path == "/api/pause" or path.endswith(("/abandon", "/stop")) or "/files/" in path:
                return
            with self.lock:
                check_login()
                try:
                    self.session()
                except erp.Expired:
                    self.invalidate()
                    raise queue.Problem("请在系统设置中连接本人的艾诺科账号。", 409) from None
                if path.startswith(("/api/batches", "/api/jobs", "/api/lookup")):
                    with service.lock:
                        if not service.session:
                            # Only an in-memory capability marker for the queue.
                            service.epoch = queue.uid()
                            service.session = {"epoch": service.epoch, "generation": self.generation}
                            service.expires = float("inf")

        self.server = create_server(
            api, unix_socket=str(socket), unix_socket_perms="600", threads=4,
            max_request_body_size=62*1024*1024, channel_timeout=800,
            clear_untrusted_proxy_headers=True, log_socket_errors=False,
        )
        threading.Thread(target=self.server.run, daemon=True).start()
        service.start()


def main(sessions=None):
    os.umask(0o077)
    actor = os.environ["TOOL_ACTOR"]
    if not re.fullmatch(r"[a-f0-9-]{36}", actor):
        return
    desk = PersonalDesk(actor, sessions or local_sessions())
    while True:
        line = sys.stdin.buffer.readline(16385)
        if not line or len(line) > 16384 or not line.endswith(b"\n"):
            return
        try:
            status = desk.command(json.loads(line))
        except Exception:
            # Fail closed; in particular an unsuccessful replacement must
            # not leave the previous connection available to a running tool.
            return
        print(status, flush=True)


if __name__ == "__main__":
    main()
