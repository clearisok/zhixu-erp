"""Optional, same-window evidence for Next warehouse issues. No pricing fields."""
from collections import Counter, defaultdict
from datetime import date
from decimal import Decimal, InvalidOperation
import math
import os
import re
from time import monotonic
from uuid import UUID

from .ainuoke_client import AinuokeClient, AuthExpiredError
from .contracts import ReportDefinition
from .next_logistics import FixedReport
from .pagination import row_multiset
from .selected_source_once import reject_secret_values

DOMESTIC, EXPORT = "领料出库(国内)", "领料出库(出运)"
REPORT = {"面料": ("6086913", "InsideOrderNo"), "辅料": ("6086356", "StyleNo")}
COLUMNS = ("id billno fdate status instoreno purcontractno insideorderno styleno cnname cncolor "
           "qtyunit num num_dyc totalnum cylinderno productspec stylesizerule cktype").split()
SIZE = 750
BATCH = {"面料": 24, "辅料": 48}  # At most 48 conditions, including repeated CKType.


def text(x):
    return "" if x is None else str(x).strip()


def day(x):
    try:
        return date.fromisoformat(text(x)[:10]).isoformat()
    except ValueError:
        return ""


def definition(report):
    field = dict(REPORT.values())[report]
    return ReportDefinition("issues", report, "出库明细", "Next", "inside_order", field, "is")


def filters(body, pick, on, scopes=None):
    sql = body["sqlCdtn"]
    first, = sql["conditionList"]
    # Never append a single condition to an OR chain. Bind the same type
    # to each exact key, then prove the returned partition against all rows.
    conditions = []
    for i, scope in enumerate(scopes or [first["compareValue"]]):
        conditions.append(dict(first, conditionRelation="or" if i else "and", compareValue=scope))
        if pick:
            conditions.append(dict(first, fieldName="CKType", compareType="contains", compareValue=pick))
    if on:
        conditions.append(dict(first, fieldName="FDate", compareValue=on))
    return dict(body, sqlCdtn=dict(sql, conditionList=conditions))


def permitted(body):
    """Limit public attempts to the same fixed query shape, including retries."""
    from .contracts import build_report_request
    try:
        report = str(body["reportId"])
        cond = body["sqlCdtn"]["conditionList"]
        kind, field = next((kind, field) for kind, (code, field) in REPORT.items() if report == code)
        if not isinstance(cond, list) or not 1 <= len(cond) <= 48:
            return False
        scopes = [c["compareValue"] for c in cond if c["fieldName"] == field]
        if (not 0 < len(scopes) <= BATCH[kind] or
                any(not isinstance(v, str) or not 0 < len(v) <= 80 or v.strip() != v for v in scopes)
                or len(set(scopes)) != len(scopes)):
            return False
        pick = next((c["compareValue"] for c in cond if c["fieldName"] == "CKType"), "")
        on = next((c["compareValue"] for c in cond if c["fieldName"] == "FDate"), "")
        if pick and (report != "6086913" or pick not in (DOMESTIC, EXPORT)) or on and (len(scopes) != 1 or day(on) != on):
            return False
        request = build_report_request(definition(report), page=1, page_size=SIZE,
                                       query_context={"insideOrderNo": scopes[0]})
        return body == filters(request, pick, on, scopes)
    except (KeyError, TypeError, IndexError, ValueError, StopIteration):
        return False


class Query:
    def __init__(self, transport, scopes, pick, on):
        self.scopes = scopes
        self.transport, self.pick, self.on = transport, pick, on

    def request(self, **request):
        request["body"] = filters(request["body"], self.pick, self.on, self.scopes)
        return self.transport.request(**request)


