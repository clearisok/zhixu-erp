"""Only for the Next material worker, after a successful single-contract pair."""
from dataclasses import replace
import re
from time import monotonic

from .ainuoke_client import AinuokeClient, AinuokeClientError
from .contracts import REPORT_CATALOG
from .pagination import PAGE_SIZE, POLICY, row_multiset
from .selected_source_once import BudgetTransport, Refused, reject_secret_values
from .server_source import ProtectedTransport


# The two reports have different "all purchase states" views. Never accept a
# report, filter or view from the browser, nor download the unfiltered directory.
REPORTS = {"面料": (6086257, 5), "辅料": (6086259, 4)}
COMMON = ("id", "ExpContractNo", "SupplyType", "CnName", "CnColor", "QtyUnit", "TotalNum")
FABRIC = ("MenFu", "KeZhong")
FACTORY = ("StyleNo", "CnComposition", "createTime", "PurStatus", "remark",
           "StyleNum", "Num", "Lost", "PicNum")


class DemandView:
    def __init__(self, budget, report, view):
        self.budget, self.report, self.view = budget, report, view

    def request(self, **request):
        body = request["body"]
        if body["reportId"] != self.report or request["method"] != "POST":
            raise ValueError("demand_report")
        body["currentPage"] = 1
        body["sqlCdtn"]["viewId"] = self.view
        response = self.budget.request(**request)
        if response.get("reportId") != self.report:
            raise ValueError("demand_report")
        return response


def read_pair(base, budget, token, contract, kind, remaining):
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
        ids, rows = set(), []
        for r in page.rows:
            key = r.get("id")
            if (r.get("ExpContractNo") != contract or type(key) is not int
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
    return {"report": report, "rows": first}


def next_demands(data, capture, owner, started, transport=None):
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
    if not lines or any(r.get("ExpContractNo") != contract for r in lines):
        return []
    base = data["baseUrl"]
    remaining = POLICY["sourceRowLimit"] - capture["metrics"]["sourceRows"]
    budget = BudgetTransport(base, transport or ProtectedTransport(4 * 1024 * 1024),
                             monotonic, POLICY["reportRequestLimit"])
    budget.reports = capture["metrics"]["reportRequests"]
    budget.deadline = started + POLICY["timeoutMs"] / 1000 - 3
    budget.authenticated = True
    result = []
    for kind in REPORTS:
        if not any(r.get("lx") == kind for r in lines):
            continue
        try:
            report = read_pair(base, budget, owner.session.jwt_token, contract, kind, remaining)
        except (AinuokeClientError, ValueError, Refused):
            # Fail closed for supplemental evidence. No new login or retry loop.
            break
        reject_secret_values(report, [data["password"], owner.session.jwt_token])
        remaining -= 2 * len(report["rows"])
        result.append(report)
    return result
