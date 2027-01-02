import test from "node:test";
import assert from "node:assert/strict";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { signedInUsers } from "../personal-ainuoke/recovery.ts";

test("recovery selects one actor per valid site login without touching session timestamps", async t => {
  const f = await startFulfillment(t);
  const { pool } = f;
  const user = async role => (await f.request(role, "auth/me")).user.id;
  const finance = await user("finance"), buyer = await user("buyer");
  await f.login("finance");
  await user("planner");
  await user("follow");
  const sessions = async () => (await pool.query("SELECT user_id, last_seen_at FROM app_sessions ORDER BY user_id, last_seen_at")).rows;
  await pool.query(`UPDATE app_sessions SET expires_at = now() - interval '1 minute'
    WHERE user_id = (SELECT id FROM app_users WHERE username='drill-planner')`);
  await pool.query(`UPDATE app_sessions SET revoked_at=now()
    WHERE user_id = (SELECT id FROM app_users WHERE username='drill-follow')`);
  const before = await sessions();
  assert.deepEqual(await signedInUsers(pool), [finance, buyer].sort());
  assert.deepEqual(await signedInUsers(pool, finance), [finance]);
  await pool.query("UPDATE app_users SET active=false WHERE public_id=$1", [finance]);
  assert.deepEqual(await signedInUsers(pool, finance), []);
  assert.deepEqual(await signedInUsers(pool), [buyer]);
  assert.deepEqual(await sessions(), before);
});
