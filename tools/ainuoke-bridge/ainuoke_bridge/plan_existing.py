"""Owned, manually created PPs. No create action or payable selection in this path."""
from collections import defaultdict
from decimal import Decimal, localcontext, ROUND_DOWN, ROUND_HALF_UP
from hashlib import sha256
import json
import re

from .plan_draft import (PlanError, _changes, _item_key, _money, _same_amount, _sample_fields,
                         _verify, pp_no_extras, pp_unsubmitted, rejected, require, shares, validate_plan)
from .plan_limits import AllocationError, bounded_trial, parse_rule

CENT = Decimal(".01")


def _stamp(main, details):
    # Never expose a raw ERP form, operator, row key or session to the browser.
    # Changing the order alone is harmless. Bind all fields of the owned form.
    raw = json.dumps([main, sorted(details, key=lambda r: str(r["id"]))],
                     sort_keys=True, separators=(",", ":"), default=str)
    return sha256(raw.encode()).hexdigest()


def _source(session, actor, pp):
    import billing_remote as bill
    import draft_remote as draft
    import erp

    require(type(pp) is str and re.fullmatch("PP[0-9]{7}", pp), "请填写 PP 和七位数字。")
    require(getattr(erp._exchange, "__module__", None) != erp.__name__)
    heads = bill.by_pp(session, pp, bill.PAY_REPORT, actor)
    require(len(heads) == 1, "未找到可办理的本人草稿，请核对 PP 号。")
    head = heads[0]
    supplier = bill.field(head, "SupplierShortName")
    main, details, meta, child, workflow = bill.payment_form(session, head, actor, for_draft=True)
    require(bill.ident(main, "creatorId") == str(actor["userId"]) and bill.field(main, "BillNo") == pp
            and bill.field(main, "CompanyName") == bill.COMPANY
            and main.get("CurrencyName") in ("CNY", "RMB") and main.get("PayType") in ("面料", "辅料")
            and pp_unsubmitted(head, main) and not workflow.get("runObj") and not workflow.get("wfCanProcess")
            and pp_no_extras(main) and pp_no_extras(head),
            "仅可办理本人未送审、未付款的人民币面辅料草稿。")
    require(main.get("PaymentType") in (None, "", "电汇"), "原单已选择其他付款方式，不能覆盖。")
    draft._pp_template(meta, child)
    require(1 <= len(details) <= 1000, "请核对原单明细行数。")
    return (head, main, details, meta, child), supplier, {"pp": pp, "stamp": _stamp(main, details)}


def _rows(packet, supplier):
    import billing_remote as bill
    import erp

    head, main, details, _, _ = packet
    rows = []
    seen = set()
    for i, row in enumerate(sorted(details, key=lambda r: int(bill.ident(r))), 1):
        doc = bill.ident(row, "DocumentID")
        require(doc not in seen and bill.ident(row, "MainID") == bill.ident(main)
                and bill.ident(row, "SourceID") and bill.same(bill.field(row, "SupplierName"), supplier)
                and bill.same(bill.field(row, "companyname"), bill.COMPANY)
                and bill.field(row, "lx") == main["PayType"] and bill.money(row, "OutStoreNum") > 0,
                "原单来源不唯一，或公司、供应商、类别不一致。")
        seen.add(doc)
        require(pp_no_extras(row) and not erp.value(row, "fpNo")
                and erp.value(row, "BillNo") in ("", main["BillNo"]) and erp.value(row, "xzzt") != "已限制"
                and all(erp.decimal(erp.value(row, k) or "0") == 0 for k in ("tzjg", "dycamt", "cdamtounts")),
                "原单存在其他占用、发票、限制或额外费用，请先核实。")
        base = bill.money(row, "cgGoodsAmount")
        adjustment = erp.decimal(erp.value(row, "tzamount") or "0")
        current = base + adjustment
        require(base > 0 and current > 0 and base == base.quantize(CENT) and current == current.quantize(CENT)
                and all(bill.money(row, key) == current for key in ("PayAmount", "GoodsAmount", "kpamount"))
                and erp.decimal(erp.value(row, "UnPaidAmount") or "0") in (0, current),
                "原单采购、调整与结算金额不一致，请先核实。")
        item = erp.value(row, "itemno")
        if not item:
            _sample_fields(row)
        name, unit = erp.value(row, "bgName"), erp.value(row, "bgQtyUnit")
        if not item:
            name, unit = name or erp.value(row, "CnName"), unit or erp.value(row, "QtyUnit")
        qty = bill.money(row, "kpNum")
        bg_qty = bill.money(row, "bgNum") if item else Decimal(0)
        declared = bill.money(row, "BGAmount") if item else Decimal(0)
        require(name and unit and qty > 0 and (not item or bg_qty > 0 and declared > 0),
                "原单缺少报关品名、单位、数量或金额。")
        rows.append(dict(row=i, id=doc, supplier=supplier, base=base, amount=base, current=current,
                         issue="", fee=False, sample=not item, item=item, name=name, unit=unit,
                         invoice_name=erp.value(row, "kpName"), invoice_unit=erp.value(row, "kpUnit"),
                         invoice_quantity=qty, quantity=bg_qty,
                         supplier_invoice=erp.value(row, "SupplierInvoiceNo"),
                         contract=bill.field(row, "PurContractNo"), declaration=bill.field(row, "InvoiceNo"),
                         declared=declared))
    total = sum(r["current"] for r in rows)
    require(all(not erp.value(r, "TotalMoney") or bill.money(r, "TotalMoney") in (0, total)
                for r in (head, main)), "表头金额与明细合计不符。")
    return rows


