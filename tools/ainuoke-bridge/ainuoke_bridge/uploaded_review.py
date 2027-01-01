"""Read-only input for the existing personal invoice reconciliation preview."""
import json
import re
import secrets
from decimal import Decimal

# Loaded only after the pinned engine and per-actor queue have been bound.
import delivery
import erp
import queue_db as q
import review
from flask import request

# A job marked "exists" or a partial/uncertain upload is not a receipt. Bind
# each original page range to its completed upload and every verified line.
VERIFIED = """
SELECT j.rowid AS cursor, j.id, j.revision, j.number, j.updated, j.start, j.end,
       s.sha, s.pages, d.file_sha, json_extract(j.info,'$.supplier') AS supplier,
       json_extract(j.info,'$.total') AS total
FROM jobs j JOIN sources s ON s.id=j.source JOIN delivery d ON d.job=j.id
WHERE j.state='done' AND s.kind='invoice' AND d.kind='invoice'
  AND d.active=0 AND d.mode IN ('batch','review','group','auto')
  AND d.source_sha=s.sha AND d.number=j.number AND d.first_page=j.start AND d.last_page=j.end
  AND json_array_length(d.record)>0
  AND (SELECT count(*) FROM invoice_attempts a WHERE a.job=j.id)=json_array_length(d.record)
  AND NOT EXISTS (
    SELECT 1 FROM json_each(d.record) r
    LEFT JOIN invoice_attempts a ON a.job=j.id AND a.business_id=json_extract(r.value,'$.业务行 ID')
      AND a.number=j.number AND a.sha=d.file_sha AND a.stage='verified' AND a.verified IS NOT NULL
      AND a.saved IS NOT NULL AND a.file_received IS NOT NULL AND a.acknowledged=1 AND length(a.proof)=64
    WHERE a.job IS NULL OR EXISTS (SELECT 1 FROM invoice_reissues x WHERE x.business_id=a.business_id)
  )
"""
COLUMNS = ("id", "revision", "number", "updated", "supplier", "total")
PAGE = 50


def _rows(c, where, args):
    for row in c.execute(VERIFIED + where, args):
        if (isinstance(row["supplier"], str) and erp.norm(row["supplier"])
                and re.fullmatch(r"[0-9]{8}|[0-9]{20}", row["number"])
                and all(re.fullmatch("[a-f0-9]{64}", row[k] or "") for k in ("sha", "file_sha"))):
            yield dict(row)


def _list():
    before = request.args.get("before")
    if before is not None and not re.fullmatch("[1-9][0-9]{0,17}", before):
        raise q.Problem("请重新打开已上传发票。")
    where = " AND j.rowid < ?" if before else ""
    with q.db() as c:
        rows = _rows(c, where + " ORDER BY j.rowid DESC", (int(before),) if before else ())
        items = []
        for row in rows:
            if len(items) == PAGE:
                return dict(items=items, before=last)
            items.append(dict({key: row[key] for key in COLUMNS}, supplierKey=erp.norm(row["supplier"])))
            last = str(row["cursor"])
        return dict(items=items, before=None)


def _resolve(selection):
    if type(selection) is not list or not 1 <= len(selection) <= review.MAX_INVOICES:
        raise q.Problem("请选择 1 至 30 张已上传发票。")
    result = []
    seen = set()
    with q.db() as c:
        c.execute("BEGIN")
        for ref in selection:
            if (type(ref) is not dict or set(ref) != {"id", "revision"}
                    or type(ref["id"]) is not str or not re.fullmatch("[a-f0-9]{32}", ref["id"])
                    or type(ref["revision"]) is not int or not 0 <= ref["revision"] < 2**53):
                raise q.Problem("选票信息无效，请重新选择。")
            row = next(_rows(c, " AND j.id=? AND j.revision=?", (ref["id"], ref["revision"])), None)
            if not row:
                raise q.Problem("发票状态已变更或上传回执不完整，请重新选择。", 409)
            if row["number"] in seen:
                raise q.Problem("发票号码重复，请只选一份。")
            seen.add(row["number"])
            result.append(row)
    if len({erp.norm(r["supplier"]) for r in result}) != 1:
        raise q.Problem("请只选择同一供应商的发票。")
    return result


def _tickets(rows):
    files = []
    size = 0
    for row in rows:
        try:
            path = q.path(row["sha"])
            if path.is_symlink() or not path.is_file() or path.stat().st_size > q.MAX_FILE:
                raise ValueError
            content, digest = delivery.artifact(row)
            if digest != row["file_sha"]:
                raise ValueError
        except (erp.Stop, OSError, ValueError, RuntimeError):
            raise q.Problem("发票原件缺失或与上传时不一致，请核实后重选。", 409) from None
        size += len(content)
        if size > q.MAX_FILE:
            raise q.Problem("所选发票超过 60 MB，请分批对账。")
        files.append((row["number"] + ".pdf", content))
    tickets = review.read_invoices(files)
    if len(tickets) != len(rows):
        raise q.Problem("原件中的发票数量不一致，请核实拆分页。", 409)
    for ticket, row in zip(tickets, rows, strict=True):
        if (ticket["number"] != row["number"] or erp.norm(ticket["supplier"]) != erp.norm(row["supplier"])
                or erp.norm(ticket["buyer"]) != erp.norm(review.COMPANY)):
            raise q.Problem("请核实票号、供应商及购方与对账主体是否一致。", 409)
        ticket.pop("remark", None)
    return tickets


def _preview(obj):
    if type(obj) is not dict or set(obj) - {"jobs", "pp", "rebate", "supplement"}:
        raise q.Problem("请重新选择发票。")
    pp = obj.get("pp", "")
    pair = [obj.get(k, "") for k in ("rebate", "supplement")]
    if not all(isinstance(x, str) for x in [pp, *pair]):
        raise q.Problem("请检查回查单号和核对金额。")
    pp = pp.strip().upper()
    pair = [x.strip() for x in pair]
    if pp and not re.fullmatch("PP[0-9]{7}", pp):
        raise q.Problem("请检查回查单号和核对金额。")
    proof = [review.amount_input(v) for v in pair] if any(pair) else None
    rows = _resolve(obj.get("jobs"))
    tickets = _tickets(rows)
    data = review.fetch(dict(pp=pp, supplier=tickets[0]["supplier"],
                             numbers=[t["number"] for t in tickets],
                             total=str(sum(Decimal(t["total"]) for t in tickets))))
    if pp and (data["history"] or {}).get("pp") != pp:
        raise q.Problem("回查单号不一致，已停止核对。")
    # Recheck after slow remote reads. Use the engine's existing, generation-
    # bound preview. Only its separate confirmation route can consume it.
    if _resolve(obj["jobs"]) != rows:
        raise q.Problem("选票已变更，请重新对账。", 409)
    key = secrets.token_hex(16)
    snapshot = {"args": (tickets, data, proof, pp)}
    result = review._preview(key, snapshot)
    if result["id"]:
        review._snapshot(key, snapshot)
    return result


def mount_uploaded_review(api):
    api.add_url_rule("/api/review/uploaded", "list_uploaded", _list, methods=["GET"])

    @api.post("/api/review/uploaded")
    def preview_uploaded():
        request.max_content_length = 8192
        if not review._lookup.acquire(blocking=False):
            raise q.Problem("上一批仍在办理，请稍后再试。", 409)
        try:
            return _preview(request.get_json())
        except ValueError as exc:
            raise q.Problem(str(exc)) from None
        finally:
            review._lookup.release()
