"""Inspect one previously issued PP. Use only the existing private reader."""

from decimal import Decimal
import re

from .plan_draft import require


def _money(value):
    # Do not round away an ERP discrepancy or equate an empty header with zero.
    if value is None:
        return None
    require(abs(value) < 10**14 and value == value.quantize(Decimal(".01")))
    return format(value, ".2f")


def _matches(row, part, category):
    import billing_remote as bill
    import erp

    sample = not part["item"]
    name, unit = erp.value(row, "bgName"), erp.value(row, "bgQtyUnit")
    if sample:
        name = name or erp.value(row, "CnName")
        unit = unit or erp.value(row, "QtyUnit")
    if not (erp.value(row, "lx") == category and erp.value(row, "itemno", None) == part["item"]
            and bill.same(name, part["name"]) and bill.same(unit, part["unit"])
            and bill.same(erp.value(row, "PurContractNo"), part["contract"])
            and bill.same(erp.value(row, "InvoiceNo"), part["declaration"])):
        return False
    for field, key in (("cgGoodsAmount", "base"), ("kpNum", "qty"), ("bgNum", "bgQty"),
                       ("BGAmount", "declared"), ("tzamount", "adjustment"),
                       ("PayAmount", "pay"), ("GoodsAmount", "pay"), ("kpamount", "pay")):
        raw = erp.value(row, field, None)
        if raw == "" and sample and key in ("bgQty", "declared"):
            raw = "0"
        if not raw or erp.decimal(raw) != Decimal(part[key]):
            return False
    return all(erp.decimal(erp.value(row, k) or "0") == 0
               for k in ("AdditionalPrice", "YFAmount", "PaidAmount", "PrePayAmount", "PayBankCharge"))


def readback(session, plan, pp):
    import billing_remote as bill
    import confirmation
    import erp
    import review_remote as review

    require(type(pp) is str and re.fullmatch(r"PP[0-9]{7}", pp))
    require(getattr(erp._exchange, "__module__", None) != erp.__name__)
    actor = confirmation.operator(session)
    heads = bill.by_pp(session, pp, bill.PAY_REPORT, actor)
    require(len(heads) == 1 and review._eligible(heads[0], plan["supplier"]))
    head = heads[0]
    # This reader validates the operator, the header/report pair, child form,
    # MainID and unique row keys. A generated but unsaved PP can lack TotalMoney.
    main, rows, _, _, wf = bill.payment_form(session, head, actor, for_draft=True)
    require(bill.ident(main, "creatorId") == str(actor["userId"])
            and bill.field(main, "BillNo") == pp and 1 <= len(rows) <= 1000)
    category = bill.field(main, "PayType")
    require(category in ("面料", "辅料"))
    # Some ERP deployments use lower-case field names. Never classify a
    # started workflow or a paid document as a clean unsubmitted draft.
    flags = {"wfisstart", "wfisfinish", "wfrunid", "wfprcsid",
             "cwdate", "fkdate", "kpdate", "kddate", "prepaymentid", "payableid"}
    draft = (bill.field(main, "Status") == "草拟" and not wf.get("runObj") and not wf.get("wfCanProcess")
             and all(v in (None, False, 0, "", "0") for record in (head, main)
                     for k, v in record.items() if k.casefold() in flags)
             and all(erp.decimal(erp.value(record, "PaidAmount") or "0") == 0 for record in (head, main)))
    wanted = {part["id"]: part for part in plan["scope"]}
    seen = set()
    linked = mismatched = 0
    totals = {"PayAmount": Decimal(0), "tzamount": Decimal(0)}
    for row in rows:
        require(bill.same(bill.field(row, "SupplierName"), plan["supplier"])
                and bill.same(bill.field(row, "companyname"), bill.COMPANY))
        # PP child IDs and SourceID are not the payable ID. Count a link
        # independently of the amount, including on an unadjusted draft.
        doc = bill.ident(row, "DocumentID")
        require(doc not in seen)
        seen.add(doc)
        if doc in wanted:
            linked += 1
            if not _matches(row, wanted[doc], category):
                mismatched += 1
        for field, value in totals.items():
            raw = erp.value(row, field)
            totals[field] = value + erp.decimal(raw) if raw and value is not None else None
        if erp.decimal(erp.value(row, "PaidAmount") or "0") != 0:
            draft = False
    payment = erp.value(main, "PaymentType")
    header = erp.value(main, "TotalMoney")
    return dict(draft=draft, rows=len(rows), linked=linked, mismatched=mismatched,
                payment="wire" if payment == "电汇" else "other" if payment else "empty",
                header=_money(erp.decimal(header) if header else None),
                total=_money(totals["PayAmount"]), adjustment=_money(totals["tzamount"]))
