"""A PP draft before VAT invoices exist. Only source keys from the ERP can be submitted."""

from collections import defaultdict
from decimal import Decimal, ROUND_DOWN, ROUND_HALF_UP, localcontext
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


def make_plan(rows, result, existing=None):
    """Trusted internal snapshot. The website strips this object before responding."""
    groups = [g for g in result["groups"] if g["selected"]]
    purposes = [g["purpose"] for g in groups]
    plan = dict(ids=[], count=0, reason="", version=result["ruleVersion"],
                supplier=result["supplier"], expected=result["target"],
                domestic=set(purposes) == {"内销"}, scope=[])
    if existing is not None:
        plan["existing"] = existing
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
        require(not any(r["issue"] or r["fee"] or r["sample"] != (r["item"] == "") for r in source),
                "有费用或异常明细，请先核实待应付来源。")
        require(all(r["contract"] for r in source), "缺少采购合同号，请重新导出待应付明细。")
        # Keep homogeneous ordinary tickets byte-compatible with v1.
        if len(set(purposes)) > 1 or any(r["sample"] for r in source):
            plan["purposes"] = purposes
        totals = defaultdict(Decimal)
        seen = set()
        for ticket, line, part in parts:
            # A difference in invoice names can split samples even when the
            # underlying goods look alike. Never pool two distinct limits.
            key = _item_key(part[0], ticket)
            require(key not in seen and all(_item_key(r, ticket) == key for r in part),
                    "同一来源项分属多条开票明细，请核实开票品名、单位及分组。")
            seen.add(key)
            base = [r["base"] for r in part]
            require(sum(base) == Decimal(line["original"]))
            amount = Decimal(line["value"])
            # Preserve a user's exact row allocation if the line is already balanced.
            current = [r["current"] for r in part] if existing else []
            payments = current if current and sum(current) == amount else shares(base, amount)
            for row, pay in zip(part, payments, strict=True):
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


def _item_key(row, ticket):
    # Same grouping as the pinned invoice engine, including fullwidth text.
    fields = ("declaration", "item") if row["item"] else ("declaration", "item", "name", "unit")
    # "样衣" is a description shared by independent invoices, never a
    # declaration number on which different tickets could share a cap.
    prefix = () if row["item"] else (ticket,)
    return prefix + tuple(re.sub(r"\s+", "", normalize("NFKC", row[key])).casefold()
                 for key in fields)


def _purpose(plan, row):
    if "purposes" in plan:
        return plan["purposes"][row["ticket"] - 1]
    return "内销" if plan["domestic"] else "退税候选"


