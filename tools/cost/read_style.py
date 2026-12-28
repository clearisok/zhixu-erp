"""WeaveOps Cost. One read-only request on stdin, no stored session or response files."""
import json
import sys
import time
import unicodedata
from decimal import Decimal, InvalidOperation
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "ainuoke-bridge"))
from ainuoke_bridge.ainuoke_client import (AinuokeClient, AuthExpiredError, InvalidCredentialError,
                                             NetworkAinuokeError, UpstreamSchemaError)
from ainuoke_bridge.capture_failure import CaptureFault
from ainuoke_bridge.contracts import ReportDefinition, resolve_report
from ainuoke_bridge.garment_report_screening import DEFINITION
from ainuoke_bridge.next_demands import REPORTS as DEMAND_REPORTS
from ainuoke_bridge.pagination import PAGE_SIZE, POLICY, row_multiset
from ainuoke_bridge.reliable_capture import check_report_pair
from ainuoke_bridge.selected_source_once import reject_secret_values
from ainuoke_bridge.server_source import APPROVED_HTTP_ORIGIN, ProtectedTransport, identity


class Refusal(Exception):
    pass


def require(ok, code="incomplete"):
    if not ok:
        raise Refusal(code)


def norm(value):
    return unicodedata.normalize("NFKC", str(value or "")).strip().upper()


def select(row, keys):
    return {k: str(row[k]).strip() for k in keys.split()
            if k in row and row[k] is not None and str(row[k]).strip()}


def canonical(row, names):
    return {k.lower(): v for k, v in row.items() if k.lower() in names.split() and v is not None}



# Only these additional definitions can be requested by this local process.
EXTRA = {
    key: ReportDefinition(key, code, title, "Cost V1", "inside_order", field, "contains")
    for key, code, title, field in [
        ("fabric", "6086913", "面料出库明细表", "InsideOrderNo"),
        ("fabric_cn", "6086913", "面料出库明细表", "InsideOrderNo"),
        ("fabric_export", "6086913", "面料出库明细表", "InsideOrderNo"),
        ("trim", "6086356", "辅料出库明细表", "StyleNo"),
        ("labor", "6086987", "外协加工明细表", "GoodsNo"),
        ("freight", "6087062", "出运明细费用分配", "insideorderno"),
    ]
}
FABRIC_REQUESTS, ALL_STATES = DEMAND_REPORTS["面料"]
EXTRA["fabric_requests"] = ReportDefinition("fabric_requests", str(FABRIC_REQUESTS), "面料申购", "Cost V1",
                                            "sales_contract", "ExpContractNo", "is", "[内层]")
EXTRA["fabric_tracking"] = ReportDefinition("fabric_tracking", "6087047", "跟单进度查询", "Cost V1",
                                            "sales_contract", "xshth", "is")
PICK = {"fabric_cn": "领料出库(国内)", "fabric_export": "领料出库(出运)"}
ISSUE = ("id billno fdate status instoreno purcontractno insideorderno styleno cnname cncolor "
         "qtyunit num num_dyc totalnum currencyname cgprice cgamount cgamountdyc")
LABOR = ("id expcontractno goodsno insideorderno currencyname num price qtyunit billno status "
         "customerorderno cncolor suppliershortname")
FEE = "id expcontractno styleno insideorderno lx feeamount cybillno yfbillno cdbm currencyname currency"


def projected(raw, fields):
    return {k: str(v).strip() for k, v in canonical(raw, fields).items() if str(v).strip()}


