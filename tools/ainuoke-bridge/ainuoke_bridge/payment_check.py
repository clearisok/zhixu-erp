"""Payment evidence in the personal interpreter. Never infer a link from price or supplier."""
from collections import defaultdict
from decimal import Decimal, localcontext
import hashlib
import re

from .payment_source import fingerprint, valid_pp
from .edge_reads import require


def amount(value, *, quantity=False):
    import erp
    try:
        number = erp.decimal(value)
    except erp.Stop:
        raise ValueError("invalid_decimal") from None
    require(0 < number < 10**14 and number.as_tuple().exponent >= -14)
    if not quantity:
        require(number * 100 % 1 == 0)
    return number


def allocations(lines, records, total, issue):
    """Match only PP-bound declaration + item groups, preserving the actual payment on each row."""
    expected, actual = defaultdict(list), defaultdict(list)
    paid, complete = Decimal(0), True
    for n, line in enumerate(lines, 1):
        code = line["contract"]
        if not line["valid"]:
            issue("contract", code, "合同主键、编号或供应商不符", [n])
        key = (line["declaration"], line["item"])
        if not all(key):
            issue("declaration", "", "缺少报关发票号或项号", [n])
        else:
            expected[key].append(n)
        try:
            paid += amount(line["paid"])
        except (ValueError, ArithmeticError):
            complete = False
            issue("line", "", "本次付款金额缺失或精度异常", [n])
    if not complete or not lines:
        issue("payment", "", "无法核实付款明细合计")
    elif paid != total:
        issue("payment", "", "本次付款明细合计与申请金额不一致")
    for row in records:
        key = (row["declaration"], row["item"])
        actual[key].append(row)
        if key not in expected:
            issue("declaration", " / ".join(key), "开票行无法关联本单付款明细")
    for key, positions in expected.items():
        vat = actual.get(key, [])
        if not vat:
            issue("declaration", " / ".join(key), "未取到报关项对应的实票记录", positions)
            continue
        groups = {tuple(sorted(v["numbers"])) for v in vat}
        if len(positions) > 1 and (len(groups) > 1 or any(len(group) > 1 for group in groups)):
            issue("declaration", " / ".join(key), "同一报关项存在多组票号，无法确定逐行分配", positions)
            continue
        numbers = list(dict.fromkeys(number for v in vat for number in v["numbers"]))
        for n in positions:
            lines[n - 1]["numbers"] = numbers
        try:
            for field in ("amount", "qty"):
                def parts(rows):
                    return sum(amount(r[field], quantity=field == "qty") for r in rows)
                require(parts(lines[n - 1] for n in positions) == parts(vat))
        except (ValueError, ArithmeticError):
            issue("declaration", " / ".join(key), "报关项的分配金额或开票数量无法核平", positions)
    return format(paid, ".2f") if complete and lines else None


def inspect_file(path, kind, pp, codes=()):
    import pymupdf as pdf
    import reader
    import billing_attachments as documents
    raw = path.read_bytes()
    if kind in ("invoice", "payment"):
        require(raw.startswith(b"%PDF-"))
    data = documents.to_pdf(raw)
    if data != raw:
        path.write_bytes(data)
    stamp = hashlib.sha256()
    printed = set()
    with pdf.open(path) as doc:
        require(not doc.is_form_pdf)
        for page in doc:
            require(0 < page.rect.width <= 14400 and 0 < page.rect.height <= 14400)
            # Force a bounded decode of every page. Check the printed payment content,
            # not the export UUID, PDF creation time or random cross-reference IDs.
            scale = min(1.5, 1500 / max(page.rect.width, page.rect.height))
            pix = page.get_pixmap(matrix=pdf.Matrix(scale, scale), alpha=False)
            require(not pix.is_unicolor)
            text = page.get_text()
            require(all(ref.upper() == pp for ref in re.findall(r"(?<![A-Za-z0-9])PP[0-9]+", text, re.I)))
            stamp.update(text.encode())
            stamp.update(pix.samples_mv)
            if kind in ("payment", "contract"):
                printed.update(m[1].upper() + m[2] for m in reader.CONTRACT.finditer(text))
                require(printed.issubset(codes))
    if kind == "contract":
        require(documents.attachment_type(path) == "contract")
        require(not printed or printed == set(codes))
    return stamp.hexdigest() if kind == "payment" else hashlib.sha256(raw).hexdigest()


def verify(data, paths):
    # Keep 14-place quantities exact even across a full multi-page report.
    with localcontext() as context:
        context.prec = 42
        return _verify(data, paths)


