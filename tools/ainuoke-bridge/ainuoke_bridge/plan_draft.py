"""A PP draft before VAT invoices exist. Only source keys from the ERP can be submitted."""

from collections import defaultdict
from decimal import Decimal, ROUND_DOWN, localcontext
import re
from unicodedata import normalize
from uuid import UUID


class PlanError(ValueError):
    """Fixed, safe messages for the employee."""


def require(ok, message="开票明细与确认结果不符，请重新核算。"):
    if not ok:
        raise PlanError(message)


def valid_id(key):
    return (type(key) is str and re.fullmatch(r"[1-9][0-9]{0,15}", key)
            and int(key) < 2**53)


def valid_request_id(key):
    try:
        return type(key) is str and str(UUID(key, version=4)) == key
    except ValueError:
        return False


def shares(bases, amount):
    """Largest remainder in cents. Stable statement order resolves ties."""
    weights = [int(base * 100) for base in bases]
    goal, total = int(amount * 100), sum(weights)
    require(goal > 0 and weights and min(weights) > 0)
    parts = [divmod(goal * weight, total) for weight in weights]
    result = [n for n, _ in parts]
    tail = goal - sum(result)
    for i in sorted(range(len(parts)), key=lambda i: -parts[i][1])[:tail]:
        result[i] += 1
    require(min(result) > 0 and sum(result) == goal,
            "分摊后有待应付行不足一分，请调整金额后重新核算。")
    return [Decimal(n) / 100 for n in result]


def _money(value):
    return format(value, ".2f")


def make_plan(rows, result):
    """Trusted internal snapshot. The website strips this object before responding."""
    groups = [g for g in result["groups"] if g["selected"]]
    purposes = {g["purpose"] for g in groups}
    plan = dict(ids=[], count=0, reason="", version=result["ruleVersion"],
                supplier=result["supplier"], expected=result["target"],
                domestic=purposes == {"内销"}, scope=[])
    try:
        require(groups and result["difference"] == "0.00", "请先核平开票金额。")
        # invoice_plan combines multiple sheet rows into one declaration item.
        # These row indexes are private join keys, never the ids sent to the ERP.
        by_row = {str(r["row"]): r for r in rows}
        require(len(by_row) == len(rows))
        parts = [(i, line, [by_row.pop(n) for n in line["source"].split("、")])
                 for i, group in enumerate(groups, 1) for line in group["lines"]]
        source = [r for _, _, part in parts for r in part]
        plan["count"] = len(source)
        plan["ids"] = [r["id"] for r in source if valid_id(r["id"])]
        require(len(plan["ids"]) == len(source),
                "缺少有效待应付 ID，请从艾诺科重新导出带 ID 的待应付明细。")
        require(purposes in ({"内销"}, {"退税候选"}), "用途不一致，请分批核对。")
        require(not any(r["issue"] or r["fee"] or r["sample"] for r in source),
                "含费用、样衣或异常行，请先核实待应付来源。")
        require(all(r["contract"] for r in source), "缺少采购合同号，请重新导出待应付明细。")
        totals = defaultdict(Decimal)
        for ticket, line, part in parts:
            base = [r["base"] for r in part]
            require(sum(base) == Decimal(line["original"]))
            amount = Decimal(line["value"])
            for row, pay in zip(part, shares(base, amount), strict=True):
                plan["scope"].append(dict(
                    id=row["id"], ticket=ticket, contract=row["contract"],
                    declaration=row["declaration"], item=row["item"],
                    name=row["name"], unit=row["unit"],
                    qty=format(row["invoice_quantity"], "f"), bgQty=format(row["quantity"], "f"),
                    declared=format(row["declared"], "f"), base=_money(row["base"]),
                    pay=_money(pay), adjustment=_money(pay - row["base"]),
                ))
                totals[ticket] += pay
        require(all(totals[i] == Decimal(g["sum"]) for i, g in enumerate(groups, 1)))
        require(sum(Decimal(r["adjustment"]) for r in plan["scope"]) == Decimal(result["net"]))
        validate_plan(plan)
    except (KeyError, PlanError) as exc:
        plan["scope"] = []
        plan["reason"] = str(exc) if isinstance(exc, PlanError) else "来源行不唯一，请重新导出。"
    return plan


def _item_key(row):
    # Same grouping as the pinned invoice engine, including fullwidth text.
    return tuple(re.sub(r"\s+", "", normalize("NFKC", row[key])).casefold()
                 for key in ("declaration", "item"))


