import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import pg from "pg";
import { parseRoleCommand, readManagedRoles } from "../auth/managed-roles.ts";
import { permissionsForUser } from "../auth/permissions.ts";
import { readTeamAccess } from "../auth/team-access.ts";
import { TEAM_ROLES } from "../auth/team-roles.ts";
import { runMigrations } from "../db/migration-runner.ts";
import { startDisposablePostgres } from "./postgres-container.ts";

const cost = "costing.calculate";
const admin = "role-server-admin";

test("costing is reserved on role creation, copying and editing", () => {
  assert.deepEqual(TEAM_ROLES.filter(r => r.permissions.includes(cost)).map(r => r.id), [admin]);
  const role = { name: "系统管理员", description: "", permissions: ["order.view", cost] };
  for (const command of [
    { ...role, action: "create", requestId: randomUUID() },
    { ...role, action: "update", requestId: randomUUID(), id: "copy", expectedVersion: "1" },
  ]) {
    assert.throws(() => parseRoleCommand(command), { status: 403, code: "reserved_admin_permission" });
  }
});

test("Next permission upgrade is narrow, repeatable and cannot elevate cloned roles", async t => {
  const db = await startDisposablePostgres();
  let pool;
  t.after(async () => {
    try { await pool?.end(); } finally { await db.stop(); }
  });
  const owner = new pg.Client({ connectionString: db.adminUrl });
  await owner.connect();
  try {
    await owner.query("CREATE DATABASE weaveops");
  } finally {
    await owner.end();
  }
  const url = new URL(db.adminUrl);
  url.pathname = "/weaveops";
  pool = new pg.Pool({ connectionString: url.href, max: 1 });
  await runMigrations(pool, resolve("database/migrations"));
  const sql = await readFile("ops/junto-next/cost-permission.sql", "utf8");
  await pool.query(`
    CREATE TABLE wo_edition_install (singleton boolean PRIMARY KEY);
    INSERT INTO wo_edition_install VALUES (true);
    INSERT INTO app_roles (id,name) VALUES ('role-server-admin','Root'), ('copy','系统管理员');
    INSERT INTO app_users (username,password_hash,display_name,role)
      VALUES ('copy','unused','Clone','admin'), ('root','unused','Root','viewer');
    INSERT INTO app_user_roles (user_id,role_id)
      SELECT id,'copy' FROM app_users WHERE username IN ('root','copy');
    INSERT INTO app_permissions (key,module,label,description)
      VALUES ('user_permissions.view','admin','view','');
    INSERT INTO app_role_permissions (role_id,permission_key)
      VALUES ('role-server-admin','user_permissions.view');
  `);
  await assert.rejects(pool.query(sql), /Missing active system administrator/);
  await pool.query("ROLLBACK");
  const id = async name => (await pool.query(
    "SELECT id::text AS id,public_id::text AS uid FROM app_users WHERE username=$1", [name],
  )).rows[0];
  const root = await id("root"), copy = await id("copy");
  const hasCost = async user => (await permissionsForUser(pool, user.id)).includes(cost);
  await pool.query("INSERT INTO app_user_roles(user_id,role_id) VALUES ($1,$2)", [root.id, admin]);
  await pool.query(sql);
  await pool.query(sql);
  assert.deepEqual((await pool.query(
    "SELECT role_id FROM app_role_permissions WHERE permission_key=$1", [cost],
  )).rows, [{role_id: admin}]);
  assert.deepEqual(await permissionsForUser(pool, root.id), [cost, "user_permissions.view"]);
  assert.equal(await hasCost(copy), false);
  await pool.query("INSERT INTO app_role_permissions(role_id,permission_key) VALUES ('copy',$1)", [cost]);
  assert.equal(await hasCost(copy), false);
  const actor = { internalUserId: root.id, userId: root.uid };
  for (const {roles} of [await readManagedRoles(pool, actor), await readTeamAccess(pool, actor)]) {
    assert.deepEqual(roles.filter(r => r.permissions.includes(cost)).map(r => r.id), [admin]);
  }
  await pool.query("UPDATE app_users SET active=false WHERE username='root'");
  assert.equal(await hasCost(root), false);
  await pool.query("UPDATE app_users SET active=true WHERE username='root'");
  await pool.query("UPDATE app_roles SET archived_at=now() WHERE id=$1", [admin]);
  assert.equal(await hasCost(root), false);
  await pool.query("UPDATE app_roles SET archived_at=NULL WHERE id=$1", [admin]);
  await pool.query("DELETE FROM app_user_roles WHERE role_id=$1", [admin]);
  assert.equal(await hasCost(root), false);
});