def _verify(data, paths):
    import billing_checks as checks
    import billing_attachments as documents
    import erp
    import pymupdf as pdf
    header, vat = data["header"], data["vat"]
    require(valid_pp(header["pp"]) and len(paths) == data["count"])
    errors, stamps = [], {}
    lines = [dict(r, numbers=[]) for r in data["lines"]]
    by_contract, by_item = defaultdict(list), defaultdict(list)
    for n, r in enumerate(lines, 1):
        by_contract[r["contract"]].append(n)
        by_item[(r["declaration"], r["item"])].append(n)

    def issue(kind, ref, reason, positions=()):
        item = dict(kind=kind, ref=ref, reason=reason, lines=list(positions))
        if item not in errors:
            errors.append(item)

    try:
        total = amount(header["amount"])
    except (ValueError, ArithmeticError, erp.Stop):
        total = None
        issue("payment", header["pp"], "申请金额无效，请核实原单")
    subtotal = allocations(lines, vat, total, issue)
    invalid = (ValueError, TypeError, KeyError, OSError, ArithmeticError, RuntimeError,
               IndexError, erp.Stop, pdf.mupdf.FzErrorBase)
    raw = dict(header, contract_ids=list(by_contract))
    if not data["eligible"]:
        issue("payment", header["pp"], "需核实申请生效、审批完成、主体与币种")
    else:
        try:
            require(paths[0])
            raw["payment"] = paths[0]
            stamps[0] = inspect_file(paths[0], "payment", header["pp"], by_contract)
            checks._payment(raw, total)
        except invalid:
            issue("payment", header["pp"], "原付款申请单不可读或单号、合同、抬头、金额不符")

    # A shared physical scan may be bound to several contracts. Reject a printed
    # contract number that has no matching owner in the verified attachment lists.
    contracts, refs, names = [], defaultdict(set), defaultdict(set)
    for contract in data["contracts"]:
        code = contract["code"]
        if contract["problem"] or not contract["files"]:
            issue("contract", code, contract["problem"] or "缺少采购合同原件", by_contract[code])
        for index, name in zip(contract["files"], contract.get("names", []), strict=True):
            refs[index].add(code)
            names[code, name].add(index)
    contents = defaultdict(set)
    for index, keys in refs.items():
        if paths[index]:
            with paths[index].open("rb") as stream:
                contents[hashlib.file_digest(stream, "sha256").digest()].update(keys)
    scanned = {}
    for index, keys in refs.items():
        try:
            path = paths[index]
            require(path)
            digest = hashlib.sha256(path.read_bytes()).digest()
            if digest not in scanned:
                scanned[digest] = path, inspect_file(path, "contract", header["pp"], contents[digest])
            path, stamps[index] = scanned[digest]
            for code in sorted(keys):
                contracts.append(dict(id=code, path=path))
            checks._contracts(dict(contract_ids=sorted(keys), contracts=contracts[-len(keys):]))
        except invalid:
            for code in sorted(keys):
                issue("contract", code, "合同原件无法读取、文件类型或编号不符", by_contract[code])
    for (code, _), indices in names.items():
        if len({stamps.get(i) for i in indices}) > 1:
            issue("contract", code, "同名合同附件存在不同版本", by_contract[code])
    if (not by_contract or set(by_contract) != {r["id"] for r in contracts}) and not any(
            e["kind"] == "contract" for e in errors):
        issue("contract", "", "采购合同原件未覆盖全部明细")

    tickets, ownership, groups, cache = {}, {}, defaultdict(list), {}
    for record in vat:
        positions = by_item[record["declaration"], record["item"]]
        numbers = tuple(sorted(record["numbers"]))
        ref = "、".join(numbers) or " / ".join([record["declaration"], record["item"]])
        if record["problem"] or not numbers or not record["files"]:
            issue("invoice" if numbers else "declaration", ref,
                  record["problem"] or "缺少实票号或实际附件", positions)
            continue
        groups[numbers].append(record)
        for number in numbers:
            if ownership.setdefault(number, numbers) != numbers:
                issue("invoice", number, "同一实票出现不同分配组合", positions)
        found = set()
        for index in record["files"]:
            try:
                path = paths[index]
                require(path)
                if index not in cache:
                    stamps[index] = inspect_file(path, "invoice", header["pp"])
                    cache[index] = checks._invoice(path, raw)
                ticket = cache[index]
                number = ticket["number"]
                require(number in numbers)
                if number in tickets and tickets[number]["stamp"] != stamps[index]:
                    issue("invoice", number, "同一票号存在不同版本", positions)
                tickets[number] = dict(ticket, path=path, stamp=stamps[index])
                found.add(number)
            except invalid:
                issue("invoice", ref, "实票原件不可读，或票号、购销主体、金额不符", positions)
        for number in sorted(set(numbers) - found):
            issue("invoice", number, "未取得对应实票原件", positions)
    for numbers, records in groups.items():
        positions = sorted({n for r in records for n in by_item[r["declaration"], r["item"]]})
        try:
            if any(n not in tickets for n in numbers):
                continue  # Already listed the missing originals. No totals can be compared.
            parts = [tickets[n] for n in numbers]
            require(sum(amount(r["amount"]) for r in records) == sum(amount(t["total"]) for t in parts))
            reasons = []
            checks._compare(records, [item for t in parts for item in t["items"]], reasons)
            for reason in reasons:
                issue("invoice", "、".join(numbers), reason, positions)
        except invalid:
            issue("invoice", "、".join(numbers), "实票价税合计与分配明细未核平", positions)
    try:
        require(vat and sum(amount(r["amount"]) for r in vat) == total)
    except invalid:
        issue("invoice", "", "实票分配合计与申请金额未核平")
    if data["direct"] is None:
        issue("payment", header["pp"], "付款申请单随附清单无法核实")
    originals = set(stamps.values())
    for i, index in enumerate(data["direct"] or [], 1):
        try:
            path = paths[index]
            require(path)
            if index not in stamps:
                stamps[index] = inspect_file(path, "direct", header["pp"])
            # Recognised bank receipts are outside the two print sets. A conflicting
            # version, even with the same PP and amount, requires a human check.
            require(stamps[index] in originals or documents.attachment_type(path) == "receipt")
        except invalid:
            issue("payment", f"随单附件 {i}", "随单原件无法读取或与关联附件的归属、版本不一致")
    view = dict(header=header, lines=[{k: v for k, v in line.items() if k not in ("valid", "contractId")}
                                     for line in lines], subtotal=subtotal, issues=errors,
                complete=not errors,
                contractCount=len({r["id"] for r in contracts}), invoiceCount=len(tickets))
    if errors:
        return view, None, None
    require(data["eligible"] and contracts and tickets and len(stamps) == len(paths))
    output = dict(header, payment=raw["payment"], contracts=contracts,
                  invoices=[dict(number=n, path=t["path"]) for n, t in tickets.items()])
    return view, output, fingerprint([data, stamps])