def details(source, orders):
    style = orders[0]["GoodsDesc"]
    factories = {norm(o["InsideOrderNo"]) for o in orders}
    numbers = {identity(o["BillNo"]) for o in orders}
    # Some factories don't use a business-style prefix. Partition the contains
    # search on exact membership so overlapping searches never double count.
    groups = {}
    for order in orders:
        factory = order["InsideOrderNo"]
        key = style if style in factory else factory
        groups.setdefault(key, set()).add(norm(factory))

    def rows(kind, fields):
        scopes = {style: factories} if kind in ("labor", "trim") else groups
        for key, wanted in scopes.items():
            for raw in source.pair(kind, key):
                r = projected(raw, fields)
                factory = norm(r.get("insideorderno"))
                business = norm(r.get("styleno") or r.get("goodsno"))
                if kind in ("labor", "freight"):
                    belongs = identity(r.get("expcontractno")) in numbers
                    if not belongs:
                        require(business != norm(style) and factory not in factories, "identity")
                        continue
                    require(business == norm(style) and factory, "identity")
                    if kind == "labor":
                        # Some PO suffixes differ. Exact sales contract and
                        # business style are required again by the calculator.
                        yield r
                        continue
                if factory in wanted:
                    require(business == norm(style), "identity")
                    yield r
                elif factory not in factories:
                    require(business != norm(style), "identity")

    # Fabric id is a document id, not a unique detail id. The report
    # omits CKType. Verify the two disjoint filters against the unfiltered
    # multiset before attaching a domestic/export classification.
    fabric = list(rows("fabric", ISSUE))
    picks = [(r, label) for kind, label in PICK.items() for r in rows(kind, ISSUE)]
    require(row_multiset(fabric) == row_multiset(r for r, _ in picks), "identity")
    issues = [dict(r, category="面料", cktype=label) for r, label in picks]
    for r in rows("trim", ISSUE + " cktype"):
        require(r.get("cktype") in PICK.values(), "identity")
        issues.append(dict(r, category="辅料"))
    allocations = []
    for r in rows("freight", FEE):
        department = bool(r.pop("cdbm", ""))
        allocations.append(dict(r, department=department))
    return dict(issues=issues, labor=list(rows("labor", LABOR)), freight=allocations)


class ExactTransport(ProtectedTransport):
    """The SDK checks the envelope. Preserve the source decimals before arithmetic."""
    pick = None

    def request(self, **args):
        if args["method"] == "POST" and args["body"]["reportId"] == FABRIC_REQUESTS:
            body = args["body"]
            body["currentPage"] = body["sqlCdtn"]["currentPage"]
            body["sqlCdtn"]["viewId"] = ALL_STATES
        if self.pick and args["method"] == "POST":
            body = args["body"]
            require(str(body["reportId"]) == "6086913" and self.pick in PICK.values())
            filters = body["sqlCdtn"]["conditionList"]
            filters.append(dict(filters[0], fieldName="CKType", compareType="contains", compareValue=self.pick))
        answer = super().request(**args)
        if args["method"] == "POST":
            self.payload = answer
        return answer


class Scope:
    def __init__(self):
        self.calls = self.rows = 0
        self.deadline = time.monotonic() + POLICY["timeoutMs"] / 1000

    def check(self):
        require(time.monotonic() < self.deadline and self.calls <= POLICY["reportRequestLimit"]
                and self.rows <= POLICY["sourceRowLimit"], "limit")


class Source:
    def __init__(self, folder, owner=None):
        self.stage = 'login'
        self.transport = ExactTransport()
        from ainuoke_bridge.edge_guard import origin
        base = origin() if owner is not None else APPROVED_HTTP_ORIGIN
        self.client = AinuokeClient(base_url=base, transport=self.transport,
                                    network_retries=0, timeout_seconds=20)
        password = (folder / "password").read_text().strip()
        username = (folder / "username").read_text().strip()
        if owner is not None:
            owner.bind(dict(baseUrl=base, username=username, password=password))
        if owner is not None and owner.valid():
            login = owner.session
        else:
            login = self.client.login(username, password)
            if owner is not None:
                owner.accept(login)
        self.session = login
        self.protected = (password, login.jwt_token, login.session_id)
        # Separate, bounded directory, material and garment checks. No scheduler calls.
        self.details = Scope()
        self.directory, self.material, self.garment = Scope(), Scope(), Scope()

    def read(self, kind, key=""):
        definition = DEFINITION if kind == "ship" else EXTRA.get(kind) or resolve_report(kind)
        directory = kind == "order_discovery"
        self.stage = str(definition.report_id)
        self.client.timeout_seconds = 42 if directory else 20
        self.transport.pick = PICK.get(kind)
        budget = self.details if kind in EXTRA else self.directory if directory else self.garment if kind in ("ship", "garment_color_size_details") else self.material
        query = {} if directory else {
            ("salesContractNo" if definition.query_kind == "sales_contract" else "insideOrderNo"): key}
        size = 100 if kind == "ship" else PAGE_SIZE
        result, total, count = [], None, 0
        while True:
            budget.calls += 1
            budget.check()
            page = self.client.read_report(definition, jwt_token=self.session.jwt_token,
                                           page=len(result)+1, page_size=size, query_context=query)
            payload = self.transport.payload
            pair = payload["pageIndex"], payload["pageSize"]
            require(pair in [(0, 0), (len(result)+1, size)])
            rows = json.loads(payload["dataList"], parse_float=str)["rows"]
            if total is None:
                total = page.total
            require(total <= (POLICY["directoryMaxRows"] if directory else size), "limit")
            require(total == page.total and len(rows) == min(total - count, size))
            count += len(rows)
            budget.rows += len(rows)
            budget.check()
            result.append({"reportId": definition.report_id, "total": total,
                           "rows": [{"values": row} for row in rows]})
            if count == total:
                return result

    def pair(self, kind, key=""):
        for attempt in range(2):
            try:
                first, second = self.read(kind, key), self.read(kind, key)
                check_report_pair(first, second)
                return [item["values"] for page in first for item in page["rows"]]
            except NetworkAinuokeError:
                if attempt:
                    raise
                time.sleep(1)