def validate_plan(plan, factor=None):
    """Closed command, also validated at the intranet boundary before any read."""
    keys = {"ids", "count", "reason", "version", "supplier", "expected", "domestic", "scope"}
    require(type(plan) is dict)
    if "existing" in plan:
        keys.add("existing")
        source = plan["existing"]
        require(type(source) is dict and set(source) == {"pp", "stamp"}
                and type(source["pp"]) is str and re.fullmatch(r"PP[0-9]{7}", source["pp"])
                and type(source["stamp"]) is str and re.fullmatch(r"[a-f0-9]{64}", source["stamp"]))
    require(set(plan) in (keys, keys | {"purposes"}))
    if "purposes" in plan:
        labels = plan["purposes"]
        require(type(labels) is list and 1 <= len(labels) <= 1000
                and all(p in ("内销", "退税候选") for p in labels)
                and plan["domestic"] is (set(labels) == {"内销"}))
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
        sample = row["item"] == ""
        require(all(type(v) is str and (v or k == "item") and len(v) <= 150 and v == v.strip()
                    and not re.search(r"[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]", v)
                    for k, v in row.items() if k != "ticket"))
        require(all(re.fullmatch(r"[0-9]{1,14}(?:\.[0-9]{1,14})?", row[k])
                    and (Decimal(row[k]) == 0 if sample and k != "qty" else Decimal(row[k]) > 0)
                    for k in ("qty", "bgQty", "declared")))
        if "purposes" in plan:
            require(row["ticket"] <= len(plan["purposes"]))
        if sample:
            require("purposes" in plan and row["declaration"] in ("样衣", "内销")
                    and _purpose(plan, row) == "内销")
        require(all(re.fullmatch(r"-?[0-9]{1,14}\.[0-9]{2}", row[k])
                    for k in ("base", "pay", "adjustment")))
        require(Decimal(row["base"]) + Decimal(row["adjustment"]) == Decimal(row["pay"]) > 0)
        items[_item_key(row, row["ticket"])].append(row)
    require(tickets == set(range(1, len(tickets) + 1)))
    require("purposes" not in plan or len(tickets) == len(plan["purposes"]))
    require(sum(Decimal(row["pay"]) for row in scope) == Decimal(plan["expected"]))
    for part in items.values():
        require(len({r["ticket"] for r in part}) == 1)
        payments = [Decimal(r["pay"]) for r in part]
        amount = sum(payments)
        # Non-proportional amounts are allowed only when they match every
        # existing PP row. The edge verifies this against its own fresh read.
        if "existing" not in plan:
            require(shares([Decimal(r["base"]) for r in part], amount) == payments)
        if _purpose(plan, part[0]) == "退税候选":
            require(all(Decimal(r["qty"]) == Decimal(r["bgQty"]) for r in part))
            if factor is not None:
                with localcontext() as ctx:
                    ctx.prec = 60
                    cap = sum(Decimal(r["declared"]) for r in part) * factor
                    require(amount <= cap.quantize(Decimal(".01"), rounding=ROUND_DOWN),
                            "报关项已超过当前上限，请重新核算。")


def _sample_fields(row):
    import erp
    # Null or blank values are normal on a domestic sample. Missing columns
    # are a report/schema change and must not turn an ordinary row into one.
    require(erp.value(row, "InvoiceNo") in ("样衣", "内销")
            and erp.value(row, "itemno", None) == ""
            and all(erp.value(row, key, None) is not None and
                    erp.decimal(erp.value(row, key) or "0") == 0
                    for key in ("bgNum", "BGAmount")))


def payment_header(main, plan):
    """Both ends derive the only permitted mixed-use remark independently."""
    if len(set(plan.get("purposes", []))) < 2:
        return main
    totals = defaultdict(Decimal)
    for row in plan["scope"]:
        totals[_purpose(plan, row)] += Decimal(row["pay"])
    old = main.get("Remark") or ""
    require(isinstance(old, str))
    suffix = f"内销 {totals['内销']:.2f} 元，退税候选 {totals['退税候选']:.2f} 元"
    text = old + (" " if old else "") + suffix
    require(len(text.encode("utf-16-le")) <= 2000, "付款单原备注过长，请核实。")
    return {**main, "Remark": text}


def _filtered_payables(session, actor, supplier, validate_page):
    import review_remote as review
    # Both edge adapters enforce the full query on every page. Only this
    # report supplies the status evidence used by _status_issues below.
    require(review.PAYABLES == 6086934)
    return review._query(session, actor, review.PAYABLES, [supplier], validate_page=validate_page)


def _status_issues(row):
    """Only for rows returned by _filtered_payables, never uploaded data."""
    import erp

    problems = set()
    # The fixed query selects 未对账 and excludes 已限制. The ERP may omit
    # DZType or return an empty xzzt. Missing and explicitly blank differ:
    # erp.value(..., None) returns None only when the column is absent.
    for field, code, allowed in (
        ("DZType", "reconciliation", (None, "未对账")),
        ("xzzt", "restriction", ("", "未限制", "否")),
    ):
        try:
            value = erp.value(row, field, None)
        except erp.Expired:
            raise
        except erp.Stop:
            problems.add(code + ".invalid")
            continue
        if value not in allowed:
            suffix = ".missing" if value is None else ".blank" if value == "" else ""
            problems.add(code + suffix)
    return problems


