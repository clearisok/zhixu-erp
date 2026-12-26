/** Run explicitly against a selected Next database. Output is aggregate by
 * default. --details is for a private reconciliation file, never a public log. */
import pg from "pg";
import { inventory } from "../server/quotes/fx-ledger/inventory.js";
async function run() {
  if (!process.env.DATABASE_URL && !process.env.PGDATABASE) throw Error("Provide an explicit Next database");
  const pool = new pg.Pool({
    max: 1,
    connectionString: process.env.DATABASE_URL,
    options: "-c default_transaction_read_only=on",
  });
  try {
    process.stdout.write(JSON.stringify(await inventory(pool, process.argv.includes("--details"))) + "\n");
  } finally {
    await pool.end();
  }
}
run().catch((e) => {
  console.error("FX audit failed", e.code ?? "invalid configuration or unmatched projection");
  process.exitCode = 1;
});