CONTRACT = "id BillNo InsideOrderNo GoodsDesc Status Num QtyUnit ContractDate DeliveryDate factory"
MATERIAL = ("id ExpContractID ExpContractNo insideorderno styleno lx CnName CnColor SupplyType Num picnum QtyUnit TotalNum MenFu KeZhong "
            "ckmxid ckdh rkdh OutStoreNum ckhdyc "
            "cgid cgmxid cgdh cgrq cgcnname cgcncolor cgCnComposition cgprice cgnum goodsamount CurrencyName SupplierName")
SHIP = "id ExpContractNo GoodsNo insideorderno billno CnColor FDate outdate Num QtyUnit isClearing"
PO = ("id purcontractid purcontractno expcontractno insideorderno styleno ordernum "
      "qtyunit productspec price goodsamount currencyname status")


def directory(source, query):
    entries = source.pair("order_discovery")
    for col in ["id", "BillNo"]:
        keys = {identity(r.get(col)) for r in entries}
        require("" not in keys and len(keys) == len(entries), "identity")
    hits = {norm(r.get("GoodsDesc")) for r in entries
            if query in {norm(r.get("GoodsDesc")), norm(r.get("InsideOrderNo")),
                         norm(r.get("InsideOrderNo")).split("(")[0].strip()}}
    require(hits, "missing")
    require(len(hits) == 1 and "" not in hits, "ambiguous")
    style = hits.pop()
    orders = [select(r, CONTRACT) for r in entries if norm(r.get("GoodsDesc")) == style]
    require(all(r.get("InsideOrderNo") for r in orders), "identity")
    return sorted(orders, key=lambda r: r["BillNo"])


# A purchase lookup by factory is not evidence that every fabric demand was
# filled. The all-state requisition view is keyed by contract AND demand id.
FABRIC_FIELDS = "id expcontractno insideorderno styleno supplytype cnname cncolor menfu kezhong totalnum qtyunit purstatus"


def same_fabric(left, right):
    try:
        total = Decimal(left.get("totalnum", ""))
        return (bool(left.get("cnname")) and total.is_finite() and total > 0
                and total == Decimal(right.get("totalnum", ""))
                and all(norm(left.get(k)) == norm(right.get(k))
                        for k in ("supplytype", "cnname", "cncolor", "menfu", "kezhong")))
    except InvalidOperation:
        return False


def fabric_checks(source, contracts, purchases):
    linked = {m["cgmxid"] for c in contracts for m in c["materials"]
              if m["lx"] == "面料" and m.get("cgmxid")}
    for c in contracts:
        order, rows = c["order"], c["materials"]
        missing = [m for m in rows if m["lx"] == "面料" and m.get("SupplyType") == "自购"
                   and not m.get("cgmxid")]
        if not missing:
            continue
        bill, factory = order["BillNo"], norm(order["InsideOrderNo"])
        requests = {}
        for raw in source.pair("fabric_requests", bill):
            r = projected(raw, FABRIC_FIELDS)
            require(identity(r.get("expcontractno")) == identity(bill)
                    and r.get("id") and r["id"] not in requests, "identity")
            requests[r["id"]] = r
        # A factory can serve multiple sales contracts. Only use an unlinked
        # PO as a warning if the tracking report confirms its contract and line.
        orphan = {identity(p["purcontractno"]): p["purcontractno"] for p in purchases
                  if p["category"] == "面料" and p["id"] not in linked and p.get("purcontractno")
                  and norm(p.get("insideorderno")) == factory
                  and norm(p.get("styleno")) == norm(order["GoodsDesc"])
                  and (not p.get("expcontractno") or identity(p["expcontractno"]) == identity(bill))}
        tracked = []
        if orphan:
            for raw in source.pair("fabric_tracking", bill):
                r = projected(raw, FABRIC_FIELDS + " xsid xshth cghth")
                require(identity(r.get("xshth")) == identity(bill)
                        and r.get("xsid") == order["id"], "identity")
                if norm(r.get("insideorderno")) == factory and identity(r.get("cghth")) in orphan:
                    tracked.append(r)
        for m in missing:
            r = requests.get(m["id"])
            if (not r or not same_fabric(projected(m, FABRIC_FIELDS), r)
                    or norm(r.get("insideorderno")) != factory
                    or norm(r.get("styleno")) != norm(order["GoodsDesc"])):
                continue
            m["fabricPurStatus"] = r.get("purstatus", "")
            m["requestUnit"] = r.get("qtyunit", "")
            for item in tracked:
                if same_fabric(r, item) and sum(same_fabric(v, item) for v in requests.values()) == 1:
                    m["unlinkedPO"] = orphan[identity(item["cghth"])]
                    break