def _match_line(row, expected, supplier):
    import billing_remote as bill
    import erp
    import review_remote as review

    fresh = review._line(row)
    sample = not expected["item"]
    if sample:
        _sample_fields(row)
        for field in ("bgQty", "bgAmount"):
            fresh[field] = fresh[field] or "0"
    require(bill.same(erp.value(row, "CompanyName"), bill.COMPANY)
            and bill.same(erp.value(row, "SupplierName"), supplier)
            and fresh["currency"] in ("RMB", "CNY") and fresh["category"] in ("面料", "辅料"),
            "付款主体、供应商、采购类别或币种不符，请重新导出待应付。")
    require(not fresh["other"] and not _status_issues(row) and valid_id(fresh["source"]),
            "待应付已占用、已调整或状态和来源不完整，请重新核对。")
    require(all(bill.same(fresh[k], expected[field]) for k, field in (
                ("contract", "contract"), ("declaration", "declaration"), ("item", "item"),
                ("name" if sample else "bgName", "name"), ("unit" if sample else "bgUnit", "unit")))
            and all(erp.decimal(fresh[k]) == Decimal(expected[field]) for k, field in (
                ("qty", "qty"), ("bgQty", "bgQty"), ("bgAmount", "declared"),
                ("base", "base"), ("invoiced", "base")))
            and erp.decimal(fresh["outQty"]) > 0,
            "采购合同、报关信息、数量或原额已变化，请重新导出待应付。")
    return fresh


def _check_template(session, actor, heads):
    import billing_remote as bill
    import draft_remote as draft

    if heads:
        _, _, meta, child, _ = bill.payment_form(
            session, next(iter(heads.values())), actor, for_draft=True)
        draft._pp_template(meta, child)


def _same_amount(heads, plan):
    import billing_remote as bill
    return any(bill.money(h, "TotalMoney") == Decimal(plan["expected"]) for h in heads.values())


def _group_extra(extras, wanted, category):
    import erp
    return any((erp.norm(r["declaration"]), category) in extras for r in wanted.values() if r["item"])


def _remaining(extras, row):
    import billing_remote as bill
    import erp
    if (bill.same(erp.value(row, "CompanyName"), bill.COMPANY)
            and erp.value(row, "CurrencyName") in ("RMB", "CNY")):
        extras.add((erp.norm(erp.value(row, "InvoiceNo")), erp.value(row, "lx")))


def _check_heads(rows, plan):
    import billing_remote as bill
    import erp
    import review_remote as review

    heads = {}
    found = incomplete = False
    for row in rows:
        if not erp.value(row, "CompanyName") or not erp.value(row, "CurrencyName"):
            incomplete = True
            continue
        if not review._eligible(row, plan["supplier"]):
            continue
        heads[bill.ident(row)] = row
        try:
            if bill.money(row, "TotalMoney") == Decimal(plan["expected"]):
                found = True
        except erp.Expired:
            raise
        except (erp.Stop, ValueError, KeyError, TypeError, ArithmeticError):
            incomplete = True
    return heads, "found" if found else "unknown" if incomplete else "clear"


