import { randomBytes } from "node:crypto";
import { mkdir, readdir, rename } from "node:fs/promises";
import { join } from "node:path";
import {
  digest,
  exists,
  inventory,
  privateDirectory,
  privatePath,
  readText,
  requireCondition,
  verifyMarker,
  writeNew,
} from "./private-files.mjs";

const backupId = /^\d{8}T\d{9}Z-(edition|trial[1-9]\d{0,2})-[a-f0-9]{10}$/;
const format = "weaveops-stopped-copy-v1";

export function instancePort(name) {
  if (name === "edition") return 3217;
  requireCondition(
    /^trial[1-9]\d{0,2}$/.test(name),
    "只能操作已配置的本机副本或独立演练目录。",
  );
  return 3280 + Number(name.slice(5));
}

function summary(manifest) {
  return {
    id: manifest.id,
    source: manifest.source,
    created: manifest.created,
    files: manifest.entries.filter((row) => !row.folder).length,
    bytes: manifest.entries.reduce((sum, row) => sum + (row.bytes ?? 0), 0),
    revision: manifest.revision,
  };
}

// Check a cold cluster, including every PostgreSQL data page. No server is launched here.
export async function verifyStopped(folder, runClient) {
  const data = join(folder, "data");
  await privatePath(data, true);
  requireCondition(
    !(await exists(join(data, "postmaster.pid"))) &&
      (await readText(join(data, "PG_VERSION"))).trim() === "16",
    "请先安全停止 PostgreSQL 16。",
  );
  const state = await runClient("pg_controldata", ["-D", data]);
  requireCondition(
    /^Database cluster state:\s+shut down\s*$/m.test(state) &&
      /^Data page checksum version:\s+1\s*$/m.test(state),
    "数据库没有正常停机，或未启用数据页校验。",
  );
  const result = await runClient("pg_checksums", ["--check", "-D", data]);
  requireCondition(
    /^Bad checksums:\s+0\s*$/m.test(result) &&
      /^Blocks scanned:\s+[1-9]\d*\s*$/m.test(result),
    "数据库页校验未通过。",
  );
}

async function validate(root, id, runClient) {
  const match = backupId.exec(id);
  requireCondition(match, "备份编号无效。");
  const backups = join(root, "backups"),
    folder = join(backups, id);
  await privatePath(backups, true);
  await privatePath(folder, true);
  const data = join(folder, "copy");
  const raw = await readText(join(folder, "manifest.json"));
  requireCondition(
    digest(raw) === (await readText(join(folder, "COMPLETE"))).trim(),
    "备份清单校验失败。",
  );
  const manifest = JSON.parse(raw);
  const marker = await verifyMarker(data);
  requireCondition(
    manifest.format === format &&
      manifest.id === id &&
      manifest.source === match[1] &&
      manifest.install === marker.id &&
      /^[0-9a-f]{40}$/.test(manifest.revision),
    "备份标识不匹配。",
  );
  requireCondition(
    JSON.stringify((await readdir(data)).sort()) ===
      JSON.stringify(
        manifest.entries
          .filter((row) => !row.name.includes("/"))
          .map((row) => row.name),
      ),
    "备份中有清单外文件。",
  );
  await verifyStopped(data, runClient);
  requireCondition(
    JSON.stringify(await inventory(data)) === JSON.stringify(manifest.entries),
    "备份包含缺失、增加或损坏的文件。",
  );
  return { manifest, data };
}

export async function verifyBackup(root, id, runClient) {
  return summary((await validate(root, id, runClient)).manifest);
}

export async function makeBackup(root, source, revision, runClient) {
  instancePort(source);
  requireCondition(/^[0-9a-f]{40}$/.test(revision), "缺少构建版本。");
  const original = join(root, source);
  const marker = await verifyMarker(original);
  await verifyStopped(original, runClient);
  const created = new Date().toISOString();
  const id =
    created.replace(/[-:.]/g, "") +
    "-" +
    source +
    "-" +
    randomBytes(5).toString("hex");
  const backups = join(root, "backups");
  await privateDirectory(backups);
  const folder = join(backups, id),
    copy = join(folder, "copy");
  await mkdir(folder, { mode: 0o700 });
  await mkdir(copy, { mode: 0o700 });
  const entries = await inventory(original, copy);
  requireCondition(
    !(await exists(join(original, "data", "postmaster.pid"))),
    "备份期间数据库已启动，请重做。",
  );
  const raw = JSON.stringify({
    format,
    id,
    source,
    revision,
    created,
    install: marker.id,
    entries,
  });
  await writeNew(join(folder, "manifest.json"), raw);
  // Complete is published only after reading back the entire copied tree.
  await verifyMarker(copy);
  await verifyStopped(copy, runClient);
  requireCondition(
    JSON.stringify(await inventory(copy)) === JSON.stringify(entries) &&
      (await readText(join(folder, "manifest.json"))) === raw,
    "备份回读校验失败，未标记为完成。",
  );
  await writeNew(join(folder, "COMPLETE"), digest(raw) + "\n");
  return summary(JSON.parse(raw));
}

// Deliberately no option for restoring over the working directory.
export async function restoreDrill(root, id, name, runClient) {
  instancePort(name);
  requireCondition(name !== "edition", "恢复只可使用新的演练目录。");
  const target = join(root, name);
  requireCondition(
    !(await exists(target)),
    "目标已经存在，请换一个新的演练编号。",
  );
  const { data, manifest } = await validate(root, id, runClient);
  requireCondition(name !== manifest.source, "演练目录不能是备份来源。");
  await mkdir(target, { mode: 0o700 });
  // Until the final mkdir, the controller cannot start this copy.
  requireCondition(
    JSON.stringify(await inventory(data, target)) ===
      JSON.stringify(manifest.entries) &&
      JSON.stringify(await inventory(target)) ===
        JSON.stringify(manifest.entries),
    "恢复前后文件不一致，已保留现场。",
  );
  const config = join(target, "data", "postgresql.conf");
  const before = await readText(config);
  const socketSetting = (n) =>
    "unix_socket_directories = '" +
    join(root, n, "socket").replaceAll("'", "''") +
    "'";
  const existing = socketSetting(manifest.source);
  requireCondition(
    before.split(existing).length === 2,
    "备份内的数据库路径与本机记录不符。",
  );
  await writeNew(
    config + ".new",
    before.replace(existing, () => socketSetting(name)),
  );
  await rename(config + ".new", config);
  await verifyMarker(target);
  await verifyStopped(target, runClient);
  await writeNew(join(target, "RESTORED"), id + "\n");
  await mkdir(join(target, "socket"), { mode: 0o700 });
  return { ...summary(manifest), restored: name };
}
