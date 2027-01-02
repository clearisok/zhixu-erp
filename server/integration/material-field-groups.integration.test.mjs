import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  fieldColumns,
  fieldModes,
  materialFields,
} from "../cargo/material-fields.ts";
import { readShipmentActions } from "../cargo/shipment-actions.ts";
import { startGroupFixture } from "./personal-groups-fixture.mjs";

test("Fields use the visible 26 columns, ordered by stable keys with a detail entry", () => {
  assert.equal(materialFields.length, 26);
  assert.deepEqual(
    fieldColumns(
      materialFields.map((f) => f.id),
      true,
    ),
    [0, 1, 2, 3, 4, 5, 24, 25, 26, 6, 7, 9, 10, 11, 22, 12, 13, 23, 14, 15, 16, 17, 18, 19, 20, 21],
  );
  assert.deepEqual(fieldColumns(["name", "eta", "color"], true), [1, 2, 20, 5]);
  assert.deepEqual(fieldColumns(["name", "style", "color"], true), [2, 1, 5]);
  for (const ids of [
    [],
    ["supplier"],
    ["name", "name"],
    ["name", "actual"],
    ["name", 8],
    ["name", "__proto__"],
  ])
    assert.equal(fieldColumns(ids, false), null);
});

test("Personal material fields are versioned per user across devices with guarded PUT and no change to order groups", async (t) => {
  const { login, origin, pool, edition } = await startGroupFixture(t);
  const first = await login("follow", origin);
  const second = await login("follow", origin);
  const other = await login("buyer", origin);
  const finance = await login("finance", origin);
  const send = (cookie, body, path = "cargo/field-groups", override = {}) =>
    fetch(origin + "/api/v1/" + path, {
      method: body ? "PUT" : "GET",
      headers: {
        Cookie: cookie,
        Origin: origin,
        "Content-Type": "application/json",
        "X-Zhixu-Request": "1",
        ...override,
      },
      body: JSON.stringify(body),
    });
  async function get(cookie, body, status = 200) {
    const res = await send(cookie, body);
    const x = await res.json();
    assert.equal(res.status, status, x.error?.message);
    assert.match(res.headers.get("Cache-Control"), /no-store/);
    return x;
  }
  const empty = await get(first);
  assert.deepEqual(empty.groups, []);
  assert.equal(empty.version, 0);
  const before = await (
    await send(first, undefined, "cargo/order-groups")
  ).json();
  const group = {
    name: "到厂进度",
    id: randomUUID(),
    ids: ["name", "eta", "arrived", "color"],
  };
  const command = { ...empty, groups: [group] };
  await get(finance, undefined, 403);
  await get(finance, command, 403);
  await get(other, command, 403);
  assert.equal(
    (
      await send(first, command, undefined, {
        Origin: "https://invalid.example",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await send(
        other,
        undefined,
        "cargo/field-groups?ownerId=" + empty.ownerId,
      )
    ).status,
    400,
  );
  for (const draft of [
    { ...command, account: "x" },
    { ...command, version: -1 },
    ...["", "\n", "A".repeat(41), ...Object.keys(fieldModes)].map((name) => ({
      ...empty,
      groups: [{ ...group, name }],
    })),
    ...[
      ["color"],
      [],
      ["name", "name"],
      ["name", "actual"],
      ["name", 8],
      ["name", null],
    ].map((ids) => ({ ...empty, groups: [{ ...group, ids }] })),
    { ...command, groups: [group, { ...group, name: "另一组" }] },
    {
      ...command,
      groups: [group, { ...group, id: randomUUID(), name: " 到厂进度 " }],
    },
    { ...command, groups: [{ ...group, id: "invalid" }] },
  ])
    await get(first, draft, 400);
  assert.deepEqual(await get(second), empty);
  const saved = await get(first, command);
  assert.equal(saved.version, 1);
  assert.deepEqual(saved.groups, [group]);
  assert.deepEqual(await get(second), saved);
  await get(second, command, 409);
  const buyer = await get(other);
  assert.deepEqual(buyer.groups, []);
  assert.notEqual(buyer.ownerId, saved.ownerId);
  await get(other, { ...buyer, groups: [group] });
  const extended = { ...group, ids: [...group.ids, "balance", "purchaseBalance", "physicalInbound"] };
  const upgraded = await get(other, { ...(await get(other)), groups: [extended] });
  assert.deepEqual(upgraded.groups[0].ids.slice(0, group.ids.length), group.ids);
  assert.deepEqual((await get(other)).groups[0], extended);
  await get(other, { ...upgraded, groups: [group] });
  const renamed = {
    ...saved,
    groups: [{ ...group, name: "到厂情况", ids: ["name", "color", "eta"] }],
  };
  const results = await Promise.all([
    send(first, renamed),
    send(second, renamed),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const latest = await get(first);
  assert.deepEqual(latest.groups, renamed.groups);
  await get(second, { ...latest, groups: [] });
  assert.deepEqual((await get(first)).groups, []);
  assert.deepEqual((await get(other)).groups, [group]);
  assert.deepEqual(
    await (await send(first, undefined, "cargo/order-groups")).json(),
    before,
  );
  await assert.rejects(
    pool.query("DELETE FROM personal_material_field_revisions"),
    /immutable/,
  );
  const c = await pool.connect();
  try {
    await c.query("BEGIN; CREATE ROLE quote_trial NOLOGIN");
    await c.query(await readFile("scripts/local-edition/access.sql", "utf8"));
    const owner = (
      await c.query("SELECT id FROM app_users WHERE username='drill-planner'")
    ).rows[0].id;
    await c.query("SET LOCAL ROLE quote_trial");
    await c.query(
      "INSERT INTO personal_material_field_revisions(owner_id,version,groups) VALUES($1,1,'[]') ON CONFLICT DO NOTHING",
      [owner],
    );
    await c.query(
      "SELECT version,groups FROM personal_material_field_revisions WHERE owner_id=$1",
      [owner],
    );
    await c.query(
      "INSERT INTO cargo_batch_arrivals(group_key,fingerprint,members,captured_at,departed,arrived,actor_id) VALUES(repeat('a',32),repeat('a',64),'[{}]',now(),current_date-1,current_date-1,$1) ON CONFLICT DO NOTHING",
      [owner],
    );
    await c.query(
      "SELECT group_key,fingerprint,arrived FROM cargo_batch_arrivals",
    );
    await c.query(
      `INSERT INTO cargo_shipment_merges
       (source_key,target_key,invoice,source_hash,before_hash,after_hash,before_count,members,eta,captured_at,actor_id)
       VALUES (repeat('1',32),repeat('a',32),'TEST',repeat('b',64),repeat('a',64),repeat('c',64),1,'[{"line":"test"}]',current_date,now(),$1) ON CONFLICT DO NOTHING`,
      [owner],
    );
    const merges = await c.query("SELECT source_ids,source_key,target_key,invoice,source_hash,before_hash,after_hash,before_count,eta,arrived,basis FROM cargo_shipment_merges");
    assert.deepEqual(merges.rows[0].source_ids, ["test"]);
    const appendAction = () => c.query(
      `INSERT INTO cargo_shipment_actions
        (group_key,line_id,basis,action,signature,member,captured_at,actor_id)
       VALUES (repeat('a',32),repeat('b',32),repeat('c',64),'remove',repeat('d',64),
         jsonb_build_object('id',repeat('b',32),'action','remove'),now(),$1) ON CONFLICT DO NOTHING`,
      [owner],
    );
    assert.equal((await appendAction()).rowCount, 1);
    assert.equal((await appendAction()).rowCount, 0);
    const {readArrivals}=await import("../cargo/batch-arrivals.ts");
    assert.deepEqual((await readArrivals(c,true))[0].line_ids,[]);
    const {readFreight}=await import("../cargo/freight-events.ts");
    const appendFreight=()=>c.query(`INSERT INTO cargo_freight_events
      (operation_id,group_key,kind,departed,happened,fingerprint,signature,members,captured_at,actor_id)
      VALUES (gen_random_uuid(),repeat('a',32),'port',current_date-1,current_date-1,repeat('b',64),
      repeat('c',64),'[{"line":"demo","amount":0,"verified":false}]',now(),$1) ON CONFLICT DO NOTHING`,[owner]);
    assert.equal((await appendFreight()).rowCount,1);
    assert.equal((await appendFreight()).rowCount,0);
    assert.equal((await readFreight(c))[0].kind,"port");
    const {readDecisions}=await import("../cargo/express-batches.ts");
    await c.query(`INSERT INTO cargo_shipment_decisions
        (group_key, basis, choice, facts, signature, captured_at, actor_id)
        VALUES (repeat('a',32),repeat('c',64),'keep','{}',repeat('d',64),now(),$1)
        ON CONFLICT DO NOTHING`, [owner]);
    assert.equal((await readDecisions(c))[0].choice,"keep");
    assert.equal((await readDecisions(c,true)).length,0);
    const actions = await readShipmentActions(c);
    assert.equal(actions.length, 1);
    assert.equal(actions[0].action, "remove");
    assert.equal(actions[0].created_at, new Date(actions[0].created_at).toISOString());
    assert.deepEqual(Object.keys(actions[0]).sort(), ["action","basis","created_at","group_key","id","line_id"]);
    for (const sql of [
      "SELECT actor_id FROM cargo_freight_events",
      "SELECT signature FROM cargo_freight_events",
      "UPDATE cargo_freight_events SET happened=current_date",
      "DELETE FROM cargo_freight_events",
      "TRUNCATE cargo_freight_events",
      "SELECT facts FROM cargo_shipment_decisions",
      "SELECT signature FROM cargo_shipment_decisions",
      "SELECT actor_id FROM cargo_shipment_decisions",
      "UPDATE cargo_shipment_decisions SET choice='keep'",
      "DELETE FROM cargo_shipment_decisions",
      "TRUNCATE cargo_shipment_decisions",
      "SELECT member FROM cargo_shipment_actions",
      "SELECT actor_id FROM cargo_shipment_actions",
      "SELECT signature FROM cargo_shipment_actions",
      "SELECT captured_at FROM cargo_shipment_actions",
      "DELETE FROM cargo_shipment_actions",
      "UPDATE cargo_shipment_actions SET action='restore'",
      "TRUNCATE cargo_shipment_actions",
      "SELECT members FROM cargo_shipment_merges",
      "SELECT actor_id FROM cargo_shipment_merges",
      "DELETE FROM cargo_shipment_merges",
      "UPDATE cargo_shipment_merges SET invoice='BAD'",
      "UPDATE personal_material_field_revisions SET groups='[]'",
      "SELECT members FROM cargo_batch_arrivals",
      "DELETE FROM cargo_batch_arrivals",
    ]) {
      await c.query("SAVEPOINT acl");
      await assert.rejects(c.query(sql), { code: "42501" });
      await c.query("ROLLBACK TO SAVEPOINT acl");
    }
  } finally {
    await c.query("ROLLBACK");
    c.release();
  }
  edition.gps.tracking = false;
  await get(first, undefined, 404);
});
