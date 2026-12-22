// Explicit test-only alternative for hosts without Docker. Never attaches to an existing database.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFile,
  lstat,
  mkdtemp,
  readFile,
  realpath,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import pg from "pg";

const run = promisify(execFile);

export async function startPrivateTestCluster(server: string, client: string) {
  if (
    !isAbsolute(server) ||
    !isAbsolute(client) ||
    !process.getuid ||
    process.getuid() === 0
  )
    throw new Error(
      "Use absolute PostgreSQL 16 binary directories as an unprivileged POSIX user",
    );
  const root = await mkdtemp(join(await realpath(tmpdir()), "wo-it-"));
  const data = join(root, "data");
  const owner = await lstat(root);
  if (
    !owner.isDirectory() ||
    owner.uid !== process.getuid() ||
    (owner.mode & 0o077) !== 0
  )
    throw new Error("Disposable directory is not private");
  const env: NodeJS.ProcessEnv = {
    HOME: root,
    LC_ALL: "C",
    PATH: "/usr/bin:/bin",
    NODE_ENV: "test",
  };
  const tool = async (dir: string, name: string, args: string[]) =>
    (
      await run(join(dir, name), args, {
        env,
        cwd: root,
        timeout: 120_000,
        encoding: "utf8",
        maxBuffer: 16 * 1024 * 1024,
      })
    ).stdout.trim();
  const ctl = (...args: string[]) =>
    tool(server, "pg_ctl", ["-D", data, "-w", "-t", "45", ...args]);
  let started = false;
  let launching = false;
  let stopped = false;

  async function stop() {
    if (stopped) return;
    const current = await lstat(root);
    if (
      current.dev !== owner.dev ||
      current.ino !== owner.ino ||
      !current.isDirectory()
    )
      throw new Error("Test cluster path has changed");
    if (started) await ctl("stop", "-m", "fast");
    // Preserve the cluster if pg_ctl itself could not confirm which server was launched.
    if (!launching) await rm(root, { recursive: true });
    stopped = true;
  }
  try {
    if (
      Buffer.byteLength(join(root, ".s.PGSQL.5432")) >= 103 ||
      /['\\,\n\r]/u.test(root)
    )
      throw new Error(
        "Use a short, simple private temporary path for PostgreSQL",
      );
    for (const [directory, name] of [
      [server, "postgres"],
      [server, "pg_ctl"],
      [server, "initdb"],
      [client, "pg_dump"],
      [client, "pg_restore"],
    ]) {
      if (
        !(await tool(directory, name, ["--version"])).includes(
          "(PostgreSQL) 16.",
        )
      )
        throw new Error("The test suite requires PostgreSQL 16");
    }
    await tool(server, "initdb", [
      "-D",
      data,
      "-U",
      "postgres",
      "--locale=C",
      "--encoding=UTF8",
      "--auth-local=trust",
      "--auth-host=reject",
      "--no-sync",
    ]);
    await appendFile(
      join(data, "postgresql.conf"),
      "\nlisten_addresses = ''\nport = 5432\nunix_socket_permissions = 0700\nunix_socket_directories = '" +
        root +
        "'\n",
    );
    launching = true;
    await ctl("start", "-l", join(root, "postgres.log"));
    started = true;
    launching = false;
    const adminUrl =
      "postgresql://postgres@127.0.0.1:5432/postgres?host=" +
      encodeURIComponent(root);
    const pool = new pg.Pool({
      connectionString: adminUrl,
      max: 1,
      connectionTimeoutMillis: 3000,
    });
    try {
      const result = await pool.query(
        "SELECT current_setting('data_directory') dir, current_setting('listen_addresses') listeners, inet_server_addr() addr, current_setting('server_version_num') version",
      );
      const { dir, listeners, addr, version } = result.rows[0];
      if (
        dir !== data ||
        listeners !== "" ||
        addr !== null ||
        !/^16\d{4}$/u.test(version)
      )
        throw new Error("Test cluster identity mismatch");
    } finally {
      await pool.end();
    }
    return {
      adminUrl,
      stop,
      dumpDirectory: root,
      async digest(file: string) {
        return createHash("sha256")
          .update(await readFile(file))
          .digest("hex");
      },
      async archive(cmd: "pg_dump" | "pg_restore", args: string[]) {
        return tool(client, cmd, ["--host", root, "--port", "5432", ...args]);
      },
    };
  } catch (error) {
    await stop();
    throw error;
  }
}
