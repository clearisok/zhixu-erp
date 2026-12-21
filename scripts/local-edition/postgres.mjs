import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  exists,
  readText,
  privatePath,
  requireCondition,
  LocalError,
} from "./private-files.mjs";

const exec = promisify(execFile);
export const environment = (root) => ({
  PATH: "/usr/bin:/bin",
  LANG: "C",
  LC_ALL: "C",
  HOME: root,
  TZ: "Asia/Shanghai",
});

export async function processName(pid) {
  requireCondition(Number.isSafeInteger(pid) && pid > 1, "进程标识无效。");
  try {
    const info = await exec(
      "/bin/ps",
      ["-ww", "-p", String(pid), "-o", "command="],
      { timeout: 3000 },
    );
    return info.stdout.trim();
  } catch (error) {
    if (error.code === 1) return null;
    throw error;
  }
}

export function postgresTools(root) {
  const server = join(root, "runtime", "pg", "bin");
  const tools = join(root, "runtime", "client", "pginstall", "bin");
  const env = environment(root);
  async function run(bin, cmd, args, timeout = 120000) {
    try {
      return (
        await exec(join(bin, cmd), args, {
          cwd: root,
          env,
          timeout,
          encoding: "utf8",
          maxBuffer: 1024 * 1024,
        })
      ).stdout.trim();
    } catch (error) {
      if (cmd === "pg_ctl" && args.includes("status") && error.code === 3)
        return "";
      // Never return SQL, credentials, process environments or database log lines.
      throw new LocalError(
        "数据库工具 " + cmd + " 未完成，请检查本机运行记录并保留原目录。",
      );
    }
  }
  const client = (cmd, args) => run(tools, cmd, args, 300000);
  function database(folder, id) {
    const data = join(folder, "data"),
      socket = join(folder, "socket");
    const ctl = (...args) =>
      run(server, "pg_ctl", ["-D", data, "-w", "-t", "60", ...args]);
    async function preflight() {
      for (const dir of [folder, data, socket]) await privatePath(dir, true);
      requireCondition(
        Buffer.byteLength(join(socket, ".s.PGSQL.5432")) < 103,
        "本机数据库目录过长。",
      );
      requireCondition(
        (await readText(join(data, "PG_VERSION"))).trim() === "16",
        "要求 PostgreSQL 16。",
      );
      for (const file of [
        "postgresql.conf",
        "pg_hba.conf",
        "postgresql.auto.conf",
        "pg_ident.conf",
      ])
        await privatePath(join(data, file));
      const expected = {
        data_directory: data,
        listen_addresses: "",
        unix_socket_directories: socket,
        port: "5432",
        unix_socket_permissions: String(0o700),
        config_file: join(data, "postgresql.conf"),
        hba_file: join(data, "pg_hba.conf"),
        ident_file: join(data, "pg_ident.conf"),
      };
      await Promise.all(
        Object.entries(expected).map(async ([key, value]) => {
          const actual = await run(server, "postgres", ["-D", data, "-C", key]);
          requireCondition(actual === value, "数据库实例配置不符，拒绝启动。");
        }),
      );
    }
    async function live() {
      if (!(await ctl("status"))) return false;
      const lines = (await readText(join(data, "postmaster.pid"))).split("\n");
      requireCondition(
        lines[1] === data &&
          lines[3] === "5432" &&
          lines[4] === socket &&
          lines[5] === "" &&
          (await processName(Number(lines[0]))) ===
            join(server, "postgres") + " -D " + data,
        "数据库进程与本机副本不一致，已停止操作。",
      );
      const sql =
        "BEGIN READ ONLY; SELECT json_build_array(current_database(),current_setting('data_directory')," +
        "current_setting('listen_addresses'),current_setting('unix_socket_directories'),inet_server_addr() IS NULL," +
        "pg_is_in_recovery(),install_id) FROM public.wo_edition_install WHERE singleton; ROLLBACK;";
      const current = await client("psql", [
        "-X",
        "-qAtw",
        "-h",
        socket,
        "-U",
        "postgres",
        "-p",
        "5432",
        "-d",
        "weaveops",
        "-v",
        "ON_ERROR_STOP=1",
        "-c",
        sql,
      ]);
      requireCondition(
        JSON.stringify(JSON.parse(current)) ===
          JSON.stringify(["weaveops", data, "", socket, true, false, id]),
        "数据库身份核对失败。",
      );
      return true;
    }
    async function start() {
      if (await live()) return false;
      await preflight();
      const log = join(folder, "database.log");
      if (await exists(log)) await privatePath(log);
      await ctl("start", "-l", log);
      requireCondition(await live(), "本机数据库未就绪。");
      return true;
    }
    async function stop() {
      if (await live()) await ctl("stop", "-m", "fast");
      requireCondition(!(await live()), "数据库尚未停止。");
    }
    return { live, start, stop };
  }
  return { database, client };
}
