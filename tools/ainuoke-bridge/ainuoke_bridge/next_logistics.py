"""Fixed Next reports. Only an existing discovery session can read them."""
from dataclasses import replace
from time import monotonic
from .ainuoke_client import AinuokeClient, AuthExpiredError, AinuokeClientError, NetworkAinuokeError
from .contracts import REPORT_CATALOG
from .pagination import row_multiset
from .selected_source_once import BudgetTransport, Refused, reject_secret_values
from .server_source import ProtectedTransport

MATERIAL = ("ExpContractNo id lx insideorderno styleno GoodsNo CnName CnColor "
            "CnComposition ProductSpec SupplyType QtyUnit TotalNum SupplierName "
            "cgmxid cgnum rkmxid rknum ckmxid ckdh ckrq OutStoreNum "
            "cymxid cydh cyrq CYNum TransType Brand StyleColor MenFu KeZhong "
            "cgdh cgrq cgjq InStorageNum rkdh rkrq ckhdyc StyleColorcy Num Lost").split()
INVOICE = "ckbillno cybillno invoiceno lx itemno".split()
REPORTS = {"materials": ("6087051", MATERIAL, 500),
           "invoices": ("6087119", INVOICE, 1000),
           "declarations": ("6086020", ["BillNo", "InvoiceNo"], 300)}


class FixedReport:
    def __init__(self, budget, report):
        self.budget, self.report = budget, int(report)

    def request(self, **request):
        if request["method"] != "POST" or request["body"]["reportId"] != self.report:
            raise ValueError("logistics_report")
        try:
            response = self.budget.request(**request)
        except NetworkAinuokeError as exc:
            # Do not let the SDK repeat a denied or untrusted request.
            reason = transport_problem(exc)
            if reason in ('source_tls_untrusted', 'auth_expired'):
                raise Refused(reason) from None
            raise
        nested = response.get("reObj")
        if str(response.get("code")) == "403" or (isinstance(nested, dict) and str(nested.get("code")) == "403"):
            raise Refused("auth_expired")
        if str(response.get("reportId")) != str(self.report) and not self.budget.explicit_session_expired:
            raise ValueError("logistics_report")
        return response


def transport_problem(error):
    if isinstance(error, AuthExpiredError):
        return "auth_expired"
    if isinstance(error, Refused) and error.code in (
            'selected_source_secret_reflection', 'selected_source_timeout', 'source_tls_untrusted', 'auth_expired'):
        return error.code
    if isinstance(error, NetworkAinuokeError):
        kind = getattr(error, 'transport_category', None)
        status = getattr(error, 'http_status', None)
        if kind == 'tls_error':
            return 'source_tls_untrusted'
        if status in (401, 403):
            return 'auth_expired'
        if (kind in ('timeout', 'dns_error', 'connection_refused', 'connection_reset', 'network_error')
                or kind == 'http_error' and (status == 429 or isinstance(status, int) and 500 <= status < 600)):
            return 'logistics_transport'
    return None


def read_pair(name, data, owner, started, transport=None, trace=None):
    report, fields, size = REPORTS[name]
    if owner.stopped:
        raise ValueError("logistics_requires_session")
    if not owner.valid():
        return dict(problem="auth_expired")
    raw = transport or ProtectedTransport(4 * 1024 * 1024)
    definition = replace(REPORT_CATALOG["order_discovery"], report_id=report)
    base = data["baseUrl"]
    token = owner.session.jwt_token
    deadline = started + 300
    traffic = 0

    def one_pass():
        nonlocal traffic
        result, expected, seen = [], None, set()
        for page in range(1, 101):
            if trace is not None:
                trace.update(page=page, pageSize=size)
            # Each page remains bounded by the same protected transport.
            budget = BudgetTransport(base, raw, monotonic, 3)
            budget.deadline, budget.authenticated = deadline, True
            client = AinuokeClient(base_url=base, transport=FixedReport(budget, report),
                                   timeout_seconds=25, network_retries=2)
            data_page = client.read_report(definition, jwt_token=token, page=page,
                                           page_size=size, query_context={})
            traffic += budget.bytes
            if expected is None:
                expected = data_page.total
            if (traffic > 256 * 1024 * 1024 or not 0 < expected <= 100 * size
                    or data_page.total != expected or data_page.page_index != page
                    or data_page.page_size != size
                    or len(data_page.rows) != min(size, expected - len(result))):
                raise ValueError("logistics_page")
            rows = [[v.get(key) for key in fields] for v in data_page.rows]
            if any(not all(v[:3]) if name == "materials" else not v[0] for v in rows):
                raise ValueError("logistics_identity")
            reject_secret_values(rows, [data["password"], token])
            page_key = frozenset(row_multiset(rows).items())
            if page_key in seen:
                raise ValueError("logistics_repeat")
            seen.add(page_key)
            result.extend(rows)
            if len(result) == expected:
                return result
        raise ValueError("logistics_limit")

    try:
        first = one_pass()
        if row_multiset(first) != row_multiset(one_pass()):
            raise ValueError("logistics_changed")
        if name == "declarations":
            bills = {str(bill).strip() for bill, _ in first}
            if (len(bills) != len(first) or "" in bills
                    or not any(str(n or "").strip() for _, n in first)):
                raise ValueError("logistics_identity")
        return dict(report=report, rows=first, fields=fields)
    except AuthExpiredError:
        owner.stop()
        return dict(problem="auth_expired")
    except (ValueError, AinuokeClientError, Refused) as exc:
        problem = transport_problem(exc)
        if problem:
            return dict(problem=problem)
        code = str(exc)
        return dict(problem=code if code in ("logistics_changed", "logistics_repeat",
                                             "logistics_page", "logistics_identity", "logistics_report",
                                             "selected_source_response_limit",
                                             "selected_source_timeout") else "logistics_read")
