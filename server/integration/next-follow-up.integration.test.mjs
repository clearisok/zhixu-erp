import assert from "node:assert/strict";
import { test } from "node:test";
import { projectFreight } from "../cargo/direct-freight.ts";
import { syntheticEdition } from "./gps-fixture.mjs";
import { day, startFulfillment } from "./next-fulfillment-fixture.mjs";
import { withDeskBrowser } from "./next-desk-browser.mjs";

const route = "cargo/gps/materials?view=tracking-v4&";
const batch = "S-01，DEMO-222\nZZ-MISSING";
const supplier = "云杉织造";
const dataset = (report, rows) => {
  const fields = Object.keys(rows[0]);
  return {
    report,
    fields,
    rows: rows.map((r) => fields.map((k) => r[k] ?? null)),
  };
};

// The real source projection, including purchase/receipt ownership, verified
// units and a declaration. These synthetic contracts share a material, not stock.
function snapshot(archive, extra = 0, at = new Date().toISOString(), pending) {
  const contracts = archive.orders
    .slice(0, 2)
    .map((o, i) => [o.sourceId, o.contract, i ? "S-01-1" : "S-01"]);
  const make = (i, id, color, n, need = 100, vendor = supplier) => ({
    ExpContractNo: contracts[i][1],
    insideorderno: contracts[i][2],
    id,
    lx: "面料",
    CnName: "斜纹布",
    GoodsNo: "TW-90",
    CnComposition: "全棉",
    CnColor: color,
    Brand: "演练品牌",
    SupplyType: "自购",
    QtyUnit: "米",
    TotalNum: need,
    cgmxid: id,
    cgnum: 100,
    cgdh: "PO-" + id,
    SupplierName: vendor,
    InStorageNum: 110,
    cgjq: day(3),
    rkmxid: id,
    rknum: n,
    rkdh: "IN-" + id,
    rkrq: day(-2),
  });
  const rows = [
    {
      ...make(0, 101, "711 藏青", 90),
      ckmxid: 11,
      ckdh: "OUT",
      ckrq: day(-1),
      OutStoreNum: 60,
      ckhdyc: 60,
      cymxid: 21,
      cydh: "SEND",
      cyrq: day(-1),
      CYNum: 60,
      TransType: "Sea",
    },
    make(1, 102, "711 藏青", 110),
    make(0, 103, "800 银灰", 90, 80),
    make(0, 104, "900 朱红", 60, 100, "其他供应商"),
    ...Array.from({ length: extra }, (_, i) =>
      make(0, i + 201, 300 + i + " 样色", 85),
    ),
  ];
  if (pending) {
    Object.assign(rows[1], {
      ckmxid: 12,
      ckdh: "OUT2",
      ckrq: day(-1),
      OutStoreNum: 15,
      ckhdyc: 15,
      cymxid: 22,
      cydh: "SEND2",
      cyrq: day(-1),
      CYNum: 15,
      TransType: "Sea",
    });
  }
  const feed = {
    at,
    contracts,
    materials: dataset("6087051", [...rows, rows[0]]),
    invoices: dataset("6087119", [
      { ckbillno: "OUT", cybillno: "SEND", lx: "面料", invoiceno: "DEMO-CX-A" },
    ]),
    declarations: dataset("6086020", [{ BillNo: "D", InvoiceNo: "DEMO-CX-A" }]),
    ledgers: {
      6086257: dataset(
        "6086257",
        rows.map((r) => ({ ...r, remark: "内部核对专用" })),
      ),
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
      6086930: dataset("6086930", [
        {
          ExpContractNo: rows[0].ExpContractNo,
          id: 21,
          lx: "面料",
          BillNo: "SEND",
          Num: 60,
          qtyunit: "米",
          status: "生效",
        },
      ]),
    },
  };
  if (pending) {
    feed.ledgers[6086930].rows.push([
      rows[1].ExpContractNo,
      22,
      "面料",
      "SEND2",
      15,
      "米",
      "生效",
    ]);
    if (pending !== true) pending(feed);
  }
  return projectFreight(feed, archive);
}

async function fixture(t, withUi) {
  const app = await startFulfillment(t, { withUi });
  const edition = await syntheticEdition(app.pool);
  const archive = edition.gps;
  const refresh = (extra, at, pending) => {
    edition.gps = snapshot(archive, extra, at, pending);
  };
  refresh();
  edition.materialSync = async () => {
    throw Error("must not query original ledger");
  };
  const origin = await app.serve("enabled", edition);
  const request = (role, path, body, status = 200) =>
    app.request(role, path, body, status, origin);
  const read = (role, params, status) =>
    request(role, route + new URLSearchParams(params), undefined, status);
  return { ...app, origin, read, request, refresh, edition };
}

test("Follow-up rechecks access, scope, full-filter PO allocation and demand version before copying", async (t) => {
  const { read, request, primary, refresh } = await fixture(t, false);
  const bySupplier = { follow: "supplier", filter: "all", batch };
  await read("finance", bySupplier, 403);
  await read("buyer", { ...bySupplier, filter: "risk" }, 403);
  await read("buyer", { follow: "unexpected" }, 400);
  await read("buyer", { ...bySupplier, filter: "unknown" }, 400);
  await read(
    "buyer",
    {
      ...bySupplier,
      batch: Array.from({ length: 101 }, (_, i) => "S-" + i).join(","),
    },
    400,
  );
  const scoped = await read("buyer", { ...bySupplier, orderId: primary });
  assert.deepEqual(scoped.unmatched, ["DEMO-222", "ZZ-MISSING"]);
  const byMaterial = await read("buyer", { follow: "material", q: "711" });
  assert.equal(byMaterial.groups.length, 1);
  assert.equal(byMaterial.groups[0].count, 2);
  assert.deepEqual(byMaterial.groups[0].gaps, [{ unit: "米", gap: 10 }]);
  const entry = async (role) => {
    const data = await read(role, bySupplier);
    assert.deepEqual(data.unmatched, ["ZZ-MISSING"]);
    const group = data.groups.find((g) => g.name === supplier);
    assert.ok(group);
    return { ...bySupplier, group: group.id, revision: data.revision, part: 0 };
  };
  const selection = await entry("buyer");
  await read("buyer", { ...bySupplier, group: selection.group }, 400);
  await read("buyer", { ...selection, preview: 1, follow: "material" }, 400);
  await read("finance", { ...selection, preview: 1 }, 403);
  const list = await read("buyer", selection);
  assert.equal(list.canPlan, false);
  assert.equal(list.detail.total, 3);
  for (const { facts } of list.detail.rows) {
    assert.equal(facts.deadline, "");
    assert.equal(facts.risk, "");
    assert.equal("copy" in facts, false);
  }
  const planned = await read("follow", await entry("follow"));
  const active = planned.detail.rows.find(
    ({ material }) => material.ps[0].no === "PO-101",
  );
  assert.ok(active.facts.deadline);
  assert.ok(active.facts.risk);
  assert.equal(active.facts.transit, true);
  assert.equal(active.facts.arrivalGap, 100);
  assert.equal(active.facts.arrived, 0);
  assert.equal(active.facts.gap, 10);
  assert.equal(active.facts.outstanding, 10);
  const transit = await read("buyer", { ...bySupplier, filter: "transit" });
  assert.equal(transit.groups.length, 1);
  assert.equal(transit.groups[0].count, 1);
  const preview = { ...selection, preview: 1 };
  const { preview: first } = await read("buyer", preview);
  assert.equal(first.count, 1);
  assert.match(first.text, /PO-101/);
  assert.equal((await read("buyer", { ...preview, q: "711" })).changed, true);
  assert.equal((await read("follow", preview)).changed, true);
  assert.doesNotMatch(first.text, /PO-10[234]|其他供应商|内部核对专用|排单/);
  assert.equal(
    first.excluded.reduce((n, r) => n + r.count, 0),
    2,
  );

  // Same upstream snapshot, changed V5 selection. A prior preview must expire.
  const { material } = list.detail.rows.find(
    ({ material: m }) => m.ps[0].no === "PO-103",
  );
  const { row } = await request(
    "buyer",
    "cargo/demand?orderId=" + primary + "&key=" + material.demand.key,
  );
  const { key, orderId, version, fingerprint } = row;
  await request("buyer", "cargo/demand", {
    changes: [
      { key, orderId, version, fingerprint, selection: { kind: "purchase" } },
    ],
  });
  const expired = await read("buyer", preview);
  assert.equal(expired.changed, true);
  assert.ok(!expired.preview);
  const renewed = { ...(await entry("buyer")), preview: 1 };
  assert.match((await read("buyer", renewed)).preview.text, /PO-103/);

  refresh(55);
  assert.equal((await read("buyer", renewed)).changed, true);
  const page = await entry("buyer");
  const { detail } = await read("buyer", page);
  assert.ok(detail.total > detail.size);
  assert.equal((await read("buyer", { ...page, part: 1 })).detail.page, 1);
  const { preview: full } = await read("buyer", { ...page, preview: 1 });
  assert.equal(full.count, 57);
  assert.equal(new Set(full.text.match(/PO-\d+/g)).size, 57);
  assert.doesNotMatch(full.text, /PO-102|PO-104/);

  refresh(0, new Date(Date.now() - 61 * 60000).toISOString());
  const stale = await read("buyer", { ...(await entry("buyer")), preview: 1 });
  assert.equal(stale.stale, true);
  assert.equal(stale.preview.count, 0);
  assert.equal(stale.preview.text, "");
  assert.equal(
    (await read("buyer", { ...bySupplier, filter: "chase" })).total,
    0,
  );
});

test(
  "Follow-up drawer supports batch, filters, event return and safe copy on desktop and mobile",
  { timeout: 110000 },
  async (t) => {
    const app = await fixture(t, true);
    await withDeskBrowser(
      t,
      app,
      async ({
        command,
        evaluate,
        until,
        login,
        visit,
        has,
        screen,
        errors,
      }) => {
        await login("follow");
        for (const width of [1440, 390]) {
          const mobile = width === 390;
          await command("Emulation.setDeviceMetricsOverride", {
            width,
            height: mobile ? 844 : 980,
            deviceScaleFactor: 1,
            mobile,
          });
          await command("Emulation.setTouchEmulationEnabled", {
            enabled: mobile,
          });
          const button = (name) =>
            `Array.from(document.querySelectorAll('button')).find(b=>!b.disabled && b.textContent.trim()===${JSON.stringify(name)})`;
          const activate = async (name, expr = button(name)) => {
            await until("!!" + expr, name);
            const point = await evaluate(`(() => {
            const b = ${expr};
            b.scrollIntoView({ block: 'center', inline: 'nearest' });
            b.focus();
            const r = b.getBoundingClientRect();
            return {x: r.x + r.width / 2, y: r.y + r.height / 2};
          })()`);
            if (mobile) {
              await command("Input.dispatchTouchEvent", {
                type: "touchStart",
                touchPoints: [point],
              });
              await command("Input.dispatchTouchEvent", {
                type: "touchEnd",
                touchPoints: [],
              });
            } else {
              for (const type of ["keyDown", "keyUp"])
                await command("Input.dispatchKeyEvent", {
                  type,
                  key: "Enter",
                  code: "Enter",
                  windowsVirtualKeyCode: 13,
                  ...(type === "keyDown"
                    ? { text: "\r", unmodifiedText: "\r" }
                    : {}),
                });
            }
          };
          await visit("/materials");
          await has("斜纹布");
          await screen("follow-main-" + width);
          assert.ok(
            await evaluate(`(() => {
            const input = document.querySelector('.mt-search input.wg-input');
            const rect = input.getBoundingClientRect();
            return rect.width > 0 && rect.left >= 0 && rect.right <= innerWidth &&
              document.elementFromPoint(rect.left + rect.width/2, rect.top + rect.height/2) === input;
          })()`),
            "main search remains visible and usable",
          );
          // Exercise the browser copy handler without touching the desktop clipboard.
          await evaluate(`Object.defineProperty(navigator,'clipboard',{ configurable: true,
          value: { writeText: async text => { window.copies.push(text) } } });
          window.copies = []; true`);
          await activate("跟进");
          await has("物料跟进");
          const search =
            "document.querySelector('textarea[aria-label=批量查款]')";
          const filter =
            "document.querySelector('select[aria-label=跟进状态]')";
          await until(
            "!!document.querySelector('.mt-follow-group')",
            "supplier list",
          );
          await evaluate(search + ".focus()");
          await command("Input.insertText", { text: batch });
          await has("未匹配");
          await has("ZZ-MISSING");
          await screen("follow-summary-" + width);
          await activate("按物料");
          await until(
            "document.querySelector('.mt-follow-group')?.parentElement.innerText.includes('711')",
            "material groups",
          );
          await evaluate(
            filter +
              ".value='transit';" +
              filter +
              ".dispatchEvent(new Event('change',{ bubbles:true }))",
          );
          await until(
            "document.querySelectorAll('.mt-follow-group').length===1 && document.querySelector('.mt-follow-group')?.innerText.includes('711')",
            "transit filter",
          );
          await screen("follow-material-" + width);
          await activate("按供应商");
          const group = `Array.from(document.querySelectorAll('.mt-follow-group button[aria-expanded]')).find(b=>b.textContent.includes('${supplier}'))`;
          await until("!!" + group, "supplier groups");
          await evaluate(
            filter +
              ".value='all';" +
              filter +
              ".dispatchEvent(new Event('change',{ bubbles:true }))",
          );
          await until(
            "document.querySelectorAll('.mt-follow-group').length===2",
            "both suppliers",
          );
          await activate(supplier, group);
          await until(
            "document.querySelectorAll('.mt-follow-row').length===3",
            "all supplier rows",
          );
          await screen("follow-rows-" + width);
          const gap =
            "Array.from(document.querySelectorAll('.mt-follow-row button[data-field=入库缺口]')).find(b=>b.textContent.includes('10'))";
          await activate("入库缺口", gap);
          await has("累计入库");
          await activate(
            "到厂",
            "Array.from(document.querySelectorAll('.mt-events-nav button')).find(b=>b.textContent==='到厂')",
          );
          await has("尚差 100 米");
          await screen("follow-arrival-" + width);
          await activate("返回物料跟进");
          await until(
            "document.activeElement===" + gap,
            "expanded row and focus restored",
          );
          assert.equal(await evaluate(search + ".value"), batch);
          await activate("预览催料清单");
          const preview =
            "document.querySelector('textarea[aria-label=催料清单]')";
          await until(preview + "?.readOnly", "read-only preview");
          const text = await evaluate(preview + ".value");
          assert.match(text, /PO-101/);
          assert.doesNotMatch(text, /PO-10[234]|内部核对专用|其他供应商/);
          await screen("follow-preview-" + width);
          await activate("复制催料清单");
          await has("已复制催料清单");
          assert.deepEqual(await evaluate("window.copies"), [text]);
          await activate("返回明细");
          await activate("预览催料清单");
          await until(preview + "?.readOnly", "second preview");
          app.refresh();
          await activate("复制催料清单");
          await has("数据已变化，请刷新");
          assert.deepEqual(await evaluate("window.copies"), [text]);
          await activate(
            "刷新",
            "document.querySelector('.mt-follow [role=alert] button')",
          );
          await until("!!" + group, "updated supplier list");
          assert.equal(await evaluate(search + ".value"), batch);
        }
        await login("buyer");
        await visit("/materials");
        await has("斜纹布");
        await evaluate(
          "Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='跟进').click()",
        );
        await until(
          "!!document.querySelector('.mt-follow-group')",
          "non-planner list",
        );
        assert.equal(
          await evaluate(
            "document.querySelector('select[aria-label=跟进状态] option[value=risk]').disabled",
          ),
          true,
        );
        assert.deepEqual(errors, []);
      },
    );
  },
);

