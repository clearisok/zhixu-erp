"""Only for the Next material worker, after a successful single-contract pair."""
from dataclasses import replace
import re
from time import monotonic

from .ainuoke_client import AinuokeClient, AinuokeClientError
from .capture_failure import CaptureFault
from .contracts import REPORT_CATALOG
from .next_logistics import FixedReport, transport_problem
from .pagination import PAGE_SIZE, POLICY, row_multiset
from .selected_source_once import BudgetTransport, Refused, next_contract_no, reject_secret_values
from .server_source import ProtectedTransport


# The two reports have different "all purchase states" views. Never accept a
# report, filter or view from the browser, nor download the unfiltered directory.
REPORTS = {"面料": (6086257, 5), "辅料": (6086259, 4)}
COMMON = ("id", "ExpContractNo", "SupplyType", "CnName", "CnColor", "QtyUnit", "TotalNum")
FABRIC = ("MenFu", "KeZhong")
FACTORY = ("StyleNo", "CnComposition", "createTime", "PurStatus", "remark",
           "StyleNum", "Num", "Lost", "PicNum")


class ExactContract:
    """Keep the logical query canonical and put only the verified source value on the wire."""
    def __init__(self, transport, numbers):
        self.transport, self.numbers = transport, numbers

    def request(self, **request):
        body = request["body"]
        if request["method"] == "POST" and body["reportId"] in (6087105, 6087051, 6086257, 6086259):
            sql = body["sqlCdtn"]
            condition, = sql["conditionList"]
            key = condition["compareValue"]
            raw = self.numbers.get(key)
            field = "BillNo" if body["reportId"] == 6087105 else "ExpContractNo"
            if not raw or next_contract_no(raw) != key or condition["fieldName"] != field:
                raise Refused("selected_source_query_refused")
            if len(raw) > 120:
                raise Refused("report_contract_key")
            exact = dict(condition, compareType="is", compareValue=raw)
            request["body"] = dict(body, sqlCdtn=dict(sql, conditionList=[exact]))
        return self.transport.request(**request)


class DemandView:
    def __init__(self, budget, report, view):
        self.budget, self.report, self.view = budget, report, view

    def request(self, **request):
        body = request["body"]
        if body["reportId"] != self.report or request["method"] != "POST":
            raise ValueError("demand_report")
        body["currentPage"] = 1
        body["sqlCdtn"]["viewId"] = self.view
        return FixedReport(self.budget, self.report).request(**request)


def read_pair(base, budget, token, contract, kind, remaining, *, exact=False):
    report, view = REPORTS[kind]
    definition = replace(REPORT_CATALOG["material_contract_statistics"],
                         report_id=str(report), query_compare_type="is")
    client = AinuokeClient(base_url=base, transport=DemandView(budget, report, view),
                           timeout_seconds=15, network_retries=0)
    # Require one complete result twice. Never splice pages from a changing set.
    first = None
    for _ in range(2):
        if remaining < PAGE_SIZE:
            raise ValueError("demand_limit")
        page = client.read_report(definition, jwt_token=token, page=1, page_size=PAGE_SIZE,
                                  query_context={"salesContractNo": contract})
        if not 0 < page.total == len(page.rows) <= PAGE_SIZE:
            raise ValueError("demand_paging")
        remaining -= page.total
        if exact:
            aliases = {r.get("ExpContractNo") for r in page.rows if isinstance(r.get("ExpContractNo"), str)
                       and next_contract_no(r["ExpContractNo"])}
            if len(aliases) > 1 or any(next_contract_no(v) != contract for v in aliases):
                raise Refused("source_scope_mismatch")
        ids, rows = set(), []
        for r in page.rows:
            key = r.get("id")
            bill = next_contract_no(r.get("ExpContractNo")) if exact else r.get("ExpContractNo")
            if (bill != contract or type(key) is not int
                    or key <= 0 or key in ids):
                raise ValueError("demand_identity")
            ids.add(key)
            fields = COMMON + (FABRIC if kind == "面料" else ("ProductSpec",))
            if kind == "面料" and r.get("SupplyType") == "厂供":
                fields += FACTORY
            rows.append({field: r.get(field) for field in fields})
        if first is not None and row_multiset(first) != row_multiset(rows):
            raise ValueError("demand_changed")
        first = rows
    if exact:
        for row in first:
            row["ExpContractNo"] = contract
    return {"report": report, "rows": first}


def next_demands(data, capture, owner, started, transport=None, *, numbers=None):
    if (data.get("mode") != "catalog-contracts" or len(data["contracts"]) != 1
            or data.get("materialReport") != "6087051"
            or not re.fullmatch(r"[A-Z0-9][A-Z0-9/._-]{0,79}", data["contracts"][0])):
        raise ValueError("invalid_demand_scope")
    contract = data["contracts"][0]
    if (capture["result"] != "complete" or capture["contractFailures"] or not owner.valid()
            or capture["selectedContracts"] != [contract]):
        return []
    primary = [read for read in capture["reads"] if read["reportId"] == "6087051"
               and read["contract"] == contract and read["phase"] == "primary"]
    if len(primary) != 1 or primary[0]["outcome"] != "complete":
        return []
    lines = [r["values"] for p in primary[0]["pages"] for r in p["rows"]]
    exact = numbers is not None
    if not lines or any((next_contract_no(r.get("ExpContractNo")) if exact else r.get("ExpContractNo")) != contract for r in lines):
        return []
    base = data["baseUrl"]
    remaining = POLICY["sourceRowLimit"] - capture["metrics"]["sourceRows"]
    raw = transport or ProtectedTransport(4 * 1024 * 1024)
    budget = BudgetTransport(base, ExactContract(raw, numbers) if exact else raw, monotonic, POLICY["reportRequestLimit"])
    budget.reports = capture["metrics"]["reportRequests"]
    budget.deadline = started + POLICY["timeoutMs"] / 1000 - 3
    budget.authenticated = True
    result = []
    for kind in REPORTS:
        if not any(r.get("lx") == kind for r in lines):
            continue
        try:
            report = read_pair(base, budget, owner.session.jwt_token, contract, kind, remaining, exact=exact)
            reject_secret_values(report, [data["password"], owner.session.jwt_token])
        except (AinuokeClientError, ValueError, Refused) as exc:
            problem = transport_problem(exc) or getattr(exc, "code", None)
            if problem in {"auth_expired", "source_tls_untrusted", "selected_source_secret_reflection",
                           "source_scope_mismatch", "selected_source_query_refused", "invalid_credential"}:
                raise CaptureFault(problem, "SOURCE", "DEMAND.SCOPE", retryable=False) from None
            # Fail closed for supplemental evidence. No new login or retry loop.
            break
        remaining -= 2 * len(report["rows"])
        result.append(report)
    return result
