import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { projectFreight } from "../cargo/direct-freight.ts";
import { materialsByTrack } from "../cargo/tracking-index.ts";
import {
  missing,
  values,
  available,
  domesticTotal,
} from "../cargo/tracking-values.ts";
import { trackingPage } from "../cargo/tracking-page.ts";
import { adviceExport, trackingExport } from "../cargo/tracking-export.ts";
import { trackingTotals } from "../cargo/tracking-totals.ts";
import { coverage } from "../cargo/follow-coverage.ts";
import { verifiedIssues } from "../local-edition/issue-evidence.ts";
import { calculate } from "../cost/model.ts";
import { compareCosts, demandUsage } from "../cost/summary.ts";
import { dualFixture } from "../../tests/fixtures/cost-dual.mjs";
import { groupFreight, startGroupFixture } from "./personal-groups-fixture.mjs";
import { day } from "./next-fulfillment-fixture.mjs";
import { withDeskBrowser } from "./next-desk-browser.mjs";

const flag = "WEAVEOPS_NEXT_DOMESTIC_ISSUES";
const opt = { extra: false, trim: false, flat: true, sort: 18, q: "", page: 0 };
const physical = { ...opt, extra: true };
const today = day();
function enable(t) {
  const old = process.env[flag];
  t.after(() => {
    if (old === undefined) delete process.env[flag];
    else process.env[flag] = old;
  });
  process.env[flag] = "1";
}
function sample(feed = groupFreight(["SYN"]), trim = false) {
  const kind = trim ? "辅料" : "面料";
  const m = feed.materials;
  const src = Object.fromEntries(m.fields.map((k, i) => [k, m.rows[0][i]]));
  const row = {
    ...src,
    lx: kind,
    styleno: src.insideorderno,
    ckmxid: 201,
    ckdh: "OUT-201",
    ckrq: day(-1),
    OutStoreNum: 90,
    ckhdyc: 91,
  };
  m.fields = Object.keys(row);
  m.rows = [Object.values(row)];
  feed.requestId = randomUUID();
  m.issues = {
    version: 1,
    requestId: feed.requestId,
    rows: [
      [
        0,
        src.ExpContractNo,
        "201",
        trim ? "6086356" : "6086913",
        trim ? "201" : "777",
        row.ckdh,
        row.ckrq,
        "生效",
        row.rkdh,
        row.cgdh,
        row.insideorderno,
        row.styleno,
        row.CnName,
        row.CnColor,
        row.QtyUnit,
        "90",
        "1",
        "91",
        "",
        "",
        "",
        "领料出库(国内)",
      ],
    ],
  };
  if (trim) {
    feed.ledgers[6086259] = { ...feed.ledgers[6086257], report: "6086259" };
    const incoming = feed.ledgers[6086875];
    feed.ledgers[6086354] = {
      ...incoming,
      report: "6086354",
      fields: incoming.fields.map((k) => (k === "FInStoreNo" ? "BillNo" : k)),
    };
  }
  return feed;
}
const project = (feed) => projectFreight(feed, { orders: [], start: day(-10) });
const item = (feed) => materialsByTrack.get(project(feed).orders[0])[0];
const book = (r, options = opt) =>
  trackingExport(
    [{ r }],
    { fields: [14, 16, 17, 18, 19, 20], normal: false },
    options,
    today,
  );

test("Domestic-only fabric and trim retain original issue, demand, receipt, stock and cost", (t) => {
  enable(t);
  const costs = () => {
    const c = calculate(dualFixture());
    return [
      compareCosts(c, "7"),
      c.flatMap((order) =>
        order.detail.demands.map((d) => demandUsage(order, d)),
      ),
    ];
  };
  for (const trim of [true, false]) {
    const feed = sample(undefined, trim);
    feed.materials.rows.push([...feed.materials.rows[0]]);
    feed.materials.issues.rows.push([
      1,
      ...feed.materials.issues.rows[0].slice(1),
    ]);
    process.env[flag] = "0";
    const old = item(feed),
      baseline = project(feed),
      before = costs();
    assert.equal(missing(old).length, 1);
    assert.equal(values(old, opt, today)[18], 90);
    process.env[flag] = "1";
    const r = item(feed);
    assert.equal(r.o.length, 1);
    assert.equal(r.o[0].domestic, true);
    assert.deepEqual(
      r.o,
      old.o.map((line) => ({ ...line, domestic: true })),
    );
    assert.deepEqual(project(feed), baseline);
    assert.deepEqual(costs(), before);
    assert.deepEqual(
      values(r, opt, today).slice(7, 18),
      values(old, opt, today).slice(7, 18),
    );
    assert.equal(missing(r).length, 0);
    assert.ok(!r.review.some((s) => s.includes("未关联出运")));
    assert.deepEqual(book(r).rows[0], [91, 0, 0, 0, 0, "无需出运"]);
    assert.deepEqual(book(r, physical), book(r));
    assert.equal(domesticTotal(r, true), 91);
    assert.deepEqual(
      adviceExport([{ r, start: "" }], opt, today, true).rows,
      [],
    );
    r.demand = { status: "auto", quantity: 100 };
    assert.equal(coverage(r, today, "").arrivalGap, 100);
    delete feed.materials.issues;
    assert.equal(missing(item(feed)).length, 1);
  }
});

