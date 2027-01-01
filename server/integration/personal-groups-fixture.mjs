import { projectFreight } from "../cargo/direct-freight.ts";
import { syntheticEdition } from "./gps-fixture.mjs";
import { day, startFulfillment } from "./next-fulfillment-fixture.mjs";

function dataset(report, records) {
  const fields = Object.keys(records[0]);
  return {
    report,
    fields,
    rows: records.map((r) => fields.map((field) => r[field] ?? null)),
  };
}

// Four independently owned contracts share one material and supplier. A+B and
// B+C must produce three purchases even across the two-style page boundary.
export async function startGroupFixture(t, withUi = false) {
  const app = await startFulfillment(t, { withUi });
  const edition = await syntheticEdition(app.pool);
  const contracts = ["DEMO-670", "DEMO-222", "DEMO-992", "DEMO-318"];
  const feed = groupFreight(contracts);
  edition.gps = projectFreight(feed, edition.gps);
  edition.materialSync = async () => {
    throw Error("must not query original ledger");
  };
  const origin = await app.serve("enabled", edition);
  return { ...app, origin, edition, contracts, feed };
}

export function groupFreight(contracts) {
  const rows = contracts.map((contract, i) => ({
    ExpContractNo: contract,
    insideorderno: "IN-" + [0, 2, 3, 4][i],
    id: 101 + i,
    lx: "面料",
    CnName: "斜纹布",
    CnComposition: "全棉",
    CnColor: "711 藏青",
    StyleColor: i === 0 ? "墨黑,松绿" : "松绿",
    StyleColorcy: "松绿",
    Num: 0.5,
    Lost: i === 0 ? 5 : 0,
    Brand: "演练品牌",
    SupplyType: "自购",
    QtyUnit: "米",
    GoodsNo: "TW-90",
    TotalNum: 100,
    cgmxid: 101 + i,
    cgnum: 100,
    cgdh: "PO-" + (101 + i),
    SupplierName: "云杉织造",
    InStorageNum: 110,
    cgjq: day(3),
    rkmxid: 101 + i,
    rknum: 90 - 10 * i,
    rkdh: "IN-" + (101 + i),
    rkrq: day(-2),
    ckmxid: null,
    ckdh: null,
    ckrq: null,
    OutStoreNum: null,
    cymxid: null,
    cydh: null,
    cyrq: null,
    CYNum: null,
    TransType: null,
  }));
  const feed = {
    at: new Date().toISOString(),
    contracts: rows.map((r) => [r.ExpContractNo, r.ExpContractNo, r.insideorderno]),
    materials: dataset("6087051", rows),
    invoices: dataset("6087119", [
      { ckbillno: "OUT", cybillno: "SEND", lx: "面料", invoiceno: "DEMO-CX-A" },
    ]),
    declarations: dataset("6086020", [{ BillNo: "D", InvoiceNo: "DEMO-CX-A" }]),
    ledgers: {
      6086257: dataset("6086257", rows),
      6086875: dataset(
        "6086875",
        rows.map((r) => ({
          InsideOrderNo: r.insideorderno,
          id: r.rkmxid,
          FInStoreNo: r.rkdh,
          PurContractNo: r.cgdh,
          Num: r.rknum,
          TotalNum: r.rknum + 1,
          QtyUnit: "米",
        })),
      ),
    },
  };
  return feed;
}