def capture(request_id, materials, window, owner, data, budget, account):
    if (os.getenv("WEAVEOPS_NEXT_DOMESTIC_ISSUES") != "1" or not window or window.owner is not owner
            or not isinstance(request_id, str) or str(UUID(request_id, version=4)) != request_id):
        raise ValueError("ledger_identity")
    token, base = owner.session.jwt_token, data["baseUrl"]

    def check():
        if owner.stopped or not owner.valid() or owner.session.jwt_token != token:
            raise AuthExpiredError("auth_expired")
        if monotonic() >= window.expires:
            raise ValueError("ledger_limit")

    def read(report, scopes, on="", pick=""):
        # Always verify both the count and first page, including for large scopes.
        total = None
        result = []
        for _ in range(2):
            check()
            meter = budget()
            transport = Query(FixedReport(meter, report), scopes, pick, on)
            client = AinuokeClient(base_url=base, transport=transport, timeout_seconds=25, network_retries=2)
            try:
                page = client.read_report(definition(report), jwt_token=token, page=1, page_size=SIZE,
                                          query_context={"insideOrderNo": scopes[0]})
            finally:
                account(meter)
            if (page.page_index != 1 or page.page_size != SIZE or page.total < 0 or
                    len(page.rows) != min(SIZE, page.total)):
                raise ValueError("ledger_page")
            if total is not None and total != page.total:
                raise ValueError("ledger_changed")
            total = page.total
            records = []
            for raw in page.rows:
                fields = {k.lower(): v for k, v in raw.items() if k.lower() in COLUMNS}
                if len(fields) != sum(k.lower() in COLUMNS for k in raw):
                    raise ValueError("ledger_identity")
                if any(isinstance(v, (dict, list)) or isinstance(v, float) and not math.isfinite(v)
                       for v in fields.values()):
                    raise ValueError("ledger_page")
                if (text(fields.get(dict(REPORT.values())[report].lower())) not in scopes or
                        on and day(fields.get("fdate")) != on):
                    raise ValueError("ledger_identity")
                records.append(fields)
            reject_secret_values(records, [data["password"], token])
            result.append(records)
        if row_multiset(result[0]) != row_multiset(result[1]):
            raise ValueError("ledger_changed")
        return total, [{k: text(row.get(k)) for k in COLUMNS} for row in result[0]]

    def classified(kind, scopes, on, rows):
        if kind == "辅料" or not rows:
            return rows
        report = REPORT[kind][0]
        n, domestic = read(report, scopes, on, DOMESTIC)
        m, export = read(report, scopes, on, EXPORT)
        if n > SIZE or m > SIZE:
            return []
        # A missing/overlapping type for one key cannot certify that key or
        # invalidate a different key with its own complete, disjoint partition.
        def grouped(records):
            groups = defaultdict(list)
            for row in records:
                groups[row["insideorderno"]].append(row)
            return groups

        all_rows, local, sent = grouped(rows), grouped(domestic), grouped(export)
        verified = []
        for key in scopes:
            a, b = row_multiset(local[key]), row_multiset(sent[key])
            if a & b or a + b != row_multiset(all_rows[key]):
                continue
            for group, pick in ((local[key], DOMESTIC), (sent[key], EXPORT)):
                verified.extend(dict(r, cktype=pick if r["cktype"] in ("", pick) else "") for r in group)
        return verified

    def partitions(kind, scopes):
        report = REPORT[kind][0]
        total, first = read(report, scopes)
        if total <= SIZE:
            return [(scopes, "", first)]

        # Split only along disjoint, exact keys. Keep the raw projection
        # (before adding CKType) to prove coverage against every parent.
        parts = []
        if len(scopes) > 1:
            mid = len(scopes) // 2
            for keys in (scopes[:mid], scopes[mid:]):
                subset = partitions(kind, keys)
                if not subset:
                    return []
                parts.extend(subset)
        else:
            dates = {day(r["ckrq"]) for _, r in candidates[kind, scopes[0]]}
            if total > SIZE * len(dates):
                return []
            for on in sorted(dates):
                count, part = read(report, scopes, on)
                if not 0 < count <= SIZE:
                    return []
                parts.append((scopes, on, part))

        if sum(len(rows) for _, _, rows in parts) != total:
            return []
        if row_multiset(first) - row_multiset(row for _, _, rows in parts for row in rows):
            return []
        return parts

    check()
    candidates = defaultdict(list)
    visible = defaultdict(set)
    required = ("ckdh", "cgdh", "rkdh", "QtyUnit", "CnName")
    for index, values in enumerate(materials["rows"]):
        r = dict(zip(materials["fields"], values))
        kind, bill = r["lx"], r["ExpContractNo"]
        # Estimate volume using all distinct primary issue lines, including
        # already shipped lines. This hint never authorizes a query or a match.
        if kind in REPORT and text(r["ckmxid"]):
            key = text(r[REPORT[kind][1].lower()])
            visible[kind, key].add(text(r["ckmxid"]))
        if (kind not in REPORT or not all(re.fullmatch("[1-9][0-9]*", text(r[k]))
                                          for k in ("ckmxid", "cgmxid", "rkmxid", "id"))
                or not all(text(r[k]) for k in required) or text(r["cymxid"]) or text(r["cydh"])
                or text(r["cyrq"]) or r["CYNum"] not in (None, 0)
                or any(type(r[k]) not in (int, float) for k in ("OutStoreNum", "ckhdyc"))
                or not 0 < r["OutStoreNum"] <= r["ckhdyc"] <= 10**12):
            continue
        factory, style = text(r["insideorderno"]), text(r["styleno"])
        directory = window.lookup[bill]
        if (not factory or not style or factory != directory["inside"] or style != directory["style"]
                or not day(r["ckrq"]) or max(len(factory), len(style)) > 80):
            continue
        candidates[kind, factory if kind == "面料" else style].append((index, r))

    def packs(kind):
        keys = (scope for k, scope in candidates if k == kind)
        # First-fit decreasing avoids probing predictable overflows. The
        # report's actual total still controls every split and coverage check.
        bins = []
        for scope in sorted(keys, key=lambda k: (-len(visible[kind, k]), k)):
            estimate = len(visible[kind, scope])
            for group in bins:
                if len(group) < BATCH[kind] and estimate + sum(len(visible[kind, k]) for k in group) <= SIZE:
                    group.append(scope)
                    break
            else:
                bins.append([scope])
        return bins

    def batches():
        for kind, (_, field) in REPORT.items():
            for scopes in packs(kind):
                grouped = defaultdict(list)
                incomplete = set()
                for keys, on, part in partitions(kind, scopes):
                    verified = classified(kind, keys, on, part)
                    if on and len(verified) != len(part):
                        incomplete.add(keys[0])  # One missing day invalidates that whole key.
                    for row in verified:
                        grouped[row[field.lower()]].append(row)
                for scope in scopes:
                    if scope not in incomplete:
                        yield kind, candidates[kind, scope], grouped[scope]

    rows = []
    for kind, items, details in batches():
        by_bill = defaultdict(list)
        ids = Counter(d["id"] for d in details)
        reversals = set()
        for d in details:
            by_bill[d["billno"]].append(d)
            if any(d[k].startswith("-") for k in ("num", "num_dyc", "totalnum")):
                reversals.add((d["insideorderno"], d["purcontractno"], d["instoreno"], d["cnname"], d["cncolor"]))
        for index, r in items:
            matches = [d for d in by_bill[text(r["ckdh"])] if matches_issue(kind, r, d)]
            if len(matches) != 1:
                continue
            d, = matches
            source = (d["insideorderno"], d["purcontractno"], d["instoreno"], d["cnname"], d["cncolor"])
            if (source not in reversals and d["cktype"] == DOMESTIC and d["status"] == "生效" and d["id"]
                    and all(len(value) <= 500 for value in d.values())
                    and (kind == "面料" or ids[d["id"]] == 1)):
                rows.append([index, r["ExpContractNo"], text(r["ckmxid"]), REPORT[kind][0],
                             *(d[k] for k in COLUMNS)])
    check()
    return dict(version=1, requestId=request_id, rows=rows)


def matches_issue(kind, r, d):
    if kind == "辅料" and text(r["ckmxid"]) != d["id"]:
        return False
    pairs = (("insideorderno", "insideorderno"), ("styleno", "styleno"), ("CnName", "cnname"),
             ("cgdh", "purcontractno"), ("rkdh", "instoreno"), ("QtyUnit", "qtyunit"))
    if any(not d[b] or text(r[a]) != d[b] for a, b in pairs):
        return False
    if text(r["CnColor"]) != d["cncolor"] or day(r["ckrq"]) != day(d["fdate"]):
        return False
    try:
        numbers = [d[k] for k in ("num", "num_dyc", "totalnum")]
        if not all(re.fullmatch(r"[0-9]+(?:\.[0-9]{1,8})?", v) for v in numbers):
            return False
        n, e, total = map(Decimal, numbers)
        return (0 < n <= total <= 10**12 and n == Decimal(text(r["OutStoreNum"])) and
                total == Decimal(text(r["ckhdyc"])) and n + e == total)
    except (InvalidOperation, ValueError):
        return False
