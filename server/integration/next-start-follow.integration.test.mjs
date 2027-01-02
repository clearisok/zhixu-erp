import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { projectFreight } from "../cargo/direct-freight.ts";
import { startGroupFixture } from "./personal-groups-fixture.mjs";
import { day } from "./next-fulfillment-fixture.mjs";
import { withDeskBrowser } from "./next-desk-browser.mjs";

function dataset(report, rows) {
  const fields = Object.keys(rows[0]);
  return { report, fields, rows: rows.map(r => fields.map(k => r[k] ?? null)) };
}

// Use the real direct projection and two of the seeded production plans. One
// invoice spans an order with a plan and another without a plan. Its 40 m alone
// cannot cover the first order: the 60 m on the other invoice matters as well.
async function fixture(t, withUi = false, extra = 0) {
  const app = await startGroupFixture(t, withUi);
  const { edition, feed, origin } = app;
  const records = feed.materials.rows.map(values =>
    Object.fromEntries(feed.materials.fields.map((key, i) => [key, values[i]])));
  const ship = (i, line, n, offset) => ({
    ...records[i], ckmxid: line, ckdh: "OUT-" + line, ckrq: day(offset),
    OutStoreNum: n, ckhdyc: n, cymxid: line, cydh: "OUTBOUND-" + line,
    cyrq: day(offset), CYNum: n, TransType: "Express",
  });
  const lots = [ship(0, 11, 60, -4), ship(0, 12, 40, -3), ship(1, 13, 20, -3)];
  // Overflow both a single colour's detail page and the list of start groups.
  for (let i = 0; i < extra; i++) {
    const id = i + 201;
    const line = {
      ...ship(0, id, 80, -3), id, cgmxid: id, cgdh: "PO-" + id,
      rkmxid: id, rkdh: "IN-" + id, GoodsNo: "TW-" + id, CnName: "色织布" + id,
      CnColor: i < 20 ? records[0].CnColor : id + " 样色",
    };
    lots.push(line);
    const receipt = {
      InsideOrderNo: line.insideorderno, id, FInStoreNo: line.rkdh,
      PurContractNo: line.cgdh, Num: line.rknum, TotalNum: line.rknum + 1, QtyUnit: line.QtyUnit,
    };
    for (const [report, entry] of [[6086257, line], [6086875, receipt]]) {
      const data = feed.ledgers[report];
      data.rows.push(data.fields.map(field => entry[field] ?? null));
    }
  }
  const invoices = lots.map((r, i) => ({
    ckbillno: r.ckdh, cybillno: r.cydh, lx: r.lx,
    invoiceno: i === 0 ? "FIRST-CX" : i === 2 ? "LINK-CX-B" : "LINK-CX-A",
  }));
  feed.invoices = dataset("6087119", invoices);
  feed.declarations = dataset("6086020", invoices.map((r, i) =>
    ({ BillNo: "D" + i, InvoiceNo: r.invoiceno })));
  feed.ledgers["6086930"] = dataset("6086930", lots.map(r => ({
    ExpContractNo: r.ExpContractNo, id: r.cymxid, lx: r.lx, BillNo: r.cydh,
    Num: r.CYNum, qtyunit: "米", status: "生效",
  })));
  // Upstream joins can repeat the same allocation.
  feed.materials = dataset("6087051", [...lots, lots[1], ...records.slice(2)]);
  edition.gps = projectFreight(feed, edition.gps);
  const request = (job, path, data, status) => app.request(job, path, data, status, origin);
  const read = (params = {}, job = "follow", status = 200) =>
    request(job, "cargo/gps/materials?" + new URLSearchParams({
      view: "tracking-v4", follow: "start", ...params,
    }), undefined, status);
  const overview = await request("buyer", "cargo/gps");
  const group = name => overview.shipments.find(s => s.invoices.includes(name)).id;
  const first = group("FIRST-CX"), shared = group("LINK-CX");
  const register = (status = 200) => request("buyer", "cargo/arrivals", {
    group: first, signature: overview.arrivals[first].signature, arrived: day(),
  }, status);
  return { ...app, read, request, shared, register };
}