def _line_reasons(row, expected, supplier):
    """Explain a rejected match only. Never grant eligibility or return row contents."""
    import billing_remote as bill
    import erp

    reasons = set()

    def value(key, code=None):
        try:
            return erp.value(row, key, None)
        except erp.Expired:
            raise
        except erp.Stop:
            reasons.add(code + ".invalid" if code else "schema")
            return None

    def check(key, code, accepts):
        raw = value(key, code)
        if code + ".invalid" in reasons:
            return
        if raw is None:
            reasons.add(code + ".missing")
        elif not raw:
            reasons.add(code + ".blank")
        else:
            try:
                if not accepts(raw):
                    reasons.add(code)
            except erp.Expired:
                raise
            except (erp.Stop, ArithmeticError, ValueError):
                reasons.add(code + ".invalid")

    check("CompanyName", "company", lambda v: bill.same(v, bill.COMPANY))
    check("SupplierName", "supplier", lambda v: bill.same(v, supplier))
    check("CurrencyName", "currency", lambda v: v in ("RMB", "CNY"))
    check("lx", "category", lambda v: v in ("面料", "辅料"))
    reasons.update(_status_issues(row))
    check("SourceID", "source", valid_id)
    check("OutStoreNum", "outQty", lambda v: erp.decimal(v) > 0)
    if value("fpNo", "invoice"):
        reasons.add("invoice")
    if value("BillNo"):
        reasons.add("bill")
    for key in ("tzjg", "dycamt", "cdamtounts", "AdditionalPrice", "tzamount",
                "YFAmount", "PaidAmount", "PrePayAmount", "PayBankCharge"):
        if value(key, key):
            check(key, key, lambda v: erp.decimal(v) == 0)

    sample = not expected["item"]
    if sample:
        try:
            _sample_fields(row)
        except erp.Expired:
            raise
        except (erp.Stop, ValueError, ArithmeticError):
            reasons.add("sample")
    else:
        check("itemno", "item", lambda v: bill.same(v, expected["item"]))
    for key, field in (("PurContractNo", "contract"), ("InvoiceNo", "declaration"),
                       ("bgName", "name"), ("bgQtyUnit", "unit")):
        if sample and key in ("bgName", "bgQtyUnit") and not value(key):
            key = "CnName" if field == "name" else "QtyUnit"
        check(key, field, lambda v: bill.same(v, expected[field]))
    for key, code, field in (("kpNum", "qty", "qty"), ("GoodsAmount", "base", "base"),
                             ("kpamount", "invoiced", "base"), ("bgNum", "bgQty", "bgQty"),
                             ("BGAmount", "declared", "declared")):
        if not sample or code not in ("bgQty", "declared"):
            check(key, code, lambda v: erp.decimal(v) == Decimal(expected[field]))
    return reasons or {"schema"}


def check_plan(session, plan):
    """Report existing evidence only. Never reserve a source or issue a payment command."""
    import billing_remote as bill
    import confirmation
    import draft_action
    import erp
    import review_remote as review

    require(getattr(erp._exchange, "__module__", None) != erp.__name__)
    actor = confirmation.operator(session)
    supplier = plan["supplier"]
    result = dict(available=0, occupied=0, missing=0, changed=0, extra=False,
                  payables="unknown", permission="unknown", sameAmount="unknown")
    template = False
    try:
        rows = review._query(session, actor, bill.PAY_REPORT, [supplier])
        heads, result["sameAmount"] = _check_heads(rows, plan)
        _check_template(session, actor, heads)
        template = True
    except erp.Expired:
        raise
    except (erp.Stop, ValueError, KeyError, TypeError, ArithmeticError):
        pass  # Keep unknown fields explicit. The independent report can still succeed.

    grants = []

    def button(page):
        try:
            draft_action.check_generate_button(page)
            grants.append(True)
        except ValueError:
            grants.append(False)

    try:
        rows = _filtered_payables(session, actor, supplier, button)
    except erp.Expired:
        raise
    except (erp.Stop, ValueError, KeyError, TypeError, ArithmeticError):
        return result
    if grants and not all(grants):
        result["permission"] = "denied"
    elif grants and template:
        result["permission"] = "allowed"

    wanted = {r["id"]: r for r in plan["scope"]}
    seen, categories, extras = set(), set(), set()
    reasons = defaultdict(int)

    def explain(row, expected):
        result["changed"] += 1
        for code in _line_reasons(row, expected, supplier):
            reasons[code] += 1

    for row in rows:
        key = bill.ident(row)
        if key not in wanted:
            _remaining(extras, row)
            continue
        require(key not in seen)
        seen.add(key)
        if erp.value(row, "BillNo"):
            claimed = (re.fullmatch(r"PP[0-9]{7}", erp.value(row, "BillNo"))
                       and bill.same(erp.value(row, "CompanyName"), bill.COMPANY)
                       and bill.same(erp.value(row, "SupplierName"), supplier)
                       and erp.value(row, "CurrencyName") in ("RMB", "CNY"))
            if claimed:
                result["occupied"] += 1
            else:
                explain(row, wanted[key])
            continue
        try:
            fresh = _match_line(row, wanted[key], supplier)
        except erp.Expired:
            raise
        except (erp.Stop, ValueError, KeyError, TypeError, ArithmeticError):
            explain(row, wanted[key])
            continue
        categories.add((fresh["category"], fresh["currency"]))
        result["available"] += 1
    if reasons:
        result["reasons"] = dict(reasons)
    # The report excludes restricted or already reconciled items. Absence
    # alone cannot tell us which of those conditions applies.
    result.update(payables="checked", missing=len(wanted) - len(seen),
                  extra=len(categories) > 1 or any(_group_extra(extras, wanted, c) for c, _ in categories))
    return result


