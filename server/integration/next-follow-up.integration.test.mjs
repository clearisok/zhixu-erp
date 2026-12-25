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
function snapshot(archive, extra = 0, at = new Date().toISOString()) {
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
  return projectFreight(feed, archive);
}

async function fixture(t, withUi) {
  const app = await startFulfillment(t, { withUi });
  const edition = await syntheticEdition(app.pool);
  const archive = edition.gps;
  const refresh = (extra, at) => {
    edition.gps = snapshot(archive, extra, at);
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
  assert.equal(drifted.shipments[0].phase, "待复核");
  assert.equal(drifted.shipments[0].confirmed, 0);
  assert.equal(drifted.arrivals[group].signature, undefined);
  await request("buyer", api, current, 409);
});