test("Merged demands keep the unrelated unlinked issue, totals and sort order", (t) => {
  enable(t);
  const feed = sample();
  const m = feed.materials;
  const next = {
    id: 102,
    cgmxid: 102,
    rkmxid: 102,
    ckdh: "OTHER",
    ckmxid: 202,
    cgdh: "PO-102",
    rkdh: "IN-102",
    OutStoreNum: 4,
    ckhdyc: 4,
  };
  for (const data of [m, feed.ledgers[6086257]])
    data.rows.push(data.fields.map((k, i) => next[k] ?? data.rows[0][i]));
  feed.ledgers[6086875].rows.push([
    "IN-0",
    102,
    "IN-102",
    "PO-102",
    90,
    91,
    "米",
  ]);
  const r = item(feed);
  assert.equal(r.d.length, 2);
  assert.deepEqual(
    missing(r).map((o) => o.no),
    ["OTHER"],
  );
  assert.equal(values(r, opt, today)[18], 90);
  assert.equal(available(r, opt, today), 86);
  assert.equal(values(r, physical, today)[18], 91);
  assert.equal(available(r, physical, today), 87);
  const other = { ...r, id: "sibling", o: [], i: [{ ...r.i[0], n: 110 }] };
  const list = trackingPage(
    { day: today },
    [{ id: "o", tracks: [{ items: [1] }] }],
    { ...opt, flat: false },
    [],
    () => [other, r],
  );
  assert.deepEqual(
    list.items.map((x) => x.id),
    [r.id, other.id],
  );
  assert.equal(list.totals.units[0].amounts[18].sum, 200);
  assert.equal(list.subtotals[r.style].units[0].amounts[18].sum, 200);
});

test("Mixed issues reduce remaining once, preserve pending tasks and all totals in both conventions", (t) => {
  enable(t);
  const r = item(sample());
  r.demand = { status: "confirmed", quantity: 100 };
  r.i[0].n = 100;
  r.i[0].e = 8;
  r.o = [
    { ...r.o[0], n: 10, e: 2 },
    { id: "2", n: 70, e: 3, sid: "sent" },
    { id: "3", n: 4, e: 1, sid: "" },
  ];
  r.b = [
    {
      id: "sent",
      outbound: "shipped",
      n: 70,
      e: 3,
      unit: r.unit,
      day: day(-3),
      arr: day(-1),
      src: "manual",
    },
    {
      id: "held",
      outbound: "waiting",
      n: 5,
      e: 1,
      unit: r.unit,
      date: day(),
      mode: "海运",
    },
  ];
  for (const [options, remain, free, pending] of [
    [opt, 20, 11, 4],
    [physical, 23, 12, 5],
  ]) {
    assert.equal(values(r, options, today)[18], remain);
    assert.equal(available(r, options, today), free);
    assert.deepEqual(
      missing(r).map((x) => x.id),
      ["3"],
    );
    const data = trackingPage(
      { day: today },
      [{ id: "o", tracks: [{ items: [1] }] }],
      { ...options, advice: true },
      [],
      () => [r],
    );
    assert.equal(data.adviceCount, 3);
    assert.equal(
      trackingTotals([{ r }], options, today).units[0].amounts[18].sum,
      remain,
    );
    assert.equal(book(r, options).rows[0][3], remain);
    assert.equal(book(r, options).suffixes[0].text, "待核");
    assert.deepEqual(
      adviceExport([{ r, start: "" }], options, today, true).rows.map(
        (row) => row[4],
      ),
      [free, options.extra ? 6 : 5, pending],
    );
  }
  r.o.pop();
  r.b.pop();
  r.i[0].n = 80;
  assert.deepEqual(book(r).rows[0].slice(2), [
    70,
    0,
    70,
    "已发批次均到厂 尚差 30 米",
  ]);
  assert.deepEqual(book(r).suffixes, []);
  r.i[0].n = 79;
  assert.equal(book(r).suffixes[0].text, "待核");
  assert.equal(available(r, opt, today), null);
  r.i[0].e = null;
  assert.equal(values(r, physical, today)[18], null);
});

