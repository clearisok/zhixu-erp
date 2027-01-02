// Run as an independent one-off app container. Never execute a rollout here.
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import pg from "pg";
import { withCostMaintenance } from "../../dist/server/server/cost/lock.js";
import { requestKey } from "../../dist/server/server/cost/receipts.js";
import { assertJuntoBuild, juntoHost } from "../../dist/server/server/local-edition/junto.js";

const revision = process.env.WEAVEOPS_REVISION;
const [option, id, ...extra] = process.argv.slice(2);
const json = path => JSON.parse(readFileSync(path, "utf8"));
const pool = new pg.Pool({
  host: "/run/next-pg", port: 5432, database: "weaveops", user: "quote_trial",
  application_name: "weaveops_cost_maintenance", max: 1, connectionTimeoutMillis: 8000,
});
const input = createInterface({ input: process.stdin, output: process.stdout });
async function confirm(expected, signal) {
  if (await input.question(expected + " > ", { signal }) !== expected)
    throw Error("cancelled");
}
try {
  if (!process.stdin.isTTY || process.env.WEAVEOPS_NEXT_COSTING !== "1" ||
      (option !== undefined && (option !== "--confirm-stopped" || !requestKey.test(id) || extra.length)))
    throw Error("wrong_target");
  assertJuntoBuild(json("dist/client/build-info.json"), revision);
  const marker = json("/state/next/ready.json");
  const { rows: [install] } = await pool.query(
    "SELECT install_id FROM public.wo_edition_install WHERE singleton AND inet_server_addr() IS NULL AND current_setting('listen_addresses')=''");
  if (marker.target !== juntoHost || !install || marker.id !== install.install_id) throw Error("wrong_install");
  if (id) await confirm("worker-stopped-and-reader-idle " + id, AbortSignal.timeout(60000));
  await withCostMaintenance(pool, "/cost-history/zhixu", async verify => {
    const signal = AbortSignal.timeout(15 * 60_000);
    const lost = new AbortController();
    const check = setInterval(async () => {
      try { await verify(); } catch { lost.abort(); }
    }, 5000);
    try {
      const active = AbortSignal.any([signal, lost.signal]);
      await confirm("exclusive-window-and-reader-idle", active);
      await verify();
      console.log("Admission closed. Keep this process running through external readiness and version checks.");
      await confirm("verified-ready " + revision, active);
    } finally { clearInterval(check); }
  }, { confirmedOrphan: id });
  console.log("Verified. Admission released.");
} catch {
  console.error("STOP. Maintenance guard unavailable or interrupted. Do not proceed. Check outstanding tasks and the reader.");
  process.exitCode = 1;
} finally {
  input.close();
  await pool.end();
}
