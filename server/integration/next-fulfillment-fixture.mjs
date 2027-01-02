import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import pg from "pg";
import { startDisposablePostgres } from "./postgres-container.ts";
import { createApp } from "../app.ts";
import { MemoryAttachmentStorage } from "../attachments/storage.ts";
import { bootstrapAdmin } from "../auth/bootstrap.ts";
import { synchronizePermissionCatalog } from "../auth/permissions.ts";
import { runMigrations } from "../db/migration-runner.ts";
import seed from "../../scripts/next-local/seed.cjs";

// Synthetic grants deliberately separate the four jobs. No production role is modified.
const read = ["order.view", "style_progress.read"];
const roles = {
  follow: [...read, "schedule.view"],
  buyer: [...read, "style_progress.edit", "style_progress.view_history"],
  planner: [...read, "schedule.view", "schedule.edit"],
  finance: [
    "order.view",
    "schedule.view",
    "closing.view",
    "commercial.sale.view",
    "commercial.labor.view",
    "quote.view",
    "quote.cost.view",
  ],
};
const require = createRequire(import.meta.url);
export const day = (offset = 0) =>
  new Date(Date.now() + offset * 86400000 + 8 * 3600000)
    .toISOString()
    .slice(0, 10);

export async function startFulfillment(t, { withUi = false, cookieScope } = {}) {
  const db = await startDisposablePostgres();
  const pool = new pg.Pool({
    connectionString: await db.createDatabase("next_fulfillment"),
  });
  const storage = new MemoryAttachmentStorage();
  const servers = [];
  t.after(async () => {
    for (const server of servers) {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    }
    try {
      await pool.end();
    } finally {
      await db.stop();
    }
  });
  await runMigrations(pool, resolve("database/migrations"));
  await pool.query(await readFile("scripts/next-local/cargo.sql", "utf8"));
  await synchronizePermissionCatalog(pool);
  await bootstrapAdmin(pool, {
    username: "demo",
    displayName: "演练准备",
    password: randomUUID(),
  });
  await seed({
    pool,
    storage,
    m: (name) => require(resolve("server", name + ".ts")),
  });
  const passwords = new Map();
  for (const [job, grants] of Object.entries(roles)) {
    const name = "drill-" + job;
    const password = randomUUID();
    passwords.set(job, password);
    await pool.query("INSERT INTO app_roles(id,name) VALUES($1,$1)", [name]);
    const {
      rows: [user],
    } = await pool.query(
      "INSERT INTO app_users(username,password_hash,display_name,role) VALUES ($1,crypt($2,gen_salt('bf',10)),$1,'viewer') RETURNING id",
      [name, password],
    );
    await pool.query("INSERT INTO app_user_roles VALUES ($1,$2)", [
      user.id,
      name,
    ]);
    await pool.query(
      "INSERT INTO app_role_permissions SELECT $1,unnest($2::text[])",
      [name, grants],
    );
  }
  const orders = (
    await pool.query(
      "SELECT sales_contract_no AS contract,sales_order_id AS id FROM ainuoke_sales_order_contract_mirrors",
    )
  ).rows;
  const id = (contract) => orders.find((row) => row.contract === contract).id;
  async function serve(mode, localEdition, toolbox) {
    const allowedOrigins = [];
    const server = createServer(
      createApp({
        pool,
        localCargo: true,
        toolbox,
        localEdition,
        attachmentStorage: storage,
        orderCommandMode: mode,
        allowedOrigins,
        security: { secureCookies: cookieScope === "junto-next", sessionTtlSeconds: 3600, cookieScope },
        ...(withUi ? { staticDirectory: resolve("dist/client") } : {}),
      }),
    );
    await new Promise((done, reject) =>
      server.once("error", reject).listen(0, "127.0.0.1", done),
    );
    servers.push(server);
    const origin = "http://127.0.0.1:" + server.address().port;
    allowedOrigins.push(origin);
    return origin;
  }
  const origin = await serve("enabled");
  const sessions = new Map();
  async function login(job, base = origin) {
    assert.ok(passwords.has(job));
    const res = await fetch(base + "/api/v1/auth/login", {
      method: "POST",
      headers: {
        Origin: base,
        "Content-Type": "application/json",
        "X-Zhixu-Request": "1",
      },
      body: JSON.stringify({
        username: "drill-" + job,
        password: passwords.get(job),
      }),
    });
    assert.equal(res.status, 200);
    return res.headers.get("set-cookie").split(";")[0];
  }
  async function request(job, path, body, status = 200, base = origin) {
    const sessionKey = base + "/" + job;
    if (!sessions.has(sessionKey))
      sessions.set(sessionKey, await login(job, base));
    const res = await fetch(base + "/api/v1/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        Cookie: sessions.get(sessionKey),
        Origin: base,
        "Content-Type": "application/json",
        "X-Zhixu-Request": "1",
      },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    assert.equal(
      res.status,
      status,
      [job, path, data.error?.code, data.error?.message].join(" "),
    );
    return data;
  }
  return {
    origin,
    login,
    request,
    serve,
    pool,
    storage,
    primary: id("DEMO-670"),
    secondary: id("DEMO-222"),
  };
}
