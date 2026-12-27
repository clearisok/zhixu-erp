import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import type { GpsSnapshot } from "../server/cargo/gps-source.ts";
import { api, validate } from "./api.ts";
import { calculate } from "./engine.ts";
import { buildCatalog } from "./local-catalog.ts";
import { copyRows, type DataRows } from "./local-source.ts";
import { demoWorkbook } from "./demo-workbook.ts";
import { demoTracking } from "./demo-tracking.ts";
import { values } from "../server/cargo/tracking-values.ts";
import { withTransport } from "./compare.ts";
import { freightSummary } from "./local-freight.ts";
import { sample } from "./sample.ts";

const day = "2026-09-07",
  due = "2026-11-01",
  at = day + "T01:00:00Z";
function fixture() {
  const link = {
    sales_order_id: "order",
    sales_contract_no: "DEMO",
    source_id: "example",
  };
  const rows: DataRows = {
    sales_orders: [
      { id: "order", creation_source: "ainuoke", lifecycle_state: "draft" },
    ],
    sales_order_source_links: [
      {
        sales_order_id: "order",
        sales_contract_no: "DEMO",
        external_id: "example",
        source_system: "ainuoke",
        source_entity_type: "sales_contract",
      },
    ],
    ainuoke_catalog_entries: [
      {
        source_id: "example",
        sales_contract_no: "DEMO",
        visible: "t",
        source_lifecycle_state: "present",
      },
    ],
    ainuoke_material_order_heads: [
      { sales_order_id: "order", run_id: "r", last_error_code: null },
    ],
    ainuoke_sales_order_contract_mirrors: [
      {
        ...link,
        style_no: "SX",
        inside_order_no: "IN",
        brand_name_snapshot: null,
        contract_delivery_date: due,
        quantity: "3000",
      },
    ],
    ainuoke_sales_order_color_mirrors: ["红", "蓝", "白"].map((color_name) => ({
      sales_order_id: "order",
      color_name,
      delivery_date: due,
      quantity: "1000",
    })),
    production_calendars: [{ enabled: "t", working_weekdays: "{1,2,3,4,5,6}" }],
  };
  const batch = {
    id: "B",
    invoice: "INV",
    mode: "Sea",
    group: "G",
    dispatch: "",
    issue: "",
    day: "2026-09-01",
    shipDay: null,
    qty: 10,
    eta: null,
    priorEta: null,
    arrived: null,
    undated: true,
    review: false,
  };
  const gps: GpsSnapshot = {
    capturedAt: at,
    day,
    start: day,
    phaseCounts: {},
    rules: { default: 7, 面料: 7, 里料: 5, 拉链: 3, 纽扣: 3, 唛标: 2, 包装: 0 },
    orders: [
      {
        sourceId: "example",
        contract: "DEMO",
        style: "SX",
        track: "T",
        checkedAt: at,
        active: true,
        failed: false,
        plans: [],
        items: [
          {
            id: "I",
            name: "钮扣",
            kind: "辅料",
            color: "",
            spec: "",
            supplier: "",
            supply: "自购",
            unit: "粒",
            need: 100,
            purchase: 120,
            inbound: 90,
            extra: 0,
            outbound: 35,
            shipment: 30,
            review: false,
            stale: false,
            unitConflict: false,
            blocked: false,
            excluded: false,
            mergeMember: false,
            accepted: null,
            batches: [
              batch,
              { ...batch, id: "B2", undated: false, eta: "2026-09-15" },
              { ...batch, id: "B3", undated: false, arrived: "2026-09-06" },
            ],
          },
        ],
      },
    ],
  };
  const source = () => buildCatalog(rows, gps, at, "pair");
  return { gps, rows, source };
}
test("离线 COPY 按列白名单读取，区分空值、转义、缺列和不完整行", () => {
  const raw =
    "COPY public.sales_orders (lifecycle_state, id, ignore, creation_source) FROM stdin;\n\\N\ta\\tb\tprivate\tainuoke\n\\.\n";
  assert.deepEqual(copyRows(raw, "sales_orders", 1), [
    { id: "a\tb", creation_source: "ainuoke", lifecycle_state: null },
  ]);
  for (const text of [
    raw.replace("id, ", ""),
    raw.replace("\\.", ""),
    raw.replace("\\t", "\\8"),
    raw.replace("private\t", ""),
  ])
    assert.throws(() => copyRows(text, "sales_orders", 1));
  assert.throws(() => copyRows(raw, "sales_orders", 0));
});
test("已移除、过期、身份错配、多追踪、来源失败及颜色不平的合同不能试排", () => {
  for (const change of [
    ({ rows }: ReturnType<typeof fixture>) =>
      (rows.ainuoke_catalog_entries[0].source_lifecycle_state = "removed"),
    ({ rows }: ReturnType<typeof fixture>) =>
      (rows.ainuoke_sales_order_contract_mirrors[0].contract_delivery_date =
        "2024-01-01"),
    ({ gps }: ReturnType<typeof fixture>) => (gps.orders[0].sourceId = "wrong"),
    ({ gps }: ReturnType<typeof fixture>) =>
      gps.orders.push({ ...gps.orders[0], track: "second" }),
    ({ rows }: ReturnType<typeof fixture>) =>
      (rows.ainuoke_material_order_heads[0].last_error_code = "failed"),
    ({ rows }: ReturnType<typeof fixture>) =>
      rows.ainuoke_sales_order_color_mirrors.pop(),
  ]) {
    const f = fixture();
    change(f);
    assert.throws(() => f.source().select(["C001"]));
  }
});
test("合同反推与分色累计分摊守恒，试排服从工作日历，来源与粒度隔离", () => {
  const f = fixture(),
    source = f.source(),
    original = source.select(),
    split = source.select(undefined, true);
  assert.equal(original.input.orders.length, 1);
  assert.equal(original.input.orders[0].qty, 3000);
  assert.deepEqual(
    split.input.usage.map((u) => u.confirmed),
    [33, 34, 33],
  );
  assert.notEqual(original.input.version, split.input.version);
  assert.equal(original.input.version, source.select(["C001"]).input.version);
  assert.ok(
    calculate(split.input).rows.every(
      (r) => new Date(r.date).getUTCDay() !== 0,
    ),
  );
  assert.throws(() => source.select(["C001", "C001"]));
  assert.throws(() => validate(sample(), original.input.version));
  assert.throws(() => validate(original.input));
  assert.equal(f.gps.orders[0].items[0].need, 100);
});
test("出库合计只扣一次，历史无日到厂单列，过期在途与预约不可冲减缺口", () => {
  const f = fixture(),
    p = f.source().select().input;
  const stock = calculate(p).stocks[p.materials[0].id];
  assert.equal(stock.domestic, 55);
  assert.equal(stock.opening, 20);
  assert.equal(stock.arrivals[0].qty, 10);
  assert.equal(p.events.filter((e) => e.evidence === "undated").length, 1);
  assert.equal(p.events.filter((e) => e.invoice === "INV").length, 3);
  const item = f.gps.orders[0].items[0];
  item.batches[1].eta = "2026-09-06";
  assert.equal(
    calculate(f.source().select().input).stocks[p.materials[0].id].arrivals
      .length,
    0,
  );
  item.batches[1].day = "2026-09-10";
  item.batches[1].eta = "2026-09-20";
  const next = calculate(f.source().select().input).stocks[p.materials[0].id];
  assert.equal(next.bookings.length, 1);
  assert.equal(next.arrivals.length, 0);
  assert.equal(next.domestic, 55);
});
test("缺单位、无需求与出库矛盾均不产生发运指令或虚假的可做量", () => {
  for (const patch of [
    { unit: "" },
    { need: null },
    { outbound: 3 },
    { unitConflict: true },
  ]) {
    const f = fixture();
    Object.assign(f.gps.orders[0].items[0], patch);
    const a = f.source().select(),
      r = calculate(a.input);
    assert.equal(a.catalog[0].pending, 1);
    assert.equal(r.summary[0].executed, null);
    assert.ok(!r.advice.some((x) => x.status === "建议"));
  }
});
test("本机副本要求同源选单标识，切换选单后历史、保存、对比按版本隔离", async (t) => {
  const app = api(":memory:", false, fixture().source());
  const server = createServer(app.handle);
  t.after(() => {
    server.close();
    app.close();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr !== "string");
  const origin = "http://127.0.0.1:" + addr.port;
  function get(path: string, key: string, body?: unknown) {
    return fetch(origin + "/api/" + path, {
      headers: {
        "x-planning-selection": key,
        "sec-fetch-site": "same-origin",
        origin,
        "x-planning": "1",
        "content-type": "application/json",
      },
      method: body ? "POST" : "GET",
      body: body ? JSON.stringify(body) : undefined,
    });
  }
  assert.equal((await fetch(origin + "/api/local")).status, 403);
  assert.equal((await get("local", "notvalid")).status, 400);
  assert.equal((await get("local", "C010|0")).status, 400);
  const { input } = await (await get("local", "default|0")).json();
  const split = await (await get("local", "default|1")).json();
  assert.equal(
    (await get("save", "default|1", { input, name: "X" })).status,
    400,
  );
  assert.equal(
    (await get("save", "default|0", { input, name: "X" })).status,
    200,
  );
  assert.equal((await (await get("history", "C001|0")).json()).length, 1);
  assert.deepEqual(await (await get("history", "default|1")).json(), []);
  assert.equal(
    (await get("export", "default|1", { input: split.input, ids: [1] })).status,
    404,
  );
});

test("副本台账以原发票归并同组同程分配，历史无日不显示快照日，追踪与库存对账", () => {
  const f = fixture(),
    track = f.gps.orders[0];
  track.items[0].batches = track.items[0].batches.map((b, i) => ({
    ...b,
    group: "G" + i,
  }));
  const second = structuredClone(track.items[0]);
  second.id = "second";
  second.name = "纽扣";
  track.items.push(second);
  const p = f.source().select().input,
    r = calculate(p);
  const book = demoWorkbook(p, r);
  assert.equal(book.shipments.length, 3);
  assert.ok(
    book.shipments.every((b) => b.items.length === 2 && b.invoice === "INV"),
  );
  assert.equal(book.shipments[0].items[0].arrived, "历史无日期");
  const page = demoTracking(p, r, new URLSearchParams("flat=1"));
  assert.equal(page.items.length, 2);
  for (const row of page.items) {
    const v = values(row, { extra: false, trim: false }, day);
    assert.equal(v[14], 35);
    assert.equal(v[15], 30);
    assert.equal(v[19], 20);
    assert.equal(row.b[0].src, "undated");
    assert.equal(row.b[0].inv, "INV");
    assert.equal(row.i[0].date, "");
    assert.equal(
      row.o.every((x) => !x.date),
      true,
    );
  }
});
test("按料、订单行、出发日、到厂日与方式合批，保留逐日需求，回投只调拨一次", () => {
  const f = fixture(),
    item = f.gps.orders[0].items[0];
  item.outbound = 0;
  item.shipment = 0;
  item.batches = [];
  item.need = 300;
  item.inbound = 300;
  const p = f.source().select().input;
  const r = calculate(p),
    summary = freightSummary(r.advice);
  assert.deepEqual(
    r.advice.map((a) => a.qty),
    [100, 100, 100],
  );
  assert.equal(new Set(r.advice.map((a) => a.date)).size, 3);
  assert.equal(summary.length, 1);
  assert.equal(summary[0].qty, 300);
  assert.equal(summary[0].available, 300);
  assert.equal(summary[0].date, r.advice[0].date);
  const projected = withTransport(p);
  assert.deepEqual(
    projected.events.filter((e) => e.fromDomestic).map((e) => e.qty),
    [300],
  );
  assert.equal(calculate(projected).summary[0].executed, 3000);
  assert.equal(
    p.events.some((e) => e.fromDomestic),
    false,
  );
  const colors = f.source().select(undefined, true).input;
  assert.equal(freightSummary(calculate(colors).advice).length, 3);
});
