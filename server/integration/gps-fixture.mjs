import { decodeGps } from "../cargo/gps-source.ts";
import { verifyGpsPhases } from "../cargo/gps-view.ts";

const key = (n) => n.toString(16).padStart(32, "0");
export function gpsSample(
  pairs = [
    ["DEMO-670", "670"],
    ["DEMO-222", "222"],
  ],
) {
  const day = "2026-06-05",
    capturedAt = day + "T10:00:00+08:00";
  const track = (n, i) => ({
    contract: pairs[i][0],
    sourceId: pairs[i][1],
    style: "STYLE-" + n,
    track: key(n),
    active: true,
    failed: false,
    checkedAt: capturedAt,
    plans:
      n === 1
        ? [
            {
              id: key(9),
              start: "2026-06-10",
              end: null,
              pack: "2026-06-14",
              qty: 100,
              factory: "示范厂",
              line: "一线",
              exceptions: [],
            },
          ]
        : [],
    items: [
      {
        id: key(10 + n),
        name: n === 1 ? "拉链" : "卡其布",
        kind: n === 1 ? "辅料" : "面料",
        color: "白",
        spec: "常规",
        supplier: "样例供应商",
        supply: n === 1 ? "自购" : "客供",
        unit: n === 1 ? "条" : n === 3 ? "" : "米",
        need: 8,
        purchase: 10,
        inbound: 9,
        extra: null,
        outbound: 8,
        shipment: 8,
        excluded: false,
        blocked: false,
        stale: false,
        unitConflict: false,
        review: false,
        accepted: null,
        mergeMember: false,
        batches: [
          {
            id: key(20 + n),
            group: key(n === 3 ? 42 : 41),
            day: "2026-06-03",
            mode: "Sea",
            invoice: "INV-" + n,
            dispatch: "S-" + n,
            issue: "D-" + n,
            shipDay: "2026-06-03",
            qty: 8,
            eta: "2026-06-09",
            priorEta: null,
            arrived: null,
            undated: n === 2,
            review: n === 3,
          },
        ],
      },
    ],
  });
  return {
    format: "weaveops-cargo-v1",
    version: "2.3.0",
    day,
    capturedAt,
    start: "2026-05-01",
    rules: { default: 7, 面料: 7, 里料: 5, 拉链: 3, 纽扣: 3, 唛标: 2, 包装: 0 },
    orders: [track(1, 0), track(2, 1), track(3, 0)],
    phaseCounts: { 部分到厂: 1, 待复核: 1 },
  };
}
export async function syntheticEdition(pool) {
  const { rows } = await pool.query(
    "SELECT sales_contract_no AS contract,source_id AS source FROM ainuoke_sales_order_contract_mirrors",
  );
  const pairs = ["DEMO-670", "DEMO-222"].map((id) => [
    id,
    rows.find((r) => r.contract === id).source,
  ]);
  return {
    weaveopsAt: "2026-06-05T00:00:00Z",
    gps: verifyGpsPhases(decodeGps(gpsSample(pairs))),
  };
}

// Supply a separate effective dispatch ledger for confirmation exercises.
// Tests with no proof deliberately omit this helper.
export function withShipmentLedger(materials) {
  const read = (row, name) => row[materials.fields.indexOf(name)];
  return {
    materials: {
      ...materials,
      fields: [...materials.fields, "InStorageNum"],
      rows: materials.rows.map(r => [...r, read(r, "rknum")]),
    },
    ledgers: {
      6086930: {
        report: "6086930",
        fields: ["ExpContractNo", "id", "lx", "BillNo", "Num", "qtyunit", "status"],
        rows: materials.rows.map(row => [
          ...["ExpContractNo", "cymxid", "lx", "cydh", "CYNum", "QtyUnit"].map(k => read(row, k)),
          "生效",
        ]),
      },
    },
  };
}
