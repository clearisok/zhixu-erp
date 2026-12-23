"""WeaveOps Cost. One read-only request on stdin, no stored session or response files."""
import json
import sys
import time
import unicodedata
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "ainuoke-bridge"))
from ainuoke_bridge.ainuoke_client import (AinuokeClient, AuthExpiredError, InvalidCredentialError,
                                             NetworkAinuokeError, UpstreamSchemaError)
from ainuoke_bridge.capture_failure import CaptureFault
from ainuoke_bridge.contracts import resolve_report
from ainuoke_bridge.garment_report_screening import DEFINITION
from ainuoke_bridge.pagination import PAGE_SIZE, POLICY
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


class ExactTransport(ProtectedTransport):
    """The SDK checks the envelope. Preserve the source decimals before arithmetic."""
    def request(self, **args):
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
    def __init__(self, folder):
        self.stage = 'login'
        self.transport = ExactTransport()
        self.client = AinuokeClient(base_url=APPROVED_HTTP_ORIGIN, transport=self.transport,
                                    network_retries=0, timeout_seconds=20)
        password = (folder / "password").read_text().strip()
        login = self.client.login((folder / "username").read_text().strip(), password)
        self.session = login
        self.protected = (password, login.jwt_token, login.session_id)
        # Separate, bounded directory, material and garment checks. No scheduler calls.
        self.directory, self.material, self.garment = Scope(), Scope(), Scope()

    def read(self, kind, key=""):
        definition = DEFINITION if kind == "ship" else resolve_report(kind)
        directory = kind == "order_discovery"
        self.stage = str(definition.report_id)
        self.client.timeout_seconds = 42 if directory else 20
        budget = self.directory if directory else self.garment if kind in ("ship", "garment_color_size_details") else self.material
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


CONTRACT = "id BillNo InsideOrderNo GoodsDesc Status Num QtyUnit ContractDate DeliveryDate"
MATERIAL = ("id ExpContractID ExpContractNo insideorderno styleno lx CnName CnColor SupplyType "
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


def collect(source, query, progress):
    orders = directory(source, query)
    require(len(orders) <= POLICY["reportRequestLimit"] // 4, "limit")
    contracts = []
    lookup = {"面料": "fabric_purchase_units", "辅料": "trim_purchase_units"}
    targets = {category: set() for category in lookup}
    for index, order in enumerate(orders):
        progress(index, len(orders))
        bill = order["BillNo"]
        colors = [select(x, "BillNo SizeNum") for x in source.pair("garment_color_size_details", bill)
                  if identity(x.get("BillNo")) == identity(bill)]
        rows = [select(x, MATERIAL) for x in source.pair("material_contract_statistics", bill)]
        shipments = [select(x, SHIP) for x in source.pair("ship", bill)]
        require(all(identity(x.get("ExpContractNo")) == identity(bill)
                    for x in rows + shipments), "identity")
        for r in rows:
            require(r.get("ExpContractID") == order["id"] and r.get("lx") in targets, "identity")
            if r.get("cgmxid"):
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
    require(orders == directory(source, query), "changed")
    return {"schema": 1, "contracts": contracts, "purchases": purchases}


def emit(data):
    print(json.dumps(data, ensure_ascii=False, separators=(",", ":")), flush=True)


def run(request, folder):
    try:
        query = norm(request.get("style"))
        require(query and len(query) <= 100 and query.isprintable(), "missing")
        source = Source(folder)
        result = collect(source, query, lambda done, total: emit(dict(done=done, total=total)))
        reject_secret_values(result, source.protected)
        emit({"result": result})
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
        emit({"error": code, "stage": source.stage if "source" in locals() else "login"})


if __name__ == "__main__":
    run(json.loads(sys.stdin.readline(1024)), Path(sys.argv[1]))