def _preflight(session, actor, plan):
    """Re-read every prerequisite at actual application time, even after a successful check."""
    import billing_remote as bill
    import draft_action
    import draft_remote as draft

    supplier = plan["supplier"]
    before = draft._pp_heads(session, actor, supplier)
    require(not _same_amount(before, plan), "已有同额货款申请，请先回查原单。")
    _check_template(session, actor, before)

    def check_button(page):
        try:
            draft_action.check_generate_button(page)
        except ValueError:
            raise PlanError("未取得待应付报表的生成付款单权限，请核实角色和表单。") from None

    current = _filtered_payables(session, actor, supplier, check_button)
    wanted = {r["id"]: r for r in plan["scope"]}
    selected = {}
    categories = set()
    extras = set()
    for row in current:
        key = bill.ident(row)
        if key not in wanted:
            _remaining(extras, row)
            continue
        expected = wanted[key]
        require(key not in selected)
        fresh = _match_line(row, expected, supplier)
        categories.add((fresh["category"], fresh["currency"]))
        selected[key] = dict(row=fresh, adjustment=expected["adjustment"], pay=expected["pay"])
    require(set(selected) == set(wanted), "所选待应付已占用或不在可用范围，请重新导出。")
    require(len(categories) == 1, "采购类别或币种不一致，请分批核对。")
    category, _ = next(iter(categories))
    require(not _group_extra(extras, wanted, category),
            "同一报关号还有未选待应付，请核实整组范围。")
    return before, dict(supplier=supplier, expected=plan["expected"],
                        domestic=plan["domestic"], selected=selected, plan=plan)


def pp_declared_matches(actual, source):
    """Only PP.BGAmount has scale 2. Never round the payable, cap or a value read from the PP."""
    return actual == source or actual == source.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def pp_unsubmitted(head, main):
    """In addition to the form reader's workflow checks, inspect both sets of status fields."""
    import billing_remote as bill
    import erp

    flags = {"wfisstart", "wfisfinish", "wfrunid", "wfprcsid",
             "cwdate", "fkdate", "kpdate", "kddate", "prepaymentid", "payableid"}
    return (bill.field(main, "Status") == "草拟"
            and all(v in (None, False, 0, "", "0") for record in (head, main)
                    for k, v in record.items() if k.casefold() in flags)
            and all(erp.decimal(erp.value(record, "PaidAmount") or "0") == 0
                    for record in (head, main)))


def pp_no_extras(row):
    import erp

    return all(erp.decimal(erp.value(row, k) or "0") == 0
               for k in ("AdditionalPrice", "YFAmount", "PaidAmount", "PrePayAmount", "PayBankCharge"))


