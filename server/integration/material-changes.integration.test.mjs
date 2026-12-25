import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { changeFixture } from "./material-changes-fixture.mjs";
import { appendChanges } from "../cargo/change-store.ts";
import { digest } from "../cargo/demand-exceptions.ts";
import { summarize } from "../cargo/change-page.ts";
import { TEAM_ROLES } from "../auth/team-roles.ts";

test("only admin and both manager roles have separate append authority", () => {
  const writers = TEAM_ROLES.filter((r) =>
    r.permissions.includes("style_progress.note.append"),
  );
  assert.deepEqual(
    writers.map((r) => r.name),
    ["系统管理员", "物控经理", "跟单经理"],
  );
  for (const r of writers.slice(1))
    assert.ok(!r.permissions.includes("style_progress.edit"));
});
test("daily segments keep Shanghai boundaries, independent identities and a same-day recovery", () => {
  const ev = (at, old, after) => ({
    at,
    id: at,
    unread: true,
    evidence: { unit: "米", flag: old > after ? "回退" : "", old, after },
  });
  const a = ev("2026-12-24T15:59:59Z", 100, 80),
    b = ev("2026-12-24T16:00:00Z", 80, 100);
  assert.equal(summarize([a, b], false).length, 2);
  const many = Array.from({ length: 15000 }, (_, i) => ({
    ...a,
    id: String(i),
    order: String(i),
  }));
  assert.equal(summarize(many, true).length, 15000);
});
test("history, material notes and explicit read receipts are scoped to the current account and order", async (t) => {
  const { origin, login, pool, primary, secondary, edition, binding, key, at } =
    await changeFixture(t);
  const one = await login("follow", origin),
    two = await login("follow", origin),
    peer = await login("planner", origin),
    editor = await login("buyer", origin),
    denied = await login("finance", origin);
  const path = "material-changes",
    read = path + "/read";
  async function api(cookie, route = path, body, status = 200, overrides = {}) {
    const response = await fetch(origin + "/api/v1/cargo/" + route, {
      method: body ? (route === "order-groups" ? "PUT" : "POST") : "GET",
      headers: {
        Cookie: cookie,
        Origin: origin,
        "Content-Type": "application/json",
        "X-Zhixu-Request": "1",
        ...overrides,
      },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(response.status, status, route + " " + data.error?.message);
    assert.match(response.headers.get("cache-control"), /no-store/);
    return data;
  }
  const receipt = ({ ids, ownerId, token }, subset = ids) => ({
    ids: subset,
    ownerId,
    token,
    pageIds: ids,
  });
  await api(denied, path, undefined, 403);
  const all = await api(one);
  assert.equal(all.unread, 4);
  assert.equal(all.groups.length, 3);
  const restored = all.groups.find((g) => g.steps.length === 2);
  assert.equal(restored.net, 0);
  assert.ok(restored.alert);
  assert.deepEqual(
    restored.steps.map((s) => s.after),
    [80, 100],
  );
  const event = restored.steps[0].id;
  const proof = (await api(one, path + "/" + event)).event;
  assert.equal(proof.evidence.after, 80);
  assert.equal(proof.evidence.doc, "IN-101");
  assert.equal(
    (await api(one, path + "?q=FX-670&risk=1&field=入库&supplier=云杉织造"))
      .total,
    1,
  );
  assert.equal((await api(one, path + "?batch=IN-0,IN-2")).total, 2);
  assert.equal((await api(one, path + "?q=IN-101")).total, 1);
  assert.equal((await api(one, path + "?batch=FX-67")).total, 0);
  assert.equal((await api(one, path + "?orderId=" + secondary)).total, 1);
  const groups = await api(one, "order-groups");
  const a = { id: randomUUID(), name: "首批", ids: [primary] },
    b = { id: randomUUID(), name: "同一款", ids: [primary] },
    empty = { id: randomUUID(), name: "空组", ids: [] };
  const saved = await api(one, "order-groups", {
    ownerId: groups.ownerId,
    version: groups.version,
    scopeHash: groups.scopeHash,
    groups: [a, b, empty],
  });
  const query = "?orderGroupVersion=1&orderGroupId=" + a.id + "," + b.id;
  assert.equal(
    (await api(one, path + "?orderGroupVersion=1&orderGroupId=" + empty.id))
      .unread,
    0,
  );
  assert.equal(
    (await api(one, path + "?orderGroupVersion=1&orderGroupId=ungrouped"))
      .unread,
    2,
  );
  const scoped = await api(one, path + query);
  assert.equal(scoped.unread, 2);
  await api(peer, path + query, undefined, 409);
  await api(one, read + query, receipt(all), 409);
  await api(one, read + query, receipt(scoped, all.ids), 400);
  await api(peer, read + query, receipt(scoped), 403);
  await api(one, read + query, receipt(scoped), 403, {
    Origin: "https://invalid.example",
  });
  const byEvent = "material-notes?eventId=" + event,
    byKey = "material-notes?key=" + key;
  const notes = await api(one, byEvent);
  const note = {
    ownerId: notes.ownerId,
    anchor: notes.anchor,
    body: "已核对 · <b>只作内部记录</b>",
    requestId: randomUUID(),
  };
  assert.equal((await api(editor, byEvent)).canWrite, false);
  await api(
    editor,
    byEvent,
    { ...note, ownerId: (await api(editor)).ownerId },
    403,
  );
  await api(one, byKey, { ...note, body: "文".repeat(241) }, 400);
  await api(one, byKey, { ...note, body: "    " }, 400);
  await api(one, byKey, { ...note, quantity: 90 }, 400);
  await Promise.all([api(one, byEvent, note), api(two, byKey, note)]);
  await api(two, byEvent, { ...note, body: "不重写" }, 409);
  const shared = await api(peer, byKey);
  assert.equal(shared.notes.length, 1);
  assert.equal(shared.notes[0].body, note.body);
  await api(peer, byEvent, {
    ...note,
    body: "独立追加",
    ownerId: shared.ownerId,
  });
  assert.equal((await api(one, byKey)).notes.length, 2);
  assert.equal((await api(one)).unread, 4);
  const after = {
    ...proof,
    id: digest("after"),
    at: at("12:00"),
    evidence: { ...proof.evidence, line: "later" },
  };
  await appendChanges(pool, binding, [after]);
  await api(one, read + query, receipt(scoped));
  await api(two, read + query, receipt(scoped));
  assert.equal((await api(two)).unread, 3);
  assert.equal((await api(peer)).unread, 5);
  assert.equal((await api(one, path + "?range=today")).total, 4);
  await api(one, "order-groups", {
    ownerId: saved.ownerId,
    version: saved.version,
    scopeHash: saved.scopeHash,
    groups: [],
  });
  await api(one, path + query, undefined, 409);
  await api(one, read + query, receipt(scoped), 409);
  assert.equal((await api(two, byEvent)).notes.length, 2);
  const manual = "demand?orderId=" + primary + "&key=" + key;
  const { row } = await api(editor, manual);
  const decision = (r) => ({
    changes: [
      {
        key,
        orderId: primary,
        version: r.version,
        fingerprint: r.fingerprint,
        selection: { kind: "purchase" },
      },
    ],
  });
  await api(one, "demand", decision(row), 403);
  await api(editor, "demand", decision(row));
  const undo = decision((await api(editor, manual)).row);
  undo.changes[0].selection = { kind: "undo" };
  await api(editor, "demand", undo);
  assert.deepEqual(
    (await api(one, path + "?field=人工确认")).groups
      .map((g) => g.steps[0].flag)
      .sort(),
    ["撤销", "确认"].sort(),
  );
  await appendChanges(
    pool,
    binding,
    Array.from({ length: 29 }, (_, i) => ({
      ...after,
      id: digest(i),
      evidence: { ...after.evidence, line: "" + i },
    })),
  );
  const p1 = await api(two),
    p2 = await api(two, path + "?page=1&version=" + p1.version);
  assert.equal(p1.ids.length, 20);
  assert.equal(p2.ids.length, p1.unread - 20);
  await api(two, read, receipt(p1));
  assert.equal((await api(two)).unread, p2.ids.length);
  await api(two, path + "?page=1&version=" + p1.version, undefined, 409);
  await pool.query(
    "DELETE FROM app_role_permissions WHERE role_id='drill-follow' AND permission_key='style_progress.view_history'",
  );
  await api(one, byEvent, undefined, 403);
  await api(one, byEvent, note, 403);
  await api(one, read, receipt(p2), 403);
  await api(one, path + "/" + event, undefined, 403);
  edition.changes = undefined;
  await api(peer, path, undefined, 404);
  await api(one, "gps/materials?view=tracking-v4&follow=supplier");
});

test("quote_trial can advance checkpoints, append notes, events and receipts but cannot rewrite history", async (t) => {
  const { pool, binding, events } = await changeFixture(t);
  const c = await pool.connect();
  const { readFile } = await import("node:fs/promises");
  try {
    await c.query("BEGIN; CREATE ROLE quote_trial NOLOGIN");
    await c.query(await readFile("scripts/local-edition/access.sql", "utf8"));
    const {
      rows: [actor],
    } = await c.query("SELECT id FROM app_users WHERE username='drill-follow'");
    const event = events[0];
    await c.query("SET LOCAL ROLE quote_trial");
    await c.query(
      "UPDATE material_change_heads SET initial=false WHERE binding=$1",
      [binding],
    );
    await appendChanges(c, binding, [{ ...event, id: digest("extra") }]);
    await c.query(
      "INSERT INTO material_change_reads(owner_id,event_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
      [actor.id, event.id],
    );
    await c.query(
      "SELECT owner_id,event_id FROM material_change_reads WHERE owner_id=$1",
      [actor.id],
    );
    await c.query(
      "INSERT INTO material_follow_notes(binding,sales_order_id,source_id,contract,anchor,actor_id,request_id,body) VALUES($1,$2,$3,$4,$5,$6,$7,'合成备注') ON CONFLICT(actor_id,request_id) DO NOTHING",
      [
        binding,
        event.order,
        event.sourceId,
        event.contract,
        event.anchor,
        actor.id,
        randomUUID(),
      ],
    );
    for (const sql of [
      "DELETE FROM material_change_reads",
      "DELETE FROM material_change_events",
      "UPDATE material_follow_notes SET body='覆盖'",
      "DELETE FROM material_change_heads",
      "UPDATE material_change_events SET evidence='{}'",
    ]) {
      await c.query("SAVEPOINT acl");
      await assert.rejects(c.query(sql), { code: "42501" });
      await c.query("ROLLBACK TO SAVEPOINT acl");
    }
  } finally {
    await c.query("ROLLBACK");
    c.release();
  }
});
