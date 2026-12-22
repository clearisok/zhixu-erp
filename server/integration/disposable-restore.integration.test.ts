import test from "node:test";
import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import pg from "pg";
import { startDisposablePostgres } from "./postgres-container.js";

test("only fresh local fixture databases may receive an integrity checked custom dump", async () => {
  const db = await startDisposablePostgres();
  let socket: string | null = null;
  try {
    const source = await db.createDatabase("source");
    const target = await db.createDatabase("target");
    const sourceName = new URL(source).pathname.slice(1);
    const targetName = new URL(target).pathname.slice(1);
    const src = new pg.Pool({ connectionString: source });
    const dest = new pg.Pool({ connectionString: target });
    try {
      if (process.env.WEAVEOPS_TEST_PG_BIN) {
        assert.equal(db.driver, "socket");
        socket = new URL(source).searchParams.get("host");
        assert.ok(socket);
        const { rows } = await src.query(
          "SELECT current_setting('unix_socket_directories') AS dir, inet_server_addr() AS addr, current_setting('listen_addresses') AS listeners",
        );
        assert.deepEqual(rows, [{ dir: socket, addr: null, listeners: "" }]);
      } else assert.equal(db.driver, "docker");
      await src.query(
        "CREATE TABLE receipts (value integer); INSERT INTO receipts VALUES (7)",
      );
      await dest.query(
        "CREATE TABLE preserved (value integer); INSERT INTO preserved VALUES (8)",
      );
      await assert.rejects(db.restoreCopy(sourceName, sourceName), /distinct/);
      await assert.rejects(db.restoreCopy("postgres", targetName), /distinct/);
      await assert.rejects(db.restoreCopy(sourceName, "postgres"), /distinct/);
      await assert.rejects(
        db.restoreCopy(sourceName, targetName),
        /empty target/,
      );
      assert.deepEqual((await dest.query("SELECT * FROM preserved")).rows, [
        { value: 8 },
      ]);
      const missing = new URL(
        await db.createDatabase("missing"),
      ).pathname.slice(1);
      await assert.rejects(
        db.restoreCopy(sourceName, missing, { requiredTable: "missing" }),
        /Missing required table/,
      );
      const scoped = await db.createDatabase("other_schema");
      const other = new pg.Pool({ connectionString: scoped });
      try {
        await other.query("CREATE SCHEMA retained");
        await assert.rejects(
          db.restoreCopy(sourceName, new URL(scoped).pathname.slice(1)),
          /empty target/,
        );
      } finally {
        await other.end();
      }
      const fresh = await db.createDatabase("fresh");
      const name = new URL(fresh).pathname.slice(1);
      assert.match(
        await db.restoreCopy(sourceName, name, { requiredTable: "receipts" }),
        /^[a-f0-9]{64}$/,
      );
      await assert.rejects(db.restoreCopy(sourceName, name), /unused/);
      const copy = new pg.Pool({ connectionString: fresh });
      try {
        assert.deepEqual((await copy.query("SELECT * FROM receipts")).rows, [
          { value: 7 },
        ]);
      } finally {
        await copy.end();
      }
    } finally {
      await Promise.all([src.end(), dest.end()]);
    }
  } finally {
    await db.stop();
  }
  if (socket) await assert.rejects(access(socket), { code: "ENOENT" });
});
