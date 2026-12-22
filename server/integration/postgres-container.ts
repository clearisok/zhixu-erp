import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import pg from "pg";
import { startPrivateTestCluster } from "./postgres-socket.js";

const execFileAsync = promisify(execFile);
const { Pool } = pg;

export type DisposablePostgres = {
  driver: "docker" | "socket";
  containerName: string;
  restoreCopy(
    source: string,
    target: string,
    options?: { requiredTable?: string; noOwner?: boolean },
  ): Promise<string>;
  adminUrl: string;
  createDatabase(label: string): Promise<string>;
  stop(): Promise<void>;
};

async function docker(arguments_: string[]): Promise<string> {
  const { stdout } = await execFileAsync("docker", arguments_, {
    encoding: "utf8",
    timeout: 120_000,
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
  });
  return stdout.trim();
}

async function waitForReady(
  containerName: string,
  adminUrl: string,
): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const pool = new Pool({
      connectionString: adminUrl,
      max: 1,
      connectionTimeoutMillis: 1_000,
    });
    try {
      await docker([
        "exec",
        containerName,
        "pg_isready",
        "-U",
        "postgres",
        "-d",
        "postgres",
      ]);
      await pool.query("SELECT 1");
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    } finally {
      await pool.end().catch(() => undefined);
    }
  }
  throw new Error("Disposable PostgreSQL container did not become ready");
}

type Provider = Pick<DisposablePostgres, "adminUrl" | "stop"> & {
  dumpDirectory: string;
  archive(cmd: "pg_dump" | "pg_restore", args: string[]): Promise<string>;
  digest(path: string): Promise<string>;
};

function fixture(
  containerName: string,
  driver: DisposablePostgres["driver"],
  provider: Provider,
): DisposablePostgres {
  const created = new Map<string, string>();
  const reserved = new Set<string>();
  const { adminUrl } = provider;
  return {
    containerName,
    driver,
    adminUrl,
    async createDatabase(label) {
      const safe = label
        .replace(/[^a-z0-9]/gi, "_")
        .toLowerCase()
        .slice(0, 45);
      const databaseName =
        "zhixu_it_" + safe + "_" + randomBytes(4).toString("hex");
      const pool = new Pool({ connectionString: adminUrl, max: 1 });
      try {
        await pool.query('CREATE DATABASE "' + databaseName + '"');
      } finally {
        await pool.end();
      }
      const url = new URL(adminUrl);
      url.pathname = "/" + databaseName;
      created.set(databaseName, url.href);
      return url.href;
    },
    async restoreCopy(source, target, options = {}) {
      const url = created.get(target);
      if (
        source === target ||
        !created.has(source) ||
        !url ||
        reserved.has(target)
      )
        throw new Error(
          "Restore requires two distinct databases in this test fixture and an unused target",
        );
      reserved.add(target);
      const pool = new Pool({ connectionString: url, max: 1 });
      try {
        const { rowCount } = await pool.query(
          `SELECT 1 WHERE
            EXISTS (SELECT FROM pg_namespace WHERE nspname NOT IN ('pg_catalog','information_schema','pg_toast','public')
                    AND nspname !~ '^pg_(toast_)?temp_') OR
            EXISTS (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace) OR
            EXISTS (SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace) OR
            EXISTS (SELECT FROM pg_type WHERE typnamespace='public'::regnamespace) OR
            EXISTS (SELECT FROM pg_largeobject_metadata)`,
        );
        if (rowCount) throw new Error("Restore requires a fresh empty target");
      } finally {
        await pool.end();
      }
      const file =
        provider.dumpDirectory +
        "/fixture-" +
        randomBytes(8).toString("hex") +
        ".dump";
      await provider.archive("pg_dump", [
        "-U",
        "postgres",
        "-d",
        source,
        "--format=custom",
        "--file",
        file,
      ]);
      const checksum = await provider.digest(file);
      if (!/^[a-f0-9]{64}$/u.test(checksum))
        throw new Error("Invalid custom dump digest");
      const entries = await provider.archive("pg_restore", ["--list", file]);
      if (
        options.requiredTable &&
        !entries.includes(" TABLE public " + options.requiredTable + " ")
      )
        throw new Error("Missing required table in custom dump");
      await provider.archive("pg_restore", [
        "-U",
        "postgres",
        "--exit-on-error",
        ...(options.noOwner ? ["--no-owner"] : []),
        "--dbname",
        target,
        file,
      ]);
      if ((await provider.digest(file)) !== checksum)
        throw new Error("Custom dump changed during restore");
      return checksum;
    },
    stop: provider.stop,
  };
}

export async function startDisposablePostgres(): Promise<DisposablePostgres> {
  const suffix = randomBytes(6).toString("hex");
  const containerName = `zhixu-pg-it-${suffix}`;
  const bin = process.env.WEAVEOPS_TEST_PG_BIN;
  const client = process.env.WEAVEOPS_TEST_PG_CLIENT_BIN;
  if (bin !== undefined || client !== undefined) {
    if (!bin)
      throw new Error("Specify an absolute WEAVEOPS_TEST_PG_BIN directory");
    return fixture(
      containerName,
      "socket",
      await startPrivateTestCluster(bin, client ?? bin),
    );
  }
  const password = `test-${suffix}`;
  let started = false;

  try {
    await docker([
      "run",
      "--rm",
      "--detach",
      "--name",
      containerName,
      "--env",
      `POSTGRES_PASSWORD=${password}`,
      "--env",
      "POSTGRES_DB=postgres",
      "--tmpfs",
      "/var/lib/postgresql/data",
      "--publish",
      "127.0.0.1::5432",
      "postgres:16-alpine",
    ]);
    started = true;
    const portOutput = await docker(["port", containerName, "5432/tcp"]);
    const port = portOutput.match(/:(\d+)$/)?.[1];
    if (!port)
      throw new Error(
        `Could not determine disposable PostgreSQL port: ${portOutput}`,
      );
    const adminUrl = `postgresql://postgres:${password}@127.0.0.1:${port}/postgres`;
    await waitForReady(containerName, adminUrl);

    return fixture(containerName, "docker", {
      adminUrl,
      dumpDirectory: "/tmp",
      archive: (cmd, args) => docker(["exec", containerName, cmd, ...args]),
      digest: async (path) =>
        (await docker(["exec", containerName, "sha256sum", path])).split(
          " ",
        )[0],
      async stop() {
        await docker(["rm", "--force", containerName]);
      },
    });
  } catch (error) {
    if (started) {
      await docker(["rm", "--force", containerName]).catch(() => undefined);
    }
    throw error;
  }
}