def _allocation(groups, rows, target, factor, choices, retry):
    # A PP may expose only rounded declaration amounts. Allocate conservatively
    # at a rounding boundary. Never infer extra cents of refundable capacity.
    by_row = {str(r["row"]): r for r in rows}
    current = {}
    caps = {}
    for key, group in groups.items():
        require(not group["issue"], group["issue"] or "请核实整单分组。")
        current[key] = {}
        for line in group["lines"]:
            part = [by_row[n] for n in line["source"].split("、")]
            current[key][line["id"]] = _money(sum(r["current"] for r in part))
            if line["cap"] and not group["conflicts"]:
                lower = sum(r["declared"] - (Decimal(".005") if r["declared"] == r["declared"].quantize(CENT)
                                             else 0) for r in part)
                safe = (lower * factor).quantize(CENT, rounding=ROUND_DOWN)
                caps[line["id"]] = safe, Decimal(line["cap"])
                line["cap"] = _money(safe)
    if choices is not None:
        require(type(choices) is dict and set(choices) == set(groups), "已有付款单必须整单核算。")
    if choices is None or retry:
        choices = current
        optimize = (all(r["current"] == r["base"] for r in rows) and
                    any(Decimal(value) > caps[line][0] for values in current.values()
                        for line, value in values.items() if line in caps))
        if retry or optimize or sum(r["current"] for r in rows) != target:
            try:
                amounts = bounded_trial(groups, set(groups), target)
                choices = {k: {line["id"]: _money(amounts[line["id"]]) for line in g["lines"]}
                           for k, g in groups.items()}
            except AllocationError:
                # Keep the whole PP visible for manual allocation.
                pass
    return choices, caps


def preview(session, body, rule):
    import confirmation
    import invoice_plan
    from flask import g

    require(type(body) is dict and set(body) == {"pp", "target", "choices", "trial"}
            and type(body["trial"]) is bool)
    actor = confirmation.operator(session)
    packet, supplier, source = _source(session, actor, body["pp"])
    rows = _rows(packet, supplier)
    target = invoice_plan.amount(body["target"])
    _, g.plan_factor = parse_rule(rule)
    g.plan_existing = source
    with localcontext() as ctx:
        ctx.prec = 60
        choices, caps = _allocation(invoice_plan._build(rows), rows, target, g.plan_factor,
                                    body["choices"], body["trial"])
        result = invoice_plan.calculate(rows, target, choices)
        plan = result["_plan"]
        current = sum(r["current"] for r in rows)
        result["originalPP"] = dict(pp=body["pp"], current=_money(current),
                                    adjusted=_money(current - sum(r["base"] for r in rows)),
                                    delta=_money(target - current), payment=packet[1].get("PaymentType") or "")
        result["note"] = "请核对整单分摊，差额须为零。"
        for group in result["groups"]:
            for line in group["lines"]:
                if line["id"] in caps:
                    safe, cap = caps[line["id"]]
                    line["cap"] = _money(safe)
                    if safe < Decimal(line["value"]) <= cap:
                        raise PlanError("原单报关金额精度不足以判定该项上限，请先核实原始金额。")
        if result["difference"] != "0.00":
            plan.update(count=len(rows), ids=[r["id"] for r in rows])
        if result["difference"] == "0.00":
            require(not plan["reason"], plan["reason"])
            validate_plan(plan, g.plan_factor)
        return result


def _payment(plan, packet, rows):
    import billing_remote as bill
    import review_remote as review

    _, main, details, _, _ = packet
    current = {r["id"]: r for r in rows}
    require(set(plan["ids"]) == set(current))
    selected = {}
    parts = defaultdict(list)
    raw = {bill.ident(d, "DocumentID"): d for d in details}
    for part in plan["scope"]:
        key = part["id"]
        line = current[key]
        require(all(part[k] == line[k] for k in ("item", "name", "unit", "contract", "declaration"))
                and Decimal(part["qty"]) == line["invoice_quantity"]
                and Decimal(part["bgQty"]) == line["quantity"]
                and Decimal(part["declared"]) == line["declared"] and Decimal(part["base"]) == line["base"])
        parts[_item_key(part, part["ticket"])].append(part)
        fresh = review._line(raw[key], history=True)
        fresh.update(id=key, currency=main["CurrencyName"])
        selected[key] = dict(row=fresh, adjustment=part["adjustment"], pay=part["pay"])
    for part in parts.values():
        amounts = [Decimal(p["pay"]) for p in part]
        require(amounts == [current[p["id"]]["current"] for p in part] or
                amounts == shares([Decimal(p["base"]) for p in part], sum(amounts)))
    return dict(supplier=plan["supplier"], expected=plan["expected"], domestic=plan["domestic"],
                selected=selected, plan=plan)


