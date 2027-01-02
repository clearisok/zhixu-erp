// One-off, offline only. A production connection string or alternate host is never accepted.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import pg from "pg";
import {
  inspectMigrationStatus,
  runMigrations,
  verifyMigrationsCurrent,
} from "../../dist/server/server/db/migration-runner.js";
import {
  juntoHost,
  assertJuntoBuild,
} from "../../dist/server/server/local-edition/junto.js";

assert.deepEqual(process.argv.slice(2), ["--new-verified-copy"]);
assert.equal(process.getuid(), 70);
assertJuntoBuild(
  JSON.parse(await readFile("dist/client/build-info.json", "utf8")),
  process.env.WEAVEOPS_REVISION ?? "",
);
const marker = JSON.parse(await readFile("/run/next-install.json", "utf8"));
assert.equal(marker.target, juntoHost);
assert.match(marker.manifest, /^[a-f0-9]{64}$/);
assert.match(marker.id, /^[a-f0-9-]{36}$/);
assert.ok(Number.isFinite(Date.parse(marker.when)));
const pool = new pg.Pool({
  host: "/run/next-pg",
  database: "weaveops",
  user: "postgres",
  port: 5432,
  max: 1,
  connectionTimeoutMillis: 5000,
});
const migrate = resolve("database/migrations");
try {
  const result =
    await pool.query(`SELECT current_database() db, current_user AS who,
  current_setting('data_directory') dir, current_setting('listen_addresses') listeners,
  inet_server_addr() IS NULL AS socket, current_setting('data_checksums') checksums,
  to_regclass('public.wo_edition_install') IS NULL AS fresh,
  NOT EXISTS (SELECT 1 FROM app_sessions) AS clean,
  (SELECT system_identifier::text FROM pg_control_system()) cluster`);
  const cluster = process.env.NEXT_EMPTY_CLUSTER_ID;
  assert.match(cluster ?? "", /^\d+$/);
  assert.deepEqual(result.rows, [
    {
      db: "weaveops",
      who: "postgres",
      dir: "/pgdata",
      listeners: "",
      socket: true,
      checksums: "on",
      fresh: true,
      clean: true,
      cluster,
    },
  ]);
  const before = await inspectMigrationStatus(pool, migrate);
  assert.equal(before.applied.length, 66);
  assert.deepEqual(before.pending, [
    "0068_quote_trim_default_usage.sql",
    "0069_quote_price_records.sql",
    "0070_ainuoke_capture_integrity.sql",
    "0071_material_demand_decisions.sql",
    "0072_personal_order_groups.sql",
    "0073_batch_arrivals.sql",
    "0074_material_field_groups.sql",
    "0075_material_changes.sql",
    "0076_shipment_merges.sql",
    "0077_quote_fx_ledger.sql",
    "0078_shipment_actions.sql",
    "0080_toolbox_plan_rules.sql",
    "0081_toolbox_plan_records.sql",
    "0082_quote_plan_estimates.sql",
    "0083_quote_revision_followups.sql",
    "0084_toolbox_user_grants.sql",
    "0085_production_board.sql",
    "0086_shipment_decisions.sql",
    "0087_freight_events.sql",
  ]);
  const sql = await Promise.all(
    ["scripts/next-local/cargo.sql", "scripts/local-edition/access.sql"].map(
      (f) => readFile(f, "utf8"),
    ),
  );
  assert.deepEqual(
    (await runMigrations(pool, migrate)).applied,
    before.pending,
  );
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const statement of sql) await client.query(statement);
    await client.query(
      "INSERT INTO wo_edition_install (install_id,captured_at,source_digest) VALUES ($1,$2,$3)",
      [marker.id, marker.when, marker.manifest],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  await verifyMigrationsCurrent(pool, migrate);
  assert.deepEqual((await runMigrations(pool, migrate)).applied, []);
  console.log(
    `Verified new Junto replica. Applied ${before.pending.map((file) => file.slice(0, 4)).join(", ")}. Repeat 0.`,
  );
} finally {
  await pool.end();
}