test("C2 separates shipment, history and schedule grants and rejects stale snapshots and receipts", async t => {
  const { request, register, shared, edition, pool } = await fixture(t);
  const read = role => request(role,"cargo/gps");
  const buyer = await read("buyer"), viewer = await read("follow");
  assert.equal(viewer.calendar.history,false);
  assert.equal(viewer.calendar.dates[shared],day(1));
  assert.equal(buyer.calendar.dates[shared],day(1));
  assert.equal(Object.keys(buyer.calendar.dates).length,2);
  const stats = (overview, role="buyer",status=200) =>
    request(role,"cargo/gps/transit-times?transitRevision="+overview.calendar.revision,undefined,status);
  await stats(viewer,"follow",403);
  await stats(buyer,"finance",403);
  await stats(viewer,"buyer",409);
  await request("buyer","cargo/gps/transit-times",undefined,400);
  await request("buyer","cargo/gps/transit-times?transitRevision="+buyer.calendar.revision+"&orderId=bad",undefined,400);
  const express = result=>result.methods.find(m=>m.mode==="Express");
  assert.equal(express(await stats(buyer)).count,0);
  await register();
  await register(409);
  await request("buyer","cargo/gps/shipment?group="+shared+"&transitRevision="+buyer.calendar.revision,undefined,409);
  await stats(buyer,"buyer",409);
  const after = await read("buyer");
  assert.deepEqual(Object.keys(after.calendar.dates),[shared]);
  const actual = express(await stats(after));
  assert.equal(actual.count,1);
  assert.equal(actual.median,4);
  const samplePath = "cargo/gps/shipment?sample=1&transitRevision="+after.calendar.revision+"&group=";
  await request("buyer",samplePath+shared,undefined,404);
  const detail=await request("buyer",samplePath+actual.recent[0].id);
  assert.equal(detail.shipment.arrivalSource,"manual");
  await request("follow",samplePath+actual.recent[0].id,undefined,403);
  edition.gps = {...edition.gps, capturedAt:new Date(Date.now()-3700000).toISOString()};
  const stale=await read("buyer");
  assert.equal(stale.calendar.freshFor,0);
  await stats(stale,"buyer",409);
  await pool.query("DELETE FROM app_role_permissions WHERE role_id='drill-buyer' AND permission_key='style_progress.view_history'");
  await stats(after,"buyer",403);
  assert.equal((await read("buyer")).calendar.history,false);
});

