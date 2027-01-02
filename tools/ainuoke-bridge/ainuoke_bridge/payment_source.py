"""Trace a single authorised payment through original form, VAT rows and contract IDs."""
import hashlib
import json
import re

from .edge_reads import require

# Original report editor accepts up to 80 characters. Never parse the suffix as an integer.
NUMBER = re.compile(r"PP[0-9]+")
CONTRACT = re.compile(r"[MF][0-9]{7,8}")


def valid_pp(pp):
    return type(pp) is str and len(pp) <= 80 and NUMBER.fullmatch(pp) is not None


def fingerprint(value):
    wire = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"),
                      allow_nan=False, default=str).encode()
    return hashlib.sha256(wire).hexdigest()


def report_request(report, pp, page):
    import erp
    import billing_remote as bill
    require(valid_pp(pp) and report in (bill.PAY_REPORT, erp.INVOICE))
    packet = erp.report_payload(erp.INVOICE, pp, page)
    packet["reportId"] = report
    where = packet["sqlCdtn"]
    where.update(targetId=report, entId=report)
    where["conditionList"][0].update(fieldName="BillNo", compareType="is")
    return packet


def by_pp(session, pp, report, profile):
    """Use the locked reader's paging/identity rules with an equality filter on both reports."""
    import erp
    import billing_remote as bill
    rows, seen, total = [], set(), None
    for page in range(1, erp.MAX_PAGES + 1):
        packet = report_request(report, pp, page)
        data = erp._exchange("POST", erp.REPORT_PATH, erp.auth_headers(session["token"]),
                             data=json.dumps(packet).encode())
        chunk, count = erp.page_rows(data, page)
        meta = data["reportObj"]
        require(data["reportId"] == meta["reportId"] == report and str(meta["systemId"]) == bill.SYSTEM
                and str(data["userId"]) == profile["userId"]
                and (report != bill.PAY_REPORT or meta["formId"] == bill.PAY_FORM)
                and (total is None or total == count) and count <= erp.MAX_PAGES * erp.SIZE)
        total = count
        for row in chunk:
            key = bill.ident(row)
            require(key not in seen and bill.field(row, "BillNo") == pp)
            rows.append(row)
            seen.add(key)
        if len(rows) == total:
            return rows
    raise ValueError("incomplete_pp")


def check_optional(row, key, expected):
    import erp
    actual = erp.value(row, key)
    require(not actual or actual == expected)


def check_links(row, owners):
    # A report and its original form may expose different subsets of these keys.
    # Neither may attribute the same declaration item to another purchase.
    for line in owners:
        check_optional(row, "PurContractNo", line["contract"])
        check_optional(row, "PurContractID", line["contractId"])


def vat_form(session, profile, row, pp, owners):
    import billing_remote as bill
    import erp
    import invoice
    record = {k: bill.field(row, v) for k, v in (
        ("业务行 ID", "id"), ("销售方", "SupplierName"), ("报关发票号", "InvoiceNo"),
        ("业务日期", "InvoiceDate"), ("数量", "kpNum"), ("含税金额", "KPAmount"))}
    current = invoice.read_form(session, record, actor=profile)["row"]
    check_links(current, owners)
    check_optional(current, "BillNo", pp)
    check_optional(current, "itemno", bill.field(row, "itemno"))
    check_optional(current, "CompanyName", bill.field(row, "CompanyName"))
    for label in ("KPAmount", "kpNum"):
        if erp.value(current, label):
            require(bill.money(row, label) == bill.money(current, label))
    require(bill.split_numbers(bill.field(row, "fpno")) == bill.split_numbers(bill.field(current, "fpNo")))
    raw = current.get("Attachment")
    if raw is None or (type(raw) is str and not raw.strip()):
        return [], fingerprint(current)
    require(type(raw) is str and len(raw) < 16384)
    paths = [s.strip() for s in raw.split(",")]
    require(len(paths) <= 60 and all(p.lower().endswith(".pdf") for p in paths))
    return paths, fingerprint(current)