def _changes(plan, main, rows):
    """Keep the engine's checks on all declared goods, including mixed PPs."""
    import billing_remote as bill
    import draft_remote as draft
    import erp
    selected = plan["selected"]
    docs = [bill.ident(row, "DocumentID") for row in rows]
    require(len(docs) == len(selected) and set(docs) == set(selected))
    ordinary = {k: v for k, v in selected.items() if v["row"]["item"]}
    regular = []
    changes = {}
    for key, row in zip(docs, rows, strict=True):
        expected = selected[key]["row"]
        require(pp_no_extras(row))
        if key in ordinary:
            require(bill.money(row, "bgNum") == erp.decimal(expected["bgQty"])
                    and pp_declared_matches(bill.money(row, "BGAmount"), erp.decimal(expected["bgAmount"])))
            regular.append(row)
            continue
        _sample_fields(row)
        require(bill.ident(row, "MainID") == bill.ident(main)
                and bill.ident(row, "SourceID") == expected["source"]
                and main["CurrencyName"] == expected["currency"]
                and row.get("lx") == main["PayType"] == expected["category"]
                and not erp.value(row, "fpNo")
                and bill.same(bill.field(row, "SupplierName"), plan["supplier"])
                and bill.same(bill.field(row, "companyname"), bill.COMPANY)
                and bill.field(row, "PurContractNo") == expected["contract"]
                and bill.field(row, "InvoiceNo") == expected["declaration"]
                and (erp.value(row, "bgName") or bill.field(row, "CnName")) == expected["name"]
                and (erp.value(row, "bgQtyUnit") or bill.field(row, "QtyUnit")) == expected["unit"]
                and all(bill.money(row, field) == erp.decimal(expected[name]) for field, name in (
                    ("cgGoodsAmount", "base"), ("kpNum", "qty"), ("OutStoreNum", "outQty"))))
        changes[bill.ident(row)] = selected[key]["adjustment"]
    if regular:
        changes.update(draft._pp_changes({**plan, "selected": ordinary}, main, regular))
    require(len(changes) == len(rows))
    return changes


def _verify(plan, packet, changes, remark):
    import billing_remote as bill
    import draft_remote as draft
    import erp
    head, main, rows, _, _ = packet
    require(pp_unsubmitted(head, main) and _changes(plan, main, rows) == changes)
    if all(v["row"]["item"] for v in plan["selected"].values()):
        draft._pp_verify(plan, packet, changes, remark, {})
        return
    # The original verifier requires a nonempty item number on every row.
    # For a sample PP check the same amounts without inventing an item.
    require(main.get("PaymentType") == "电汇" and (main.get("Remark") or "") == remark)
    total = Decimal(0)
    for row in rows:
        item = plan["selected"][bill.ident(row, "DocumentID")]
        amount = Decimal(item["pay"])
        require(erp.decimal(erp.value(row, "tzamount") or "0") == Decimal(item["adjustment"])
                and all(bill.money(row, k) == amount for k in ("PayAmount", "GoodsAmount", "kpamount")))
        total += amount
    require(total == Decimal(plan["expected"]) == bill.money(main, "TotalMoney") == bill.money(head, "TotalMoney")
            and (not erp.value(head, "PayAmount") or bill.money(head, "PayAmount") == total)
            and (not erp.value(head, "Totaltzamount")
                 or bill.money(head, "Totaltzamount") == sum(map(Decimal, changes.values()))))


def _save_once(session, actor, plan, pp, rid):
    import draft_action
    import draft_form
    import draft_remote as draft
    import invoice

    head, main, rows, meta, child = draft._pp_read(session, actor, plan, pp, rid)
    require(pp_unsubmitted(head, main))
    changes = _changes(plan, main, rows)
    header = payment_header(main, plan["plan"])
    payload = draft_form.build_payment_save(meta, child, header, rows, changes, plan["domestic"])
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
        _verify(plan, packet, changes, values["Remark"])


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
        if "existing" in plan:
            from .plan_existing import update
            return update(session, actor, plan)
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
            _changes(payment, main, rows)
            return dict(state="uncertain", pp=found,
                        message="生成回执缺失，已查到对应草拟单。未继续保存，请先回查原单。")
        pp, rid = draft._pp_locate(session, actor, payment, before, new_id)
        _save_once(session, actor, payment, pp, rid)
        return dict(state="draft", pp=pp, message="已保存并回查付款单草稿。")
    except Exception:
        return dict(state="uncertain", pp=pp,
                    message="未完整确认生成、保存或回查结果，请先核实原单及实票要求，勿重复生成。")