test("Batch arrival uses current grants and whole membership, survives reordering, and feeds material coverage once", async (t) => {
  const { pool, request, read, edition, refresh, origin, login } =
    await fixture(t, false);
  const api = "cargo/arrivals";
  const overview = () => request("buyer", "cargo/gps");
  const initial = await overview();
  const group = initial.shipments[0].id;
  const draft = {
    group,
    signature: initial.arrivals[group].signature,
    arrived: day(),
  };
  assert.equal(initial.arrivals[group].today, day());
  assert.equal((await request("follow", "cargo/gps")).arrivals, undefined);
  await request("follow", api, draft, 403);
  await request("finance", api, draft, 403);
  await request("buyer", api, undefined, 405);
  for (const arrived of [day(-2), day(1), "2026-02-29", ""])
    await request("buyer", api, { ...draft, arrived }, 400);
  await request("buyer", api, { ...draft, owner: 1 }, 400);
  const denied = await fetch(origin + "/api/v1/" + api, {
    method: "POST",
    headers: {
      Cookie: await login("buyer", origin),
      Origin: "https://invalid.example",
      "Content-Type": "application/json",
      "X-Zhixu-Request": "1",
    },
    body: JSON.stringify(draft),
  });
  assert.equal(denied.status, 403);
  const { gps } = edition;
  const raw = gps.orders[0].items[0].batches[0];
  for (const patch of [
    { issueDay: null },
    { day: day(1) },
    { review: true },
    { unresolved: "pending" },
    { unresolved: "ambiguous" },
    { arrivalSource: "eta", arrived: day(-1) },
    { arrivalSource: "recorded", arrived: day(-1) },
  ]) {
    const backup = { ...raw };
    Object.assign(raw, patch);
    assert.equal((await overview()).arrivals[group]?.signature, undefined);
    await request("buyer", api, draft, 409);
    for (const k of Object.keys(patch)) raw[k] = backup[k];
  }
  gps.orders.push({
    ...gps.orders[0],
    sourceId: "unmatched",
    contract: "HIDDEN",
  });
  const hidden = await overview();
  assert.equal(hidden.arrivals[group].reason, "合同范围待核");
  assert.ok(Object.hasOwn(initial.calendar.dates, group));
  assert.ok(!Object.hasOwn(hidden.calendar.dates, group));
  await request("buyer", "cargo/gps/shipment?group=" + group +
    "&transitRevision=" + initial.calendar.revision, undefined, 409);
  assert.doesNotMatch(JSON.stringify(hidden), /HIDDEN/);
  await request("buyer", api, draft, 409);
  gps.orders.pop();
  refresh();
  await request("buyer", api, draft, 409);
  const current = {
    ...draft,
    signature: (await overview()).arrivals[group].signature,
  };
  const cookie = await login("buyer", origin);
  const submit = async () =>
    (
      await fetch(origin + "/api/v1/" + api, {
        method: "POST",
        headers: {
          Cookie: cookie,
          Origin: origin,
          "Content-Type": "application/json",
          "X-Zhixu-Request": "1",
        },
        body: JSON.stringify(current),
      })
    ).status;
  assert.deepEqual(
    (await Promise.all([submit(), submit()])).sort(),
    [200, 409],
  );
  await request("buyer", api, current, 409);
  const saved = await pool.query(
    "SELECT members, arrived::text, u.username FROM cargo_batch_arrivals r JOIN app_users u ON u.id=r.actor_id",
  );
  assert.equal(saved.rowCount, 1);
  assert.equal(saved.rows[0].username, "drill-buyer");
  assert.equal(saved.rows[0].members[0].quantity, 60);
  assert.equal(saved.rows[0].arrived, day());
  for (const sql of [
    "UPDATE cargo_batch_arrivals SET arrived=arrived",
    "DELETE FROM cargo_batch_arrivals",
    "TRUNCATE cargo_batch_arrivals",
  ])
    await assert.rejects(pool.query(sql), /immutable/);

  refresh();
  edition.gps.orders.reverse();
  const stored = await request("follow", "cargo/gps/shipment?group=" + group);
  assert.equal(stored.shipment.arrivalSource, "manual");
  assert.equal(stored.lines[0].batch.arrived, day());
  const params = { follow: "supplier", filter: "all", batch };
  const data = await read("follow", params);
  const details = await read("follow", {
    ...params,
    group: data.groups.find((g) => g.name === supplier).id,
    revision: data.revision,
    part: 0,
  });
  const active = details.detail.rows.find(
    ({ material }) => material.ps[0].no === "PO-101",
  );
  assert.equal(active.facts.arrived, 60);
  assert.equal(active.facts.arrivalGap, 40);
  assert.equal(active.facts.transit, false);
  const batchLine = edition.gps.orders
    .flatMap((o) => o.items)
    .flatMap((d) => d.batches)[0];
  assert.equal(batchLine.arrived, null);
  batchLine.qty++;
  const drifted = await overview();
  assert.ok(!Object.hasOwn(drifted.calendar.dates, group));
  assert.equal(drifted.shipments[0].phase, "待核对");
  assert.equal(drifted.shipments[0].checkCount, 1);
  const review = await request("buyer", "cargo/gps/shipment-review?group=" + group);
  assert.equal(review.lines[0].action, undefined);
  assert.match(review.lines[0].reason, /数量/);
  assert.equal(drifted.shipments[0].confirmed, 0);
  assert.equal(drifted.arrivals[group].signature, undefined);
  await request("buyer", api, current, 409);
});

const mergeApi = "cargo/shipment-merges";
async function mergeCase(t) {
  const f = await fixture(t, false);
  const { request, refresh, pool } = f;
  const overview = () => request("buyer", "cargo/gps");
  const reset = (edit = true) => refresh(0, undefined, edit);
  reset();
  const initial = await overview();
  const target = initial.shipments.find((s) => !s.unresolved).id;
  const source = initial.shipments.find((s) => s.unresolved).id;
  const input = {
    group: source,
    invoice: " DEMO-CX-A ",
    capturedAt: initial.capturedAt,
  };
  const preview = (data = input, status = 200) =>
    request("buyer", mergeApi + "/preview", data, status);
  const submit = (result, status = 200) =>
    request(
      "buyer",
      mergeApi,
      { ...input, signature: result.signature },
      status,
    );
  const arrive = (view, status = 200) =>
    request(
      "buyer",
      "cargo/arrivals",
      {
        group: target,
        signature: view.arrivals[target].signature,
        arrived: day(),
      },
      status,
    );
  const count = async () =>
    (await pool.query("SELECT * FROM cargo_shipment_merges")).rowCount;
  return {
    ...f,
    input,
    preview,
    submit,
    arrive,
    count,
    overview,
    target,
    initial,
    reset,
  };
}

test("Start follow-up rechecks invoice membership before arrival even on an unchanged snapshot", async (t) => {
  const { read, target, preview, submit, initial, overview, request } = await mergeCase(t);
  const query = { follow: "start", shipmentGroup: target };
  const before = await read("follow", query);
  assert.equal(before.detail.total, 1);
  await submit(await preview());
  const merged = await overview();
  assert.equal(merged.capturedAt, initial.capturedAt);
  assert.deepEqual(merged.calendar.dates, { [target]: initial.calendar.dates[target] });
  assert.notEqual(merged.calendar.revision, initial.calendar.revision);
  await request("buyer", "cargo/gps/shipment?group=" + target +
    "&transitRevision=" + initial.calendar.revision, undefined, 409);
  const expired = await read("follow", { ...query, revision: before.revision });
  assert.ok(expired.changed && !expired.detail);
  const after = await read("follow", query);
  assert.notEqual(after.scopeRevision, before.scopeRevision);
  assert.equal(after.detail.total, 2);
  assert.deepEqual(after.detail.rows.flatMap(r => r.lots.filter(l => l.group === target).map(l => l.n)).sort((a,b) => a-b), [15, 60]);
});

test("Merge: checked invoice only, stale preview, permissions, immutable receipt and upstream reconciliation", async (t) => {
  const {
    pool,
    request,
    read,
    initial,
    target,
    preview,
    submit,
    arrive,
    count,
    input,
    overview,
    reset,
    edition,
    origin,
    login,
  } = await mergeCase(t);
  await request("follow", mergeApi + "/preview", input, 403);
  await request("buyer", mergeApi, undefined, 405);
  await request("buyer", mergeApi, input, 400);
  await preview({ ...input, invoice: "DEMO-CX-NOT-REAL" }, 409);
  await preview({ ...input, group: target }, 409);
  await preview({ ...input, capturedAt: "old" }, 409);
  const old = await preview();
  assert.equal(old.lines, 2);
  assert.equal(old.contracts, 2);
  assert.equal(old.arrived, null);
  assert.equal(await count(), 0);
  await arrive(initial);
  await submit(old, 409);
  const before = await pool.query("SELECT * FROM cargo_batch_arrivals");
  const p = await preview();
  assert.equal(p.arrived, day());
  assert.equal(p.basis, "manual");
  assert.equal(p.source.lines[0].batch.qty, 15);
  assert.equal(p.invoice, "DEMO-CX");
  await request("follow", mergeApi, { ...input, signature: p.signature }, 403);
  const cookie = await login("buyer", origin);
  const post = async () =>
    (
      await fetch(origin + "/api/v1/" + mergeApi, {
        method: "POST",
        headers: {
          Cookie: cookie,
          Origin: origin,
          "Content-Type": "application/json",
          "X-Zhixu-Request": "1",
        },
        body: JSON.stringify({ ...input, signature: p.signature }),
      })
    ).status;
  assert.deepEqual((await Promise.all([post(), post()])).sort(), [200, 409]);
  await submit(p, 409);
  assert.equal(await count(), 1);
  assert.deepEqual(
    (await pool.query("SELECT * FROM cargo_batch_arrivals")).rows,
    before.rows,
  );
  for (const sql of [
    "UPDATE cargo_shipment_merges SET invoice=invoice",
    "DELETE FROM cargo_shipment_merges",
    "TRUNCATE cargo_shipment_merges",
  ])
    await assert.rejects(pool.query(sql), /immutable/);
  const check = async () => {
    const { shipments, calendar } = await overview();
    assert.deepEqual(calendar.dates, {});
    assert.equal(shipments.length, 1);
    assert.equal(shipments[0].confirmed, 2);
    assert.equal(shipments[0].arrivalSource, "manual");
    assert.deepEqual(shipments[0].mergedIssues, ["OUT2"]);
    assert.deepEqual(shipments[0].arrivals, [day()]);
    const detail = await request(
      "follow",
      "cargo/gps/shipment?group=" + target,
    );
    assert.deepEqual(
      detail.lines.map((x) => x.batch.qty).sort((a, b) => a - b),
      [15, 60],
    );
    const params = { follow: "supplier", filter: "all", batch };
    const data = await read("follow", params);
    const { detail: coverage } = await read("follow", {
      ...params,
      group: data.groups.find((g) => g.name === supplier).id,
      revision: data.revision,
      part: 0,
    });
    const material = coverage.rows.find(
      (r) => r.material.ps[0].no === "PO-102",
    );
    assert.equal(material.facts.arrived, 15);
    assert.equal(material.facts.arrivalGap, 85);
    assert.equal(material.material.b[0].inv, "DEMO-CX");
  };
  await check();
  assert.ok(
    edition.gps.orders.some((o) =>
      o.items.some((i) => i.batches.some((b) => b.unresolved === "pending")),
    ),
  );
  reset();
  edition.gps.orders.reverse();
  await check();
  reset((feed) =>
    feed.invoices.rows.push(["OUT2", "SEND2", "面料", "DEMO-CX-A"]),
  );
  await check();
  reset((feed) => {
    feed.invoices.rows.push(["OUT2", "SEND2", "面料", "OTHER"]);
    feed.declarations.rows.push(["E", "OTHER"]);
  });
  const changed = (await overview()).shipments;
  assert.equal(changed.find((s) => s.id === target).confirmed, 1);
  assert.equal(changed.find((s) => s.id !== target).confirmed, 0);
  assert.equal(changed.find((s) => s.id !== target).phase, "待复核");
  assert.equal(await count(), 1);
});