def validate_plan(plan, factor=None):
    """Closed command, also validated at the intranet boundary before any read."""
    require(type(plan) is dict and set(plan) == {
        "ids", "count", "reason", "version", "supplier", "expected", "domestic", "scope",
    })
    require(plan["reason"] == "" and type(plan["version"]) is int
            and 0 <= plan["version"] < 2**53 and type(plan["domestic"]) is bool)
    require(type(plan["supplier"]) is str
            and re.fullmatch(r"[a-zA-Z0-9㐀-鿿（）()·&.\- ]{2,70}", plan["supplier"])
            and plan["supplier"].strip(), "请核实供应商全称。")
    ids, scope = plan["ids"], plan["scope"]
    require(type(scope) is list and type(ids) is list and type(plan["count"]) is int
            and plan["count"] == len(ids) == len(scope) and 1 <= len(scope) <= 1000,
            "请按 1 至 1000 行有效待应付分批核对。")
    require(all(valid_id(key) for key in ids) and len(set(ids)) == len(ids),
            "待应付 ID 缺失或重复，请重新导出。")
    require(type(plan["expected"]) is str and re.fullmatch(r"[0-9]{1,12}\.[0-9]{2}", plan["expected"]))
    items = defaultdict(list)
    tickets = set()
    for key, row in zip(ids, scope, strict=True):
        require(type(row) is dict and set(row) == {
            "id", "ticket", "contract", "declaration", "item", "name", "unit", "qty",
            "bgQty", "declared", "base", "pay", "adjustment",
        })
        require(row["id"] == key and type(row["ticket"]) is int and 1 <= row["ticket"] <= len(ids))
        tickets.add(row["ticket"])
        require(all(type(v) is str and 0 < len(v) <= 150 and v == v.strip()
                    and not re.search(r"[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]", v)
                    for k, v in row.items() if k != "ticket"))
        require(all(re.fullmatch(r"[0-9]{1,14}(?:\.[0-9]{1,14})?", row[k]) and Decimal(row[k]) > 0
                    for k in ("qty", "bgQty", "declared")))
        require(all(re.fullmatch(r"-?[0-9]{1,14}\.[0-9]{2}", row[k])
                    for k in ("base", "pay", "adjustment")))
        require(Decimal(row["base"]) + Decimal(row["adjustment"]) == Decimal(row["pay"]) > 0)
        items[_item_key(row)].append(row)
    require(tickets == set(range(1, len(tickets) + 1)))
    require(sum(Decimal(row["pay"]) for row in scope) == Decimal(plan["expected"]))
    for part in items.values():
        require(len({r["ticket"] for r in part}) == 1)
        payments = [Decimal(r["pay"]) for r in part]
        amount = sum(payments)
        require(shares([Decimal(r["base"]) for r in part], amount) == payments)
        if not plan["domestic"]:
            require(all(Decimal(r["qty"]) == Decimal(r["bgQty"]) for r in part))
            if factor is not None:
                with localcontext() as ctx:
                    ctx.prec = 60
                    cap = sum(Decimal(r["declared"]) for r in part) * factor
                    require(amount <= cap.quantize(Decimal(".01"), rounding=ROUND_DOWN),
                            "报关项已超过当前上限，请重新核算。")


def _preflight(session, actor, plan):
    """Match open payables without pretending a declaration is a VAT invoice."""
    import billing_remote as bill
    import draft_action
    import draft_remote as draft
    import erp
    import review_remote as review

    supplier = plan["supplier"]
    before = draft._pp_heads(session, actor, supplier)
    require(not any(bill.money(head, "TotalMoney") == Decimal(plan["expected"])
                    for head in before.values()), "已有同额货款申请，请先回查原单。")
    if before:
        _, _, meta, child, _ = bill.payment_form(
            session, next(iter(before.values())), actor, for_draft=True)
        draft._pp_template(meta, child)

    def check_button(page):
        try:
            draft_action.check_generate_button(page)
        except ValueError:
            raise PlanError("未取得待应付报表的生成付款单权限，请核实角色和表单。") from None

    current = review._query(session, actor, review.PAYABLES, [supplier], validate_page=check_button)
    wanted = {r["id"]: r for r in plan["scope"]}
    selected = {}
    categories = set()
    extras = set()
    for row in current:
        key = bill.ident(row)
        if key not in wanted:
            if (bill.same(erp.value(row, "CompanyName"), bill.COMPANY)
                    and erp.value(row, "CurrencyName") in ("RMB", "CNY")):
                extras.add((erp.norm(erp.value(row, "InvoiceNo")), erp.value(row, "lx")))
            continue
        expected = wanted[key]
        fresh = review._line(row)
        require(bill.same(erp.value(row, "CompanyName"), bill.COMPANY)
                and bill.same(erp.value(row, "SupplierName"), supplier)
                and fresh["currency"] in ("RMB", "CNY") and fresh["category"] in ("面料", "辅料"),
                "付款主体、供应商、采购类别或币种不符，请重新导出待应付。")
        categories.add((fresh["category"], fresh["currency"]))
        require(not fresh["other"] and erp.value(row, "DZType") == "未对账"
                and erp.value(row, "xzzt") in ("未限制", "否")
                and valid_id(fresh["source"]),
                "待应付已占用、已调整或状态和来源不完整，请重新核对。")
        require(all(bill.same(fresh[k], expected[field]) for k, field in (
                    ("contract", "contract"), ("declaration", "declaration"), ("item", "item"),
                    ("bgName", "name"), ("bgUnit", "unit")))
                and all(erp.decimal(fresh[k]) == Decimal(expected[field]) for k, field in (
                    ("qty", "qty"), ("bgQty", "bgQty"), ("bgAmount", "declared"),
                    ("base", "base"), ("invoiced", "base")))
                and erp.decimal(fresh["outQty"]) > 0,
                "采购合同、报关信息、数量或原额已变化，请重新导出待应付。")
        selected[key] = dict(row=fresh, adjustment=expected["adjustment"], pay=expected["pay"])
    require(set(selected) == set(wanted), "所选待应付已占用或不在可用范围，请重新导出。")
    require(len(categories) == 1, "采购类别或币种不一致，请分批核对。")
    category, _ = next(iter(categories))
    require(not any((erp.norm(r["declaration"]), category) in extras for r in wanted.values()),
            "同一报关号还有未选待应付，请核实整组范围。")
    return before, dict(supplier=supplier, expected=plan["expected"],
                        domestic=plan["domestic"], selected=selected)


