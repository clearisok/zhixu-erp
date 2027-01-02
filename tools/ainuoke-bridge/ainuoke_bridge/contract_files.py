"""Next contracts use the complete attachment list. The report flag stays visible."""
import re


def facts(number, api):
    """Only resolve a flag mismatch after the pinned reader validated the files.

    contract_lookup checks uniqueness, pagination, file IDs, counts and bindings.
    A failed lookup, absent list or other matching error is never an empty list.
    """
    import erp
    rows = api.get("records")
    names = api.get("attachments")
    if (not re.fullmatch(r"[MF][0-9]{7,8}", number)
            or api.get("report") != erp.CONTRACT[number[0]]
            or not isinstance(rows, list) or len(rows) != 1 or not isinstance(rows[0], dict)
            or rows[0].get("合同编号") != number
            or not isinstance(names, list) or any(not isinstance(n, str) or not n for n in names)
            or rows[0].get("附件数量") != str(len(names))):
        raise erp.Stop("未核实主单或完整附件清单，禁止上传。")
    state = "present" if names else "empty"
    flag = rows[0].get("报表附件标记")
    mismatch = (flag == "未上传" and names) or (flag == "已上传" and not names)
    if not ((api.get("matched") is True and api.get("attachment_status") == state)
            or (mismatch and api.get("matched") is False and api.get("attachment_status") == "conflict")):
        raise erp.Stop("附件核对结果不完整，禁止上传。")
    summary = (f"已有 {len(names)} 份附件，未重复上传。" if names else "已核对，附件为 0 份。")
    return dict(api, matched=True, attachment_status=state, summary=summary)


def empty(api):
    return (api.get("matched") is True and api.get("attachment_status") == "empty"
            and api.get("attachments") == [] and len(api.get("records") or []) == 1
            and api["records"][0].get("附件数量") == "0")


def engine_view(api):
    # The pinned standalone engine also gates on filezt. Adapt its inputs only
    # in memory. Never write this view to the queue, reports or ERP.
    flag = "未上传" if empty(api) else "已上传"
    return dict(api, records=[dict(api["records"][0], 报表附件标记=flag)])


def install():
    """Only the personal Next interpreter owns these engine adapters."""
    import batch
    import erp
    import fabric
    lookup = erp.contract_lookup
    if getattr(lookup, "_by_attachment", False):
        return
    blocked, result_state, reconcile = batch.blocked, batch.result_state, fabric.reconcile

    def read(session, number, **kwargs):
        return facts(number, lookup(session, number, **kwargs))

    def check(c, job, info, *, manual=False):
        if job["kind"] == "contract":
            api = info.get("api") or {}
            if not empty(api):
                return "已有附件或未核实完整清单，禁止上传。"
            if info.get("receipt_proof") or info.get("observed_attachment"):
                return "此前已有上传凭据，请先回查原提交，禁止重传。"
            info = dict(info, api=engine_view(api))
        return blocked(c, job, info, manual=manual)

    def state(job, api, *, buyer=""):
        if job["kind"] == "contract" and api.get("attachment_status") == "present":
            return "exists", api["summary"]
        return result_state(job, api, buyer=buyer)

    def readback(c, job, info, result, rows):
        # Retain the engine's attempt, source, page range, filename and receipt
        # checks, including a lost receipt never turning into a verified upload.
        status, note = reconcile(c, job, info, engine_view(result), rows)
        if status == "done":
            result["summary"] = "已上传，附件与提交回执一致。"
        elif status == "exists":
            note = "已有同名附件，原提交回执未完整核实，禁止重传。"
        return status, note

    read._by_attachment = True
    erp.contract_lookup = read
    batch.blocked, batch.result_state, fabric.reconcile = check, state, readback