test("Merge: unreceived invoice gets one complete confirmation and cannot use an old signature", async (t) => {
  const {
    initial,
    overview,
    arrive,
    preview,
    submit,
    input,
    target,
    pool,
    edition,
    reset,
  } = await mergeCase(t);
  const pending = edition.gps.orders
    .flatMap((o) => o.items.flatMap((i) => i.batches))
    .find((b) => b.unresolved);
  const p = await preview({ ...input, invoice: "DEMO-CX" });
  const data = await preview();
  assert.equal(p.lines, data.lines);
  for (const patch of [
    { issueDay: day(1) },
    { unresolved: "undeclared-express" },
    { unresolved: "ambiguous" },
    { issue: "" },
  ]) {
    const copy = { ...pending };
    Object.assign(pending, patch);
    await preview(input, 409);
    Object.assign(pending, copy);
  }
  pending.qty++;
  await submit(data, 409);
  pending.qty--;
  await submit(data);
  await arrive(initial, 409);
  const merged = await overview();
  assert.equal(merged.shipments.length, 1);
  assert.equal(merged.shipments[0].confirmed, 0);
  assert.equal(merged.shipments[0].lines, 2);
  await arrive(merged);
  reset();
  assert.equal((await overview()).shipments[0].confirmed, 2);
  const saved = await pool.query("SELECT members FROM cargo_batch_arrivals");
  assert.equal(saved.rows[0].members.length, 2);
  reset((feed) =>
    feed.invoices.rows.push(["OUT2", "SEND2", "面料", "DEMO-CX-A"]),
  );
  assert.equal((await overview()).shipments[0].confirmed, 2);
  reset();
  edition.gps.orders
    .flatMap((o) => o.items.flatMap((i) => i.batches))
    .find((b) => b.unresolved).qty++;
  const drift = await overview();
  assert.deepEqual(drift.calendar.dates, {});
  assert.ok(drift.shipments.every((b) => !b.confirmed));
  assert.equal(drift.arrivals[target]?.signature, undefined);
});

test("Merge: inherited original dates and historical estimates remain distinct, impossible dates blocked", async (t) => {
  for (const basis of ["recorded", "eta"]) {
    await t.test(basis, async (t) => {
      const { edition, preview, submit, input, overview, read, count } =
        await mergeCase(t);
      const target = edition.gps.orders
        .flatMap((o) => o.items.flatMap((i) => i.batches))
        .find((b) => b.invoice);
      const pending = edition.gps.orders
        .flatMap((o) => o.items.flatMap((i) => i.batches))
        .find((b) => b.unresolved);
      target.arrivalSource = basis;
      target.arrived = day(-2);
      await preview(input, 409);
      target.arrived = day(-1);
      if (basis === "eta") target.eta = target.arrived;
      edition.gps.incompleteBatches = new Set([pending.group]);
      await preview(input, 409);
      edition.gps.incompleteBatches.clear();
      const p = await preview();
      assert.equal(p.basis, basis);
      await submit(p);
      const [s] = (await overview()).shipments;
      assert.equal(s.arrivalSource, basis);
      assert.equal(s.confirmed, 2);
      assert.equal(await count(), 1);
      const params = { follow: "supplier", filter: "all", batch };
      const data = await read("follow", params);
      const { detail } = await read("follow", {
        ...params,
        group: data.groups.find((g) => g.name === supplier).id,
        revision: data.revision,
        part: 0,
      });
      const row = detail.rows.find((r) => r.material.ps[0].no === "PO-102");
      assert.equal(row.facts.arrived, basis === "eta" ? 0 : 15);
    });
  }
});

test("Merge: a matching declaration preserves the original ETA backfill, never a conflicting arrival", async (t) => {
  const { reset, overview, preview, request, edition, count } =
    await mergeCase(t);
  function historical(feed) {
    const { rows, fields } = feed.materials;
    for (const row of rows) {
      const bill = row[fields.indexOf("ckdh")];
      if (!bill) continue;
      const date = bill === "OUT" ? "2026-11-01" : "2026-11-02";
      row[fields.indexOf("ckrq")] = row[fields.indexOf("cyrq")] = date;
    }
  }
  reset(historical);
  const initial = await overview();
  const input = {
    group: initial.shipments.find((s) => s.unresolved).id,
    invoice: "DEMO-CX",
    capturedAt: initial.capturedAt,
  };
  const p = await preview(input);
  assert.equal(p.basis, "eta");
  assert.equal(p.arrived, "2026-11-19");
  await request("buyer", mergeApi, { ...input, signature: p.signature });
  async function checkBackfill() {
    const { shipments } = await overview();
    assert.equal(shipments.length, 1);
    const [batch] = shipments;
    assert.deepEqual(batch.eta, ["2026-11-19"]);
    assert.deepEqual(batch.arrivals, batch.eta);
    assert.equal(batch.arrivalSource, "eta");
    assert.equal(batch.confirmed, 2);
    assert.deepEqual(batch.mergedIssues, ["OUT2"]);
  }
  await checkBackfill();
  reset((feed) => {
    historical(feed);
    feed.invoices.rows.push(["OUT2", "SEND2", "面料", "DEMO-CX-A"]);
  });
  await checkBackfill();
  const original = edition.gps.orders
    .flatMap((o) => o.items.flatMap((i) => i.batches))
    .find((b) => b.issue === "OUT");
  assert.equal(original.arrived, "2026-11-20");
  assert.equal(await count(), 1);
  original.arrivalSource = "recorded";
  assert.equal((await overview()).shipments[0].phase, "待复核");
  original.arrivalSource = "eta";
  original.arrived = "2026-11-21";
  assert.equal((await overview()).shipments[0].phase, "待复核");
});

test("Merge: successive additions keep the signed prefix and target estimate when declarations catch up", async (t) => {
  const { reset, request, overview, preview, arrive, count } =
    await mergeCase(t);
  function extra(feed) {
    const cols = feed.materials.fields;
    const second = feed.materials.rows[1];
    second[cols.indexOf("ckrq")] = day();
    const third = [...second];
    for (const key of ["id", "cgmxid", "rkmxid", "ckmxid", "cymxid"])
      third[cols.indexOf(key)] = 502;
    third[cols.indexOf("ckdh")] = "OUT3";
    third[cols.indexOf("cydh")] = "SEND3";
    feed.materials.rows.push(third);
    feed.ledgers[6086930].rows.push([
      third[cols.indexOf("ExpContractNo")], 502, "面料", "SEND3", 15, "米", "生效",
    ]);
  }
  reset(extra);
  const initial = await overview();
  const [target] = initial.shipments.filter((s) => s.invoices.length);
  assert.deepEqual(target.eta, [day(17)]);
  await arrive(initial);
  const pending = initial.shipments.filter((s) => s.unresolved);
  assert.equal(pending.length, 2);
  const drafts = pending.map((s) => ({
    group: s.id,
    invoice: "DEMO-CX",
    capturedAt: initial.capturedAt,
  }));
  const save = (input, p, status = 200) =>
    request("buyer", mergeApi, { ...input, signature: p.signature }, status);
  const stale = await preview(drafts[1]);
  await save(drafts[0], await preview(drafts[0]));
  await save(drafts[1], stale, 409);
  await save(drafts[1], await preview(drafts[1]));
  assert.equal(await count(), 2);
  reset((feed) => {
    extra(feed);
    feed.invoices.rows.push(
      ["OUT2", "SEND2", "面料", "DEMO-CX-A"],
      ["OUT3", "SEND3", "面料", "DEMO-CX-A"],
    );
  });
  const view = await overview();
  assert.equal(view.shipments.length, 1);
  assert.equal(view.shipments[0].confirmed, 3);
  assert.deepEqual(view.shipments[0].eta, target.eta);
  assert.deepEqual(view.shipments[0].mergedIssues, ["OUT2", "OUT3"]);
});

function sameInvoice(f) {
  f.invoices.rows.push(["OUT2", "SEND2", "面料", "DEMO-CX-A"]);
}

function mixedInvoice(f) {
  sameInvoice(f);
  f.ledgers[6086930].rows[0][6] = "草拟";
  const { fields, rows } = f.materials;
  for (const key of ["ckmxid", "ckrq", "OutStoreNum", "ckhdyc"])
    rows[1][fields.indexOf(key)] = null;
}

test("Receipt integrity: outbound evidence wins over dispatch status and unit labels, never over missing or conflicting evidence", async t => {
  const { refresh, request, pool, edition } = await fixture(t, false);
  const at = edition.gps.capturedAt;
  const get = () => request("buyer", "cargo/gps");
  const initial = await get(), group = initial.shipments[0].id;
  const draft = { group, signature: initial.arrivals[group].signature, arrived: day() };
  const check = async (edit, reason) => {
    refresh(0, at, edit);
    const current = await get();
    assert.match(current.arrivals[group].reason, reason);
    assert.ok(!Object.hasOwn(current.calendar.dates, group));
    assert.equal(current.shipments.find(s => s.id === group).phase, "待核对");
    await request("buyer", "cargo/arrivals", draft, 409);
  };
  for (const status of ["草拟", "作废", ""]) {
    refresh(0, at, f => { f.ledgers[6086930].rows[0][6] = status; });
    const current = await get();
    assert.ok(current.arrivals[group].signature);
    assert.equal(current.calendar.dates[group], initial.calendar.dates[group]);
    assert.equal(current.shipments.find(s => s.id === group).confirmed, 0);
  }
  await check(f => { f.ledgers[6086930].rows.length = 0; }, /缺少唯一出运依据/);
  await check(f => { f.ledgers[6086930].rows[0][3] = "WRONG"; }, /关联不一致/);
  await check(f => { f.ledgers[6086930].rows[0][4] = 59; }, /出运单数量与分配不一致/);
  await check(f => {
    const {fields, rows} = f.materials;
    for (const row of rows)
      if (row[fields.indexOf("cymxid")] === 21) row[fields.indexOf("OutStoreNum")] = 50;
  }, /数量/);
  await check(f => {
    sameInvoice(f);
    f.ledgers[6086930].rows[1][6] = "草拟";
    f.ledgers[6086930].rows[1][4] = 13;
  }, /出运单数量与分配不一致/);
  assert.equal((await pool.query("SELECT 1 FROM cargo_batch_arrivals")).rowCount, 0);
  refresh(0, at, f => {
    sameInvoice(f);
    f.ledgers[6086930].rows[0][5] = "千克";
    f.ledgers[6086930].rows[1][6] = "草拟";
  });
  const current = await get();
  assert.equal(current.shipments[0].unitWarnings, 1);
  assert.ok(current.calendar.dates[group]);
  await request("buyer", "cargo/arrivals", { ...draft, signature: current.arrivals[group].signature });
  assert.equal((await get()).shipments[0].confirmed, 2);
});

test("Receipt integrity: identity changes invalidate a manual arrival, a status change alone does not", async t => {
  const { refresh, request, pool, read, edition } = await fixture(t, false);
  const at = edition.gps.capturedAt;
  const get = () => request("buyer", "cargo/gps");
  const initial = await get(), group = initial.shipments[0].id;
  const draft = { group, signature: initial.arrivals[group].signature, arrived: day() };
  const unit = f => {
    for (const table of [f.materials, ...Object.values(f.ledgers)])
      for (const row of table.rows)
        for (let i = 0; i < row.length; i++) if (row[i] === "米") row[i] = "千克";
  };
  refresh(0, at, unit);
  await request("buyer", "cargo/arrivals", draft, 409);
  refresh(0, at);
  await request("buyer", "cargo/arrivals", draft);
  const history = () => pool.query("SELECT members, fingerprint FROM cargo_batch_arrivals");
  const saved = (await history()).rows;
  refresh(0, undefined, f => { f.ledgers[6086930].rows[0][6] = "作废"; });
  assert.equal((await get()).shipments.find(s => s.id === group).confirmed, 1);
  for (const edit of [
    unit,
    ...["CnName", "CnColor", "CnComposition"].map(field => f => {
      for (const table of [f.materials, f.ledgers[6086257]])
        for (const row of table.rows)
          if (row[table.fields.indexOf("id")] === 101) row[table.fields.indexOf(field)] = "变更";
    }),
  ]) {
    refresh(0, undefined, edit);
    const view = await get();
    assert.equal(view.shipments.find(s => s.id === group).phase, "待复核");
    assert.equal(view.arrivals[group].signature, undefined);
    const params = { follow: "supplier", filter: "all", batch };
    const data = await read("follow", params);
    const detail = await read("follow", { ...params, group: data.groups.find(g => g.name === supplier).id, revision: data.revision, part: 0 });
    const row = detail.detail.rows.find(r => r.material.ps[0].no === "PO-101");
    assert.equal(row.material.b[0].arr, "");
    assert.equal(row.facts.arrived, 0);
    assert.equal(row.facts.arrivalGap, 100);
    await request("buyer", "cargo/arrivals", draft, 409);
  }
  refresh();
  assert.equal((await get()).shipments[0].confirmed, 1);
  assert.deepEqual((await history()).rows, saved);
});

test("Receipt integrity: invalid newly merged allocation cannot inherit a signed invoice", async t => {
  const { reset, arrive, initial, preview, input, count, overview } = await mergeCase(t);
  await arrive(initial);
  reset(f => { f.ledgers[6086930].rows[1][6] = "草拟"; });
  assert.equal((await preview({ ...input, capturedAt: (await overview()).capturedAt })).arrived, day());
  reset(f => { f.ledgers[6086930].rows[1][4] = 12; });
  await preview({ ...input, capturedAt: (await overview()).capturedAt }, 409);
  assert.equal(await count(), 0);
});

const actionApi = "cargo/shipment-actions";
const reviewApi = group => "cargo/gps/shipment-review?group=" + group;
const shipmentApi = group => "cargo/gps/shipment?group=" + group;

const decisionApi = "cargo/shipment-decisions";
const chooseApi = (group) => reviewApi(group) + "&decide=1";
function expressSource(f) {
  f.materials.rows[1][f.materials.fields.indexOf("TransType")] = "Express";
}