def collect(source, query, progress):
    orders = directory(source, query)
    require(len(orders) <= POLICY["reportRequestLimit"] // 4, "limit")
    contracts = []
    lookup = {"面料": "fabric_purchase_units", "辅料": "trim_purchase_units"}
    targets = {category: set() for category in lookup}
    for index, order in enumerate(orders):
        progress(index, len(orders))
        bill = order["BillNo"]
        colors = [select(x, "BillNo SizeNum CustomerOrderNo CnColor") for x in source.pair("garment_color_size_details", bill)
                  if identity(x.get("BillNo")) == identity(bill)]
        rows = [select(x, MATERIAL) for x in source.pair("material_contract_statistics", bill)]
        shipments = [select(x, SHIP) for x in source.pair("ship", bill)]
        require(all(identity(x.get("ExpContractNo")) == identity(bill)
                    for x in rows + shipments), "identity")
        for r in rows:
            require(r.get("ExpContractID") == order["id"] and r.get("lx") in targets, "identity")
            if r.get("cgmxid") or (r["lx"] == "面料" and r.get("SupplyType") == "自购"):
                require(r.get("insideorderno"), "identity")
                targets[r["lx"]].add(r["insideorderno"])
        contracts.append(dict(order=order, materials=rows, shipments=shipments, colors=colors))

    progress(len(orders), len(orders))
    purchases = []
    for category, styles in targets.items():
        # A common prefix saves round trips, never establishes contract identity.
        prefix = orders[0]["GoodsDesc"] + "-"
        keys = {prefix if style.startswith(prefix) else style for style in styles}
        wanted = {norm(x) for x in styles}
        seen = {}
        for key in sorted(keys):
            for raw in source.pair(lookup[category], key):
                row = canonical(raw, PO)
                if norm(row.get("insideorderno")) not in wanted:
                    continue
                line = {k: str(v).strip() for k, v in row.items()}
                ref = line.get("id")
                require(ref and (ref not in seen or seen[ref] == line), "identity")
                seen[ref] = line
        purchases.extend(dict(line, category=category) for line in seen.values())
    fabric_checks(source, contracts, purchases)
    extra = details(source, orders)
    require(orders == directory(source, query), "changed")
    return {"schema": 2, "contracts": contracts, "purchases": purchases, **extra}


def emit(data):
    print(json.dumps(data, ensure_ascii=False, separators=(",", ":")), flush=True)


def run(request, folder, *, owner=None, output=None):
    send = output or emit
    try:
        query = norm(request.get("style"))
        require(query and len(query) <= 100 and query.isprintable(), "missing")
        source = Source(folder) if owner is None else Source(folder, owner)
        result = collect(source, query, lambda done, total: send(dict(done=done, total=total)))
        reject_secret_values(result, source.protected)
        send({"result": result})
    except Exception as error:
        code = "source"
        if isinstance(error, Refusal):
            code = error.args[0]
        elif isinstance(error, CaptureFault):
            code = "changed"
        elif isinstance(error, (AuthExpiredError, InvalidCredentialError)):
            code = "auth"
        elif isinstance(error, NetworkAinuokeError):
            code = "network"
        elif isinstance(error, UpstreamSchemaError):
            code = "schema"
        send({"error": code, "stage": source.stage if "source" in locals() else "login"})


if __name__ == "__main__":
    run(json.loads(sys.stdin.readline(1024)), Path(sys.argv[1]))
