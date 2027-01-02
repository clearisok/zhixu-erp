import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import pg from "pg";
import { saveGrants } from "../auth/toolbox-grants.js";
import {
  inspectMigrationStatus,
  PendingMigrationsError,
  runMigrations,
  verifyMigrationsCurrent,
} from "../db/migration-runner.js";
import { freezeExistingPublicRows } from "./legacy-row-snapshot-fixture.js";
import { CURRENT_MIGRATION_FILES } from "./current-migration-ledger-fixture.js";
import { initializeServer } from "../startup.js";
import { startDisposablePostgres } from "./postgres-container.js";

const { Pool } = pg;
const execFileAsync = promisify(execFile);

async function migrationDirectory(files: Record<string, string>): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "zhixu-migration-activation-"));
  await Promise.all(Object.entries(files).map(([filename, contents]) =>
    writeFile(join(directory, filename), contents, "utf8")
  ));
  return directory;
}

test("server migration activation safety uses only a disposable PG16 container", async (t) => {
  const postgres = await startDisposablePostgres();
  t.after(async () => postgres.stop());

  await t.test("main and quote ledgers advance without rewriting applied migrations or quote data", async () => {
    const directory = resolve("database/migrations");
    const mainFiles = CURRENT_MIGRATION_FILES.filter(file => Number(file.slice(0, 4)) <= 67);
    const quoteFiles = [...mainFiles, "0068_quote_trim_default_usage.sql", "0069_quote_price_records.sql"];
    const integrityFile = "0070_ainuoke_capture_integrity.sql";
    const demandFile = "0071_material_demand_decisions.sql";
    const groupsFile = "0072_personal_order_groups.sql";
    const arrivalsFile = "0073_batch_arrivals.sql";
    const changesFile = "0075_material_changes.sql";
    const fxFile = "0077_quote_fx_ledger.sql";
    const actionsFile = "0078_shipment_actions.sql";
    const planFile = "0080_toolbox_plan_rules.sql";
    const recordsFile = "0081_toolbox_plan_records.sql";
    const estimatesFile = "0082_quote_plan_estimates.sql";
    const grantsFile = "0084_toolbox_user_grants.sql";
    const boardFile = "0085_production_board.sql";
    const decisionsFile = "0086_shipment_decisions.sql";
    const freightFile = "0087_freight_events.sql";
    const followupsFile = "0083_quote_revision_followups.sql";
    const throughFx = CURRENT_MIGRATION_FILES.filter(file => Number(file.slice(0, 4)) <= 77);
    const mergeFile = "0076_shipment_merges.sql";
    const fieldsFile = "0074_material_field_groups.sql";
    // Check the expected pending ledger without running the deployment script.
    const initializer = await readFile(resolve("ops/junto-next/initialize.mjs"), "utf8");
    const declared = [...initializer.matchAll(/"(\d{4}_[a-z0-9_]+\.sql)"/gu)].map((match) => match[1]);
    assert.deepEqual(declared, CURRENT_MIGRATION_FILES.slice(mainFiles.length));
    const historicalDirectory = async (files: readonly string[]) => {
      const entries = await Promise.all(files.map(async file => [file, await readFile(join(directory, file), "utf8")]));
      const path = await migrationDirectory(Object.fromEntries(entries));
      t.after(() => rm(path, { recursive: true, force: true }));
      return path;
    };

    for (const [label, files] of [
      ["empty", []], ["main", mainFiles], ["quote", quoteFiles],
      ["integrity", [...quoteFiles, integrityFile]],
      ["freight", CURRENT_MIGRATION_FILES.slice(0, -1)],
      ["decisions", CURRENT_MIGRATION_FILES.slice(0, -2)],
      ["board", [...throughFx, actionsFile, planFile, recordsFile, estimatesFile, followupsFile, grantsFile]],
      ["grants", [...throughFx, actionsFile, planFile, recordsFile, estimatesFile, followupsFile]],
      ["prior", [...throughFx, actionsFile, planFile, recordsFile, estimatesFile]],
      ["records", [...throughFx, actionsFile, planFile, recordsFile]],
      ["outbound", [...throughFx, actionsFile, planFile]],
      ["plan", [...throughFx, planFile]],
      ["actions", [...throughFx, actionsFile]],
      ["estimates", [...throughFx, estimatesFile]],
      ["fx", throughFx],
      ["merges", throughFx.slice(0, -1)],
      ["changes", [...quoteFiles, integrityFile, demandFile, groupsFile, arrivalsFile, fieldsFile, changesFile]],
      ["fields", [...quoteFiles, integrityFile, demandFile, groupsFile, arrivalsFile, fieldsFile]],
      ["arrivals", [...quoteFiles, integrityFile, demandFile, groupsFile, arrivalsFile]],
      ["groups", [...quoteFiles, integrityFile, demandFile, groupsFile]],
      ["demand", [...quoteFiles, integrityFile, demandFile]],
    ] as const) {
      const pool = new Pool({ connectionString: await postgres.createDatabase(label) });
      try {
        const installed = new Set<string>(files);
        if (files.length) {
          await runMigrations(pool, await historicalDirectory(files));
          await pool.query("INSERT INTO quote_master_trims(id,name,normalized_name,unit) VALUES ('sample','Trim','trim','m')");
        }
        if (files.length >= quoteFiles.length) {
          await pool.query(await readFile(resolve("scripts/next-local/cargo.sql"), "utf8"));
          await pool.query(`INSERT INTO wo_cargo_shipments(id,invoice,mode,departed,note)
            VALUES(gen_random_uuid(),'SYN-001','sea','2026-12-01','fixture')`);
          await pool.query("UPDATE quote_master_trims SET default_usage=1.125 WHERE id='sample'");
          await pool.query("INSERT INTO app_users(username,password_hash,display_name) VALUES ('fixture','unused','Fixture')");
          await pool.query(`INSERT INTO quote_fx_events(id,actor_id,new_rate,plan,result)
            SELECT gen_random_uuid(),id,6.5,'{}','{"sample":true}' FROM app_users WHERE username='fixture'`);
        }
        // Either branch may have been installed first. Preserve its immutable history.
        if (installed.has(planFile)) {
          await pool.query(`INSERT INTO toolbox_plan_rules(version,exchange_rate,tax_factor,uplift_factor,actor_id)
            SELECT 1,6.5,1.13,1.05,id FROM app_users WHERE username='fixture'`);
        }
        if (installed.has(recordsFile)) {
          await pool.query(`INSERT INTO toolbox_plan_records(id, owner_id, supplier, target, invoice_count, calculation, rule, application)
            SELECT gen_random_uuid(), id, 'Fixture', 1, 1, '{}', '{}', '{"ids":["fixture"]}' FROM app_users WHERE username='fixture'`);
          await pool.query(`INSERT INTO toolbox_plan_events(record_id, attempt, request_id, state)
            SELECT id, 1, gen_random_uuid(), 'processing' FROM toolbox_plan_records`);
        }
        if (installed.has(actionsFile)) {
          await pool.query(`INSERT INTO cargo_shipment_actions(group_key,line_id,basis,action,signature,member,captured_at,actor_id)
            SELECT repeat('a',32),repeat('b',32),repeat('c',64),'remove',repeat('d',64),
              jsonb_build_object('id',repeat('b',32),'action','remove'),now(),id FROM app_users WHERE username='fixture'`);
        }
        if (label === "fx") {
          await pool.query(`INSERT INTO cargo_batch_arrivals
            (group_key,fingerprint,members,captured_at,departed,arrived,actor_id)
            SELECT repeat('a',32),repeat('a',64),'[{}]',now(),current_date-1,current_date-1,id
            FROM app_users WHERE username='fixture'`);
          await pool.query(`INSERT INTO cargo_shipment_merges
            (source_key,target_key,invoice,source_hash,before_hash,after_hash,before_count,members,eta,captured_at,actor_id)
            SELECT repeat('b',32),repeat('a',32),'TEST',repeat('b',64),repeat('a',64),repeat('c',64),1,
              '[{"line":"test"}]',current_date,now(),id FROM app_users WHERE username='fixture'`);
        }
        if (label === "prior") {
          await pool.query(`INSERT INTO quote_center_quotes(id, quote_code, default_revision_id, metadata)
            VALUES ('sample-quote', 'SYN-QUOTE', 'v2', '{}');
            INSERT INTO quote_center_revisions(quote_id, id, position, metadata)
            VALUES ('sample-quote', 'v1', 0, '{}'), ('sample-quote', 'v2', 1, '{"parentRevisionId":"v1"}')`);
        }
        const presets = ["role-server-admin", "role-team-material-manager", "role-team-merchandising-manager"];
        if (label === "fields")
          await pool.query("INSERT INTO app_roles(id,name) SELECT id,id FROM unnest($1::text[]) AS id ON CONFLICT DO NOTHING",
            [[...presets, "role-team-production-manager", "custom-read-only"]]);
        const tables = await pool.query<{ tablename: string }>(
          "SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> 'schema_migrations' ORDER BY tablename",
        );
        const snapshot = await freezeExistingPublicRows(pool, tables.rows.map(row => row.tablename));
        const originalRows = await snapshot();
        const ledger = async () => (await pool.query("SELECT * FROM schema_migrations ORDER BY version")).rows;
        const before = files.length ? await ledger() : [];
        const pending = CURRENT_MIGRATION_FILES.filter(file => !installed.has(file));
        if (label === "freight") assert.deepEqual(pending, [freightFile]);
        else if (label === "decisions") assert.deepEqual(pending, [decisionsFile, freightFile]);
        else if (label === "board") assert.deepEqual(pending, [boardFile, decisionsFile, freightFile]);
        else if (label === "grants") assert.deepEqual(pending, [grantsFile, boardFile, decisionsFile, freightFile]);
        else if (label === "prior") assert.deepEqual(pending, [followupsFile, grantsFile, boardFile, decisionsFile, freightFile]);
        else if (label === "records") assert.deepEqual(pending, [estimatesFile, followupsFile, grantsFile, boardFile, decisionsFile, freightFile]);
        else if (label === "outbound") assert.deepEqual(pending, [recordsFile, estimatesFile, followupsFile, grantsFile, boardFile, decisionsFile, freightFile]);
        else if (label === "plan") assert.deepEqual(pending, [actionsFile, recordsFile, estimatesFile, followupsFile, grantsFile, boardFile, decisionsFile, freightFile]);
        else if (label === "actions") assert.deepEqual(pending, [planFile, recordsFile, estimatesFile, followupsFile, grantsFile, boardFile, decisionsFile, freightFile]);
        else if (label === "estimates") assert.deepEqual(pending, [actionsFile, planFile, recordsFile, followupsFile, grantsFile, boardFile, decisionsFile, freightFile]);
        else if (label === "fx") assert.deepEqual(pending, [actionsFile, planFile, recordsFile, estimatesFile, followupsFile, grantsFile, boardFile, decisionsFile, freightFile]);
        else if (label === "merges") assert.deepEqual(pending, [fxFile, actionsFile, planFile, recordsFile, estimatesFile, followupsFile, grantsFile, boardFile, decisionsFile, freightFile]);
        else if (label === "changes") assert.deepEqual(pending, [mergeFile, fxFile, actionsFile, planFile, recordsFile, estimatesFile, followupsFile, grantsFile, boardFile, decisionsFile, freightFile]);
        else if (label === "fields") assert.deepEqual(pending, [changesFile, mergeFile, fxFile, actionsFile, planFile, recordsFile, estimatesFile, followupsFile, grantsFile, boardFile, decisionsFile, freightFile]);
        else if (label === "arrivals") assert.deepEqual(pending, [fieldsFile, changesFile, mergeFile, fxFile, actionsFile, planFile, recordsFile, estimatesFile, followupsFile, grantsFile, boardFile, decisionsFile, freightFile]);
        else if (label === "groups") assert.deepEqual(pending, [arrivalsFile, fieldsFile, changesFile, mergeFile, fxFile, actionsFile, planFile, recordsFile, estimatesFile, followupsFile, grantsFile, boardFile, decisionsFile, freightFile]);
        else if (label === "demand") assert.deepEqual(pending, [groupsFile, arrivalsFile, fieldsFile, changesFile, mergeFile, fxFile, actionsFile, planFile, recordsFile, estimatesFile, followupsFile, grantsFile, boardFile, decisionsFile, freightFile]);
        else if (label === "integrity") assert.deepEqual(pending, [demandFile, groupsFile, arrivalsFile, fieldsFile, changesFile, mergeFile, fxFile, actionsFile, planFile, recordsFile, estimatesFile, followupsFile, grantsFile, boardFile, decisionsFile, freightFile]);
        else assert.ok(pending.includes(integrityFile));
        assert.deepEqual((await inspectMigrationStatus(pool, directory)).pending, pending);
        assert.deepEqual((await runMigrations(pool, directory)).applied, pending);
        const after = await ledger();
        assert.deepEqual(after.filter(row => installed.has(row.filename)), before);
        assert.deepEqual(after.map(row => row.filename), CURRENT_MIGRATION_FILES);
        assert.deepEqual((await runMigrations(pool, directory)).applied, []);
        assert.deepEqual(await ledger(), after);
        await verifyMigrationsCurrent(pool, directory);
        if (label === "fields") {
          const added = await pool.query("SELECT role_id FROM app_role_permissions WHERE permission_key='style_progress.note.append'");
          assert.deepEqual(added.rows.map(r => r.role_id).sort(), presets.sort());
        }
        const upgraded = await snapshot();
        for (const t of upgraded) {
          if (pending.includes(changesFile) && (t.table === "app_permissions" || t.table === "app_role_permissions"))
            t.rows = t.rows.filter(r => JSON.parse(r.payload)[t.table === "app_permissions" ? "key" : "permission_key"] !== "style_progress.note.append");
        }
        assert.deepEqual(upgraded, originalRows);
        assert.equal((await pool.query("SELECT 1 FROM toolbox_user_grants WHERE NOT legacy OR manual_upload OR review_draft")).rowCount, 0);
        if (label === "grants") {
          assert.equal((await pool.query("SELECT 1 FROM app_users u JOIN toolbox_user_grants g ON g.user_id=u.id WHERE u.username='fixture'")).rowCount, 1);
        }
        assert.equal((await pool.query("SELECT 1 FROM material_change_events")).rowCount, 0);
        assert.equal((await pool.query("SELECT 1 FROM app_permissions WHERE key='style_progress.note.append'")).rowCount, 1);
        await pool.query("SELECT quarantined_job_id FROM ainuoke_contract_sync_state LIMIT 0");
        await pool.query("SELECT attempt_id FROM ainuoke_capture_protocol_evidence LIMIT 0");
        await pool.query("SELECT job_id FROM ainuoke_sync_failure_evidence LIMIT 0");
        assert.equal((await pool.query("SELECT 1 FROM material_demand_decisions LIMIT 1")).rowCount, 0);
        assert.equal((await pool.query("SELECT 1 FROM material_demand_unit_rules LIMIT 1")).rowCount, 0);
        for (const table of ["cargo_shipment_merges", "cargo_batch_arrivals"])
          assert.equal((await pool.query(`SELECT 1 FROM ${table}`)).rowCount, label === "fx" ? 1 : 0);
        assert.equal((await pool.query("SELECT 1 FROM toolbox_plan_rules")).rowCount, installed.has(planFile) ? 1 : 0);
        for (const table of ["toolbox_plan_records", "toolbox_plan_events"])
          assert.equal((await pool.query(`SELECT 1 FROM ${table}`)).rowCount, installed.has(recordsFile) ? 1 : 0);
        assert.equal((await pool.query("SELECT 1 FROM cargo_shipment_actions")).rowCount, installed.has(actionsFile) ? 1 : 0);
        if (files.length) {
          const trim = await pool.query("SELECT name,default_usage FROM quote_master_trims WHERE id='sample'");
          assert.deepEqual(trim.rows, [{ name: "Trim", default_usage: label === "main" ? null : "1.125" }]);
        }
        for (const table of ["production_board_workspace", "production_board_journal", "cargo_shipment_decisions", "cargo_freight_events", "quote_revision_followups", "quote_plan_estimates", "quote_plan_estimate_confirmations", "quote_fx_defaults", "quote_fx_prices", "quote_fx_batches", "quote_fx_decisions", "quote_fx_brand_rates", "quote_fx_receipts", "quote_fx_drafts", "quote_fx_adoptions", "quote_fx_observations", "personal_material_field_revisions", "personal_order_groups", "personal_order_group_members", "personal_order_group_revisions"]) {
          assert.equal((await pool.query(`SELECT 1 FROM ${table} LIMIT 1`)).rowCount, 0);
        }
        if (label === "prior") {
          const actor = (await pool.query("SELECT id FROM app_users WHERE username='fixture'")).rows[0].id;
          const insert = `INSERT INTO quote_revision_followups
            (quote_id, revision_id, parent_revision_id, selections, actor_id)
            VALUES ('sample-quote', $1, $2, $3, $4)`;
          const order = "00000000-0000-4000-8000-000000000001";
          for (const invalid of [[], { invalid: "intent:1" }, { [order]: null }, { [order]: "intent:0" }, { [order]: "adoption:bad" }]) {
            await assert.rejects(pool.query(insert, ["v2", "v1", JSON.stringify(invalid), actor]), { code: "23514" });
          }
          await assert.rejects(pool.query(insert, ["v2", "missing", {}, actor]), { code: "23503" });
          await assert.rejects(pool.query(insert, ["missing", "v1", {}, actor]), { code: "23503" });
          await assert.rejects(pool.query(insert, ["v2", "v2", {}, actor]), { code: "23514" });
          await pool.query("CREATE ROLE quote_trial NOLOGIN");
          await pool.query(await readFile(resolve("scripts/local-edition/access.sql"), "utf8"));
          const boardAccess = await pool.connect();
          try {
            await boardAccess.query("BEGIN");
            await boardAccess.query("SET LOCAL ROLE quote_trial");
            for (const revision of [1, 2]) {
              await boardAccess.query("INSERT INTO production_board_workspace(data) VALUES($1) ON CONFLICT(singleton) DO UPDATE SET data=excluded.data", [{revision}]);
            }
            assert.equal((await boardAccess.query("SELECT data FROM production_board_workspace WHERE singleton")).rows[0].data.revision, 2);
            await boardAccess.query("INSERT INTO production_board_journal(revision,actor_id,request_id,action,plan,release) VALUES(1,$1,NULL,'{}','{}','{}')", [actor]);
            assert.equal((await boardAccess.query("SELECT release FROM production_board_journal")).rowCount, 1);
            for (const table of ["production_board_workspace", "production_board_journal"]) {
              assert.equal((await boardAccess.query("SELECT has_table_privilege(current_user, $1, 'DELETE, TRUNCATE') AS can_clear", [table])).rows[0].can_clear, false);
            }
            await assert.rejects(boardAccess.query("UPDATE production_board_journal SET plan='{}'"), { code: "42501" });
          } finally {
            await boardAccess.query("ROLLBACK");
            boardAccess.release();
          }
          const acl = await pool.query(`SELECT privilege_type FROM information_schema.role_table_grants
            WHERE grantee='quote_trial' AND table_name='quote_revision_followups' ORDER BY privilege_type`);
          assert.deepEqual(acl.rows.map(r => r.privilege_type), ["INSERT", "SELECT"]);
          await pool.query(insert, ["v2", "v1", {}, actor]);
          await assert.rejects(pool.query(insert, ["v2", "v1", {}, actor]), { code: "23505" });
          await assert.rejects(pool.query("UPDATE quote_revision_followups SET selections='{}'"), /immutable/);
          await assert.rejects(pool.query("DELETE FROM quote_revision_followups"), /immutable/);
          await assert.rejects(pool.query("TRUNCATE quote_revision_followups"), /immutable/);
          assert.deepEqual((await pool.query("SELECT selections FROM quote_revision_followups")).rows, [{ selections: {} }]);
          await pool.query(`INSERT INTO quote_center_revisions(quote_id, id, position, metadata)
            VALUES ('sample-quote', 'v3', 2, '{"parentRevisionId":"v2"}')`);
          const selections = {
            [order]: "intent:42",
            "00000000-0000-4000-8000-000000000002": "adoption:00000000-0000-4000-8000-000000000003",
          };
          const client = await pool.connect();
          try {
            await client.query("BEGIN; SET LOCAL ROLE quote_trial");
            await saveGrants(client, actor, {upload:true,review:false});
            const rights = await client.query(`SELECT legacy, manual_upload, review_draft,
              has_table_privilege(current_user,'toolbox_user_grants','DELETE') AS can_drop,
              has_column_privilege(current_user,'toolbox_user_grants','user_id','UPDATE') AS can_transfer
              FROM toolbox_user_grants WHERE user_id=$1`, [actor]);
            assert.deepEqual(rights.rows, [{legacy:false,manual_upload:true,review_draft:false,can_drop:false,can_transfer:false}]);
            await client.query(insert, ["v3", "v2", selections, actor]);
            const saved = await client.query("SELECT selections FROM quote_revision_followups WHERE revision_id='v3'");
            assert.deepEqual(saved.rows, [{ selections }]);
          } finally {
            await client.query("ROLLBACK");
            client.release();
          }
        }
        if (files.length >= quoteFiles.length) {
          assert.deepEqual((await pool.query("SELECT result FROM quote_fx_events")).rows, [{ result: { sample: true } }]);
        }
      } finally {
        await pool.end();
      }
    }

    // Reject preview ledgers before running any outstanding SQL. Released 78, 81
    // and 85 belong to shipment actions, invoice records and the production board.
    for (const [label, historical, previewName, previewSource, followName, missingTable] of [
      ["preview_78", [...throughFx, planFile], "0078_quote_plan_estimates.sql", estimatesFile, null, "cargo_shipment_actions"],
      ["preview_81", [...throughFx, actionsFile, planFile], "0081_quote_plan_estimates.sql", estimatesFile, null, "toolbox_plan_records"],
      ["preview_82", [...throughFx, actionsFile, planFile], "0081_quote_plan_estimates.sql", estimatesFile, "0082_quote_revision_followups.sql", "toolbox_plan_records"],
      ["preview_85", CURRENT_MIGRATION_FILES.slice(0, -3), "0085_shipment_decisions.sql", decisionsFile, null, "production_board_workspace"],
    ] as const) {
      const previewDirectory = await historicalDirectory(historical);
      await writeFile(join(previewDirectory, previewName), await readFile(join(directory, previewSource)));
      if (followName) await writeFile(join(previewDirectory, followName), await readFile(join(directory, followupsFile)));
      const preview = new Pool({ connectionString: await postgres.createDatabase(label) });
      try {
        await runMigrations(preview, previewDirectory);
        const before = await preview.query("SELECT * FROM schema_migrations ORDER BY version");
        const mismatch = { message: "Migration checksum mismatch: " + previewName };
        await assert.rejects(() => inspectMigrationStatus(preview, directory), mismatch);
        await assert.rejects(() => runMigrations(preview, directory), mismatch);
        assert.deepEqual((await preview.query("SELECT * FROM schema_migrations ORDER BY version")).rows, before.rows);
        assert.equal((await preview.query("SELECT to_regclass($1) AS missing", [missingTable])).rows[0].missing, null);
        await verifyMigrationsCurrent(preview, previewDirectory);
      } finally {
        await preview.end();
      }
    }

    // Reproduce the unmerged sync branch. Never reinterpret its 68 as quote usage.
    const legacy = await historicalDirectory(mainFiles);
    await writeFile(join(legacy, "0068_ainuoke_capture_integrity.sql"), await readFile(join(directory, integrityFile)));
    const pool = new Pool({ connectionString: await postgres.createDatabase("sync_68") });
    try {
      await runMigrations(pool, legacy);
      const before = await pool.query("SELECT * FROM schema_migrations ORDER BY version");
      await assert.rejects(() => inspectMigrationStatus(pool, directory), /checksum mismatch: 0068_ainuoke/);
      await assert.rejects(() => runMigrations(pool, directory), /checksum mismatch: 0068_ainuoke/);
      assert.deepEqual((await pool.query("SELECT * FROM schema_migrations ORDER BY version")).rows, before.rows);
      assert.equal((await pool.query("SELECT to_regclass('quote_fx_events') AS events")).rows[0].events, null);
      await verifyMigrationsCurrent(pool, legacy);
    } finally {
      await pool.end();
    }
  });

  await t.test("missing ledger is reported read-only and does not initialize schema", async () => {
    const databaseUrl = await postgres.createDatabase("missing_ledger_read_only");
    const directory = await migrationDirectory({
      "0001_foundation.sql": "CREATE TABLE activation_marker(id INTEGER PRIMARY KEY);",
    });
    const pool = new Pool({ connectionString: databaseUrl });
    try {
      const before = await pool.query<{ count: number }>(
        "SELECT count(*)::int AS count FROM information_schema.tables WHERE table_schema = 'public'",
      );
      const status = await inspectMigrationStatus(pool, directory);
      assert.deepEqual(status, {
        ledgerExists: false,
        applied: [],
        pending: ["0001_foundation.sql"],
        integrity: "migration_required",
      });
      await assert.rejects(
        () => verifyMigrationsCurrent(pool, directory),
        (error: unknown) => error instanceof PendingMigrationsError
          && error.code === "pending_migrations"
          && /npm run db:migrate/.test(error.message),
      );
      const after = await pool.query<{ count: number; ledger: string | null; marker: string | null }>(
        `SELECT
           (SELECT count(*)::int FROM information_schema.tables WHERE table_schema = 'public') AS count,
           to_regclass('public.schema_migrations')::text AS ledger,
           to_regclass('public.activation_marker')::text AS marker`,
      );
      assert.equal(after.rows[0].count, before.rows[0].count);
      assert.equal(after.rows[0].ledger, null);
      assert.equal(after.rows[0].marker, null);
    } finally {
      await pool.end();
      await rm(directory, { recursive: true, force: true });
    }
  });

  await t.test("pending 0004 and 0005 block startup before permissions, bootstrap, and listen", async () => {
    const databaseUrl = await postgres.createDatabase("pending_stacked_migrations");
    const baselineDirectory = await migrationDirectory({
      "0001_trusted_auth_rbac_operation_logs.sql": await readFile(resolve("database/migrations/0001_trusted_auth_rbac_operation_logs.sql"), "utf8"),
      "0002_sales_order_foundation.sql": await readFile(resolve("database/migrations/0002_sales_order_foundation.sql"), "utf8"),
      "0003_sales_order_number_sequence.sql": await readFile(resolve("database/migrations/0003_sales_order_number_sequence.sql"), "utf8"),
    });
    const stackedDirectory = await migrationDirectory({
      "0001_trusted_auth_rbac_operation_logs.sql": await readFile(resolve("database/migrations/0001_trusted_auth_rbac_operation_logs.sql"), "utf8"),
      "0002_sales_order_foundation.sql": await readFile(resolve("database/migrations/0002_sales_order_foundation.sql"), "utf8"),
      "0003_sales_order_number_sequence.sql": await readFile(resolve("database/migrations/0003_sales_order_number_sequence.sql"), "utf8"),
      "0004_pending_fixture.sql": "CREATE TABLE must_not_be_created_by_startup_0004(id INTEGER);",
      "0005_pending_fixture.sql": "CREATE TABLE must_not_be_created_by_startup_0005(id INTEGER);",
    });
    const pool = new Pool({ connectionString: databaseUrl });
    try {
      await runMigrations(pool, baselineDirectory);
      const salesOrdersBefore = await pool.query<{ count: number }>("SELECT count(*)::int AS count FROM sales_orders");
      const logsBefore = await pool.query<{ count: number }>("SELECT count(*)::int AS count FROM operation_logs");
      const sequenceBefore = await pool.query<{ last_value: string; is_called: boolean }>("SELECT last_value::text, is_called FROM sales_order_number_seq");
      const calls: string[] = [];

      await assert.rejects(
        () => initializeServer({
          verifyMigrations: () => verifyMigrationsCurrent(pool, stackedDirectory),
          synchronizePermissions: async () => { calls.push("permissions"); },
          bootstrapAdmin: async () => { calls.push("bootstrap"); },
          listen: async () => { calls.push("listen"); },
        }),
        (error: unknown) => error instanceof PendingMigrationsError
          && error.pending.join(",") === "0004_pending_fixture.sql,0005_pending_fixture.sql",
      );

      assert.deepEqual(calls, []);
      await assert.rejects(
        () => execFileAsync(
          process.execPath,
          ["--import", "tsx", "server/index.ts"],
          {
            cwd: resolve("."),
            encoding: "utf8",
            timeout: 30_000,
            windowsHide: true,
            env: {
              ...process.env,
              NODE_ENV: "test",
              DATABASE_URL: databaseUrl,
              ZHIXU_MIGRATIONS_DIR: stackedDirectory,
              ZHIXU_SERVER_HOST: "127.0.0.1",
              ZHIXU_SERVER_PORT: "31999",
            },
          },
        ),
        (error: unknown) => {
          const result = error as { code?: number; stdout?: string; stderr?: string };
          assert.equal(result.code, 1);
          assert.doesNotMatch(result.stdout ?? "", /server_listening/);
          assert.match(result.stderr ?? "", /"event":"server_startup_failed"/);
          assert.match(result.stderr ?? "", /"code":"pending_migrations"/);
          assert.doesNotMatch(result.stderr ?? "", /postgresql:\/\//i);
          return true;
        },
      );
      const evidence = await pool.query<{
        marker_0004: string | null;
        marker_0005: string | null;
        sales_orders: number;
        operation_logs: number;
        last_value: string;
        is_called: boolean;
      }>(`SELECT
        to_regclass('public.must_not_be_created_by_startup_0004')::text AS marker_0004,
        to_regclass('public.must_not_be_created_by_startup_0005')::text AS marker_0005,
        (SELECT count(*)::int FROM sales_orders) AS sales_orders,
        (SELECT count(*)::int FROM operation_logs) AS operation_logs,
        (SELECT last_value::text FROM sales_order_number_seq) AS last_value,
        (SELECT is_called FROM sales_order_number_seq) AS is_called`);
      assert.equal(evidence.rows[0].marker_0004, null);
      assert.equal(evidence.rows[0].marker_0005, null);
      assert.equal(evidence.rows[0].sales_orders, salesOrdersBefore.rows[0].count);
      assert.equal(evidence.rows[0].operation_logs, logsBefore.rows[0].count);
      assert.equal(evidence.rows[0].last_value, sequenceBefore.rows[0].last_value);
      assert.equal(evidence.rows[0].is_called, sequenceBefore.rows[0].is_called);
    } finally {
      await pool.end();
      await Promise.all([
        rm(baselineDirectory, { recursive: true, force: true }),
        rm(stackedDirectory, { recursive: true, force: true }),
      ]);
    }
  });

  await t.test("actual Q1 0005 stays pending until explicit apply and has no 0004 dependency", async () => {
    const databaseUrl = await postgres.createDatabase("q1_0005_explicit_activation");
    const baselineFiles = {
      "0001_trusted_auth_rbac_operation_logs.sql": await readFile(resolve("database/migrations/0001_trusted_auth_rbac_operation_logs.sql"), "utf8"),
      "0002_sales_order_foundation.sql": await readFile(resolve("database/migrations/0002_sales_order_foundation.sql"), "utf8"),
      "0003_sales_order_number_sequence.sql": await readFile(resolve("database/migrations/0003_sales_order_number_sequence.sql"), "utf8"),
    };
    const baselineDirectory = await migrationDirectory(baselineFiles);
    const q1Directory = await migrationDirectory({
      ...baselineFiles,
      "0005_quote_foundation.sql": await readFile(resolve("database/migrations/0005_quote_foundation.sql"), "utf8"),
    });
    const pool = new Pool({ connectionString: databaseUrl });
    try {
      await runMigrations(pool, baselineDirectory);
      assert.deepEqual(await inspectMigrationStatus(pool, q1Directory), {
        ledgerExists: true,
        applied: Object.keys(baselineFiles),
        pending: ["0005_quote_foundation.sql"],
        integrity: "valid",
      });

      const calls: string[] = [];
      await assert.rejects(
        () => initializeServer({
          verifyMigrations: () => verifyMigrationsCurrent(pool, q1Directory),
          synchronizePermissions: async () => { calls.push("permissions"); },
          bootstrapAdmin: async () => { calls.push("bootstrap"); },
          listen: async () => { calls.push("listen"); },
        }),
        (error: unknown) => error instanceof PendingMigrationsError
          && error.pending.join(",") === "0005_quote_foundation.sql",
      );
      assert.deepEqual(calls, []);
      const beforeApply = await pool.query<{ quote_tables: number; version_0005: number }>(
        `SELECT
           (SELECT count(*)::int FROM information_schema.tables
             WHERE table_schema = 'public' AND table_name LIKE 'quote_center_%') AS quote_tables,
           (SELECT count(*)::int FROM schema_migrations WHERE version = 5) AS version_0005`,
      );
      assert.deepEqual(beforeApply.rows[0], { quote_tables: 0, version_0005: 0 });

      assert.deepEqual((await runMigrations(pool, q1Directory)).applied, ["0005_quote_foundation.sql"]);
      assert.deepEqual(await verifyMigrationsCurrent(pool, q1Directory), {
        ledgerExists: true,
        applied: [...Object.keys(baselineFiles), "0005_quote_foundation.sql"],
        pending: [],
        integrity: "valid",
      });
      const afterApply = await pool.query<{ quote_tables: number; version_0004: number; version_0005: number }>(
        `SELECT
           (SELECT count(*)::int FROM information_schema.tables
             WHERE table_schema = 'public' AND table_name LIKE 'quote_center_%') AS quote_tables,
           (SELECT count(*)::int FROM schema_migrations WHERE version = 4) AS version_0004,
           (SELECT count(*)::int FROM schema_migrations WHERE version = 5) AS version_0005`,
      );
      assert.deepEqual(afterApply.rows[0], { quote_tables: 8, version_0004: 0, version_0005: 1 });
    } finally {
      await pool.end();
      await Promise.all([
        rm(baselineDirectory, { recursive: true, force: true }),
        rm(q1Directory, { recursive: true, force: true }),
      ]);
    }
  });

  await t.test("actual 0004 and 0005 fail closed together and explicitly apply in either order", async () => {
    const baselineFiles = {
      "0001_trusted_auth_rbac_operation_logs.sql": await readFile(resolve("database/migrations/0001_trusted_auth_rbac_operation_logs.sql"), "utf8"),
      "0002_sales_order_foundation.sql": await readFile(resolve("database/migrations/0002_sales_order_foundation.sql"), "utf8"),
      "0003_sales_order_number_sequence.sql": await readFile(resolve("database/migrations/0003_sales_order_number_sequence.sql"), "utf8"),
    };
    const migration0004 = await readFile(resolve("database/migrations/0004_confirmed_commercial_terms.sql"), "utf8");
    const migration0005 = await readFile(resolve("database/migrations/0005_quote_foundation.sql"), "utf8");
    const baselineDirectory = await migrationDirectory(baselineFiles);
    const finalDirectory = await migrationDirectory({
      ...baselineFiles,
      "0004_confirmed_commercial_terms.sql": migration0004,
      "0005_quote_foundation.sql": migration0005,
    });
    const q1FirstDirectory = await migrationDirectory({
      ...baselineFiles,
      "0005_quote_foundation.sql": migration0005,
    });
    const bothPendingUrl = await postgres.createDatabase("actual_0004_0005_pending");
    const q1FirstUrl = await postgres.createDatabase("actual_0005_then_0004");
    const bothPendingPool = new Pool({ connectionString: bothPendingUrl });
    const q1FirstPool = new Pool({ connectionString: q1FirstUrl });
    try {
      await runMigrations(bothPendingPool, baselineDirectory);
      assert.deepEqual((await inspectMigrationStatus(bothPendingPool, finalDirectory)).pending, [
        "0004_confirmed_commercial_terms.sql",
        "0005_quote_foundation.sql",
      ]);
      const startupCalls: string[] = [];
      await assert.rejects(
        () => initializeServer({
          verifyMigrations: () => verifyMigrationsCurrent(bothPendingPool, finalDirectory),
          synchronizePermissions: async () => { startupCalls.push("permissions"); },
          bootstrapAdmin: async () => { startupCalls.push("bootstrap"); },
          listen: async () => { startupCalls.push("listen"); },
        }),
        (error: unknown) => error instanceof PendingMigrationsError
          && error.pending.join(",") === "0004_confirmed_commercial_terms.sql,0005_quote_foundation.sql",
      );
      assert.deepEqual(startupCalls, []);
      const beforeApply = await bothPendingPool.query<{ terms: string | null; quotes: string | null; ledger_count: number }>(
        `SELECT
           to_regclass('public.confirmed_commercial_terms')::text AS terms,
           to_regclass('public.quote_center_quotes')::text AS quotes,
           (SELECT count(*)::int FROM schema_migrations) AS ledger_count`,
      );
      assert.deepEqual(beforeApply.rows[0], { terms: null, quotes: null, ledger_count: 3 });

      assert.deepEqual((await runMigrations(bothPendingPool, finalDirectory)).applied, [
        "0004_confirmed_commercial_terms.sql",
        "0005_quote_foundation.sql",
      ]);
      assert.equal((await verifyMigrationsCurrent(bothPendingPool, finalDirectory)).pending.length, 0);
      const orderedApply = await bothPendingPool.query<{ terms: string; quotes: string; ledger_count: number }>(
        `SELECT
           to_regclass('public.confirmed_commercial_terms')::text AS terms,
           to_regclass('public.quote_center_quotes')::text AS quotes,
           (SELECT count(*)::int FROM schema_migrations) AS ledger_count`,
      );
      assert.deepEqual(orderedApply.rows[0], {
        terms: "confirmed_commercial_terms",
        quotes: "quote_center_quotes",
        ledger_count: 5,
      });

      await runMigrations(q1FirstPool, q1FirstDirectory);
      const q1FirstStatus = await inspectMigrationStatus(q1FirstPool, finalDirectory);
      assert.deepEqual(q1FirstStatus.applied, [
        "0001_trusted_auth_rbac_operation_logs.sql",
        "0002_sales_order_foundation.sql",
        "0003_sales_order_number_sequence.sql",
        "0005_quote_foundation.sql",
      ]);
      assert.deepEqual(q1FirstStatus.pending, ["0004_confirmed_commercial_terms.sql"]);
      const q1FirstCalls: string[] = [];
      await assert.rejects(
        () => initializeServer({
          verifyMigrations: () => verifyMigrationsCurrent(q1FirstPool, finalDirectory),
          synchronizePermissions: async () => { q1FirstCalls.push("permissions"); },
          bootstrapAdmin: async () => { q1FirstCalls.push("bootstrap"); },
          listen: async () => { q1FirstCalls.push("listen"); },
        }),
        (error: unknown) => error instanceof PendingMigrationsError
          && error.pending.join(",") === "0004_confirmed_commercial_terms.sql",
      );
      assert.deepEqual(q1FirstCalls, []);
      const before0004 = await q1FirstPool.query<{ terms: string | null; quote_tables: number; ledger_count: number }>(
        `SELECT
           to_regclass('public.confirmed_commercial_terms')::text AS terms,
           (SELECT count(*)::int FROM information_schema.tables
             WHERE table_schema = 'public' AND table_name LIKE 'quote_center_%') AS quote_tables,
           (SELECT count(*)::int FROM schema_migrations) AS ledger_count`,
      );
      assert.deepEqual(before0004.rows[0], { terms: null, quote_tables: 8, ledger_count: 4 });
      assert.deepEqual((await runMigrations(q1FirstPool, finalDirectory)).applied, ["0004_confirmed_commercial_terms.sql"]);
      assert.equal((await verifyMigrationsCurrent(q1FirstPool, finalDirectory)).pending.length, 0);
      const after0004 = await q1FirstPool.query<{ terms: string; quote_tables: number; ledger_count: number }>(
        `SELECT
           to_regclass('public.confirmed_commercial_terms')::text AS terms,
           (SELECT count(*)::int FROM information_schema.tables
             WHERE table_schema = 'public' AND table_name LIKE 'quote_center_%') AS quote_tables,
           (SELECT count(*)::int FROM schema_migrations) AS ledger_count`,
      );
      assert.deepEqual(after0004.rows[0], { terms: "confirmed_commercial_terms", quote_tables: 8, ledger_count: 5 });
    } finally {
      await Promise.all([bothPendingPool.end(), q1FirstPool.end()]);
      await Promise.all([
        rm(baselineDirectory, { recursive: true, force: true }),
        rm(finalDirectory, { recursive: true, force: true }),
        rm(q1FirstDirectory, { recursive: true, force: true }),
      ]);
    }
  });

  await t.test("explicit migration command path applies pending migrations and startup then continues", async () => {
    const databaseUrl = await postgres.createDatabase("explicit_apply");
    const directory = await migrationDirectory({
      "0001_foundation.sql": "CREATE TABLE explicitly_applied(id INTEGER PRIMARY KEY);",
    });
    const pool = new Pool({ connectionString: databaseUrl });
    try {
      await assert.rejects(() => verifyMigrationsCurrent(pool, directory), PendingMigrationsError);
      const migration = await runMigrations(pool, directory);
      assert.deepEqual(migration.applied, ["0001_foundation.sql"]);
      assert.deepEqual(await verifyMigrationsCurrent(pool, directory), {
        ledgerExists: true,
        applied: ["0001_foundation.sql"],
        pending: [],
        integrity: "valid",
      });

      const calls: string[] = [];
      await initializeServer({
        verifyMigrations: () => verifyMigrationsCurrent(pool, directory),
        synchronizePermissions: async () => { calls.push("permissions"); },
        bootstrapAdmin: async () => { calls.push("bootstrap"); },
        listen: async () => { calls.push("listen"); },
      });
      assert.deepEqual(calls, ["permissions", "bootstrap", "listen"]);
    } finally {
      await pool.end();
      await rm(directory, { recursive: true, force: true });
    }
  });

  await t.test("read-only verification preserves missing-file and checksum guards", async () => {
    const databaseUrl = await postgres.createDatabase("integrity_guards");
    const directory = await migrationDirectory({
      "0001_value.sql": "CREATE TABLE integrity_value(id INTEGER);",
    });
    const pool = new Pool({ connectionString: databaseUrl });
    try {
      await runMigrations(pool, directory);
      await writeFile(join(directory, "0001_value.sql"), "CREATE TABLE changed_integrity_value(id INTEGER);", "utf8");
      await assert.rejects(() => inspectMigrationStatus(pool, directory), /checksum mismatch/i);
      await rm(join(directory, "0001_value.sql"));
      await assert.rejects(() => inspectMigrationStatus(pool, directory), /missing from the migration directory/i);
    } finally {
      await pool.end();
      await rm(directory, { recursive: true, force: true });
    }
  });
});