test("Decisions: independent express is explicit, idempotent and cannot be signed again after a declaration", async (t) => {
  const { request, refresh, pool, edition, secondary } = await fixture(t, false);
  const get = () => request("buyer", "cargo/gps");
  const edit = (extra = () => {}, when) =>
    refresh(0, when, (f) => {
      expressSource(f);
      extra(f);
    });
  edit();
  const start = await get();
  const group = start.shipments.find((s) => s.unresolved === "undeclared-express").id;
  assert.equal(start.arrivals[group], undefined);
  assert.equal(start.decisions[group].label, "待归批");
  const detail = (role) => request(role, chooseApi(group));
  const viewer = await detail("follow");
  assert.ok(!viewer.decision.token && viewer.decision.restriction);
  const d = await detail("buyer");
  assert.equal(d.lines[0].dispatch, "SEND2");
  assert.equal(d.decision.version, start.decisions[group].version);
  assert.ok(d.decision.targets[0].choices.some((c) => c.value === "express"));
  const cmd = {
    group,
    line: null,
    choice: "express",
    waybill: " sf-test01 ",
    signature: d.decision.token,
  };
  await request("follow", decisionApi, cmd, 403);
  await request("buyer", decisionApi, { ...cmd, waybill: " " }, 400);
  await request("buyer", decisionApi, { ...cmd, arrived: day() }, 400);
  await request("buyer", decisionApi, { ...cmd, line: d.lines[0].id }, 409);
  const at = edition.gps.capturedAt;
  edit(() => {}, new Date(Date.now() - 3700000).toISOString());
  assert.ok(!(await detail("buyer")).decision.token);
  await request("buyer", decisionApi, cmd, 409);
  edit(() => {}, at);
  await request("buyer", decisionApi, cmd);
  await request("buyer", decisionApi, cmd, 409);
  const grouped = await get(),
    ticket = grouped.shipments.find((s) => s.id === group);
  assert.equal(ticket.independentWaybill, "SF-TEST01");
  assert.equal(ticket.unresolved, undefined);
  assert.deepEqual(ticket.invoices, []);
  assert.equal(ticket.confirmed, 0);
  assert.equal(grouped.decisions[group], undefined);
  assert.equal(
    (await request("buyer", "cargo/gps/order?orderId=" + secondary)).shipments[0]
      .independentWaybill,
    "SF-TEST01",
  );
  assert.ok(grouped.arrivals[group].signature);
  const receipt = { group, signature: grouped.arrivals[group].signature, arrived: day() };
  await request("buyer", "cargo/arrivals", { ...receipt, arrived: day(-3) }, 400);
  await request("buyer", "cargo/arrivals", receipt);
  await request("buyer", "cargo/arrivals", receipt, 409);
  edit();
  const signed = (await get()).shipments.find((s) => s.id === group);
  assert.equal(signed.arrivalSource, "manual");
  assert.deepEqual(signed.arrivals, [day()]);
  assert.equal(
    edition.gps.orders
      .flatMap((t) => t.items.flatMap((i) => i.batches))
      .find((b) => b.group === group).unresolved,
    "undeclared-express",
  );
  edit((f) => {
    f.invoices.rows.push(["OUT2", "SEND2", "面料", "DEMO-CX-A"]);
  });
  const moved = await get();
  assert.equal(moved.shipments.length, 1);
  const changed = moved.shipments[0];
  assert.ok(changed.expressConflict);
  assert.equal(changed.confirmed, 0);
  assert.equal(moved.arrivals[changed.id].signature, undefined);
  assert.equal(moved.decisions[changed.id].label, "快递归属待复核");
  const conflictDetail = await request("buyer", chooseApi(changed.id));
  assert.deepEqual(conflictDetail.decision.originals, ["原快递运单 SF-TEST01 · 原登记 " + day()]);
  await request("buyer", "cargo/arrivals", receipt, 409);
  edit((f) => {
    f.materials.rows[1][f.materials.fields.indexOf("ckmxid")] = 78;
  });
  const conflict = await get();
  assert.equal(conflict.arrivals[group].reason, "快递归属待复核");
  assert.equal((await pool.query("SELECT 1 FROM cargo_batch_arrivals")).rowCount, 1);
  assert.equal((await pool.query("SELECT 1 FROM cargo_shipment_decisions")).rowCount, 1);
  await assert.rejects(pool.query("DELETE FROM cargo_shipment_decisions"), { code: "23514" });
});

test("Decisions: a disappeared declaration cannot create an express receipt over an already signed allocation", async (t) => {
  const { request, refresh, pool } = await fixture(t, false);
  refresh(0, undefined, (f) => {
    expressSource(f);
    sameInvoice(f);
  });
  const first = await request("buyer", "cargo/gps");
  const group = first.shipments[0].id;
  await request("buyer", "cargo/arrivals", {
    group,
    signature: first.arrivals[group].signature,
    arrived: day(),
  });
  refresh(0, undefined, expressSource);
  const next = await request("buyer", "cargo/gps");
  const missing = next.shipments.find((b) => b.unresolved === "undeclared-express").id;
  assert.equal(next.decisions[missing].label, "快递归属待复核");
  const { decision } = await request("buyer", chooseApi(missing));
  assert.deepEqual(decision.originals, ["原明细已登记 " + day()]);
  assert.ok(!decision.targets[0].choices.some((x) => x.value === "express"));
  await request(
    "buyer",
    decisionApi,
    {
      group: missing,
      line: null,
      signature: decision.token,
      choice: "express",
      waybill: "TEST-OVERLAP",
    },
    409,
  );
  assert.equal((await pool.query("SELECT 1 FROM cargo_shipment_decisions")).rowCount, 0);
});

test("Decisions: keep historical ETA, review missing and conflicting evidence, and never sign from an opinion", async (t) => {
  const { request, refresh, pool } = await fixture(t, false);
  const inspect = async (change) => {
    refresh(0, undefined, (f) => {
      sameInvoice(f);
      change(f);
    });
    const view = await request("buyer", "cargo/gps");
    const group = view.shipments[0].id;
    assert.equal(view.arrivals[group]?.signature, undefined);
    return request("buyer", chooseApi(group));
  };
  const eta = await inspect((f) => {
    const { fields, rows } = f.materials;
    for (const row of rows)
      if (row[fields.indexOf("cymxid")])
        row[fields.indexOf("ckrq")] = row[fields.indexOf("cyrq")] = "2026-11-01";
    f.ledgers[6086930].rows[1][4] = 12;
  });
  assert.match(eta.decision.reason, /按预计日补录/);
  assert.equal(eta.lines[0].ledgerQty, 12);
  const vote = { group: eta.group, line: null, signature: eta.decision.token, choice: "keepDate" };
  await request("buyer", decisionApi, vote);
  const saved = await request("buyer", "cargo/gps");
  assert.equal(saved.shipments[0].arrivalSource, "eta");
  assert.equal(saved.shipments[0].checkCount, 1);
  assert.equal(saved.decisions[eta.group].result, "保留补录 · 另有 1 行待核");
  const options = (detail) =>
    detail.decision.targets.flatMap((target) => target.choices.map((c) => c.value));
  const missing = await inspect((f) => f.ledgers[6086930].rows.pop());
  assert.deepEqual(options(missing), ["waitProof", "wrongOwner"]);
  assert.equal(missing.lines[0].out, missing.lines[0].qty);
  const unit = await inspect((f) => {
    f.ledgers[6086930].rows[1][5] = "";
  });
  assert.deepEqual(options(unit), ["waitUnit", "wrongUnit"]);
  assert.equal(unit.lines[0].explanation, "出运单缺少单位");
  const over = await inspect((f) => {
    f.materials.rows[1][f.materials.fields.indexOf("OutStoreNum")] = 16;
  });
  assert.deepEqual(options(over), ["wrongQty", "waitProof"]);
  assert.equal((await pool.query("SELECT 1 FROM cargo_batch_arrivals")).rowCount, 0);
});

test("Decisions: evidence-bound opinions survive refresh, not a changed scope, and do not unlock merging", async (t) => {
  const { request, refresh, pool, edition } = await fixture(t, false);
  const get = () => request("buyer", "cargo/gps");
  refresh(0, undefined, true);
  const a = await get(),
    group = a.shipments.find((s) => s.unresolved === "pending").id;
  const detail = () => request("buyer", chooseApi(group));
  const d = await detail();
  const opinion = { group, line: null, choice: "waitDocs", signature: d.decision.token };
  await request("buyer", decisionApi, { ...opinion, choice: "express", waybill: "TEST" }, 409);
  await request("buyer", decisionApi, opinion);
  await request("buyer", decisionApi, { ...opinion, choice: "wrongOwner" }, 409);
  refresh(0, undefined, true);
  assert.equal((await get()).decisions[group].result, "等补单");
  const next = await detail();
  assert.equal(next.decision.targets[0].selected, "waitDocs");
  await request("buyer", decisionApi, {
    ...opinion,
    choice: "wrongOwner",
    signature: next.decision.token,
  });
  assert.equal((await detail()).decision.targets[0].history.length, 2);
  const at = edition.gps.capturedAt;
  refresh(0, at, (f) => {
    f.materials.rows[1][f.materials.fields.indexOf("OutStoreNum")] = 8;
  });
  const partial = await detail();
  assert.equal((await get()).decisions[group].result, undefined);
  assert.equal(partial.lines[0].action, undefined);
  assert.match(partial.lines[0].explanation, /尚未足量出库/);
  const wait = {
    ...opinion,
    line: partial.lines[0].id,
    choice: "waitBalance",
    signature: partial.decision.token,
  };
  await request("buyer", decisionApi, { ...wait, choice: "match" }, 409);
  await request("buyer", decisionApi, wait);
  const unresolved = await get();
  assert.equal(unresolved.shipments.find((s) => s.id === group).checkCount, 1);
  assert.equal(unresolved.arrivals[group], undefined);
  assert.match(unresolved.decisions[group].result, /等余量出库/);
  assert.equal((await pool.query("SELECT 1 FROM cargo_shipment_decisions")).rowCount, 3);
  assert.equal((await pool.query("SELECT 1 FROM cargo_shipment_actions")).rowCount, 0);
  assert.equal((await pool.query("SELECT 1 FROM cargo_batch_arrivals")).rowCount, 0);
});

test("Decisions: two competing claims, reused waybill, and incomplete express proof", async (t) => {
  const { request, refresh, pool, login, origin } = await fixture(t, false);
  const ticket = async () => {
    const view = await request("buyer", "cargo/gps");
    const group = view.shipments.find((s) => s.unresolved === "undeclared-express").id;
    const { decision } = await request("buyer", chooseApi(group));
    return {
      group,
      line: null,
      choice: "express",
      waybill: "TEST-TRACK",
      signature: decision.token,
    };
  };
  refresh(0, undefined, (f) => {
    expressSource(f);
    f.materials.rows[1][f.materials.fields.indexOf("OutStoreNum")] = 8;
  });
  await request("buyer", decisionApi, await ticket(), 409);
  refresh(0, undefined, expressSource);
  const claim = await ticket();
  const session = await login("buyer", origin);
  const post = () =>
    fetch(origin + "/api/v1/" + decisionApi, {
      method: "POST",
      headers: {
        Cookie: session,
        Origin: origin,
        "Content-Type": "application/json",
        "X-Zhixu-Request": "1",
      },
      body: JSON.stringify(claim),
    }).then((r) => r.status);
  assert.deepEqual((await Promise.all([post(), post()])).sort(), [200, 409]);
  refresh(0, undefined, (f) => {
    expressSource(f);
    for (const row of [f.materials.rows[0], f.materials.rows.at(-1)])
      row[f.materials.fields.indexOf("TransType")] = "Express";
    f.declarations.rows[0][1] = "UNRELATED";
  });
  const next = await ticket();
  assert.notEqual(next.group, claim.group);
  await request("buyer", decisionApi, { ...next, waybill: "test-track" }, 409);
  await request("buyer", decisionApi, { ...next, waybill: "ANOTHER" }, 200);
  assert.equal((await pool.query("SELECT 1 FROM cargo_shipment_decisions")).rowCount, 2);
});

