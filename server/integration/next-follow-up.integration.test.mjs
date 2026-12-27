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
  assert.equal(drifted.shipments[0].phase, "待复核");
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

test("Receipt integrity: every allocation must be effective, reconciled and in the same unit", async t => {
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
    assert.equal(current.shipments.find(s => s.id === group).phase, "待复核");
    await request("buyer", "cargo/arrivals", draft, 409);
  };
  for (const status of ["草拟", "作废", ""])
    await check(f => { f.ledgers[6086930].rows[0][6] = status; }, /状态/);
  await check(f => { f.ledgers[6086930].rows.length = 0; }, /状态|依据/);
  await check(f => { f.ledgers[6086930].rows[0][5] = "千克"; }, /单位/);
  await check(f => {
    const {fields, rows} = f.materials;
    for (const row of rows)
      if (row[fields.indexOf("cymxid")] === 21) row[fields.indexOf("OutStoreNum")] = 50;
  }, /数量/);
  await check(f => {
    f.invoices.rows.push(["OUT2", "SEND2", "面料", "DEMO-CX-A"]);
    f.ledgers[6086930].rows[1][6] = "草拟";
  }, /状态/);
  assert.equal((await pool.query("SELECT 1 FROM cargo_batch_arrivals")).rowCount, 0);
  refresh(0, at);
  await request("buyer", "cargo/arrivals", draft);
});

test("Receipt integrity: identity changes and subsequent void never inherit a manual arrival", async t => {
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
  for (const edit of [
    unit,
    f => { f.ledgers[6086930].rows[0][6] = "作废"; },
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
  await preview({ ...input, capturedAt: (await overview()).capturedAt }, 409);
  assert.equal(await count(), 0);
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
