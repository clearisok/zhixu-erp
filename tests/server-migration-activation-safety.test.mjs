import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { discoverMigrations } from "../server/db/migration-runner.ts";
import { CURRENT_MIGRATION_FILES } from "../server/integration/current-migration-ledger-fixture.ts";

const repositoryFile = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("normal server startup verifies migrations without invoking the apply runner", async () => {
  const source = await repositoryFile("server/index.ts");
  assert.doesNotMatch(source, /\brunMigrations\b/);
  assert.match(source, /verifyMigrationsCurrent/);
  assert.match(source, /initializeServer/);
});

test("migration application remains an explicit package command", async () => {
  const packageJson = JSON.parse(await repositoryFile("package.json"));
  const migrateSource = await repositoryFile("server/db/migrate.ts");
  assert.equal(packageJson.scripts["db:migrate"], "tsx server/db/migrate.ts");
  assert.equal(packageJson.scripts["db:migrate:status"], "tsx server/db/migration-status.ts");
  assert.match(migrateSource, /runMigrations/);
});

test("migration discovery matches the reviewed ledger and preserves the integrated SQL identities", async () => {
  const files = await discoverMigrations(fileURLToPath(new URL("../database/migrations/", import.meta.url)));
  assert.deepEqual(files.map(file => file.filename), CURRENT_MIGRATION_FILES);
  const checksums = new Map(files.map(file => [file.filename, file.checksum]));
  // Original quote and sync blobs. Only the unreleased sync filename changed.
  assert.equal(checksums.get("0068_quote_trim_default_usage.sql"), "af5a8ef4c3e37a0bceddd168918ce96b094ef3178b3f816197bda6106b20ccbc");
  assert.equal(checksums.get("0069_quote_price_records.sql"), "e68e859ccd315a806c8a16ca475121f52172c8586afdc8e201be8d3ad53baad5");
  assert.equal(checksums.get("0070_ainuoke_capture_integrity.sql"), "1538270784c9b4f7b84f82069b1e1214b0b0d3df0fb6d414924436f604d1480f");
});