def collect(pp, session):
    """Return only business evidence and indices. Locations live solely on this reader."""
    import erp
    import billing_remote as bill
    import confirmation
    import reader
    from .contract_files import facts
    from .edge_guard import account

    require(valid_pp(pp))
    profile = confirmation.operator(session)
    require(account(profile["userName"]) == session["account"])
    heads = by_pp(session, pp, bill.PAY_REPORT, profile)
    require(len(heads) == 1)
    head = heads[0]
    main, details = bill.payment_form(session, head, profile, with_header=True)
    require(bill.field(main, "BillNo") == pp)
    buyer, supplier = (bill.field(head, k) for k in ("CompanyName", "SupplierShortName"))
    header = dict(pp=pp, buyer=buyer, supplier=supplier, amount=bill.field(head, "TotalMoney"),
                  currency=bill.field(head, "CurrencyName"), status=bill.field(head, "Status"))
    # Preserve the original template's company, currency and approval restrictions.
    eligible = (head.get("wfIsFinish") is True and header["status"] == "生效"
                and main.get("wfIsFinish", True) is True and bill.same(buyer, bill.COMPANY)
                and header["currency"] in ("RMB", "CNY") and bill.money(head, "TotalMoney") > 0)
    files, indices, sizes = [], {}, {}
    versions = [profile["userId"], head, main, details]
    if eligible:
        bill.check_head(head)
        files.append(("payment", None))

    def attach(path, fid=None):
        require(type(path) is str and bill.FILE.fullmatch(path) and ".." not in path)
        ref = (path, fid)
        if ref not in indices:
            require(len(files) < 512)
            indices[ref] = len(files)
            files.append(ref)
        return indices[ref]

    def linked_file(row):
        path, fid = bill.field(row, "filePath"), bill.ident(row)
        idx = attach(path, fid)
        size = erp.value(row, "fileSize")
        if size:
            require(size.isascii() and size.isdigit() and 0 < int(size) < 2**32)
            require(sizes.setdefault(str(idx), int(size)) == int(size))
        return idx

    lines, contracts, vat = [], {}, []
    for row in details:
        check_optional(row, "BillNo", pp)
        check_optional(row, "CompanyName", buyer)
        code, key = (erp.value(row, k) for k in ("PurContractNo", "PurContractID"))
        valid = bill.same(erp.value(row, "SupplierName"), supplier)
        if not CONTRACT.fullmatch(code) or not re.fullmatch("[1-9][0-9]{0,15}", key):
            valid = False
        if valid:
            if code in contracts and contracts[code] != key:
                contracts[code] = None
            else:
                contracts[code] = key
        lines.append(dict(source=bill.ident(row), contract=code, contractId=key, valid=valid,
                          declaration=erp.value(row, "InvoiceNo"), item=erp.value(row, "itemno"),
                          name=erp.value(row, "BGName"), unit=erp.value(row, "bgQtyUnit"),
                          paid=erp.value(row, "PayAmount"),
                          amount=erp.value(row, "kpamount"), qty=erp.value(row, "kpNum")))
    # Only an unambiguous contract ID from a PP row may authorise an attachment.
    references = []
    for code, key in contracts.items():
        result = dict(code=code, files=[], problem="")
        references.append(result)
        try:
            require(key and list(contracts.values()).count(key) == 1)
            evidence = []
            report = facts(code, erp.contract_lookup(session, code, evidence=evidence, operator=profile))
            record = report["records"][0]
            require(record["业务状态"] == "生效" and record["主单 ID"] == key
                    and bill.same(record["供应商"], supplier) and len(evidence) <= 60
                    and len(evidence) == len(report["attachments"]))
            versions.append([record, evidence])
            if not evidence:
                result["problem"] = "合同实际附件为空"
            else:
                for f in evidence:
                    name = bill.field(f, "fileName")
                    printed = {m[1].upper() + m[2] for m in reader.CONTRACT.finditer(name)}
                    require(not printed or code in printed and printed.issubset(contracts))
                    # Two distinct revisions under one name must never be selected by order.
                    result["files"].append(linked_file(f))
                    result.setdefault("names", []).append(fingerprint(name.casefold()))
        except erp.Expired:
            raise
        except (ValueError, KeyError, TypeError, erp.Stop, ArithmeticError):
            result["problem"] = "合同主单、归属或附件清单无法核实"

    rows = by_pp(session, pp, erp.INVOICE, profile)
    versions.append(rows)
    for row in rows:
        declaration, item = erp.value(row, "InvoiceNo"), erp.value(row, "itemno")
        entry = dict(declaration=declaration, item=item, source=bill.ident(row), numbers=[], files=[],
                     qty=erp.value(row, "kpNum"), amount=erp.value(row, "KPAmount"),
                     unit=erp.value(row, "bgQtyUnit"), name=erp.value(row, "BGName"), problem="")
        vat.append(entry)
        try:
            owners = [line for line in lines if line["declaration"] == declaration and line["item"] == item]
            require(owners and all(line["valid"] for line in owners))
            check_links(row, owners)
            require(declaration and item and bill.same(bill.field(row, "SupplierName"), supplier)
                    and bill.same(bill.field(row, "CompanyName"), buyer))
            if not erp.value(row, "fpno"):
                entry["problem"] = "尚无实际增值税发票号"
                continue
            entry["numbers"] = bill.split_numbers(bill.field(row, "fpno"))
            if erp.value(row, "AttachmentStatus") != "已上传":
                entry["problem"] = "实票尚未确认上传"
                continue
            paths, version = vat_form(session, profile, row, pp, owners)
            if not paths:
                entry["problem"] = "报表标记已上传，开票表单无实际附件"
            versions.append(version)
            entry["files"] = [attach(path) for path in paths]
        except erp.Expired:
            raise
        except (ValueError, KeyError, TypeError, erp.Stop, ArithmeticError):
            entry["problem"] = "实票号、开票表单或附件归属无法核实"
    # A copy attached directly to the PP must agree with the linked originals.
    # It cannot substitute for a missing purchase attachment or supply a new association.
    direct = []
    try:
        entries = bill.payment_files(session, head)
        versions.append(entries)
        direct = [linked_file(entry) for entry in entries]
    except erp.Expired:
        raise
    except (ValueError, KeyError, TypeError, erp.Stop, ArithmeticError):
        direct = None
    packet = dict(header=header, lines=lines, contracts=references, vat=vat, eligible=eligible,
                  direct=direct, sizes=sizes,
                  count=len(files), version=fingerprint([versions, files]))
    return packet, files, head, profile