def _check_declarations(plan, rows):
    # The pinned engine verifies the payable, quantities and adjustment.
    # Before invoicing, the declaration amounts must also still match: they
    # were the basis for the per-item limits on this specific proposal.
    import billing_remote as bill
    import erp
    for row in rows:
        expected = plan["selected"][bill.ident(row, "DocumentID")]["row"]
        require(bill.money(row, "bgNum") == erp.decimal(expected["bgQty"])
                and bill.money(row, "BGAmount") == erp.decimal(expected["bgAmount"]))


def _save_once(session, actor, plan, pp, rid):
    import draft_action
    import draft_form
    import draft_remote as draft
    import invoice

    _, main, rows, meta, child = draft._pp_read(session, actor, plan, pp, rid)
    changes = draft._pp_changes(plan, main, rows)
    _check_declarations(plan, rows)
    payload = draft_form.build_payment_save(meta, child, main, rows, changes, plan["domestic"])
    values = {v["fieldName"]: v["value"] for v in payload["dataList"][0]["itemList"]}
    require(payload["isOnlySave"] is True and payload["isFlow"] is False
            and payload["flowId"] == 0 and "runFlowMsg" not in payload
            and str(payload["dataId"]) == rid and values["PaymentType"] == "电汇"
            and values["Status"] == "草拟"
            and Decimal(str(values["TotalMoney"])) == Decimal(plan["expected"]))
    try:
        reply = invoice.post(session, invoice.SAVE, payload)
        draft_form.validate_payment_receipt(reply, payload)
        draft_action.after_payment_save(session, actor, rid)
    finally:
        # A missing receipt always propagates, even if readback looks correct.
        packet = draft._pp_read(session, actor, plan, pp, rid)
        draft._pp_verify(plan, packet, changes, values["Remark"], {})
        _check_declarations(plan, packet[2])


def rejected(message):
    return dict(state="rejected", pp="", message=message)


def process_plan_draft(session, plan, request_id):
    """Only called with a fixed intranet transport or the isolated synthetic ERP."""
    import confirmation
    import draft_action
    import draft_remote as draft
    import erp

    try:
        require(valid_request_id(request_id))
        validate_plan(plan)
        # Never let a missing adapter reach the standalone engine's network.
        require(getattr(erp._exchange, "__module__", None) != erp.__name__, "未启用专用内网连接。")
        actor = confirmation.operator(session)
        before, payment = _preflight(session, actor, plan)
        draft_action._act_payload(actor, ",".join(plan["ids"]), generate=True)
    except PlanError as exc:
        return rejected(str(exc))
    except Exception:
        return rejected("未能核实本人权限、待应付或货款申请表单，请重新核对。")
    # From the first generate call onwards a timeout can mean committed.
    # Never reissue any operation or infer success from a guessed PP number.
    pp = ""
    try:
        try:
            new_id = draft_action.generate_payment(session, actor, plan["ids"])
        except Exception:
            found, rid = draft._pp_locate(session, actor, payment, before, "")
            _, main, rows, _, _ = draft._pp_read(session, actor, payment, found, rid)
            draft._pp_changes(payment, main, rows)
            return dict(state="uncertain", pp=found,
                        message="生成回执缺失，已查到对应草拟单。未继续保存，请先回查原单。")
        pp, rid = draft._pp_locate(session, actor, payment, before, new_id)
        _save_once(session, actor, payment, pp, rid)
        return dict(state="draft", pp=pp, message="已保存并回查付款单草稿。")
    except Exception:
        return dict(state="uncertain", pp=pp,
                    message="未完整确认生成、保存或回查结果，请先核实原单及实票要求，勿重复生成。")
