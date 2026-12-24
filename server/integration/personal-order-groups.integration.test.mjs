import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  readPersonalGroups,
  savePersonalGroups,
} from "../cargo/order-group-store.ts";
import { normalizationReferences } from "../sales-orders/normalization-preview.ts";
import { startGroupFixture } from "./personal-groups-fixture.mjs";

const endpoint = "/api/v1/cargo/order-groups";
const draft = ({ ownerId, version, scopeHash }, groups) => ({
  ownerId,
  version,
  scopeHash,
  groups,
});

test("Personal order groups use the signed-in account and current effective orders", async (t) => {
  const { pool, edition, origin, login, primary, secondary } =
    await startGroupFixture(t);
  const first = await login("follow", origin);
  const second = await login("follow", origin);
  const other = await login("buyer", origin);
  const restricted = await login("finance", origin);
  async function send(cookie, body, options = {}) {
    return fetch(origin + endpoint + (options.query ?? ""), {
      method: options.method ?? (body ? "PUT" : "GET"),
      headers: {
        Cookie: cookie,
        Origin: origin,
        "Content-Type": "application/json",
        "X-Zhixu-Request": "1",
        ...options.headers,
      },
      body: JSON.stringify(body),
    });
  }
  async function request(cookie, body, status = 200, options) {
    const response = await send(cookie, body, options);
    const data = await response.json();
    assert.equal(response.status, status, data.error?.message);
    if (status === 200)
      assert.match(response.headers.get("Cache-Control"), /\bno-store\b/);
    return data;
  }

  const start = await request(first);
  const another = await request(other);
  assert.notEqual(start.ownerId, another.ownerId);
  assert.equal(start.version, 0);
  assert.deepEqual(start.groups, []);
  assert.equal(start.orders.length, 4);
  const order = start.orders.find((o) => o.id === primary);
  assert.deepEqual(Object.keys(order).sort(), [
    "brand",
    "contract",
    "contractDeliveryDate",
    "factoryStyle",
    "id",
    "quantity",
    "status",
    "style",
  ]);
  assert.equal(order.contract, "DEMO-670");
  assert.equal(order.style, "FX-670");
  assert.equal(order.factoryStyle, "IN-0");
  assert.ok(order.brand && order.quantity > 0 && order.contractDeliveryDate);
  assert.ok(
    ["草稿", "已确认", "执行中", "已完成", "已取消"].includes(order.status),
  );
  const a = {
    id: randomUUID(),
    name: "首批",
    ids: [primary, secondary].sort(),
  };
  const b = { id: randomUUID(), name: "追加", ids: [secondary] };
  const empty = { id: randomUUID(), name: "待选", ids: [] };

  await t.test(
    "reject invalid methods, permissions, origins, foreign owner IDs and stale account tabs",
    async () => {
      const body = draft(start, [a]);
      await request("", undefined, 401);
      await request(restricted, undefined, 403);
      await request(restricted, body, 403);
      await request(first, undefined, 400, {
        query: "?ownerId=" + another.ownerId,
      });
      await request(first, body, 405, { method: "POST" });
      await request(first, body, 403, {
        headers: { Origin: "https://invalid.example" },
      });
      await request(first, body, 403, { headers: { "X-Zhixu-Request": "" } });
      await request(first, { ...body, ownerId: undefined }, 400);
      await request(first, { ...body, scopeHash: undefined }, 400);
      await request(first, { ...body, scopeHash: "0".repeat(64) }, 409);
      await request(other, body, 403);
      await request(first, { ...body, internalUserId: 1 }, 400);
      const active = edition.gps;
      edition.gps = { ...active, direct: false };
      await request(first, body, 404);
      await request(first, undefined, 404);
      edition.gps = active;
      assert.deepEqual(await request(first), start);
    },
  );

  await t.test(
    "validate the entire draft before writing, including normalized group names and member IDs",
    async () => {
      for (const group of [
        null,
        { ...b, id: a.id.toUpperCase() },
        { ...b, name: "　首批 " },
        { ...b, name: "　" },
        { ...b, name: "名".repeat(41) },
        { ...b, name: "无效\0名称" },
        { ...b, ids: [primary, "invalid"] },
        { ...b, ownerId: another.ownerId },
      ])
        await request(first, draft(start, [a, group]), 400);
      await request(
        first,
        draft(start, [
          { ...a, name: "Ａ" },
          { ...b, name: "a" },
        ]),
        400,
      );
      await request(
        first,
        draft(start, [a, { ...b, ids: [randomUUID()] }]),
        409,
      );
      await request(first, { ...draft(start, [a]), version: -1 }, 400);
      assert.deepEqual(await request(first), start);
    },
  );

  const one = await request(
    first,
    draft(start, [
      { ...a, name: " 首批 ", ids: [...a.ids, primary.toUpperCase()] },
      b,
      empty,
    ]),
  );
  assert.deepEqual(one.groups, [a, b, empty]);
  assert.equal(one.version, 1);
  assert.deepEqual(await request(second), one);
  assert.deepEqual(await request(other), another);
  const sameId = await request(other, draft(another, [{ ...a, ids: [] }]));
  assert.deepEqual(sameId.groups, [{ ...a, ids: [] }]);
  assert.deepEqual(await request(first), one);

  await t.test(
    "one winner per version, including a simultaneous name and position swap",
    async () => {
      const swaps = [{ ...b, name: a.name }, { ...a, name: b.name }, empty];
      const results = await Promise.all([
        send(first, draft(one, swaps)),
        send(second, draft(one, swaps)),
      ]);
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
      await request(second, draft(one, []), 409);
      const current = await request(first);
      assert.deepEqual(current.groups, swaps);
      assert.equal(current.version, 2);
    },
  );

  await t.test(
    "hidden links are neither disclosed nor removed when a visible group is edited",
    async () => {
      const full = edition.gps;
      const before = await request(first);
      // A conflicting Source ID invalidates this entire contract.
      edition.gps = {
        ...full,
        orders: full.orders.map((o) =>
          o.contract === order.contract ? { ...o, sourceId: "unmatched" } : o,
        ),
      };
      const partial = await request(first);
      assert.equal(partial.orders.length, 3);
      assert.doesNotMatch(
        JSON.stringify(partial),
        new RegExp([primary, order.contract, order.style].join("|")),
      );
      await request(first, draft(before, before.groups), 409);
      const changed = await request(
        first,
        draft(partial, [{ ...partial.groups[1], name: "保留", ids: [] }]),
      );
      assert.equal(changed.version, 3);
      assert.deepEqual(changed.groups, [{ id: a.id, name: "保留", ids: [] }]);
      edition.gps = full;
      const restored = await request(second);
      assert.notEqual(changed.scopeHash, restored.scopeHash);
      assert.equal(restored.scopeHash, start.scopeHash);
      await request(first, draft(changed, changed.groups), 409);
      assert.deepEqual(await request(second), restored);
      assert.deepEqual(restored.groups, [
        { id: a.id, name: "保留", ids: [primary] },
      ]);
      const done = await request(second, draft(restored, []));
      assert.deepEqual(done.groups, []);
      assert.deepEqual(done.orders, start.orders);
      assert.deepEqual(await request(other), sameId);
    },
  );

  await t.test(
    "immutable private audit contains successful changes only, with no names or order IDs",
    async () => {
      const { rows } = await pool.query(
        `SELECT r.version, r.changes
       FROM personal_order_group_revisions r JOIN app_users u ON u.id=r.owner_id
       WHERE u.public_id=$1 ORDER BY r.version`,
        [start.ownerId],
      );
      assert.deepEqual(
        rows.map((row) => row.version),
        [1, 2, 3, 4],
      );
      assert.equal(rows[0].changes[0].added, 2);
      assert.equal(rows[1].changes[0].renamed, true);
      assert.equal(rows[2].changes[0].removed, 1);
      assert.deepEqual(rows[3].changes, [{ id: a.id, deleted: true }]);
      assert.doesNotMatch(
        JSON.stringify(rows),
        new RegExp([primary, secondary, "首批", "保留"].join("|")),
      );
      await assert.rejects(
        pool.query("UPDATE personal_order_group_revisions SET changes='[]'"),
        { code: "23514" },
      );
      await assert.rejects(
        pool.query("DELETE FROM personal_order_group_revisions"),
        { code: "23514" },
      );
    },
  );

  await t.test(
    "revoking either required permission blocks subsequent reads and writes from existing sessions",
    async () => {
      await pool.query(`DELETE FROM app_role_permissions
      WHERE (role_id='drill-buyer' AND permission_key='order.view')
         OR (role_id='drill-follow' AND permission_key='style_progress.read')`);
      for (const cookie of [first, second, other]) {
        await request(cookie, undefined, 403);
        await request(cookie, draft(cookie === other ? sameId : one, []), 403);
      }
    },
  );

  await t.test(
    "only the explicitly provisioned local role can maintain groups and append revisions",
    async () => {
      const owner = (
        await pool.query(
          "SELECT id FROM app_users WHERE username='drill-planner'",
        )
      ).rows[0].id;
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        await c.query(`CREATE ROLE quote_trial NOLOGIN;
        GRANT SELECT ON sales_order_effective_identities TO quote_trial;
        GRANT SELECT, UPDATE ON sales_order_attribution_write_epoch TO quote_trial;
        SET LOCAL ROLE quote_trial; SAVEPOINT provision`);
        await assert.rejects(readPersonalGroups(c, owner), { status: 503 });
        await c.query("ROLLBACK TO SAVEPOINT provision; RESET ROLE");
        await c.query(
          await readFile("scripts/local-edition/access.sql", "utf8"),
        );
        await c.query("SET LOCAL ROLE quote_trial");
        const save = async (groups) => {
          const prior = await readPersonalGroups(c, owner);
          await savePersonalGroups(c, owner, prior, groups);
          assert.deepEqual(await readPersonalGroups(c, owner), {
            version: prior.version + 1,
            groups,
          });
        };
        await save([a, b]);
        await save([
          { ...b, ids: [] },
          { ...a, name: "新名" },
        ]);
        await save([]);
        for (const statement of [
          "UPDATE personal_order_groups SET owner_id=owner_id",
          "UPDATE personal_order_group_members SET sales_order_id=sales_order_id",
          "SELECT changes FROM personal_order_group_revisions",
          "UPDATE personal_order_group_revisions SET changes='[]'",
          "DELETE FROM personal_order_group_revisions",
        ]) {
          await c.query("SAVEPOINT acl");
          await assert.rejects(c.query(statement), { code: "42501" });
          await c.query("ROLLBACK TO SAVEPOINT acl");
        }
        await c.query(
          "RESET ROLE; ALTER TABLE personal_order_group_members RENAME TO incomplete",
        );
        await assert.rejects(normalizationReferences(c), {
          code: "order_group_reference_schema_incomplete",
        });
      } finally {
        await c.query("ROLLBACK");
        c.release();
      }
    },
  );
});
