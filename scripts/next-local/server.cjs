/* eslint-disable @typescript-eslint/no-require-imports -- Node CJS bootstrap loads TypeScript through tsx. */
const { resolve, join } = require("node:path"),
  fs = require("node:fs"),
  crypto = require("node:crypto");
const http = require("node:http");
const dir = resolve("../Weaveops-Next-Local"),
  src = resolve("server");
const m = (name) => require(join(src, name + ".ts"));
const pg = require("pg"),
  { createApp } = m("app");
const pool = new pg.Pool({
  host: join(dir, "socket"),
  user: "postgres",
  database: "weaveops_next",
});
const base = "http://127.0.0.1:3196";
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
      displayName: "本地演示",
      password: fs.readFileSync(join(dir, "access.txt"), "utf8").trim(),
    });
    await require("./seed.cjs")({ pool, m, storage });
    await pool.query(
      "CREATE TABLE next_ready(created_at timestamptz default now())",
    );
  }
  await pool.query("SELECT 1 FROM next_ready LIMIT 1");
  process.env.WEAVEOPS_FX_LEDGER ??= "1";
  const app = createApp({
    pool,
    localCargo: true,
    attachmentStorage: storage,
    allowedOrigins: [base],
    security: { secureCookies: false, sessionTtlSeconds: 43200 },
    staticDirectory: resolve("dist/client"),
  });
  const server = http.createServer((req, res) => {
    if (req.headers.host !== "127.0.0.1:3196") {
      res.writeHead(403);
      return res.end();
    }
    if (req.url === "/__next_ready") {
      res.writeHead(200, {
        "Content-Type": "text/plain",
        "Cache-Control": "no-store",
      });
      return res.end("weaveops-next-local");
    }
    app(req, res);
  });
  server.listen(3196, "127.0.0.1", () =>
    console.log("Weaveops 本地演示已就绪 " + base + "/workbench"),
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
