"""Next tracking ledgers scoped to the latest verified material/contract pair."""
from dataclasses import replace
from time import monotonic

from .ainuoke_client import AinuokeClient, AuthExpiredError, AinuokeClientError
from .contracts import REPORT_CATALOG
from .pagination import row_multiset
from .selected_source_once import BudgetTransport, Refused, reject_secret_values
from .server_source import ProtectedTransport
from .next_logistics import FixedReport, MATERIAL, transport_problem

# Exact conditions only. Only material events linked back to the same order, kind
# and primary line are eligible downstream. Do not request prices or user fields.
BASE = "ExpContractNo id SupplyType CnName CnColor TotalNum QtyUnit createTime "
IN = "InsideOrderNo id Num TotalNum QtyUnit PurContractNo "
LEDGERS = {
    "6087051": (0, " ".join(MATERIAL)),
    "6086257": (5, BASE + "remark MenFu KeZhong"),
    "6086259": (4, BASE + "StyleSizeRule StyleColor"),
    "6087047": (0, "xshth id CnName cncolor SupplyType CnComposition TotalNum PartName"),
    "6086875": (0, IN + "FInStoreNo CylinderNo"),
    "6086354": (0, IN + "BillNo"),
    "6086930": (0, "ExpContractNo id BillNo lx Num qtyunit status"),
}


def allowed(dataset):
    if not dataset or dataset.get("report") != "6087051":
        return {}
    fields = dataset["fields"]
    scope = {}
    for row in dataset["rows"]:
        name = row[fields.index("ExpContractNo")]
        style = row[fields.index("insideorderno")]
        scope.setdefault(name, set())
        if style:
            scope[name].add(str(style))
    return scope


class Conditions:
    def __init__(self, fixed, view, identifiers):
        self.fixed, self.view, self.identifiers = fixed, view, identifiers

    def request(self, **request):
        # SDK retries reuse the body. Expand the original single condition
        # on private copies so a retry keeps the exact same group and page.
        body = request["body"] = dict(request["body"])
        sql = body["sqlCdtn"] = dict(body["sqlCdtn"])
        if self.view:
            sql["viewId"] = self.view
            body["currentPage"] = sql["currentPage"]
        first, = sql["conditionList"]
        sql["conditionList"] = [
            dict(first, conditionRelation="or" if i else "and", compareValue=v)
            for i, v in enumerate(self.identifiers)]
        return self.fixed.request(**request)


def read_ledger(spec, active, data, owner, started, transport=None, trace=None):
    if not isinstance(spec, dict) or set(spec) != {"report", "contracts"}:
        raise ValueError("ledger_scope")
    report, contracts = spec["report"], spec["contracts"]
    if (report not in LEDGERS or not isinstance(contracts, list) or not 0 < len(contracts) <= 1400
            or any(not isinstance(k, str) or k not in active for k in contracts)
            or len(set(contracts)) != len(contracts) or not owner.valid() or owner.stopped):
        raise ValueError("ledger_scope")
    view, columns = LEDGERS[report]
    fields = columns.split()
    column = fields[0]
    values = sorted(set(contracts) if column != "InsideOrderNo" else
                    {s for k in contracts for s in active[k]})
    if not values or any(not v.strip() or len(v) > 120 for v in values):
        raise ValueError("ledger_key")
    definition = replace(REPORT_CATALOG["material_contract_statistics"], report_id=report,
                         query_field=column, query_compare_type="is",
                         query_flow_name="[内层]" if report == "6087051" or view or column == "InsideOrderNo" else None)
    base = data["baseUrl"]
    token = owner.session.jwt_token
    raw = transport or ProtectedTransport(4 * 1024 * 1024)
    traffic = requests = 0

    def read(ids):
        nonlocal traffic, requests
        rows, expected, seen = [], None, set()
        size = 750
        for page in range(1, 101):
            if trace is not None:
                trace.update(page=page, pageSize=size)
            # Protect each page with the existing report and response bounds.
            budget = BudgetTransport(base, raw, monotonic, min(3, 420 - requests))
            budget.deadline, budget.authenticated = started + 300, True
            tr = Conditions(FixedReport(budget, report), view, ids)
            client = AinuokeClient(base_url=base, transport=tr, timeout_seconds=25, network_retries=2)
            part = client.read_report(definition, jwt_token=token, page=page, page_size=size,
                                      query_context={"salesContractNo": ids[0]})
            traffic += budget.bytes
            requests += budget.reports
            if expected is None:
                expected = part.total
            if (part.total != expected or not 0 <= expected <= 100 * size or
                    part.page_index != page or part.page_size != size or
                    len(part.rows) != min(size, expected - len(rows)) or traffic > 256 * 1024 * 1024):
                raise ValueError("ledger_page")
            block = [[r.get(k) for k in fields] for r in part.rows]
            if any(r[0] not in ids or not r[1] for r in block):
                raise ValueError("ledger_identity")
            reject_secret_values(block, [data["password"], token])
            key = frozenset(row_multiset(block).items())
            if key in seen:
                raise ValueError("ledger_repeat")
            seen.add(key)
            rows.extend(block)
            if len(rows) == expected:
                return rows
        raise ValueError("ledger_limit")

    try:
        result = []
        for start in range(0, len(values), 48):
            if trace is not None:
                trace.update(group=start // 48 + 1)
            ids = values[start:start + 48]
            # Retry just a moving window once within the same time and byte budget.
            # Both accepted copies must be fresh, complete and equal.
            for attempt in range(2):
                try:
                    batch = read(ids)
                    if row_multiset(batch) != row_multiset(read(ids)):
                        raise ValueError("ledger_changed")
                    break
                except ValueError as exc:
                    if attempt or str(exc) not in {"ledger_changed", "ledger_page"}:
                        raise
            result.extend(batch)
            if len(result) > 100000:
                raise ValueError("ledger_limit")
        return dict(report=report, fields=fields, rows=result)
    except AuthExpiredError:
        owner.stop()
        return dict(problem="auth_expired")
    except (ValueError, Refused, AinuokeClientError) as exc:
        problem = transport_problem(exc)
        if problem:
            return dict(problem=problem)
        reason = exc.code if isinstance(exc, Refused) else str(exc)
        return dict(problem="logistics_" + reason if reason in {
            "ledger_changed", "ledger_page", "ledger_identity", "ledger_repeat", "ledger_limit"
        } else "logistics_ledger_read")