test("C2 calendar returns to the selected day, confirms once, inspects samples and protects stale views", {timeout:120000}, async t => {
  const app = await fixture(t, true);
  await withDeskBrowser(t, app, async ({command,evaluate,until,login,visit,has,screen,errors}) => {
    const query = s => `document.querySelector(${JSON.stringify(s)})`;
    const match = (label,selector="button") =>
      `[...document.querySelectorAll(${JSON.stringify(selector)})].find(b=>b.offsetWidth && !b.disabled &&
        (b.textContent.trim().startsWith(${JSON.stringify(label)}) || b.getAttribute("aria-label")===${JSON.stringify(label)}))`;
    async function click(label, selector) {
      const b=match(label,selector);
      await until("!!"+b,label);
      await evaluate(b+".click()");
    }
    const toggle=".wg-arrival-toggle";
    const historyRequests = () => evaluate("performance.getEntriesByType('resource').filter(e=>e.name.includes('/gps/transit-times?')).length");
    const today=".wg-arrival-tabs button:nth-child(2)";
    const checkDay=n=>until(query(today)+`?.innerText.includes("${n}")`,"today count "+n);
    const close = async () => {
      for (const type of ["keyDown","keyUp"])
        await command("Input.dispatchKeyEvent",{type,key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
    };
    try {
      await login("buyer");
      for (const width of [1440,390,320]) {
        await command("Emulation.setDeviceMetricsOverride",{width,height:width<600?844:920,deviceScaleFactor:1,mobile:width<600});
        await visit("/transit");
        await has("FIRST-CX");
        assert.equal(await evaluate(query(toggle)+".getAttribute('aria-pressed')"),"false");
        if (width === 1440) {
          await evaluate(query(toggle)+".focus()");
          for (const type of ["keyDown","keyUp"]) await command("Input.dispatchKeyEvent", {
            type, key:"Enter", code:"Enter", windowsVirtualKeyCode:13,
            ...(type === "keyDown" ? {text:"\r",unmodifiedText:"\r"} : {}),
          });
        } else {
          await command("Emulation.setTouchEmulationEnabled",{enabled:true});
          const point=await evaluate(`(() => {const r=${query(toggle)}.getBoundingClientRect();
            return {x:r.left+r.width/2,y:r.top+r.height/2};})()`);
          await command("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[point]});
          await command("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
        }
        await checkDay(1);
        await screen("c2-today-"+width);
        await click("未来 7 天");
        await has("LINK-CX");
        await screen("c2-week-"+width);
        await click(day(1)+" 待到厂 1 批", ".wg-week button");
        await has(day(1));
        await click(day(1), ".wg-pick-day");
        await has("本月待到厂");
        await screen("c2-month-"+width);
        await click("下个月");
        await click("上个月");
        await click(day(1)+" 待到厂 1 批",".wg-month-days button");
        await click("LINK-CX");
        await has("整票预计到厂");
        await has("DEMO-670");
        await has("DEMO-222");
        await close();
        await until("!document.querySelector('[role=dialog]')","return to date");
        assert.equal(await evaluate(query(".wg-pick-day")+".textContent.trim()"),day(1));
        await click("无预计");
        await has("暂无待到厂批次");
        await click("回到今天");
        const before = await historyRequests();
        await click("运输时效");
        await has("已核实整票");
        assert.equal(await historyRequests(), before + 1);
        if (width === 1440) assert.equal(before, 0);
        await click("快递",".wg-duration");
        await has("暂无合格样本");
        await close();
        await click("到厂日历");
        await has("LINK-CX");
      }
      await click("到厂日历");
      await click("FIRST-CX");
      await has("整票预计到厂");
      await click("确认到厂","[role=dialog] button");
      await has("全选可收明细");
      await evaluate("document.querySelector('.wg-freight-modal .wg-freight-lead input').click()");
      await click("确认整批到厂");
      await has("查看记录");
      await checkDay(0);
      await click("查看记录");
      await has("人工登记");
      await close();
      await click("运输时效");
      await click("快递",".wg-duration");
      await has("FIRST-CX");
      await screen("c2-history-320");
      await command("Emulation.setDeviceMetricsOverride",{width:1440,height:920,deviceScaleFactor:1,mobile:false});
      await screen("c2-history-1440");
      await click("FIRST-CX",".wg-transit-samples button");
      await has("人工登记");
      await click("返回",".wg-drawer footer button");
      await until("!!document.querySelector('.wg-transit-samples button')","return to sample");
      await close();
      await login("follow");
      await visit("/transit");
      await click("到厂日历");
      await click("未来 7 天");
      await has("无登记权限");
      assert.equal(await evaluate("!!document.querySelector('.wg-show-times')"),false);
      await click("LINK-CX");
      await click("关联物料与开工");
      await has("本票 40 米");
      await has("本票 20 米");
      app.edition.gps={...app.edition.gps,capturedAt:new Date(Date.now()-3700000).toISOString()};
      await login("buyer");
      await visit("/transit");
      await click("到厂日历");
      await click("未来 7 天");
      await has("请刷新快照");
      assert.equal(await evaluate(query(".wg-show-times")+".disabled"),true);
      assert.deepEqual(errors,[]);
    } catch (e) {
      t.diagnostic(await evaluate("document.body.innerText.slice(-820)"));
      throw e;
    }
  });
});

async function createGroups(app) {
  const { login, origin, request, primary, secondary } = app;
  const { ownerId, version, scopeHash } = await request("follow", "cargo/order-groups");
  const groups = [[primary], [primary, secondary], []].map((ids, i) => ({
    id: randomUUID(), ids, name: ["首批", "合并", "空组"][i],
  }));
  const result = await fetch(origin + "/api/v1/cargo/order-groups", {
    method: "PUT",
    headers: {
      Cookie: await login("follow", origin), Origin: origin,
      "Content-Type": "application/json", "X-Zhixu-Request": "1",
    },
    body: JSON.stringify({ ownerId, version, scopeHash, groups }),
  });
  assert.equal(result.status, 200);
  const saved = await result.json();
  return (...ids) => ({
    orderGroupId: ids.map(i => groups[i].id).join(","), orderGroupVersion: saved.version,
  });
}

test("Start risks use full evidence, current grants and only the selected members of a shared ticket", async t => {
  const app = await fixture(t);
  const { read, register, shared, primary, secondary, request, contracts } = app;
  const byShip = { shipmentGroup: shared };
  for (const role of ["buyer", "finance"]) {
    await read({}, role, 403);
    await read(byShip, role, 403);
  }
  await read({ preview: 1 }, "follow", 400);
  await read({ ...byShip, window: "week" }, "follow", 400);
  await read({ shipmentGroup: "LINK-CX" }, "follow", 400);
  const week = { window: "week", riskOnly: 1 };
  const before = await read(week);
  assert.deepEqual(before.groups.map(g => g.contract).sort(), [contracts[0], contracts[2]].sort());
  const pick = list => ({
    ...week, revision: list.revision,
    group: list.groups.find(g => g.contract === contracts[0]).id,
  });
  const old = pick(before), preArrival = await read(byShip);
  assert.equal((await read(old)).detail.rows[0].facts.arrived, 0);
  await register();
  for (const params of [old, { ...byShip, revision: preArrival.revision }]) {
    const obsolete = await read(params);
    assert.equal(obsolete.changed, true);
    assert.ok(!obsolete.detail);
  }
  const params = pick(await read(week));
  const row = (await read(params)).detail.rows[0];
  assert.equal(row.material.order, primary);
  assert.equal(row.facts.arrived, 60);
  assert.equal(row.facts.arrivalGap, 40);
  assert.equal(row.facts.expected, day(1));
  assert.equal(row.facts.chase, false);
  assert.equal(row.lots.length, 2);
  assert.equal(row.lots.find(lot => lot.group === shared).cumulative, 100);
  const plan = await request("follow", "production-scheduling/orders/" + primary);
  assert.equal(row.planVersion, plan.order.planVersion);
  assert.deepEqual(row.assignments.map(a => a.id), [plan.assignments[0].id]);
  const noPlan = await read({ window: "none", riskOnly: 0 });
  assert.deepEqual(noPlan.groups.map(g => g.contract).sort(), [contracts[1], contracts[3]].sort());
  assert.ok(noPlan.groups.every(g => !g.start && !g.deadline));
  const focus = { focusOrder: primary, demandKey: row.material.demand.key };
  await read(focus, "buyer", 403);
  await read({ ...focus, focusOrder: secondary }, "follow", 404);
  assert.equal((await read(focus)).detail.rows[0].facts.expected, day(1));
  const scope = await createGroups(app);
  const pending = (await read({
    ...week, revision: params.revision, group: before.groups.find(g => g.contract === contracts[2]).id,
  })).detail.rows[0];
  assert.equal(pending.facts.chase, true);
  assert.equal(pending.label, "开工风险");
  assert.equal(pending.dispatch.mode, "快递");
  assert.equal(pending.dispatch.tooLate, true);
  assert.equal(pending.facts.expected, "");
  assert.equal(pending.dispatch.quantity, 100);
  const target = {
    follow: "supplier", focusOrder: pending.material.order,
    demandKey: pending.material.demand.key,
  };
  const vendor = await read(target);
  const preview = { ...target, preview: 1, group: vendor.groups[0].id, revision: vendor.revision };
  const { preview: copy } = await read(preview);
  assert.equal(copy.count, 1);
  assert.deepEqual(copy.text.match(/PO-\d+/g), ["PO-103"]);
  await read(preview, "buyer", 403);
  await read({ ...preview, ...scope(0) }, "follow", 404);
  const both = await read({ ...byShip, ...scope(0, 1) });
  assert.equal(both.detail.total, 2);
  assert.deepEqual(both.shipment.orderIds.sort(), [primary, secondary].sort());
  const single = await read({ ...byShip, ...scope(0) });
  assert.deepEqual(single.shipment.orderIds, [primary]);
  assert.equal(single.detail.total, 1);
  assert.equal(single.detail.rows[0].facts.expected, day(1));
  assert.doesNotMatch(JSON.stringify(single), /DEMO-222|LINK-CX-B|OUTBOUND-13/);
  assert.equal(JSON.stringify(single).includes(secondary), false);
  assert.equal((await read({ ...byShip, orderId: secondary })).detail.total, 1);
  await read({ ...byShip, ...scope(2) }, "follow", 404);
  await read({ ...focus, ...scope(2) }, "follow", 404);
  await read({ ...byShip, ...scope(0), orderGroupVersion: 0 }, "follow", 409);
  await read({ ...scope(0), orderId: primary }, "follow", 400);
  const changed = await read({ ...byShip, ...scope(0), revision: both.revision });
  assert.ok(changed.changed && !changed.detail);
  const { row: { key, orderId, version, fingerprint } } = await request(
    "buyer", "cargo/demand?orderId=" + target.focusOrder + "&key=" + target.demandKey,
  );
  await request("buyer", "cargo/demand", {
    changes: [{ key, orderId, version, fingerprint, selection: { kind: "purchase" } }],
  });
  for (const query of [params, preview]) {
    const expired = await read(query);
    assert.ok(expired.changed && !expired.preview && !expired.detail);
  }
  const { rowCount } = await app.pool.query(
    "DELETE FROM app_role_permissions WHERE role_id='drill-follow' AND permission_key='schedule.view'",
  );
  assert.equal(rowCount, 1);
  for (const query of [byShip, params, focus, preview]) await read(query, "follow", 403);
  const supplier = await read({ follow: "supplier" });
  assert.equal(supplier.canPlan, false);
  assert.doesNotMatch(JSON.stringify(supplier), /assignments|planVersion|deadline/);
});

test("The C1 list, colour detail and reverse shipment lookup paginate independently", async t => {
  const { read, primary, shared } = await fixture(t, false, 38);
  const list = { orderId: primary, riskOnly: 0 };
  const first = await read(list);
  const next = await read({ ...list, page: 1, revision: first.revision });
  const all = [...first.groups, ...next.groups];
  assert.equal(first.total, 19);
  assert.equal(first.groups.length, first.size);
  assert.equal(new Set(all.map(g => g.id)).size, first.total);
  const group = all.find(g => g.count === 21).id;
  const page = first.groups.some(g => g.id === group) ? 0 : 1;
  const query = { ...list, page, group, revision: first.revision };
  await read({ ...query, page: 1 - page }, "follow", 404);
  const ticket = { orderId: primary, shipmentGroup: shared };
  for (const [base, param, total] of [[query, "part", 21], [ticket, "page", 39]]) {
    const a = await read(base);
    const b = await read({ ...base, [param]: 1, revision: a.revision });
    assert.equal(a.detail.total, total);
    assert.equal(a.detail.rows.length, a.detail.size);
    assert.equal(b.detail.page, 1);
    const rows = [...a.detail.rows, ...b.detail.rows];
    assert.equal(rows.length, total);
    assert.equal(new Set(rows.map(r => r.material.demand.key)).size, total);
    assert.ok(rows.every(r => r.material.order === primary));
  }
});

test("Reverse lookup follows projected express-day, unresolved and ambiguous batches", async t => {
  const { read, request, feed, edition, primary, secondary, shared } = await fixture(t);
  const [, a, b] = feed.invoices.rows;
  const alt = row => [...row.slice(0, -1), "MORE-CX"];
  feed.invoices.rows = [a, alt(a), b, alt(b)];
  feed.declarations.rows.push(["D4", "MORE-CX"]);
  async function project() {
    edition.gps = projectFreight(feed, edition.gps);
    return (await request("follow", "cargo/gps")).shipments;
  }
  const shipments = await project();
  await read({ shipmentGroup: shared }, "follow", 404);
  const express = shipments.find(s => s.expressByDay);
  const dayResult = await read({ shipmentGroup: express.id });
  assert.equal(dayResult.detail.total, 2);
  assert.deepEqual(dayResult.shipment.orderIds.sort(), [primary, secondary].sort());
  const missing = shipments.find(s => s.unresolved === "undeclared-express");
  const unresolved = await read({ shipmentGroup: missing.id });
  assert.deepEqual(unresolved.shipment.orderIds, [primary]);
  assert.equal(unresolved.detail.total, 1);
  await read({ shipmentGroup: missing.id, orderId: secondary }, "follow", 404);
  const type = feed.materials.fields.indexOf("TransType");
  for (const line of feed.materials.rows) if (line[type]) line[type] = "Sea";
  const ambiguous = (await project()).filter(s => s.unresolved === "ambiguous");
  assert.equal(ambiguous.length, 2);
  for (const s of ambiguous) {
    const one = await read({ shipmentGroup: s.id });
    assert.equal(one.detail.total, 1);
    assert.deepEqual(one.shipment.orderIds, [one.detail.rows[0].material.order]);
  }
});

async function reschedule(request, primary, offset) {
  const current = await request("planner", "production-scheduling/orders/" + primary);
  const row = current.assignments[0];
  const preview = await request("planner", "production-scheduling/preview", {
    action: "update", orderId: primary, assignmentId: row.id,
    expectedPlanVersion: current.order.planVersion, expectedVersion: row.version,
    reason: "物料开工测试",
    data: {
      executionType: "internal", executorId: row.productionGroupId, colorId: null,
      plannedQuantity: "100", duration: { mode: "workdays", workdays: 5 },
      dates: { mode: "auto_queue", startDate: day(offset) }, remark: "调整上线",
    },
  });
  const result = await request("planner", "production-scheduling/commands", {
    requestId: randomUUID(), intent: preview.intent, previewHash: preview.previewHash,
  });
  assert.equal(result.status, "applied");
}

test("Rescheduling invalidates C1 drill-down even with an unchanged freight snapshot", async t => {
  const { read, request, primary, shared } = await fixture(t);
  const query = { shipmentGroup: shared };
  const { revision } = await read(query);
  await reschedule(request, primary, 14);
  const expired = await read({ ...query, revision });
  assert.ok(expired.changed && !expired.detail);
  assert.equal((await read({ orderId: primary, window: "week", riskOnly: 0 })).total, 0);
  const revised = await read({ orderId: primary, window: "all", riskOnly: 0 });
  assert.equal(revised.groups.length, 1);
  assert.ok(revised.groups[0].start >= day(14));
  assert.equal((await read({ orderId: primary, window: "all", riskOnly: 1 })).total, 0);
});

async function fourModes(t, withUi = false) {
  const app = await startGroupFixture(t, withUi);
  const { feed, edition, primary, origin } = app;
  const request = (role, path, body, status) => app.request(role, path, body, status, origin);
  const read = (p, role = "follow", status) => request(role,
    "cargo/gps/materials?" + new URLSearchParams({view:"tracking-v4", follow:"start", window:"all", ...p}),
    undefined, status);
  const { groups, revision } = await read({ riskOnly: 0 });
  const second = groups.find(g => g.contract === app.contracts[2]);
  const { detail } = await read({ riskOnly: 0, group: second.id, revision });
  const records = feed.materials.rows.map(values =>
    Object.fromEntries(feed.materials.fields.map((k, j) => [k, values[j]])));
  // The synthetic factory is off on Sunday. Either start or the following
  // working day yields the same tier for these pairs of material names.
  for (const [i, name, color] of [[0, "包装织带", "原色"], [2, "拉链", "702 黑色"]]) {
    const id = 501 + i;
    const row = { ...records[i], id, GoodsNo: "M" + id, CnName: name, CnColor: color,
      cgmxid: id, cgdh: "PO-" + id, rkmxid: id, rkdh: "IN-" + id };
    records.push(row);
    const receipt = { InsideOrderNo: row.insideorderno, id, FInStoreNo: row.rkdh,
      PurContractNo: row.cgdh, Num: row.rknum, TotalNum: row.rknum + 1, QtyUnit: row.QtyUnit };
    const data = feed.ledgers[6086875];
    data.rows.push(data.fields.map(k => receipt[k] ?? null));
  }
  feed.materials = dataset("6087051", records);
  feed.ledgers[6086257] = dataset("6086257", records);
  edition.gps = projectFreight(feed, edition.gps);
  await reschedule(request, primary, 18);
  await reschedule(request, detail.rows[0].material.order, 11);
  return { ...app, read };
}

test("Four transport levels use formal starts, exclude regular sea from risks and honor scope", async t => {
  const { read, primary } = await fourModes(t);
  const list = await read({ riskOnly: 0 });
  assert.deepEqual(list.groups.map(g => [g.label, g.dispatch?.mode]), [
    ["开工风险", "快递"], ["紧急出运", "快陆"], ["需加急", "陆运"], ["常规运输", "海运"],
  ]);
  assert.equal((await read({riskOnly: 1})).total, 3);
  const own = await read({ orderId: primary });
  assert.deepEqual(own.groups.map(g => g.dispatch.mode), ["陆运"]);
  const row = (await read({ orderId: primary, group: own.groups[0].id, revision: own.revision })).detail.rows[0];
  assert.equal(row.dispatch.eta, day(10));
  assert.equal(row.facts.expected, "");
  await read({riskOnly: 0}, "buyer", 403);
});

test("Start drawer shows all four methods on demand and distinguishes dispatch estimates from coverage", { timeout: 90000 }, async t => {
  const app = await fourModes(t, true);
  await withDeskBrowser(t, app, async ({ command, evaluate, until, login, visit, screen, errors }) => {
    const buttons = (selector, text) =>
      `Array.from(document.querySelectorAll('${selector}')).find(b=>b.offsetWidth&&b.textContent.trim().includes('${text}'))`;
    const press = async (expr) => {
      await until("!!" + expr, expr);
      await evaluate(expr + ".click()");
    };
    const titles = "button.mt-start-title";
    const risk = 'document.querySelector(\'button[aria-label="只看风险"]\')';
    const range = 'document.querySelector(\'select[aria-label="开工范围"]\')';
    const sea = buttons(titles, "常规运输");
    await login("follow");
    for (const width of [1440, 390, 320]) {
      await command("Emulation.setDeviceMetricsOverride", {
        width, height: width > 500 ? 980 : 844, deviceScaleFactor: 1, mobile: width < 500,
      });
      await visit("/materials");
      await press(buttons("button", "跟进"));
      await press(buttons(".cb-switch button", "按开工"));
      await until(range + "?.value==='week'", "start range");
      await evaluate(`${range}.value='all';${range}.dispatchEvent(new Event("change",{bubbles:true}))`);
      await until(`document.querySelectorAll('${titles}').length===3`, "risks in all plans");
      assert.equal(await evaluate("!!" + sea), false);
      await press(risk);
      await until("!!" + sea, "regular sea transport");
      const modes = await evaluate(`Array.from(document.querySelectorAll('${titles} .mt-start-status')).map(b=>b.textContent.trim())`);
      assert.deepEqual(modes, ["开工风险快递", "紧急出运快陆", "需加急陆运", "常规运输海运"]);
      await screen("dispatch-all-" + width);
      for (const mode of ["陆运", "快陆", "快递", "海运"]) {
        await press(buttons(titles, mode));
        const info = "document.querySelector('.mt-start-row .mt-dispatch')";
        await until(info + "?.textContent.includes('" + mode + "')", mode + " timing");
        const row = await evaluate("document.querySelector('.mt-start-row').innerText");
        assert.match(row, /最迟 .* 出运/);
        assert.match(row, /今天发预计 .* 到厂/);
        assert.doesNotMatch(row, /预计覆盖/);
        assert.ok(await evaluate("Array.from(document.querySelectorAll('.mt-start-row,.mt-dispatch,.mt-start-title')).every(n=>n.scrollWidth<=n.clientWidth+1)"));
        if (mode === "快陆") {
          await evaluate(info + ".scrollIntoView({block:'nearest'})");
          await screen("dispatch-rapid-" + width);
        }
      }
      await press(risk);
      await until(`document.querySelectorAll('${titles}').length===3 && !${sea}`, "standard sea hidden");
    }
    assert.deepEqual(errors, []);
  });
});

test("Start drawer supports touch, keyboard, shipment lookup and returning to the selected order", { timeout: 150000 }, async t => {
  const app = await fixture(t, true);
  await app.register();
  await createGroups(app);
  await withDeskBrowser(t, app, async ({ command, evaluate, until, login, visit, has, screen, errors }) => {
    let mobile;
    const find = selector => `document.querySelector(${JSON.stringify(selector)})`;
    const button = (name, selector = "button") =>
      `Array.from(document.querySelectorAll(${JSON.stringify(selector)})).find(b=>b.offsetWidth && !b.disabled &&
        (b.textContent.trim()===${JSON.stringify(name)} || b.getAttribute("aria-label")===${JSON.stringify(name)}))`;
    const group = id => `Array.from(document.querySelectorAll('.mt-follow-group .mt-follow-title')).find(b=>b.textContent.includes('${id}'))`;
    const detail = name => find('.mt-c1-detail[aria-label="' + name + '"]');
    const ready = async (expression, label) => {
      try {
        await until(expression, label);
      } catch (error) {
        t.diagnostic(await evaluate("document.body.innerText.slice(-850)"));
        throw error;
      }
    };
    async function key(k, code) {
      for (const type of ["keyDown", "keyUp"]) await command("Input.dispatchKeyEvent", {
        type, key: k, code: k, windowsVirtualKeyCode: code,
        ...(type === "keyDown" && k === "Enter" ? { text: "\r", unmodifiedText: "\r" } : {}),
      });
    }
    async function press(label, expr = button(label)) {
      await ready("!!" + expr, label);
      // Wait for the drawer's initial focus transfer before activating an action.
      await evaluate("new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))");
      const point = await evaluate(`(()=>{
        const b=${expr};
        b.scrollIntoView({block:'center',inline:'nearest'}); b.focus({preventScroll:true});
        const r=b.getBoundingClientRect();
        return {x:r.x+r.width/2,y:r.y+r.height/2};
      })()`);
      if (!mobile) return key("Enter", 13);
      await command("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
      await command("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    }
    const inspectBatch = async () => {
      const view = detail("出运批次");
      await ready(`${view}?.innerText.includes("DEMO-670") && ${view}?.innerText.includes("DEMO-222")`, "both related orders");
      const content = await evaluate(view + ".innerText");
      assert.match(content, /本票 40 米/);
      assert.match(content, /本票 20 米/);
      assert.doesNotMatch(content, /确认到厂|登记到厂日|711 藏青\s+711 藏青/);
    };
    await login("follow");
    for (const width of [1440, 390, 320]) {
      mobile = width < 600;
      await command("Emulation.setDeviceMetricsOverride", {
        width, height: mobile ? 844 : 980, deviceScaleFactor: 1, mobile,
      });
      await command("Emulation.setTouchEmulationEnabled", { enabled: mobile });
      await visit("/materials");
      await has("斜纹布");
      await press("跟进");
      await ready(button("按供应商") + "?.getAttribute('aria-pressed')==='true'", "supplier is still the default");
      await press("按开工");
      const range = find("select[aria-label=开工范围]");
      await ready(range + "?.value==='week'", "default start window");
      const main = group("DEMO-670"), other = group("DEMO-992");
      await ready("!!" + main + " && !!" + other, "formal schedules");
      assert.equal(await evaluate(
        "performance.getEntriesByType('resource').filter(r=>/production-scheduling\\/orders\\/|cargo\\/gps\\/shipment\\?/.test(r.name)).length",
      ), 0, "listing orders does not fetch a schedule or shipment for each row");
      await screen("start-window-" + width);
      if (!mobile) {
        const choose = value => evaluate(`${range}.value='${value}';${range}.dispatchEvent(new Event('change',{bubbles:true}))`);
        await choose("none");
        await ready("!!" + group("DEMO-222") + " && !" + main, "unplanned orders");
        await screen("start-unplanned-" + width);
        await choose("all");
        await press("只看风险");
        await ready(button("只看风险") + "?.getAttribute('aria-pressed')==='false'", "include all risks");
        await choose("week");
        await ready("!!" + main, "restore week scope");
      }
      if (await evaluate(main + ".getAttribute('aria-expanded')==='false'")) await press("展开已发物料", main);
      await ready("!!" + button("查看批次"), "shipment shortcut");
      if (mobile) await evaluate(find(".mt-start-row") + ".scrollIntoView({block:'nearest'})");
      await screen("start-expanded-" + width);
      await press("查看批次");
      await inspectBatch();
      await screen("start-batch-" + width);
      await press("查看物料");
      const arrival = detail("到厂明细") + '?.innerText.includes("到厂缺口 40 米")';
      const schedule = detail("正式排单") + '?.innerText.includes("针织一组")';
      await ready(arrival, "reverse material lookup");
      await screen("start-arrival-" + width);
      // These views share a URL. Each transition must read fresh plan and demand
      // evidence, even if neither ID changed and a previous result is cached.
      const visits = () => evaluate(`performance.getEntriesByType("resource")
        .map(r=>new URL(r.name)).filter(u=>u.pathname.endsWith("/cargo/gps/materials")
          && u.searchParams.get("follow")==="start" && u.searchParams.get("focusOrder")==="${app.primary}")
        .map(u=>u.searchParams.get("demandKey"))`);
      const keys = await visits();
      assert.ok(keys.length === 1 && keys[0]);
      await press("查看排单");
      await ready(schedule, "plan from same material");
      assert.deepEqual(await visits(), [keys[0], keys[0]]);
      await press("返回");
      await ready(arrival, "return from plan to same material");
      assert.deepEqual(await visits(), [keys[0], keys[0], keys[0]]);
      await ready("document.activeElement===" + button("查看排单"), "restore focus in material detail");
      if (mobile) await press("返回");
      else await key("Escape", 27);
      await inspectBatch();
      await press("返回");
      await ready("document.activeElement===" + button("查看批次"), "restore focus to batch trigger");
      assert.equal(await evaluate(main + ".getAttribute('aria-expanded')"), "true");
      await press("查看排单");
      await ready(schedule, "official production group");
      assert.doesNotMatch(await evaluate(detail("正式排单") + ".innerText"), /新建排单|调整排单/);
      await screen("start-plan-" + width);
      await press("返回");
      await ready("document.activeElement===" + button("查看排单"), "restore focus to schedule trigger");
      await press("到厂明细", find(".mt-follow-row button[data-field=到厂明细]"));
      await has("尚差 40 米");
      await press("查看批次与开工");
      await ready(detail("到厂明细") + '?.innerText.includes("到厂缺口 40 米")', "arrival event to linked records");
      await press("返回");
      await ready("document.activeElement===" + button("查看批次与开工"), "restore focus to arrival event");
      await press("返回物料跟进");
      await ready(main + ".getAttribute('aria-expanded')==='true'", "original start group");
      await press("展开待催物料", other);
      await has("晚于备料截止");
      await has("快递仍晚");
      await screen("dispatch-overdue-" + width);
      await press("预览催料清单");
      const preview = find('textarea[aria-label="催料清单"]');
      await ready(preview + "?.readOnly", "read-only vendor preview");
      const text = await evaluate(preview + ".value");
      assert.match(text, /PO-103/);
      assert.doesNotMatch(text, /PO-10[124]|开工|排单|LINK-CX|快递|海运|陆运|快陆|备料截止/);
      await screen("start-preview-" + width);
      // Exercise the verified copy path without touching the OS clipboard.
      await evaluate(`window.copies=[]; Object.defineProperty(navigator,'clipboard',{
        configurable:true,value:{writeText:async text=>window.copies.push(text)}}); true`);
      await press("复制催料清单");
      await has("已复制催料清单");
      assert.deepEqual(await evaluate("window.copies"), [text]);
      await visit("/transit");
      await press("LINK-CX");
      await press("关联物料与开工");
      await inspectBatch();
      await screen("start-from-transit-" + width);
    }
    await visit("/transit");
    const linked = `Array.from(document.querySelectorAll('td[data-label="关联物料"] button')).find(b=>b.closest("tr").innerText.includes("LINK-CX"))`;
    await press("关联物料", linked);
    await press("关联物料与开工");
    await inspectBatch();
    assert.equal(await evaluate("document.querySelectorAll('.wg-shipment-modal [role=dialog]').length"), 0);
    assert.equal(await evaluate(find('.wg-shipment-modal .wg-facts') + '.offsetHeight'), 0);
    assert.equal(await evaluate(find('.wg-shipment-modal .wg-scroll') + '.offsetHeight'), 0);
    await screen("start-from-items-320");
    await press("返回");
    await ready("!!" + find('.wg-shipment-modal .wg-scroll') + '?.offsetHeight', "restore shipment lines");
    assert.equal(await evaluate("document.activeElement===" + button("关联物料与开工")), true);
    await visit("/materials");
    await press("首批");
    await ready(button("首批") + "?.getAttribute('aria-pressed')==='true'", "narrowed order group");
    await press("跟进");
    await press("按开工");
    await press("组内物料", group("DEMO-670"));
    await press("查看批次");
    const scoped = detail("出运批次");
    await ready(scoped + '?.innerText.includes("DEMO-670")', "scoped shipment");
    assert.doesNotMatch(await evaluate(scoped + ".innerText"), /DEMO-222|LINK-CX-B|OUTBOUND-13/);
    await screen("start-selected-320");
    await login("buyer");
    await evaluate("window.dispatchEvent(new Event('focus'))");
    await has("登录已变更");
    assert.equal(await evaluate("!!" + scoped), false);
    await visit("/materials");
    await has("斜纹布");
    await press("跟进");
    await ready("!!" + find(".mt-follow-group"), "non-planner retains supplier follow-up");
    assert.equal(await evaluate("!!" + button("按开工")), false);
    await visit("/transit");
    await press("LINK-CX");
    await has("LINK-CX-A / LINK-CX-B");
    assert.equal(await evaluate("!!" + button("关联物料与开工")), false);
    await login("follow");
    app.edition.gps = { ...app.edition.gps, capturedAt: new Date(Date.now() - 61 * 60000).toISOString() };
    await visit("/materials");
    await has("斜纹布");
    await press("跟进");
    await press("按开工");
    await has("暂停风险判断");
    await press("过期物料", group("DEMO-670"));
    await press("到厂明细", find(".mt-follow-row button[data-field=到厂明细]"));
    await ready(find(".mt-events") + '?.innerText.includes("暂停风险判断")', "suspend stale coverage in events");
    assert.doesNotMatch(await evaluate(find(".mt-events") + ".innerText"), /登记覆盖日|预计覆盖日|尚差|查看批次与开工/);
    await screen("start-stale-320");
    assert.deepEqual(errors, []);
  });
});
