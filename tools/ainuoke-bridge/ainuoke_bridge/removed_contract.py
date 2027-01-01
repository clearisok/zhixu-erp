"""A single previously removed contract. No grant is supplied by the browser."""
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import time
from uuid import UUID


# Commitment to the approved random batch ID, exact contract number and ERP
# main ID. Even a different, well-formed mounted grant cannot select another.
CASE = "4b91be8de1d5d50668b87ce0b1e91a993fdd137d7ec22a8eefbd207653aa8715"
PERMIT = Path("/run/secrets/removed-contract.json")
NOTE = "旧件已删除。请核对金额及盖章页，仅可单份确认上传。"


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def _read():
    # Both services must independently have the same short-lived private file.
    try:
        fd = os.open(PERMIT, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as stream:
            meta = os.fstat(fd)
            if (not stat.S_ISREG(meta.st_mode) or meta.st_mode & 0o077
                    or meta.st_uid not in (0, os.geteuid()) or not 0 < meta.st_size <= 2048):
                return None
            value = json.loads(stream.read(2049))
        if type(value) is not dict or set(value) != {
                "actor", "operator", "batch", "job", "first", "last",
                "source", "pdf", "records", "issued", "expires"}:
            return None
        if (type(value["actor"]) is str and str(UUID(value["actor"])) == value["actor"]
                and all(type(value[k]) is int for k in ("issued", "expires", "first", "last"))
                and value["issued"] <= time.time() < value["expires"] <= value["issued"] + 86400
                and 1 <= value["first"] <= value["last"]
                and re.fullmatch(r"[1-9][0-9]{0,18}", value["operator"])
                and all(re.fullmatch("[0-9a-f]{32}", value[k]) for k in ("batch", "job"))
                and all(re.fullmatch("[0-9a-f]{64}", value[k]) for k in ("source", "pdf", "records"))):
            return value
    except (OSError, ValueError, TypeError, RecursionError):
        pass
    return None


def approval(actor, number, api):
    """Only the precise contradictory result of a complete ERP lookup qualifies."""
    if (not isinstance(number, str) or not re.fullmatch("M[0-9]{7,8}", number)
            or not isinstance(api, dict) or api.get("matched") is not False
            or api.get("attachment_status") != "conflict" or api.get("attachments") != []):
        return None
    import erp
    rows = api.get("records")
    if (api.get("report") != erp.CONTRACT["M"] or not isinstance(rows, list)
            or len(rows) != 1 or not isinstance(rows[0], dict)):
        return None
    row = rows[0]
    if (row.get("合同编号") != number or row.get("业务状态") != "生效"
            or row.get("附件数量") != "0" or row.get("报表附件标记") != "已上传"):
        return None
    value = _read()
    if (value and value["actor"] == actor and value["records"] == digest(rows)
            and digest([value["batch"], number, row.get("主单 ID")]) == CASE):
        return value
    return None


def validation_copy(api):
    # Only for the pinned engine's duplicate checks and multipart builder.
    # Never store, send or display this view as the original ERP response.
    return dict(api, matched=True, attachment_status="empty",
                records=[dict(api["records"][0], 报表附件标记="未上传")])


def install(desk):
    """Adapt only the existing single-review path in this employee's worker."""
    import batch
    import delivery
    import queue_db as q
    checked, blocked, grant_issue = batch.checked, batch.blocked, batch.grant_issue
    reviewed = None

    def scope(c, job, info):
        if job["kind"] != "contract":
            return None
        value = approval(desk.actor, job["number"], info.get("api"))
        if not value:
            return None
        parent = batch.parent(c, job["source"])
        scan = info.get("scan") or {}
        if (not parent or parent["id"] != value["batch"] or job["id"] != value["job"]
                or (job["sha"], job["start"], job["end"]) !=
                   (value["source"], value["first"], value["last"])
                or not isinstance(scan, dict) or scan.get("number") != job["number"]
                or scan.get("number_conflict") or not isinstance(scan.get("seals"), list)
                or not any(type(page) is int and page == job["end"] for page in scan["seals"])
                or info.get("receipt_proof") or info.get("observed_attachment")):
            return None
        return value

    def check(c, job, info, epoch):
        nonlocal reviewed
        value = scope(c, job, info)
        if value and job["action"] in ("check", "batch_check"):
            view = dict(info, api=validation_copy(info["api"]))
            if not blocked(c, job, view, manual=True) and delivery.artifact(job)[1] == value["pdf"]:
                # Preserve all raw facts, including matched=false. Never invoke
                # the engine's automatic grant, even on an older automatic batch.
                q.change(c, job["id"], "checked", NOTE, info=batch.digest_info(info), action="")
                reviewed = (digest(value), info["api"]["checked"])
                return
        return checked(c, job, info, epoch)

    def problem(c, job, info, *, manual=False):
        value = scope(c, job, info)
        if not value or reviewed != (digest(value), info["api"].get("checked")):
            return blocked(c, job, info, manual=manual)
        reason = blocked(c, job, dict(info, api=validation_copy(info["api"])), manual=True)
        return reason or ("" if manual else NOTE)

    def issue(c, job, info, mode):
        if mode != "review" and scope(c, job, info):
            return "附件标记有冲突，禁止批量或自动上传"
        return grant_issue(c, job, info, mode)

    batch.checked, batch.blocked, batch.grant_issue = check, problem, issue


def authorize(actor, operator, doc, api, ticket):
    value = approval(actor, doc["number"], api)
    return bool(value and operator["userId"] == value["operator"]
                and value["pdf"] == doc["sha"] and ticket == digest(value))