def save_packet(plan, main, details, meta, child):
    """Both the command and the last-hop guard rebuild from the same checked form."""
    import billing_remote as bill
    import draft_form
    import erp

    require(_stamp(main, details) == plan["existing"]["stamp"]
            and main["BillNo"] == plan["existing"]["pp"])
    changes = {part["id"]: part["adjustment"] for part in plan["scope"]}
    amounts = {bill.ident(d): changes[bill.ident(d, "DocumentID")] for d in details}
    # The original remark belongs to the operator. No purpose suffix on an existing PP.
    # The pinned builder only changes zero adjustments. Verify every existing
    # (possibly nonzero) value against its four settlement fields first. Then
    # replace, never add, the confirmed final values on the reviewed row keys.
    prior = {bill.ident(d): _money(erp.decimal(erp.value(d, "tzamount") or "0")) for d in details}
    if all(prior[k] in ("0.00", v) for k, v in amounts.items()):
        return draft_form.build_payment_save(meta, child, main, details, amounts, False)
    payload = draft_form.build_payment_save(meta, child, main, details, prior, False)
    lines = payload["childList"][0]
    require(not lines["dataList"])
    total = Decimal(0)
    for index, detail in enumerate(details):
        key = bill.ident(detail)
        adjustment = Decimal(amounts[key])
        pay = bill.money(detail, "cgGoodsAmount") + adjustment
        require(pay > 0)
        total += pay
        if Decimal(prior[key]) == adjustment:
            continue
        unit_price = pay / bill.money(detail, "kpNum")
        require(unit_price < 10**12)
        edit = dict(detail, tzamount=adjustment, PayAmount=pay, GoodsAmount=pay,
                    kpamount=pay, UnPaidAmount=pay,
                    kpprice=unit_price.quantize(Decimal(".000001"), rounding=ROUND_HALF_UP))
        lines["dataList"].append(draft_form._draft_entry(edit, index, len(lines["dataList"])))
    require(total == Decimal(plan["expected"]))
    lines["headObj"]["totalRows"] = len(lines["dataList"])
    payload["dataList"] = [draft_form._draft_entry(dict(main, PaymentType="电汇", TotalMoney=total), 1, -1)]
    return payload


def update(session, actor, plan):
    import billing_remote as bill
    import draft_action
    import draft_form
    import draft_remote as draft
    import invoice

    pp = plan["existing"]["pp"]
    try:
        others = draft._pp_heads(session, actor, plan["supplier"])
        packet, supplier, source = _source(session, actor, pp)
        require(source == plan["existing"] and supplier == plan["supplier"],
                "原草稿已变更，请重新读取核算。")
        _, main, details, meta, child = packet
        rid = bill.ident(main)
        require(rid in others and bill.field(others[rid], "BillNo") == pp, "未能复核付款单所属供应商。")
        others.pop(rid)
        require(not _same_amount(others, plan), "已有其他同额付款申请，请先核对。")
        rows = _rows(packet, supplier)
        payment = _payment(plan, packet, rows)
        changes = _changes(payment, main, details)
        remark = main.get("Remark") or ""
        if (main.get("PaymentType") == "电汇" and main.get("TotalMoney") is not None
                and bill.money(main, "TotalMoney") == Decimal(plan["expected"])
                and all(r["current"] == Decimal(payment["selected"][r["id"]]["pay"]) for r in rows)):
            _verify(payment, packet, changes, remark)
            return dict(state="draft", pp=pp, message="原单已核平，无需更新。")
        payload = save_packet(plan, main, details, meta, child)
        fields = {v["fieldName"]: v["value"] for v in payload["dataList"][0]["itemList"]}
        require(fields["PaymentType"] == "电汇" and fields["Status"] == "草拟"
                and (fields["Remark"] or "") == remark
                and Decimal(str(fields["TotalMoney"])) == Decimal(plan["expected"]))
        require(payload["isOnlySave"] is True and payload["isFlow"] is False and payload["flowId"] == 0
                and "runFlowMsg" not in payload and str(payload["dataId"]) == rid)
    except PlanError as exc:
        return rejected(str(exc))
    except Exception:
        return rejected("无法核实原草稿、已有调整或关联明细，未保存。")
    try:
        try:
            response = invoice.post(session, invoice.SAVE, payload)
            draft_form.validate_payment_receipt(response, payload)
            draft_action.after_payment_save(session, actor, rid)
        finally:
            after = draft._pp_read(session, actor, payment, pp, rid)
            _rows(after, supplier)
            _verify(payment, after, changes, remark)
        return dict(state="draft", pp=pp, message="已更新并回查原草稿。")
    except Exception:
        return dict(state="uncertain", pp=pp, message="未能确认原草稿保存与回查结果，请核实原单，勿重复操作。")