for (const width of [1440, 390])
  test(
    "Arrival decisions UI: review, defer, change, independent express and receipt at " + width,
    { timeout: 90000 },
    async (t) => {
      const f = await fixture(t, true);
      f.refresh(0, undefined, expressSource);
      const waybill = "TEST-EXP-" + width;
      const count = async () =>
        (await f.pool.query("SELECT 1 FROM cargo_shipment_decisions")).rowCount;
      await withDeskBrowser(
        t,
        f,
        async ({ command, evaluate, until, login, visit, has, screen, errors }) => {
          const dialog = "document.querySelector('[role=dialog]')";
          const button = (label, where = "document") =>
            "Array.from(" +
            where +
            ".querySelectorAll('button')).find(b=>b.textContent.trim()===" +
            JSON.stringify(label) +
            " && !b.disabled)";
          const click = async (label, where) => {
            const selector = button(label, where);
            await until("!!(" + selector + ")", label);
            const pos = await evaluate(`(async()=>{
        const b=${selector};
        b.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"});
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        const r=b.getBoundingClientRect(), x=r.x+r.width/2,y=r.y+r.height/2;
        return b.contains(document.elementFromPoint(x,y)) && {x,y};
      })()`);
            assert.ok(pos, label + " is reachable");
            if (width === 390) {
              await command("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [pos] });
              await command("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
              if (process.env.WEAVEOPS_DRILL_EVIDENCE === "1")
                await evaluate("new Promise(done=>setTimeout(done,400))");
            } else {
              await evaluate(selector + ".focus()");
              for (const type of ["keyDown", "keyUp"])
                await command("Input.dispatchKeyEvent", {
                  type,
                  key: "Enter",
                  code: "Enter",
                  windowsVirtualKeyCode: 13,
                  ...(type === "keyDown" ? { text: "\r", unmodifiedText: "\r" } : {}),
                });
            }
          };
          await command("Emulation.setDeviceMetricsOverride", {
            width,
            height: width === 390 ? 844 : 960,
            deviceScaleFactor: 1,
            mobile: width === 390,
          });
          await command("Emulation.setTouchEmulationEnabled", { enabled: width === 390 });
          await login("buyer");
          await visit("/transit");
          await openDocuments({until,evaluate},"待归批");
          await click("待归批");
          await has("确认为独立快递批次");
          await screen("decision-choices-" + width);
          await click("等补单", dialog);
          await has("保存结论");
          await click("返回", dialog);
          assert.equal(await count(), 0);
          await click("等补单", dialog);
          await click("保存结论", dialog);
          await until("!" + dialog, "opinion saved");
          await visit("/transit?order=" + f.secondary);
          await openDocuments({until,evaluate},"待归批");
          await has("等补单");
          await click("确认到厂");
          await has("原单待匹配");
          await click("先核实独立快递",dialog);
          await has("已选 · 等补单");
          await click("确认为独立快递批次", dialog);
          await has("快递运单号");
          assert.equal(await evaluate("!!(" + button("确认独立成批", dialog) + ")"), false);
          await evaluate("document.querySelector('.wg-decision-waybill input').focus()");
          await command("Input.insertText", { text: waybill });
          await screen("decision-waybill-" + width);
          await click("确认独立成批", dialog);
          await until("!" + dialog, "new express");
          await has("独立快递 · " + waybill);
          await click("确认到厂");
          await has("全选可收明细");
          await evaluate(dialog+".querySelector('.wg-freight-lead input').click()");
          await has("确认整批到厂");
          assert.equal((await f.pool.query("SELECT 1 FROM cargo_batch_arrivals")).rowCount, 0);
          await screen("decision-receipt-" + width);
          await click("确认整批到厂", dialog);
          await has("已登记到厂");
          await visit("/transit");
          await filterShipments({until,evaluate},"已到厂");
          await has("人工登记");
          await screen("decision-signed-" + width);
          assert.equal(await count(), 2);
          // A second ticket with partial outbound must stay blocked after an opinion.
          const shortage = (n) =>
            f.refresh(0, undefined, (feed) => {
              expressSource(feed);
              const { fields, rows } = feed.materials;
              for (const row of rows)
                if (row[fields.indexOf("cymxid")] === 21) row[fields.indexOf("OutStoreNum")] = n;
            });
          shortage(50);
          await visit("/transit");
          await openDocuments({until,evaluate},"处理待核对（1）");
          await click("处理待核对（1）");
          await has("尚未足量出库");
          await screen("decision-partial-" + width);
          await click("等余量出库", dialog);
          shortage(51);
          await click("保存结论", dialog);
          await until(
            dialog + ".querySelector('[role=alert]')?.textContent.includes('变更')",
            "changed details",
          );
          assert.equal(await count(), 2);
          await click("关闭", dialog);
          await visit("/transit");
          await openDocuments({until,evaluate},"处理待核对（1）");
          await click("处理待核对（1）");
          await has("出库 51");
          await click("等余量出库", dialog);
          await click("保存结论", dialog);
          await until("!" + dialog, "saved row");
          await openDocuments({until,evaluate},"处理待核对（1）");
          await has("已记录 1 行意见");
          assert.equal(await count(), 3);
          assert.equal(await evaluate("!!(" + button("确认到厂") + ")"), false);
          assert.equal((await f.pool.query("SELECT 1 FROM cargo_batch_arrivals")).rowCount, 1);
          assert.deepEqual(errors, []);
        },
      );
    },
  );

function scheduledInvoice(f) {
  sameInvoice(f);
  const { fields, rows } = f.materials;
  for (const row of rows)
    if (row[fields.indexOf("cymxid")]) row[fields.indexOf("ckrq")] = day(1);
}

async function outboundCase(t) {
  const f = await fixture(t, false);
  const { request, refresh, edition } = f;
  const at = edition.gps.capturedAt;
  const load = (edit = mixedInvoice) => refresh(0, at, edit);
  const overview = () => request("buyer", "cargo/gps");
  load();
  const initial = await overview();
  const group = initial.shipments[0].id;
  const review = (user = "buyer") => request(user, reviewApi(group));
  const action = ({ signature, lines: [row] }) => ({
    group, signature, line: row.id, action: row.action,
  });
  const submit = (body, status) => request("buyer", actionApi, body, status);
  const events = async () => (await f.pool.query(
    "SELECT group_key,line_id,action,member,u.username FROM cargo_shipment_actions a JOIN app_users u ON a.actor_id=u.id ORDER BY a.id",
  )).rows;
  return { ...f, load, overview, initial, group, review, action, submit, events };
}

test("Outbound: an entirely pending or scheduled invoice is not removable, partial quantities cannot be discarded", async t => {
  const { group, overview, load, review, action, submit, events } = await outboundCase(t);
  const stale = action(await review());
  for (const edit of [
    scheduledInvoice,
    f => {
      mixedInvoice(f);
      const { fields, rows } = f.materials;
      for (const row of rows)
        if (row[fields.indexOf("cymxid")] === 21)
          for (const k of ["ckmxid", "ckrq", "OutStoreNum", "ckhdyc"])
            row[fields.indexOf(k)] = null;
    },
  ]) {
    load(edit);
    const { shipments: [ticket], calendar, arrivals } = await overview();
    assert.equal(ticket.id, group);
    assert.equal(ticket.lines, 2);
    assert.equal(ticket.phase, "待出库");
    assert.equal(ticket.checkCount, 0);
    assert.equal(arrivals[group]?.signature, undefined);
    assert.ok(!Object.hasOwn(calendar.dates, group));
    const waiting = await review();
    assert.equal(waiting.signature, undefined);
    assert.ok(waiting.lines.every(line => line.action === undefined));
    await submit(stale, 409);
  }
  for (const edit of [
    f => { f.materials.rows[1][f.materials.fields.indexOf("OutStoreNum")] = 10; },
    f => { f.ledgers[6086930].rows[1][4] = 12; },
    f => { f.ledgers[6086930].rows.pop(); },
  ]) {
    load(f => { sameInvoice(f); edit(f); });
    const current = await overview();
    assert.equal(current.shipments[0].phase, "待核对");
    assert.equal(current.shipments[0].checkCount, 1);
    assert.equal(current.arrivals[group].signature, undefined);
    assert.ok(!Object.hasOwn(current.calendar.dates, group));
    const detail = await review();
    assert.equal(detail.lines.length, 1);
    assert.ok(detail.lines[0].reason);
    assert.equal(detail.lines[0].action, undefined);
    await submit({ ...stale, signature: detail.signature ?? stale.signature }, 409);
  }
  assert.deepEqual(await events(), []);
});

test("Outbound: duplicate join rows count once, but reusing an issue detail on two contracts blocks both tickets", async t => {
  const { request, load, overview, events } = await outboundCase(t);
  const split = f => {
    f.invoices.rows.push(["OUT2", "SEND2", "面料", "OTHER-CX-A"]);
    f.declarations.rows.push(["D2", "OTHER-CX-A"]);
  };
  load(split);
  const valid = await overview();
  assert.equal(valid.shipments.length, 2);
  assert.ok(valid.shipments.every(ticket => ticket.lines === 1 && valid.arrivals[ticket.id].signature));
  load(f => {
    split(f);
    f.materials.rows[1][f.materials.fields.indexOf("ckmxid")] = 11;
  });
  const conflict = await overview();
  assert.equal(conflict.shipments.length, 2);
  for (const { id, phase, checkCount } of conflict.shipments) {
    assert.equal(phase, "待核对");
    assert.equal(checkCount, 1);
    assert.equal(conflict.arrivals[id].signature, undefined);
    assert.ok(!Object.hasOwn(conflict.calendar.dates, id));
    const { lines } = await request("buyer", reviewApi(id));
    assert.equal(lines.length, 1);
    assert.match(lines[0].reason, /出库明细重复关联/);
    assert.equal(lines[0].action, undefined);
    await request("buyer", "cargo/arrivals", {
      group: id, signature: valid.arrivals[id].signature, arrived: day(),
    }, 409);
  }
  assert.deepEqual(await events(), []);
});

test("Outbound: a whole-ticket review is scoped, immutable and reversible without deleting material or warehouse records", async t => {
  const {
    load, request, origin, login, group, initial, review, action, submit, overview,
    primary, secondary, read, events, pool, edition, refresh,
  } = await outboundCase(t);
  assert.equal(initial.shipments.length, 1);
  assert.equal(initial.shipments[0].phase, "待核对");
  assert.equal(initial.shipments[0].checkCount, 1);
  assert.equal(initial.shipments[0].lines, 2);
  assert.equal(initial.arrivals[group].signature, undefined);
  assert.ok(!Object.hasOwn(initial.calendar.dates, group));
  const full = await review();
  assert.equal(full.group, group);
  assert.equal(full.capturedAt, initial.capturedAt);
  assert.equal(full.total, 2);
  assert.equal(full.lines.length, 1);
  const [row] = full.lines;
  assert.equal(row.contract, "DEMO-222");
  assert.equal(row.name, "斜纹布");
  assert.equal(row.qty, 15);
  assert.equal(row.out, 0);
  assert.equal(row.unit, "米");
  assert.equal(row.dispatch, "SEND2");
  assert.equal(row.removed, false);
  assert.equal(row.action, "remove");
  assert.deepEqual(row.history, []);
  const draft = action(full);
  const source = JSON.stringify(edition.gps);
  const details = () => request("follow", shipmentApi(group));
  const before = await details();
  const released = before.lines.find(l => l.batch.qty === 60);
  assert.equal(before.lines.length, 2);
  assert.ok(released && released.batch.id !== draft.line);
  const readonly = await review("follow");
  assert.equal(readonly.signature, undefined);
  assert.equal(readonly.lines[0].action, undefined);
  assert.match(readonly.readonlyReason, /权限/);
  assert.doesNotMatch(JSON.stringify(readonly), /内部核对专用|actor_id|drill-buyer/);
  await request("finance", reviewApi(group), undefined, 403);
  await request("buyer", reviewApi("invalid"), undefined, 400);
  await request("buyer", reviewApi("b".repeat(32)), undefined, 404);
  await request("buyer", reviewApi(group) + "&orderId=" + primary, undefined, 400);
  await request("follow", actionApi, draft, 403);
  await request("buyer", actionApi, undefined, 405);
  await request("buyer", actionApi + "?orderId=" + secondary, draft, 400);
  for (const extra of [{ reason: "手填" }, { action: "delete" }, { group: "" }, { line: 22 }])
    await submit({ ...draft, ...extra }, 400);
  for (const change of [
    { action: "restore" }, { signature: "a".repeat(64) },
    { group: "b".repeat(32) }, { line: released.batch.id },
  ])
    await submit({ ...draft, ...change }, 409);
  const cookie = await login("buyer", origin);
  const post = async (from = origin) => (await fetch(origin + "/api/v1/" + actionApi, {
    method: "POST",
    headers: {
      Cookie: cookie, Origin: from, "Content-Type": "application/json", "X-Zhixu-Request": "1",
    },
    body: JSON.stringify(draft),
  })).status;
  assert.equal(await post("https://invalid.example"), 403);
  await pool.query("DELETE FROM app_role_permissions WHERE role_id='drill-buyer' AND permission_key='style_progress.edit'");
  assert.equal(await post(), 403);
  assert.equal((await review()).signature, undefined);
  await pool.query("INSERT INTO app_role_permissions(role_id, permission_key) VALUES ('drill-buyer','style_progress.edit')");
  edition.gps.orders.push({
    ...edition.gps.orders[0], sourceId: "unmatched", contract: "HIDDEN",
  });
  await submit(draft, 409);
  assert.doesNotMatch(JSON.stringify(await overview()), /HIDDEN/);
  await request("buyer", reviewApi(group), undefined, 404);
  edition.gps.orders.pop();
  refresh(0, new Date(Date.now() - 7200000).toISOString(), mixedInvoice);
  const expired = await review();
  assert.equal(expired.signature, undefined);
  assert.match(expired.readonlyReason, /过期/);
  assert.equal(expired.lines[0].action, undefined);
  await submit(draft, 409);
  refresh(0, new Date(Date.now() - 20000).toISOString(), mixedInvoice);
  assert.notEqual((await review()).signature, draft.signature);
  await submit(draft, 409);
  load(sameInvoice);
  await submit(draft, 409);
  load();
  assert.deepEqual(await events(), []);
  assert.deepEqual((await Promise.all([post(), post()])).sort(), [200, 409]);
  await submit(draft, 409);
  assert.equal(JSON.stringify(edition.gps), source);
  const [event] = await events();
  assert.equal(event.group_key, group);
  assert.equal(event.line_id, row.id);
  assert.equal(event.action, "remove");
  assert.equal(event.member.contract, "DEMO-222");
  assert.equal(event.username, "drill-buyer");
  for (const sql of [
    "UPDATE cargo_shipment_actions SET action='restore'",
    "DELETE FROM cargo_shipment_actions",
    "TRUNCATE cargo_shipment_actions",
  ])
    await assert.rejects(pool.query(sql), /immutable/);

  // Reusing the source detail ID for a different quantity must not silently
  // remove that new allocation, even when contract, name and colour coincide.
  load(f => {
    mixedInvoice(f);
    f.materials.rows[1][f.materials.fields.indexOf("CYNum")] = 17;
    f.ledgers[6086930].rows[1][4] = 17;
  });
  const changed = await review();
  assert.equal(changed.total, 2);
  assert.equal(changed.lines[0].qty, 17);
  assert.equal(changed.lines[0].removed, false);
  assert.equal((await overview()).arrivals[group].signature, undefined);

  // A new projection must replay decisions by line ID. Both contracts have the
  // same material and colour, only the 15 m allocation belongs to the decision.
  load();
  edition.gps.orders.reverse();
  const after = await overview();
  assert.equal(after.shipments[0].lines, 1);
  assert.equal(after.shipments[0].removedCount, 1);
  assert.equal(after.shipments[0].confirmed, 0);
  assert.ok(after.calendar.dates[group]);
  assert.ok(after.arrivals[group].signature);
  assert.deepEqual((await details()).lines.map(l => l.batch.id), [released.batch.id]);
  const order = await request("follow", "cargo/gps/order?orderId=" + secondary);
  assert.ok(!order.shipments.some(s => s.id === group));
  const query = { follow: "supplier", filter: "all", orderId: secondary };
  const data = await read("follow", query);
  const detail = await read("follow", { ...query, group: data.groups.find(g => g.name === supplier).id, revision: data.revision, part: 0 });
  const item = detail.detail.rows.find(r => r.material.ps[0].no === "PO-102");
  assert.equal(item.facts.arrived, 0);
  assert.equal(item.facts.arrivalGap, 100);
  assert.ok(!item.material.b.some(b => b.group === group));
  const removed = await review();
  assert.equal(removed.total, 1);
  assert.equal(removed.lines[0].removed, true);
  assert.equal(removed.lines[0].action, "restore");
  assert.deepEqual(removed.lines[0].history.map(h => h.action), ["remove"]);
  assert.equal((await review("follow")).lines[0].action, undefined);
  assert.deepEqual(await submit(action(removed)), { group, line: row.id, action: "restore" });
  await submit(draft, 409);
  await request("buyer", "cargo/arrivals", {
    group, signature: after.arrivals[group].signature, arrived: day(),
  }, 409);
  assert.equal((await overview()).shipments[0].phase, "待核对");
  assert.equal((await details()).lines.length, 2);
  const restored = await review();
  assert.equal(restored.lines[0].removed, false);
  assert.deepEqual(restored.lines[0].history.map(h => h.action), ["remove", "restore"]);
  assert.deepEqual((await events()).map(r => r.action), ["remove", "restore"]);
});

test("Outbound: an invoice merge cannot lock a removed allocation on either side before restoration", async t => {
  const { request, refresh, initial, input, target, preview, submit, count } = await mergeCase(t);
  const stale = await preview();
  for (const source of [false, true]) {
    const group = source ? input.group : target;
    const review = () => request("buyer", reviewApi(group));
    const decide = async action => {
      const { signature, lines } = await review();
      assert.equal(lines.length, 1);
      assert.equal(lines[0].action, action);
      await request("buyer", actionApi, { group, signature, action, line: lines[0].id });
    };
    refresh(0, initial.capturedAt, f => {
      const { fields, rows } = f.materials;
      const dispatch = source ? "SEND2" : "SEND";
      const waiting = {
        ckdh: source ? "OUT2" : "OUT", cymxid: 23, cydh: dispatch,
        cyrq: day(-1), CYNum: 10, TransType: "Sea",
      };
      for (const [key, value] of Object.entries(waiting)) rows[2][fields.indexOf(key)] = value;
      f.ledgers[6086930].rows.push(["DEMO-670", 23, "面料", dispatch, 10, "米", "生效"]);
    });
    await decide("remove");
    await preview(input, 409);
    await submit(stale, 409);
    assert.equal(await count(), 0);
    await decide("restore");
  }
});

test("Outbound: a later warehouse release cannot silently inherit a reduced ticket's receipt", async t => {
  const { load, request, group, review, action, submit, overview, pool, events } = await outboundCase(t);
  await submit(action(await review()));
  const old = (await overview()).arrivals[group].signature;
  await submit(action(await review()));
  await submit(action(await review()));
  // The membership and source timestamp are identical, but the operator has
  // restored and removed this allocation again since the old receipt preview.
  await request("buyer", "cargo/arrivals", { group, signature: old, arrived: day() }, 409);
  const pending = await review();
  const removed = await overview();
  assert.notEqual(removed.arrivals[group].signature, old);
  await request("buyer", "cargo/arrivals", {
    group, signature: removed.arrivals[group].signature, arrived: day(),
  });
  const saved = () => pool.query("SELECT members, fingerprint FROM cargo_batch_arrivals").then(r => r.rows);
  const receipts = await saved();
  assert.equal(receipts.length, 1);
  assert.deepEqual(receipts[0].members.map(m => m.quantity), [60]);
  assert.equal((await overview()).shipments[0].confirmed, 1);
  const signed = await review();
  assert.equal(signed.signature, undefined);
  assert.equal(signed.lines[0].action, undefined);
  await submit(action(pending), 409);
  load(sameInvoice);
  const current = await overview();
  assert.equal(current.shipments[0].lines, 2);
  assert.equal(current.shipments[0].confirmed, 0);
  assert.equal(current.arrivals[group]?.signature, undefined);
  assert.ok(!Object.hasOwn(current.calendar.dates, group));
  const ticket = await request("follow", shipmentApi(group));
  assert.ok(ticket.lines.every(l => !l.batch.arrived));
  assert.deepEqual((await events()).map(r => r.action), ["remove", "restore", "remove"]);
  assert.deepEqual(await saved(), receipts);
});

function reviewTickets(f) {
  mixedInvoice(f);
  // Another invoice for this same contract is scheduled but has not shipped.
  const { fields, rows } = f.materials;
  const appointment = {
    ckmxid: 13, ckdh: "OUT3", ckrq: day(2), OutStoreNum: 10, ckhdyc: 10,
    cymxid: 23, cydh: "SEND3", cyrq: day(2), CYNum: 10, TransType: "Sea",
  };
  for (const [key, value] of Object.entries(appointment)) rows[2][fields.indexOf(key)] = value;
  f.ledgers[6086930].rows.push(["DEMO-670", 23, "面料", "SEND3", 10, "米", "生效"]);
  f.invoices.rows.push(["OUT3", "SEND3", "面料", "WAIT-CX"]);
  f.declarations.rows.push(["D2", "WAIT-CX"]);
}

test("Archived receipt: restore the original day on desktop and mobile without updating the legacy row", {
  timeout: 90000,
}, async t => {
  const { ownedContracts } = await import("../cargo/contract-scope.ts");
  const { matchContracts } = await import("../cargo/gps-view.ts");
  const { batches, evidence } = await import("../cargo/shipment-scope.ts");
  const { validateArchivedReceipts } = await import("../local-edition/historical-arrivals.ts");
  const f = await fixture(t, true);
  function archivedFeed(feed) {
    sameInvoice(feed);
    feed.ledgers[6086930].rows[0].splice(-2, 2, "码", "草拟");
    feed.ledgers[6086930].rows[1][6] = "";
  }
  f.refresh(0, undefined, archivedFeed);
  const archived = f.edition.gps;
  const owners = await ownedContracts(f.pool);
  const [[group, lines]] = batches(archived, matchContracts(archived, owners), () => true);
  assert.equal(lines.length, 2);
  const proof = evidence(lines);
  const arrived = day(-1);
  const members = proof.members.map(member => {
    const { identity, ...legacy } = member;
    assert.equal(identity.version, 3);
    return legacy;
  });
  await f.pool.query(
    `INSERT INTO cargo_batch_arrivals(group_key,fingerprint,members,captured_at,departed,arrived,actor_id)
     SELECT $1,$2,$3,$4,$5,$5,id FROM app_users WHERE username='drill-buyer'`,
    [group, proof.legacy(), JSON.stringify(members), archived.capturedAt, arrived],
  );
  const saved = async () => (await f.pool.query("SELECT * FROM cargo_batch_arrivals")).rows;
  const before = await saved();
  assert.equal(before.length, 1);
  const overview = () => f.request("buyer", "cargo/gps");
  f.refresh(0, undefined, archivedFeed);
  assert.equal((await overview()).shipments[0].phase, "待复核");
  const pins = validateArchivedReceipts(archived, owners, [{
    group_key: group, fingerprint: before[0].fingerprint, capture: before[0].captured_at, arrived,
  }]);
  f.edition.gps.arrivalProofs = pins;
  const result = await overview();
  const row = result.shipments[0];
  assert.deepEqual([row.confirmed, row.lines, row.unitWarnings], [2, 2, 1]);
  assert.deepEqual(row.arrivals, [arrived]);
  assert.equal(row.arrivalSource, "manual");
  assert.equal(row.phase, "全部到厂");
  assert.equal(result.arrivals[group], undefined);
  assert.ok(!Object.hasOwn(result.calendar.dates, group));
  const detail = await f.request("follow", shipmentApi(group));
  assert.ok(detail.lines.every(l => l.batch.arrived === arrived));
  await withDeskBrowser(t, f, async ({ login, command, visit, until, evaluate, screen, errors }) => {
    await login("buyer");
    for (const width of [1440, 390]) {
      const mobile = width === 390;
      await command("Emulation.setDeviceMetricsOverride", {
        width, height: mobile ? 844 : 960, deviceScaleFactor: 1, mobile,
      });
      await visit("/transit");
      await filterShipments({until,evaluate},"已到厂");
      const ticket = "[...document.querySelectorAll('tr')].find(row=>row.innerText.includes('DEMO-CX'))";
      await until(ticket + "?.innerText.includes('人工登记')", "restored arrival");
      const text = await evaluate(ticket + ".innerText");
      assert.ok(text.includes(arrived));
      assert.match(text, /已到厂/);
      assert.doesNotMatch(text, /待复核|确认到厂|处理待核对/);
      await screen("restored-arrival-" + width);
    }
    assert.deepEqual(errors, []);
  });
  f.refresh(0, undefined, feed => {
    archivedFeed(feed);
    feed.materials.rows[1][feed.materials.fields.indexOf("ckmxid")] = 987;
  });
  f.edition.gps.arrivalProofs = pins;
  const changed = (await overview()).shipments[0];
  assert.equal(changed.phase, "待复核");
  assert.equal(changed.confirmed, 0);
  assert.deepEqual(await saved(), before);
  assert.equal((await f.pool.query("SELECT id FROM cargo_shipment_actions")).rowCount, 0);
});

test("Outbound UI: desktop and narrow ticket review, cancel, remove, receipt scope, restore and read-only history", {
  timeout: 100000,
}, async t => {
  const f = await fixture(t, true);
  f.refresh(0, undefined, reviewTickets);
  await withDeskBrowser(t, f, async ({ command, evaluate, until, login, visit, has, screen, errors }) => {
    const dialog = "document.querySelector('[role=dialog]')";
    const review = "document.querySelector('[role=dialog] [aria-label=整票物料核对]')";
    const button = (text, scope = "document") =>
      `[...${scope}.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)} && !b.disabled)`;
    let mobile = false;
    const click = async (text, scope) => {
      const selector = button(text, scope);
      await until(`!!(${selector})`, text);
      const point = await evaluate(`(async () => {
        const b = ${selector};
        b.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const r = b.getBoundingClientRect();
        const x = r.x + r.width / 2, y = r.y + r.height / 2;
        return b.contains(document.elementFromPoint(x, y)) && { x, y };
      })()`);
      assert.ok(point, text + " should be reachable");
      if (mobile) {
        await command("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
        await command("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        // Chrome paints a transient tap highlight over the next dialog.
        if (process.env.WEAVEOPS_DRILL_EVIDENCE === "1")
          await evaluate("new Promise(done => setTimeout(done, 400))");
      } else {
        for (const type of ["mousePressed", "mouseReleased"])
          await command("Input.dispatchMouseEvent", { type, ...point, button: "left", clickCount: 1 });
      }
    };
    const ticket = name => `[...document.querySelectorAll('tr')].find(row=>row.innerText.includes('${name}'))`;
    const open = async (label, scope) => {
      await openDocuments({until,evaluate},label,scope);
      await click(label, scope);
      await until(`${review}?.innerText.includes('DEMO-222')`, "whole ticket details");
      assert.equal(await evaluate(`${review}.querySelectorAll('tbody tr').length`), 1);
      assert.match(await evaluate(`${review}.innerText`), /SEND2/);
    };
    const pending = "处理待核对（1）";
    const removed = "已移出（1）";
    const eventCount = async () => (await f.pool.query("SELECT 1 FROM cargo_shipment_actions")).rowCount;
    await login("buyer");
    for (const width of [1440, 390]) {
      const start = await eventCount();
      mobile = width === 390;
      await command("Emulation.setDeviceMetricsOverride", {
        width, height: mobile ? 844 : 960, deviceScaleFactor: 1, mobile,
      });
      await command("Emulation.setTouchEmulationEnabled", { enabled: mobile });
      await visit("/transit");
      await filterShipments({until,evaluate},"全部批次");
      await openDocuments({until,evaluate},pending);
      await has(pending);
      await has("待出库");
      const waiting = await evaluate(`${ticket("WAIT-CX")}.innerText`);
      assert.match(waiting, /待出库/);
      assert.doesNotMatch(waiting, /处理待核对|确认到厂|移出本票/);
      assert.doesNotMatch(await evaluate("document.body.innerText"), /出运单状态待核/);
      await click("确认到厂",ticket("DEMO-CX"));
      await has("全选可收明细");
      assert.equal(await evaluate(dialog+".querySelectorAll('.wg-freight-line input:disabled').length"),1);
      assert.equal(await evaluate(dialog+".querySelectorAll('.wg-freight-line input:enabled').length"),1);
      await click("取消",dialog);
      await until("!"+dialog,"no shipment selected");
      await screen("outbound-list-" + width);
      await click("DEMO-CX");
      const drawer = "document.querySelector('.wg-drawer')";
      await until(`${drawer}?.innerText.includes('整票待核对')`, "ticket detail");
      await screen("outbound-detail-" + width);
      await open(pending, drawer);
      await click("关闭", "document.querySelector('.wg-review-modal')");
      await until(`!${review} && !!${drawer}`, "back to ticket");

      // A primary-contract filter must not hide the other contract's discrepancy.
      await visit("/transit?order=" + f.primary);
      await open(pending);
      await has("2 份合同");
      await screen("outbound-review-" + width);
      await click("移出本票", dialog);
      await has("处理后");
      await has("库存");
      await screen("outbound-confirm-" + width);
      await click("返回", dialog);
      assert.equal(await eventCount(), start);
      await click("移出本票", dialog);
      await click("确认移出本票", dialog);
      await openDocuments({until,evaluate},removed);
      await has(removed);
      await until("!" + dialog, "removal saved");
      assert.equal(await eventCount(), start + 1);
      await visit("/transit");
      await openDocuments({until,evaluate},removed);
      await has(removed);
      await screen("outbound-removed-" + width);
      await click("登记到货");
      await click("已到厂",dialog);
      await has("登记后不可恢复");
      await has("1 行分配");
      await has("全选可收明细");
      assert.equal(await evaluate(dialog+".querySelectorAll('.wg-freight-line').length"),1);
      await screen("outbound-arrival-" + width);
      await click("取消", dialog);
      await until("!" + dialog, "receipt cancelled");
      await open(removed);
      await evaluate(`${review}.querySelector('summary').click()`);
      await screen("outbound-history-" + width);
      await click("恢复到本票", dialog);
      await click("确认恢复到本票", dialog);
      await openDocuments({until,evaluate},pending);
      await has(pending);
      await until("!" + dialog, "restoration saved");
      assert.equal(await eventCount(), start + 2);
      assert.match(await evaluate(ticket("DEMO-CX")+".innerText"), /确认到厂/);
    }
    // The warehouse releases this row while the editor has the confirmation
    // open. The request must fail and the refreshed page must show the change.
    await open(pending);
    await click("移出本票", dialog);
    f.refresh(0, undefined, sameInvoice);
    await click("确认移出本票", dialog);
    await until("document.querySelector('.wg-review-modal [role=alert]')?.innerText.includes('变更')", "stale review");
    await screen("outbound-stale-390");
    await click("关闭", dialog);
    await has("登记到货");
    assert.equal(await eventCount(), 4);
    f.refresh(0, undefined, feed => {
      sameInvoice(feed);
      feed.materials.rows[1][feed.materials.fields.indexOf("OutStoreNum")] = 10;
    });
    await visit("/transit");
    await open(pending);
    await has("出库与出运数量待核");
    assert.equal(await evaluate(`!!(${button("移出本票", dialog)})`), false);
    await screen("outbound-quantity-390");

    f.refresh(0, undefined, reviewTickets);
    await login("follow");
    await visit("/transit");
    await open(pending);
    await has("无处理权限");
    for (const text of ["移出本票", "恢复到本票"])
      assert.equal(await evaluate(`!!(${button(text, dialog)})`), false);
    await screen("outbound-readonly-390");
    assert.equal(await eventCount(), 4);
    assert.equal((await f.pool.query("SELECT 1 FROM cargo_batch_arrivals")).rowCount, 0);
    assert.deepEqual(errors, []);
  });
});

async function trialFixture(t,withUi) {
  const f=await fixture(t,withUi);
  const {rows}=await f.pool.query(`
    INSERT INTO ainuoke_source_profiles(source_key,account_fingerprint) VALUES ('trial-source',repeat('a',64));
    INSERT INTO ainuoke_catalog_runs(id,source_key,account_fingerprint,request_id,actor_user_id,captured_at,discovery,content_hash)
    SELECT gen_random_uuid(),'trial-source',repeat('a',64),gen_random_uuid(),id,now(),'[]',repeat('1',64) FROM app_users WHERE username='demo';
    INSERT INTO ainuoke_catalog_entries(source_key,source_id,sales_contract_no,inside_order_no,style_no,lifecycle_status_raw,observed_run_id)
      SELECT 'trial-source',source_id,sales_contract_no,inside_order_no,style_no,'生效',r.id
      FROM ainuoke_sales_order_contract_mirrors CROSS JOIN ainuoke_catalog_runs r WHERE r.source_key='trial-source'
      RETURNING sales_contract_no,style_no
  `).then(x=>x.at(-1));
  for(const track of f.edition.gps.orders)track.style=rows.find(r=>r.sales_contract_no===track.contract).style_no;
  return f;
}
test("Next dynamic planning checks all three permissions and conserves a split material pool",async t=>{
  const f=await trialFixture(t,false);
  const path="cargo/gps/planning";
  assert.equal((await fetch(f.origin+"/api/v1/"+path)).status,401);
  for(const role of ["buyer","finance"]) await f.request(role,path,undefined,403);
  await f.request("planner",path,{set:"C001"},405);
  await f.request("planner",path+"?set=C001",undefined,400);
  const base=await f.request("follow",path);
  const key=base.catalog.find(c=>c.contract==="DEMO-670").key;
  const read=split=>f.request("planner",path+"?set="+key+"&split="+split);
  const {input:whole}=await read(0);
  const {input:split}=await read(1);
  assert.equal(whole.orders.length,1);
  assert.equal(split.orders.length,2);
  assert.equal(split.orders.reduce((n,o)=>n+o.qty,0),whole.orders[0].qty);
  assert.equal(split.orders[0].sourceOrderId,f.primary);
  assert.deepEqual(split.events,whole.events);
  assert.equal(whole.materials.length,3);
  for(const u of whole.usage)assert.equal(split.usage.filter(v=>v.material===u.material).reduce((n,v)=>n+v.confirmed,0),u.confirmed);
  assert.equal(whole.events.filter(v=>v.kind==="ship").length,1);
  assert.equal((await read(1)).input.version,split.version);
  const {download}=await import("../../planning/browser-excel.ts");
  const {calculate}=await import("../../planning/engine.ts");
  const file=await download(split,calculate(split),[]);
  assert.ok(file.size>5000);
  await f.pool.query("UPDATE ainuoke_catalog_entries SET visible=false WHERE sales_contract_no='DEMO-670'");
  await f.request("planner",path+"?set="+key,undefined,400);
});
test("Next dynamic planning opens through the authenticated production page", {timeout:90000},async t=>{
  const f=await trialFixture(t,true);
  await withDeskBrowser(t,f,async({login,visit,has,screen,evaluate,until,errors,command})=>{
    await command("Emulation.setDeviceMetricsOverride",{width:1440,height:950,deviceScaleFactor:1,mobile:false});
    await login("planner");
    await visit("/production-scheduling");
    const click=async text=>{
      const btn=`[...document.querySelectorAll("button")].find(x=>(x.querySelector("span")?.innerText||x.innerText).trim()===${JSON.stringify(text)}||x.innerText.trim()===${JSON.stringify(text)})`;
      await until("!!"+btn,text);await evaluate(btn+".click()");
    };
    await click("动态齐套");
    await until("document.querySelector('.fl-native-tabs button[aria-pressed=true]')?.innerText.trim()==='动态齐套'", "动态齐套视图");
    await click("出运试算");
    await has("调整排单");
    await screen("next-planning-overview");
    await click("物料齐套");
    await has("斜纹布");
    await screen("next-planning-materials");
    await click("出运决策");
    await screen("next-planning-shipping");
    await click("方案对比");
    await has("加入本页对比");
    await evaluate("window.fileSize=0;window.URL.createObjectURL=file=>{window.fileSize=file.size;return 'blob:trial'};HTMLAnchorElement.prototype.click=function(){};true");
    await click("导出 Excel");
    await until("window.fileSize>5000","browser Excel workbook");
    await click("选单试排 · 1");
    await has("选择试排合同");
    await screen("next-planning-orders");
    await command("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
    await screen("next-planning-mobile");
    await evaluate("document.querySelector('.local-picker input[type=checkbox]').click()");
    await click("试排 1 份合同");
    await has("按色量试分用料");
    await click("分色排单");
    await screen("next-planning-split");
    assert.deepEqual(errors,[]);
  });
});

const freightApi = "cargo/freight-events";
function twoInvoices(feed) {
  feed.invoices.rows.push(["OUT2", "SEND2", "面料", "SECOND"]);
  feed.declarations.rows.push(["E", "SECOND"]);
}
const ticket = (overview, group) => ({ group, signature: overview.freight[group].signature });
const portFor = (overview, ...ids) => ({
  kind: "port",
  day: day(-1),
  tickets: ids.map((id) => ticket(overview, id)),
});
const factoryFor = (o, id, lines) => ({ kind: "factory", day: day(), tickets: [ticket(o, id)], lines });
async function receiptFacts(f) {
  const p = { follow: "supplier", filter: "all" };
  const m = await f.read("buyer", p);
  const group = m.groups.find((g) => g.name === supplier).id;
  const list = await f.read("buyer", { ...p, group, revision: m.revision, part: 0 });
  return list.detail.rows.find((r) => r.material.ps[0].no === "PO-101");
}

test("Freight: explicit multi-invoice call is atomic, actor-bound and cannot sign materials", async (t) => {
  const f = await fixture(t, false);
  const { request, refresh, pool } = f;
  refresh(0, undefined, twoInvoices);
  const get = () => request("buyer", "cargo/gps");
  const initial = await get();
  const ids = initial.shipments.map((s) => s.id);
  assert.equal(ids.length, 2);
  const [one, two] = ids;
  for (const id of ids) assert.ok(initial.freight[id].batchPort);
  const input = portFor(initial, ...ids);
  await request("finance", freightApi, input, 403);
  await request("buyer", freightApi, { ...input, day: day(-2) }, 400);
  await request("buyer", freightApi, { ...input, tickets: [input.tickets[0], input.tickets[0]] }, 400);
  await request(
    "buyer",
    freightApi,
    {
      ...input,
      tickets: [input.tickets[0], { group: two, signature: "f".repeat(64) }],
    },
    409,
  );
  assert.equal((await pool.query("SELECT * FROM cargo_freight_events")).rowCount, 0);
  const result = await request("buyer", freightApi, input);
  assert.deepEqual(result.groups, ids);
  await request("buyer", freightApi, input, 409);
  const next = await get();
  assert.ok(next.freight[one].voyage);
  assert.equal(next.freight[one].voyage, next.freight[two].voyage);
  assert.equal(next.freight[one].port, day(-1));
  assert.equal(next.freight[one].canPort, false);
  assert.equal((await receiptFacts(f)).facts.arrived, 0);
  await request(
    "buyer",
    "cargo/arrivals",
    { group: one, signature: initial.arrivals[one].signature, arrived: day() },
    409,
  );
  const line = (await request("buyer", shipmentApi(one))).lines[0];
  await request(
    "buyer",
    freightApi,
    {
      ...factoryFor(next, one, [{ line: line.batch.id, amount: 1 }]),
      tickets: ids.map((id) => ticket(next, id)),
    },
    400,
  );
  await request(
    "buyer",
    freightApi,
    factoryFor(next, one, [{ line: line.batch.id, amount: line.batch.qty }]),
  );
  const now = await get();
  assert.equal(now.freight[one].complete, 1);
  assert.equal(now.freight[two].complete, 0);
  assert.equal(now.freight[two].port, day(-1));
  assert.equal(
    (await pool.query("SELECT count(distinct operation_id)::int n FROM cargo_freight_events")).rows[0].n,
    2,
  );
});

test("Freight: partial quantities across days increment exactly once including simultaneous confirmations", async (t) => {
  const f = await fixture(t, false);
  const { refresh, request, pool } = f;
  const get = () => request("buyer", "cargo/gps");
  const initial = await get(),
    id = initial.shipments[0].id;
  const detail = () => request("buyer", shipmentApi(id));
  const first = await detail(),
    line = first.lines[0].batch.id;
  assert.equal(first.freightVersion, initial.freight[id].version);
  assert.equal(first.lines[0].receiving.issue, "");
  const amount = (o, n) => factoryFor(o, id, [{ line, amount: n }]);
  await request("buyer", freightApi, amount(initial, 0), 400);
  await request("buyer", freightApi, amount(initial, 61), 409);
  await request("buyer", freightApi, factoryFor(initial, id, []), 400);
  await request(
    "buyer",
    freightApi,
    factoryFor(initial, id, [
      { line, amount: 1 },
      { line, amount: 1 },
    ]),
    400,
  );
  await request("buyer", freightApi, factoryFor(initial, id, [{ line: "0".repeat(32), amount: 1 }]), 409);
  const revision = async () => (await f.read("buyer", { scroll: 1, page: 0 })).revision;
  const beforeReceipt = await revision();
  assert.match(beforeReceipt, /^[a-f0-9]{64}$/);
  await request("buyer", freightApi, { ...amount(initial, 25), day: day(-1) });
  assert.notEqual(await revision(), beforeReceipt);
  const partial = await get();
  assert.equal(partial.freight[id].canPort, false);
  assert.equal(partial.freight[id].last, day(-1));
  assert.equal(partial.freight[id].complete, 0);
  assert.equal((await detail()).lines[0].receiving.remaining, 35);
  const { facts } = await receiptFacts(f);
  assert.equal(facts.arrived, 25);
  assert.equal(facts.arrivalGap, 75);
  const { values } = await import("../cargo/tracking-values.ts");
  assert.equal(values((await receiptFacts(f)).material, { trim: false, extra: false }, day())[19], 25);
  const { boardKits } = await import("../production-scheduling/line-kits.ts");
  const { ownedContracts } = await import("../cargo/contract-scope.ts");
  const c = await pool.connect();
  try {
    const owner = (await ownedContracts(c)).find((o) => o.id === f.primary);
    const row = {
      oid: owner.id,
      contract: owner.contract,
      q: owner.quantity,
      refs: [{ con: owner.contract }],
      colorPlan: { parts: [{ color: "711", qty: owner.quantity }] },
    };
    const kits = await boardKits(c, [row], f.edition);
    const lots = kits.detail(row).contracts[0].materials.flatMap((m) => m.lots);
    assert.deepEqual(
      lots.map((l) => [l.qty, l.arrived]),
      [
        [25, day(-1)],
        [35, ""],
      ],
    );
  } finally {
    c.release();
  }
  assert.equal(facts.transit, true);
  await request("buyer", freightApi, amount(initial, 25), 409);
  await request("buyer", freightApi, amount(partial, 36), 409);
  const send = () => request("buyer", freightApi, amount(partial, 35));
  const both = await Promise.allSettled([send(), send()]);
  assert.equal(both.filter((r) => r.status === "fulfilled").length, 1);
  assert.match(String(both.find((r) => r.status === "rejected").reason), /409|freight_changed/);
  assert.equal((await get()).freight[id].signature, undefined);
  assert.equal((await receiptFacts(f)).facts.arrived, 60);
  assert.equal((await detail()).lines[0].receiving.remaining, 0);
  assert.equal((await pool.query("SELECT * FROM cargo_freight_events")).rowCount, 2);
  refresh(0, undefined, (feed) => feed.invoices.rows.push(["OUT2", "SEND2", "面料", "DEMO-CX-A"]));
  assert.match((await get()).freight[id].reason, /变更/);
  assert.equal((await receiptFacts(f)).facts.arrived, 0);
});

test("Freight: a held shipment can arrive without certifying it or blocking another contract", async (t) => {
  const f = await fixture(t, false);
  const { refresh, request } = f;
  const merge = (feed) => feed.invoices.rows.push(["OUT2", "SEND2", "面料", "DEMO-CX-A"]);
  refresh(0, undefined, (feed) => {
    merge(feed);
    feed.ledgers[6086930].rows[1][4] = 12;
  });
  const get = () => request("buyer", "cargo/gps");
  const initial = await get(),
    id = initial.shipments[0].id;
  const detail = await request("buyer", shipmentApi(id));
  assert.equal(detail.lines.length, 2);
  assert.equal(initial.freight[id].pending, 1);
  const body = factoryFor(
    initial,
    id,
    detail.lines.map((l) => ({ line: l.batch.id, amount: l.batch.qty })),
  );
  assert.equal((await request("buyer", freightApi, body)).held, 1);
  const s = (await get()).freight[id];
  assert.equal(s.held, 1);
  assert.equal(s.complete, 2);
  assert.equal((await receiptFacts(f)).facts.arrived, 60);
  refresh(0, undefined, merge);
  assert.equal((await get()).freight[id].held, 1);
  const updated = await request("buyer", shipmentApi(id));
  assert.equal(updated.lines.find((l) => l.batch.qty === 15).batch.freightHeld, true);
  assert.equal(updated.lines.find((l) => l.batch.qty === 15).batch.arrived, null);
});

test("Freight: explicit selection only, expired or missing rights and non-sea groups cannot join a port call", async (t) => {
  const f = await fixture(t, false);
  const { refresh, request, edition } = f;
  const get = (role = "buyer") => request(role, "cargo/gps");
  refresh(0, undefined, twoInvoices);
  const initial = await get(),
    ids = initial.shipments.map((s) => s.id);
  const readOnly = await get("follow");
  assert.ok(ids.every((id) => !readOnly.freight[id].signature));
  const input = portFor(initial, ...ids);
  await request("follow", freightApi, input, 403);
  refresh(0, new Date(Date.now() - 7200000).toISOString(), twoInvoices);
  assert.ok(!(await get()).freight[ids[0]].signature);
  await request("buyer", freightApi, input, 409);
  refresh(0, undefined, (feed) => {
    twoInvoices(feed);
    expressSource(feed);
  });
  const now = await get();
  const first = now.shipments.find((s) => s.mode === "Sea").id;
  const second = now.shipments.find((s) => s.mode === "Express").id;
  assert.equal(now.freight[second].canPort, false);
  await request("buyer", freightApi, portFor(now, first, second), 409);
  assert.ok(!(await get()).freight[first].port);
  const current = edition.gps.capturedAt;
  refresh(0, current, twoInvoices);
  await request("buyer", freightApi, portFor(now, first, second), 409);
  await request("buyer", freightApi, portFor(await get(), first));
  assert.ok(!(await get()).freight[second].port);
});

test("Freight: unassigned express can record arrival without certifying it, historical ETA is never stock", async (t) => {
  const f = await fixture(t, false);
  const { refresh, request } = f;
  refresh(0, undefined, (feed) => {
    expressSource(feed);
    const { fields, rows } = feed.materials;
    for (const row of rows)
      if (row[fields.indexOf("cymxid")] === 21)
        row[fields.indexOf("ckrq")] = row[fields.indexOf("cyrq")] = "2026-11-01";
  });
  const get = () => request("buyer", "cargo/gps");
  const initial = await get();
  const old = initial.shipments.find((s) => s.arrivalSource === "eta").id;
  const unknown = initial.shipments.find((s) => s.unresolved).id;
  assert.ok(initial.freight[old].historical);
  const { facts, material } = await receiptFacts(f);
  assert.equal(facts.arrived, 0);
  const { values } = await import("../cargo/tracking-values.ts");
  assert.equal(values(material, { trim: false, extra: false }, day())[19], 0);
  const other = (await request("buyer", shipmentApi(unknown))).lines[0];
  assert.match(other.receiving.issue, /待匹配/);
  const entry = factoryFor(initial, unknown, [{ line: other.batch.id, amount: 15 }]);
  assert.equal((await request("buyer", freightApi, entry)).held, 1);
  const later = await get();
  assert.equal(later.freight[unknown].held, 1);
  assert.equal(later.freight[unknown].last, day());
  assert.equal(later.freight[unknown].signature, undefined);
  assert.equal((await receiptFacts(f)).facts.arrived, 0);
  const line = (await request("buyer", shipmentApi(old))).lines[0];
  await request("buyer", freightApi, factoryFor(later, old, [{ line: line.batch.id, amount: 10 }]));
  assert.equal((await receiptFacts(f)).facts.arrived, 10);
});

test("Freight: factory and legacy whole receipt share one lock in either order", async (t) => {
  const f = await fixture(t, false);
  const { request } = f;
  const o = await request("buyer", "cargo/gps"),
    group = o.shipments[0].id;
  const line = (await request("buyer", shipmentApi(group))).lines[0].batch.id;
  await request("buyer", "cargo/arrivals", {
    group,
    signature: o.arrivals[group].signature,
    arrived: day(),
  });
  await request("buyer", freightApi, factoryFor(o, group, [{ line, amount: 1 }]), 409);
  await request("buyer", freightApi, portFor(o, group), 409);
  assert.equal((await request("buyer", "cargo/gps")).freight[group], undefined);
  assert.equal((await receiptFacts(f)).facts.arrived, 60);
});

async function filterShipments({ until, evaluate }, name) {
  const s = "document.querySelector('select[aria-label=筛选来源批次]')";
  await until("!!" + s + "?.querySelector('option[value=" + name + "]')", "filter " + name);
  await evaluate(
    "(()=>{const el=" +
      s +
      ";el.value='" +
      name +
      "';el.dispatchEvent(new Event('change',{bubbles:true}))})()",
  );
  await until(s + ".value==='" + name + "'", "filter selected");
}
async function openDocuments({ until, evaluate }, text, scope = "document") {
  const details =
    "Array.from(" +
    scope +
    ".querySelectorAll('.wg-freight-cell details')).find(d=>d.textContent.includes(" +
    JSON.stringify(text) +
    "))";
  await until("!!(" + details + ")", "secondary entry " + text);
  await evaluate("(()=>{const d=" + details + "; if(!d.open)d.querySelector('summary').click()})()");
}

for (const width of [1440, 390])
  test("Freight UI: explicit voyage and split arrival at " + width, { timeout: 90000 }, async (t) => {
    const f = await fixture(t, true);
    f.refresh(0, undefined, twoInvoices);
    await withDeskBrowser(t, f, async (browser) => {
      const { command, evaluate, until, login, visit, has, screen, errors } = browser;
      const touch = width === 390;
      await command("Emulation.setDeviceMetricsOverride", {
        width,
        height: touch ? 844 : 960,
        deviceScaleFactor: 1,
        mobile: touch,
      });
      await command("Emulation.setTouchEmulationEnabled", { enabled: touch });
      const dialog = "document.querySelector('.wg-freight-modal')";
      const btn = (label, root = "document") =>
        "Array.from(" +
        root +
        ".querySelectorAll('button')).find(b=>b.offsetWidth&&!b.disabled&&b.textContent.trim()===" +
        JSON.stringify(label) +
        ")";
      async function click(selector) {
        await until("!!(" + selector + ")", selector);
        const pos = await evaluate(`(async()=>{
        const b=${selector}; b.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"});
        await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
        const r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
        return b.contains(document.elementFromPoint(x,y)) && {x,y};
      })()`);
        assert.ok(pos, "reachable " + selector);
        if (touch) {
          await command("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [pos] });
          await command("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        } else {
          for (const type of ["mousePressed", "mouseReleased"])
            await command("Input.dispatchMouseEvent", { type, ...pos, button: "left", clickCount: 1 });
        }
      }
      const first = "document.querySelector('[aria-label=\"同船到港 DEMO-CX\"]')";
      await login("buyer");
      await visit("/transit");
      await has("DEMO-CX");
      assert.equal(
        await evaluate("document.querySelector('select[aria-label=筛选来源批次]').value"),
        "待到货",
      );
      assert.equal(await evaluate("document.body.innerText.includes('需跟进')"), false);
      await click(first);
      await click("document.querySelector('[aria-label=\"同船到港 SECOND\"]')");
      await has("同船登记到港（2）");
      await screen("freight-list-" + width);
      await click(btn("同船登记到港（2）"));
      await has("实收数量不变");
      assert.equal(await evaluate(dialog + ".querySelector('input[type=date]').value"), day());
      for (const text of ["DEMO-CX", "SECOND", "DEMO-222"])
        assert.ok(await evaluate(dialog + ".innerText.includes('" + text + "')"));
      await screen("freight-port-" + width);
      await click(btn("确认到港", dialog));
      await has("同船 2 票");
      assert.equal((await receiptFacts(f)).facts.arrived, 0);
      assert.equal(await evaluate("document.querySelectorAll('input[aria-label^=同船到港]').length"), 0);
      await visit("/transit?order=" + f.primary);
      await has("同船 2 票");
      await click(btn("确认到厂"));
      await has("全选可收明细");
      assert.equal(await evaluate(dialog + ".querySelector('.solid').disabled"), true);
      await click(dialog + ".querySelector('.wg-freight-line input')");
      const qty = dialog + ".querySelector('[inputmode=decimal]')";
      await until("!!" + qty, "quantity");
      const change = async (val) =>
        evaluate(
          "(()=>{const e=" +
            qty +
            ";Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'" +
            val +
            "');e.dispatchEvent(new Event('input',{bubbles:true}))})()",
        );
      await change(61);
      await has("不超过该行可收数量");
      assert.equal(await evaluate(dialog + ".querySelector('.solid').disabled"), true);
      await change(25);
      await has("确认本次到厂");
      await screen("freight-quantity-" + width);
      await click(btn("确认本次到厂", dialog));
      await has("继续登记到厂");
      assert.equal((await receiptFacts(f)).facts.arrived, 25);
      await visit("/transit");
      await has("继续登记到厂");
      await has("25 / 60 米");
      await screen("freight-partial-" + width);
      await click(btn("继续登记到厂"));
      await has("可收 35 米");
      await click(dialog + ".querySelector('.wg-freight-line input')");
      await click(btn("确认本次到厂", dialog));
      await has("已登记到厂");
      assert.equal((await receiptFacts(f)).facts.arrived, 60);
      await filterShipments(browser, "已到厂");
      await has("DEMO-CX");
      assert.ok(!(await evaluate("!!(" + btn("确认到厂") + ")")));
      await filterShipments(browser, "已到港");
      await has("SECOND");
      assert.ok(await evaluate("!!(" + btn("确认到厂") + ")"));
      assert.deepEqual(errors, []);
    });
  });

test("Freight: a scheduled sibling does not stall today's delivery or inherit it on release", async (t) => {
  const f = await fixture(t, false);
  const { refresh, request } = f;
  const get = () => request("buyer", "cargo/gps");
  const nextTruck = (when) =>
    refresh(0, undefined, (feed) => {
      sameInvoice(feed);
      feed.materials.rows[1][feed.materials.fields.indexOf("ckrq")] = when;
    });
  nextTruck(day(1));
  const o = await get(),
    id = o.shipments[0].id;
  assert.equal(o.freight[id].available, 1);
  assert.equal(o.freight[id].canPort, false);
  const lines = (await request("buyer", shipmentApi(id))).lines;
  const make = (o, n) =>
    factoryFor(o, id, [{ line: lines.find((l) => l.batch.qty === n).batch.id, amount: n }]);
  await request("buyer", freightApi, make(o, 15), 409);
  await request("buyer", freightApi, { ...make(o, 60), day: day(-1) });
  assert.equal((await receiptFacts(f)).facts.arrived, 60);
  nextTruck(day());
  const updated = await get();
  assert.equal(updated.freight[id].complete, 1);
  assert.equal(updated.freight[id].available, 1);
  assert.equal((await receiptFacts(f)).facts.arrived, 60);
  await request("buyer", freightApi, { ...make(updated, 15), day: day(-1) }, 400);
  await request("buyer", freightApi, make(updated, 15));
  assert.equal((await get()).freight[id].complete, 2);
});

test("Freight: old unassigned freight remains searchable and unconfirmed, even after its ETA", async (t) => {
  const f = await fixture(t, false);
  f.refresh(0, undefined, (feed) => {
    expressSource(feed);
    for (const k of ["ckrq", "cyrq"]) feed.materials.rows[1][feed.materials.fields.indexOf(k)] = "2026-11-05";
  });
  const o = await f.request("buyer", "cargo/gps");
  const row = o.shipments.find((b) => b.unresolved);
  assert.equal(o.freight[row.id].historical, true);
  assert.equal(o.freight[row.id].complete, 0);
  assert.equal(o.freight[row.id].last, undefined);
  assert.equal(row.confirmed, 0);
  assert.ok(o.freight[row.id].signature);
});
