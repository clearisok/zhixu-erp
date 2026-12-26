/* eslint-disable @typescript-eslint/no-require-imports -- Node CJS bootstrap loads TypeScript through tsx. */
const { resolve, join } = require("node:path"),
  fs = require("node:fs"),
  crypto = require("node:crypto");
const http = require("node:http");
const trial = process.argv.includes("--cost-trial");
const home = process.env.WEAVEOPS_COST_HOME;
if (trial && !home) throw new Error("Missing private WEAVEOPS_COST_HOME");
const dir = trial ? join(home, "next") : resolve("../Weaveops-Next-Local"),
  src = resolve("server");
const m = (name) => require(join(src, name + ".ts"));
const pg = require("pg"),
  { createApp } = m("app");
const pool = new pg.Pool({
  host: join(dir, "socket"),
  user: "postgres",
  database: "weaveops_next",
});
const port = trial ? 3217 : 3196;
const host = "127.0.0.1:" + port;
const base = "http://" + host;
const file = (k) =>
  join(dir, "attachments", crypto.createHash("sha256").update(k).digest("hex"));
const storage = {
  provider: "local",
  container: "weaveops-demo",
  async put(k, b) {
    await fs.promises.writeFile(file(k), b);
    return this.head(k);
  },
  async head(k) {
    if (!fs.existsSync(file(k))) return null;
    const b = await fs.promises.readFile(file(k));
    return {
      byteSize: b.length,
      sha256: crypto.createHash("sha256").update(b).digest("hex"),
    };
  },
  async get(k) {
    return fs.existsSync(file(k)) ? fs.createReadStream(file(k)) : null;
  },
  async remove(k) {
    await fs.promises.unlink(file(k));
  },
};
(async () => {
  // Cost acceptance uses a private, read-only extract of the synchronised
  // directory. An empty trial DB must never trigger a remote search.
  async function costDirectory() {
    const path = join(dir, "cost-directory.json");
    if (!fs.existsSync(path)) return [];
    const stat = await fs.promises.lstat(path);
    if (!stat.isFile() || stat.uid !== process.getuid() || stat.size > 4_000_000)
      throw new Error("Invalid trial cost directory");
    const rows = JSON.parse(await fs.promises.readFile(path, "utf8"));
    if (!Array.isArray(rows)) throw new Error("Invalid trial cost rows");
    return rows.map((row) => ({
      style: String(row.style ?? row.GoodsDesc ?? ""),
      factory: String(row.factory ?? row.InsideOrderNo ?? ""),
      quantity: row.quantity ?? row.Num,
    }));
  }
  const costing = trial
    ? m("cost/routes").createCosting(home, undefined, true, costDirectory)
    : undefined;
  const admin = new pg.Pool({
    host: join(dir, "socket"),
    user: "postgres",
    database: "postgres",
  });
  if (
    !(
      await admin.query(
        "SELECT 1 FROM pg_database WHERE datname='weaveops_next'",
      )
    ).rowCount
  )
    await admin.query("CREATE DATABASE weaveops_next");
  await admin.end();
  await m("db/migration-runner").runMigrations(
    pool,
    resolve("database/migrations"),
  );
  await pool.query(fs.readFileSync(join(__dirname, "cargo.sql"), "utf8"));
  await m("auth/permissions").synchronizePermissionCatalog(pool);
  if (!(await pool.query("select 1 from app_users limit 1")).rowCount) {
    if (!fs.existsSync(join(dir, "access.txt")))
      fs.writeFileSync(
        join(dir, "access.txt"),
        crypto.randomBytes(12).toString("base64url"),
        { mode: 0o600, flag: "wx" },
      );
    await m("auth/bootstrap").bootstrapAdmin(pool, {
      username: "demo",
      displayName: trial ? "本机验收" : "本地演示",
      password: fs.readFileSync(join(dir, "access.txt"), "utf8").trim(),
    });
    if (!trial) await require("./seed.cjs")({ pool, m, storage });
    await pool.query(
      "CREATE TABLE next_ready(created_at timestamptz default now())",
    );
  }
  await pool.query("SELECT 1 FROM next_ready LIMIT 1");
  process.env.WEAVEOPS_FX_LEDGER ??= "1";
  const app = createApp({
    pool,
    costing,
    localCargo: true,
    attachmentStorage: storage,
    allowedOrigins: [base],
    security: {
      secureCookies: false,
      sessionTtlSeconds: 43200,
      cookieScope: trial ? "trial217" : undefined,
    },
    staticDirectory: resolve("dist/client"),
  });
  const server = http.createServer((req, res) => {
    if (req.headers.host !== host) {
      res.writeHead(403);
      return res.end();
    }
    if (req.url === "/__next_ready") {
      res.writeHead(200, {
        "Content-Type": "text/plain",
        "Cache-Control": "no-store",
      });
      return res.end(trial ? "weaveops-next-cost" : "weaveops-next-local");
    }
    app(req, res);
  });
  server.listen(port, "127.0.0.1", () =>
    console.log(
      trial
        ? "织序本机验收已就绪 " + base + "/costing"
        : "Weaveops 本地演示已就绪 " + base + "/workbench",
    ),
  );
  for (const s of ["SIGTERM", "SIGINT", "SIGHUP"])
    process.once(s, () => {
      server.close(() => pool.end());
      server.closeIdleConnections();
    });
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
