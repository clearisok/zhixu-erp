import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { startGroupFixture } from "./personal-groups-fixture.mjs";

test("personal order scopes precede tracking, shipping, pagination, aggregation and copy", async (t) => {
  const { origin, contracts, login, request } = await startGroupFixture(t);
  const role = "follow";
  const get = (path, actor = role, status = 200) =>
    request(actor, path, undefined, status, origin);
  const read = (params, actor, status) =>
    get("cargo/gps/materials?view=tracking-v4&" + new URLSearchParams(params), actor, status);
  const { ownerId, scopeHash, orders } = await get("cargo/order-groups");
  const [a, b, c, d] = contracts.map((name) => orders.find((o) => o.contract === name).id);
  const first = { id: randomUUID(), name: "首批", ids: [a, b] };
  const next = { id: randomUUID(), name: "补单", ids: [b, c] };
  const empty = { id: randomUUID(), name: "空组", ids: [] };
  const save = async (version, groups) => {
    const res = await fetch(origin + "/api/v1/cargo/order-groups", {
      method: "PUT",
      headers: {
        Cookie: await login(role, origin),
        Origin: origin,
        "Content-Type": "application/json",
        "X-Zhixu-Request": "1",
      },
      body: JSON.stringify({ ownerId, version, scopeHash, groups }),
    });
    const data = await res.json();
    assert.equal(res.status, 200, data.error?.message);
    return data.version;
  };
  const version = await save(0, [first, next, empty]);
  const scope = { orderGroupId: [first.id, next.id].join(","), orderGroupVersion: version };
  const checkIds = (rows, ids) =>
    assert.deepEqual(rows.map((r) => r.order).sort(), ids.slice().sort());
  const one = await read(scope);
  const two = await read({ ...scope, page: 1 });
  assert.equal(one.total, 3);
  assert.equal(two.page, 1);
  checkIds([...one.items, ...two.items], [a, b, c]);
  checkIds((await read({ ...scope, flat: 1 })).items, [a, b, c]);
  const advice = await read({ ...scope, advice: 1 });
  checkIds(advice.items, [a, b, c]);
  const shipping = { ...scope, advice: 1, exportFields: "advice" };
  const sheet = await read(shipping);
  assert.equal(sheet.canPlan, true);
  assert.equal(sheet.rows.length, advice.adviceCount);
  assert.deepEqual(sheet.rows.map(row => row[0]), advice.items.map(r => r.style + "\n" + r.contract));
  assert.deepEqual((await read({ ...shipping, q: "FX-670" })).rows, sheet.rows.filter(row => row[0].startsWith("IN-0\n")));
  assert.deepEqual((await read({ ...shipping, q: contracts[3] })).rows, []);
  assert.deepEqual((await read({ ...shipping, orderGroupId: empty.id })).rows, []);
  const noPlan = await read({ advice: 1, exportFields: "advice", orderId: d }, "buyer");
  assert.equal(noPlan.canPlan, false);
  assert.deepEqual(noPlan.rows[0].slice(5), ["—", "—", "无排单权限", "—", "—"]);
  await read(shipping, "finance", 403);
  for (const invalid of [{ page: 0 }, { advice: 0 }, { follow: "material" }])
    await read({ ...shipping, ...invalid }, role, 400);
  await read({ exportFields: "advice" }, role, 400);
  checkIds((await read({ ...scope, q: "FX-670" })).items, [a]);
  checkIds((await read({ ...scope, q: "IN-2" })).items, [b]);
  assert.equal((await read({ ...scope, q: "FX-670", follow: "material" })).groups[0].count, 1);
  checkIds((await read({ ...scope, orderGroupId: "ungrouped", flat: 1 })).items, [d]);
  checkIds((await read({ orderId: d })).items, [d]);
  assert.equal((await read({ ...scope, q: contracts[3] })).total, 0);
  assert.equal((await read({ ...scope, orderGroupId: empty.id })).total, 0);
  assert.equal(
    (await read({ ...scope, orderGroupId: empty.id, follow: "supplier" })).groups.length,
    0,
  );
  await read({ ...scope, orderId: a }, role, 400);
  await read({ orderGroupId: first.id }, role, 400);
  await read({ ...scope, orderGroupId: "" }, role, 400);
  await read({ ...scope, orderGroupId: first.id + "," + randomUUID() }, role, 409);
  await read({ ...scope, orderGroupVersion: 0 }, "buyer", 409);
  await read(scope, "finance", 403);

  // The export must apply the same ownership and projection to the complete
  // group union, without exposing the underlying events or hidden columns.
  const download = { ...scope, exportFields: "name,inbound" };
  const exported = await read(download);
  assert.deepEqual(Object.keys(exported).sort(), ["capturedAt", "day", "rows", "suffixes"]);
  assert.deepEqual(exported.rows, [...one.items, ...two.items].map((r) =>
    [r.style, r.name, r.i.reduce((n, i) => n + i.n, 0)]));
  assert.equal(exported.rows.length, one.totals.count);
  assert.deepEqual((await read({ ...download, q: "FX-670" })).rows, [["IN-0", "斜纹布", 90]]);
  assert.deepEqual((await read({ ...download, q: contracts[3] })).rows, []);
  assert.deepEqual((await read({ ...download, orderGroupId: empty.id })).rows, []);
  assert.equal((await read({ orderId: d, exportFields: "全部 26 列" })).rows[0].length, 26);
  const colors = { orderId: a, exportFields: "name,color,bodyColor,colorQuantity,usageWithLoss" };
  assert.deepEqual((await read(colors)).rows, [
    ["IN-0", "斜纹布", "711 藏青", "墨黑\n松绿", "40 件\n60 件", "0.525 米/件\n0.525 米/件"],
  ]);
  const singleColor = await read({ ...colors, orderId: b });
  assert.equal(singleColor.rows[0][3], "松绿");
  assert.equal(singleColor.rows[0][4], orders.find(o => o.id === b).quantity * 0.6);
  assert.equal(singleColor.rows[0][5], 0.5);
  assert.deepEqual(singleColor.suffixes, [{ row: 2, col: 5, text: "件" }, { row: 2, col: 6, text: "米/件" }]);
  await read(colors, "finance", 403);
  assert.deepEqual((await read({ ...download, review: 1 })).rows, []);
  await read(download, "finance", 403);
  for (const invalid of [{ page: 1 }, { advice: 1 }, { follow: "material" },
    { exportFields: "name,8" }, { exportFields: "name,name" }, { exportFields: "name,demand" }])
    await read({ ...download, ...invalid }, role, 400);

  const grouped = await read({ ...scope, follow: "material" });
  const pasted = {
    ...scope, follow: "supplier", batch: "FX-670,in-0,DEMO-670,FX-67,JK-318,IN-4",
  };
  const exact = await read(pasted);
  assert.deepEqual(exact.unmatched, ["FX-67", "JK-318", "IN-4"]);
  assert.deepEqual(exact.groups.map((g) => g.count), [1]);
  const formal = { ...scope, follow: "supplier", batch: "fx-670" };
  const single = await read(formal);
  assert.deepEqual(single.unmatched, []);
  const onePO = await read({
    ...formal, group: single.groups[0].id, revision: single.revision, preview: 1,
  });
  assert.deepEqual(onePO.preview.text.match(/PO-\d+/g), ["PO-101"]);
  assert.deepEqual(
    grouped.groups.map((g) => g.count),
    [3],
  );
  assert.deepEqual(grouped.groups[0].gaps, [{ unit: "米", gap: 60 }]);
  const follow = { ...scope, follow: "supplier", batch: contracts.join(",") };
  const list = await read(follow);
  assert.deepEqual(list.unmatched, [contracts[3]]);
  const preview = { ...follow, group: list.groups[0].id, revision: list.revision, preview: 1 };
  const result = (await read(preview)).preview;
  assert.equal(result.count, 3);
  assert.deepEqual(result.text.match(/PO-\d+/g).sort(), ["PO-101", "PO-102", "PO-103"]);
  assert.equal((await read({ ...preview, orderGroupId: first.id })).changed, true);

  // Editing a group on another device, even just its name, revokes the old preview.
  const current = await save(version, [{ ...first, name: "首批新名" }, next, empty]);
  await read(download, role, 409);
  await read(shipping, role, 409);
  await read(preview, role, 409);
  assert.equal((await read({ ...preview, orderGroupVersion: current })).changed, true);
  await save(current, [next]);
  await read({ ...scope, orderGroupVersion: current + 1 }, role, 409);
  checkIds((await read({ flat: 1 })).items, [a, b, c, d]);
});