test("Cross-owner, reservation, ambiguous, stale, mismatched and reversed evidence cannot clear a line", (t) => {
  enable(t);
  for (const changes of [
    { ExpContractNo: "OTHER" },
    { id: 203 },
    { ckmxid: 202 },
    { cymxid: 222 },
    { cydh: "HELD" },
    { CYNum: 1 },
    { ckmxid: 205, OutStoreNum: -1, ckhdyc: -1 },
  ]) {
    const f = sample(),
      m = f.materials;
    m.rows.push(m.fields.map((k, i) => changes[k] ?? m.rows[0][i]));
    assert.equal(verifiedIssues(f).size, 0);
  }
  for (const [i, v] of [
    [1, "OTHER"],
    [2, "202"],
    [4, "777"],
    [7, "草拟"],
    [8, "OTHER"],
    [10, "IN-00"],
    [11, "OTHER"],
    [13, "red"],
    [14, ""],
    [15, "-90"],
    [16, "2"],
    [17, "92"],
    [21, "领料出库(出运)"],
  ]) {
    const f = sample(undefined, true);
    f.materials.issues.rows[0][i] = v;
    assert.throws(() => project(f), /direct_report_invalid/);
  }
  const f = sample();
  f.materials.issues.version = 2;
  assert.throws(() => project(f), /direct_report_invalid/);
  f.materials.issues.version = 1;
  f.materials.issues.rows = [];
  assert.equal(missing(item(f)).length, 1);
  const corrected = sample();
  corrected.ledgers[6086875].rows[0][6] = "码";
  assert.equal(missing(item(corrected)).length, 1);
});

test(
  "Next desk shows domestic evidence on the original issue without granting new reads",
  { timeout: 90000 },
  async (t) => {
    enable(t);
    const app = await startGroupFixture(t, true);
    app.edition.gps = projectFreight(sample(app.feed), app.edition.gps);
    const path = "cargo/gps/materials?view=tracking-v4";
    await app.request("finance", path, undefined, 403, app.origin);
    const data = await app.request("buyer", path, undefined, 200, app.origin);
    assert.ok(!JSON.stringify(data).includes("6086913"));
    const starts = (params = {}) =>
      app.request(
        "follow",
        path +
          "&" +
          new URLSearchParams({
            follow: "start",
            window: "week",
            riskOnly: "0",
            ...params,
          }),
        undefined,
        200,
        app.origin,
      );
    const list = await starts();
    const group = list.groups.find((g) => g.contract === app.contracts[0]);
    const result = await starts({ revision: list.revision, group: group.id });
    const line = result.detail.rows[0];
    assert.equal(line.facts.arrivalGap, 100);
    assert.equal(line.dispatch.quantity, 100);
    assert.deepEqual(line.lots, []);
    await withDeskBrowser(
      t,
      app,
      async ({
        login,
        visit,
        until,
        has,
        evaluate,
        screen,
        errors,
        command,
      }) => {
        await login("buyer");
        for (const width of [1440, 390]) {
          await command("Emulation.setDeviceMetricsOverride", {
            width,
            height: 910,
            deviceScaleFactor: 1,
            mobile: width === 390,
          });
          await visit("/materials");
          await has("斜纹布");
          const cell = `document.querySelector('[data-field="未出运"][aria-label^="IN-0 "]')`;
          await until(
            `${cell}?.textContent.trim()==="0"`,
            "zero with no review",
          );
          await evaluate(cell + ".click()");
          const evidence = `document.querySelector('[aria-label="查看国内领料出库明细"]')`;
          await until(
            `${evidence}?.textContent.includes("90")`,
            "domestic total",
          );
          await has("无需出运");
          await screen("domestic-" + width);
          await evaluate(
            `(()=>{const s=document.querySelector(".mt-events .mt-inline .mt-ctrl select");s.value="1";s.dispatchEvent(new Event("change",{bubbles:true}));})()`,
          );
          await until(
            `${evidence}?.textContent.includes("91")`,
            "including extra stock",
          );
          await evaluate(evidence + ".click()");
          await has("国内领料 · 无需出运");
          await has("OUT-201");
          await screen("domestic-issue-" + width);
          await evaluate(
            `[...document.querySelectorAll('.mt-events-nav button')].find(x=>x.textContent==='全部事件').click()`,
          );
          await until(
            `document.querySelector('.mt-events-nav [aria-pressed=true]')?.textContent==='全部事件'`,
            "timeline",
          );
          await has("国内领料 · 无需出运");
          assert.ok(
            !(await evaluate("document.body.innerText.includes('未关联出运')")),
          );
        }
        assert.deepEqual(errors, []);
      },
    );
  },
);
