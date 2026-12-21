// Only for small, quiescent test databases. Retain digests, never print row
// values, filenames, identity secrets or attachment bytes in test failures.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { freezeExistingPublicRows } from "./legacy-row-snapshot-fixture.ts";

const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

export async function recoveryState(pool) {
  const names = (
    await pool.query(
      "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename",
    )
  ).rows.map((r) => r.tablename);
  const read = await freezeExistingPublicRows(pool, names);
  const tables = Object.fromEntries(
    (await read()).map(({ table, rows }) => [
      table,
      { count: rows.length, digest: digest(rows) },
    ]),
  );
  const sequences = {};
  for (const { name } of (
    await pool.query(
      "SELECT sequencename AS name FROM pg_sequences WHERE schemaname='public' ORDER BY sequencename",
    )
  ).rows) {
    assert.match(name, /^[a-z_][a-z_0-9]*$/u);
    sequences[name] = (
      await pool.query(
        'SELECT last_value::text,is_called FROM public."' + name + '"',
      )
    ).rows[0];
  }
  return { tables, sequences };
}

// Read the restored bytes. Matching metadata alone cannot prove the DB and
// object copies are a pair. This test fixture requires only available objects.
export async function verifyRecoveryObjects(pool, storage) {
  const entries = (
    await pool.query(`
    SELECT a.storage_provider, a.storage_container, a.storage_key, a.byte_size, a.sha256, a.lifecycle,
      (SELECT count(*)::int FROM quote_revision_attachments r WHERE r.quote_id=a.quote_id AND r.attachment_id=a.id) AS refs
    FROM quote_attachments a ORDER BY a.id`)
  ).rows;
  assert.ok(entries.length, "empty attachment fixture");
  let bytes = 0,
    refs = 0;
  for (const row of entries) {
    assert.equal(row.lifecycle, "available");
    assert.ok(
      row.storage_provider === storage.provider &&
        row.storage_container === storage.container,
      "wrong object store",
    );
    const stream = await storage.get(row.storage_key);
    assert.ok(stream, "missing attachment");
    const hash = createHash("sha256");
    let size = 0;
    for await (const chunk of stream) {
      size += chunk.length;
      hash.update(chunk);
    }
    assert.equal(size, Number(row.byte_size), "attachment size mismatch");
    assert.ok(hash.digest("hex") === row.sha256, "attachment digest mismatch");
    refs += row.refs;
    bytes += size;
  }
  const count = (
    await pool.query(
      "SELECT count(*)::int AS n FROM quote_revision_attachments",
    )
  ).rows[0].n;
  assert.ok(refs > 0 && refs === count, "revision links do not resolve");
  return { objects: entries.length, refs, bytes };
}
