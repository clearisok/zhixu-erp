import test from "node:test";
import assert from "node:assert/strict";
import {
  appendFile,
  chmod,
  link,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  digest,
  privatePath,
  verifyMarker,
  verifyRelease,
  writeNew,
} from "../scripts/local-edition/private-files.mjs";
import {
  instancePort,
  makeBackup,
  restoreDrill,
  verifyBackup,
  verifyStopped,
} from "../scripts/local-edition/backup.mjs";

const revision = "a".repeat(40);
const posix = { skip: !process.getuid && "Private POSIX files are required" };
// Only model the output classifiers in these unit tests. PostgreSQL is exercised separately.
async function probe(name) {
  if (name === "pg_controldata")
    return "Database cluster state: shut down\nData page checksum version: 1\n";
  assert.equal(name, "pg_checksums");
  return "Blocks scanned: 10\nBad checksums: 0\n";
}
async function fixture(t) {
  const root = await mkdtemp(join(await realpath(tmpdir()), "wo-private-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, "trial1");
  for (const name of [
    "",
    "data",
    "data/base",
    "data/pg_wal",
    "objects",
    "socket",
  ])
    await mkdir(join(path, name), { mode: 0o700 });
  const marker = {
    id: randomUUID(),
    when: "2026-12-21T00:01:02Z",
    manifest: digest("receipt"),
    gps: digest("gps"),
    units: digest("units"),
  };
  const config =
    "listen_addresses = ''\nunix_socket_directories = '" +
    join(path, "socket").replaceAll("'", "''") +
    "'\n";
  const files = {
    "data/PG_VERSION": "16\n",
    "data/postgresql.conf": config,
    "data/base/relation": "synthetic",
    "access.json": JSON.stringify({
      username: "weaveops.local",
      password: randomUUID(),
    }),
    "objects/a": "paired object",
    "cargo.json": "gps",
    "unit-confirmations.json": "units",
    "ready.json": JSON.stringify(marker),
    "restored.json": JSON.stringify({
      at: marker.when,
      journal: marker.manifest,
    }),
    "server.json": "ephemeral pid tracker",
    "app.log": "not in backups",
  };
  for (const [file, contents] of Object.entries(files))
    await writeNew(join(path, file), contents);
  return { root, path, config };
}

test("local controller accepts only known installation names", () => {
  assert.equal(instancePort("edition"), 3217);
  assert.equal(instancePort("trial1"), 3281);
  for (const name of [
    "../edition",
    "trial0",
    "trial01",
    "trial1/../edition",
    "trial1000",
    "Trial1",
    "trial1\n",
    "",
  ])
    assert.throws(() => instancePort(name));
});

test(
  "a verified cold backup restores to another socket without PID and logs or modifying originals",
  posix,
  async (t) => {
    const { root, path, config } = await fixture(t);
    const saved = await makeBackup(root, "trial1", revision, probe);
    assert.equal(saved.files, 9);
    assert.deepEqual(await verifyBackup(root, saved.id, probe), saved);
    const target = join(root, "trial2");
    const result = await restoreDrill(root, saved.id, "trial2", probe);
    assert.equal(result.restored, "trial2");
    assert.equal(
      await readFile(join(path, "data/postgresql.conf"), "utf8"),
      config,
    );
    assert.equal(
      await readFile(join(target, "data/postgresql.conf"), "utf8"),
      config.replace("trial1/socket", "trial2/socket"),
    );
    for (const file of [
      "access.json",
      "data/base/relation",
      "objects/a",
      "ready.json",
      "cargo.json",
      "unit-confirmations.json",
    ])
      assert.deepEqual(
        await readFile(join(target, file)),
        await readFile(join(path, file)),
      );
    assert.deepEqual(await readdir(join(target, "socket")), []);
    assert.deepEqual(await readdir(join(target, "data/pg_wal")), []);
    assert.ok(
      !(await readdir(target)).some((x) =>
        ["app.log", "server.json"].includes(x),
      ),
    );
    await assert.rejects(
      restoreDrill(root, saved.id, "edition", probe),
      /演练/,
    );
    await assert.rejects(
      restoreDrill(root, saved.id, "trial2", probe),
      /已经存在/,
    );
    await assert.rejects(verifyBackup(root, "../" + saved.id, probe), /编号/);
    assert.deepEqual(await verifyBackup(root, saved.id, probe), saved);
  },
);

test(
  "restore refuses corrupt or extra files including orphan attachments",
  posix,
  async (t) => {
    const { root } = await fixture(t);
    const saved = await makeBackup(root, "trial1", revision, probe);
    const dir = join(root, "backups", saved.id);
    await appendFile(join(dir, "copy", "objects", "a"), "changed");
    await assert.rejects(restoreDrill(root, saved.id, "trial8", probe), /损坏/);
    assert.ok(!(await readdir(root)).includes("trial8"));
    await writeFile(join(dir, "copy", "objects", "a"), "paired object");
    await writeNew(join(dir, "copy", "objects", "extra"), "unexpected");
    await assert.rejects(verifyBackup(root, saved.id, probe), /增加/);
    await appendFile(join(dir, "manifest.json"), " ");
    await assert.rejects(verifyBackup(root, saved.id, probe), /清单校验/);
  },
);

test(
  "interrupted, open, unchecked and damaged databases never produce a complete backup",
  posix,
  async (t) => {
    const { root, path } = await fixture(t);
    await assert.rejects(
      verifyStopped(
        path,
        async () =>
          "Database cluster state: in production\nData page checksum version: 1",
      ),
      /停机/,
    );
    await assert.rejects(
      verifyStopped(
        path,
        async () =>
          "Database cluster state: shut down\nData page checksum version: 0",
      ),
      /停机/,
    );
    await assert.rejects(
      makeBackup(root, "trial1", revision, async (cmd) =>
        cmd === "pg_checksums"
          ? "Blocks scanned: 500\nBad checksums: 1"
          : probe(cmd),
      ),
      /页校验/,
    );
    await writeNew(join(path, "data", "postmaster.pid"), "127");
    await assert.rejects(
      makeBackup(root, "trial1", revision, probe),
      /安全停止/,
    );
    assert.deepEqual(await readdir(root), ["trial1"]);
  },
);

test(
  "do not follow links, accept public credentials or accept a damaged paired source",
  posix,
  async (t) => {
    const { root, path } = await fixture(t);
    const credentials = join(path, "access.json");
    await chmod(credentials, 0o644);
    await assert.rejects(verifyMarker(path), /私有/);
    await chmod(credentials, 0o600);
    await symlink(credentials, join(path, "objects", "foreign"));
    await assert.rejects(makeBackup(root, "trial1", revision, probe), /私有/);
    const [backup] = await readdir(join(root, "backups"));
    assert.ok(
      !(await readdir(join(root, "backups", backup))).includes("COMPLETE"),
    );
    await link(credentials, join(root, "alias"));
    await assert.rejects(privatePath(credentials), /私有/);
    await appendFile(join(path, "cargo.json"), "changed");
    await assert.rejects(verifyMarker(path), /Cargo-GPS/);
  },
);

test(
  "startup verifies the application inventory and every compiled file",
  posix,
  async (t) => {
    const { root } = await fixture(t);
    const inventory = JSON.stringify([{ path: "code", sha256: digest("ok") }]);
    const build = { files: 1, manifest: digest(inventory) };
    await writeNew(join(root, "files.json"), inventory);
    await writeNew(join(root, "code"), "ok");
    await verifyRelease(root, build);
    await appendFile(join(root, "code"), "changed");
    await assert.rejects(verifyRelease(root, build), /程序文件/);
    await appendFile(join(root, "files.json"), "\n");
    await assert.rejects(verifyRelease(root, build), /清单/);
  },
);
