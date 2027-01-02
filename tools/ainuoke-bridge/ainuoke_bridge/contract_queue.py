"""Session-local contract review decisions. Only the existing batch submit can grant writes."""
from __future__ import annotations
from dataclasses import dataclass
from decimal import localcontext
import hashlib
import json
import re
from time import monotonic
from uuid import uuid4


AMOUNT_PROBLEM = "合计金额未识别或与主单不符，请核对"


def compare_amounts(info):
    """Keep the engine's exact decimal semantics, including sub-cent differences."""
    import erp

    def parse(text):
        if not isinstance(text, (int, str)) or len(str(text)) > 48:
            return None
        try:
            return erp.decimal(text)
        except erp.Stop:
            return None

    def money(value):
        if value is None:
            return None
        whole, _, fraction = format(value, ",f").partition(".")
        return whole + "." + fraction.rstrip("0").ljust(2, "0")

    scan = parse((info.get("scan") or {}).get("amount"))
    api = info.get("api") or {}
    records = api.get("records") or []
    record = records[0] if api.get("matched") is True and len(records) == 1 else {}
    master = parse(record.get("合同总额"))
    currency = record.get("币种") or ""
    with localcontext() as ctx:
        ctx.prec = 100
        delta = scan - master if scan is not None and master is not None else None
    difference = money(delta)
    if delta is not None and delta > 0:
        difference = "+" + difference
    return dict(scan=money(scan), master=money(master), currency=currency, delta=difference)


def amount_note(amounts):
    if amounts["scan"] is None:
        return "扫描件合计未识别，请对照原件核实"
    if amounts["master"] is None:
        return "未取得艾诺科合同总额，请重新核对"
    return "扫描件合计与艾诺科不符，请核对原件"


@dataclass(frozen=True)
class Decision:
    key: str
    batch: str
    revision: int
    generation: str
    permission: str | None
    snapshot: tuple
    expires: float


def snapshot(job):
    return (job["number"], job["source"], job["sha"], job["start"], job["end"],
            hashlib.sha256(job["info"].encode()).digest())


class ContractQueue:
    def __init__(self):
        self.pending = {}

    def current(self, job, generation):
        entry = self.pending.get(job["id"])
        if (entry and entry.generation == generation and entry.revision == job["revision"]
                and monotonic() < entry.expires):
            return entry
        return None

    def change(self, c, bid, data, generation, permission, require_check):
        import batch
        import intake
        import queue_db as q
        remove = data.get("action") == "remove"
        fields = {"action", "id", "revision", "number"} | ({"reviewId"} if remove else set())
        if (set(data) != fields or data["action"] not in ("add", "remove")
                or type(data["revision"]) is not int or not isinstance(data["id"], str)
                or not re.fullmatch("[0-9a-f]{32}", data["id"])):
            raise q.Problem("请重新打开合同复核。", 400)
        b = intake.batch(c, bid)
        job = q.get(c, data["id"], data["revision"])
        if (not b["planned"] or job["kind"] != "contract" or job["state"] != "checked"
                or job["number"] != data["number"] or (batch.parent(c, job["source"]) or {}).get("id") != bid):
            raise q.Problem("合同或批次已变化，请重新核对。", 409)
        require_check(job)
        entry = self.current(job, generation)
        if remove:
            if not entry or entry.key != data["reviewId"] or entry.batch != bid:
                raise q.Problem("复核状态已变化，请刷新。", 409)
            del self.pending[job["id"]]
            return {"pending": False}
        info = json.loads(job["info"])
        problem = batch.blocked(c, job, info, manual=True)
        if problem or not batch.blocked(c, job, info):
            raise q.Problem(problem or "该合同已通过核对，无需重复加入。", 409)
        if entry and entry.permission == permission:
            raise q.Problem("该合同已在待上传清单，请刷新。", 409)
        self.pending[job["id"]] = Decision(uuid4().hex, bid, job["revision"], generation, permission,
                                            snapshot(job), monotonic() + batch.WRITE_WINDOW / 1000)
        return {"pending": True}

    def selection(self, bid, generation, current_check):
        import batch
        import intake
        import queue_db as q
        import reports
        items = []
        with q.db() as c:
            c.execute("BEGIN")
            intake.batch(c, bid)
            for job in c.execute(reports.JOB_SQL, (bid,)):
                if job["state"] != "checked":
                    continue
                contract = job["kind"] == "contract"
                if contract and not current_check(job):
                    continue
                info = json.loads(job["info"])
                item = {k: job[k] for k in ("id", "revision", "number", "start", "end", "kind")}
                if batch.blocked(c, job, info):
                    entry = self.current(job, generation) if contract else None
                    if (not entry or entry.batch != bid or entry.snapshot != snapshot(job)
                            or batch.blocked(c, job, info, manual=True)):
                        continue
                    item["reviewId"] = entry.key
                items.append(item)
        return {"jobs": items}

    def submission_mode(self, job, bid, generation, permission, mode, choices):
        """Called inside the engine's transaction, before any job is released to the worker."""
        import queue_db as q
        if mode != "batch" or job["id"] not in choices:
            raise q.Problem("合同请先复核加入待上传，再从本批统一确认。", 409)
        key = choices[job["id"]]
        entry = self.current(job, generation)
        if key is None and not entry:
            return mode  # The existing grant still rejects any unresolved discrepancy.
        if (not entry or entry.key != key or entry.batch != bid or entry.permission != permission
                or entry.snapshot != snapshot(job)):
            raise q.Problem("合同复核已失效，请重新核对本批后再确认。", 409)
        return "review"
