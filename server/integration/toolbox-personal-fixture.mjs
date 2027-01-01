import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, writeFile, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Accounts, Vault } from "../personal-ainuoke/accounts.ts";
import { accountServer } from "../personal-ainuoke/daemon.ts";
import { accountPort } from "../personal-ainuoke/route.ts";
import { PersonalTools } from "../personal-ainuoke/tools.ts";

// Optional private installation. No application, secrets, customer records or
// templates from the independent assistant are checked into this repository.
export const source = process.env.WO_ASSIST_ROOT;
export const runtime = process.env.WO_ASSIST_PYTHON;
export const missing =
  !source || !runtime ? "local read-only assistant installation required" : false;

export function writeExamples(directory) {
  execFileSync(runtime, ["-B", resolve("server/integration/toolbox_offline_erp.py"), directory], {
    cwd: source,
    env: { PATH: process.env.PATH, DATA_DIR: directory },
  });
}

export async function isolatedTools(t, {
  writes = false, planDrafts = false, edgeUploadUsers, edgeReviewUsers, grantSocket,
  transport = "toolbox-transport-fixture.py",
} = {}) {
  if (transport !== "toolbox-transport-fixture.py" && transport !== "toolbox-edge-fixture.py")
    throw Error("unknown test transport");
  const base = await mkdtemp(join(tmpdir(), "pt-"));
  const state = join(base, "state");
  const storage = join(base, "data");
  await mkdir(state, { mode: 0o700 });
  await mkdir(storage, { mode: 0o700 });
  const exe = join(base, "isolated");
  assert.ok(!runtime.includes("\n"));
  await writeFile(
    exe,
    '#!/bin/sh\nexec "' +
      runtime.replace(/[\\"$`]/g, "\\$&") +
      '" -B "' +
      resolve("server/integration", transport) +
      '"\n',
    { mode: 0o700 },
  );
  const vault = new Vault(state, randomBytes(32));
  await vault.checkKey();
  const owner = new PersonalTools({
    root: source, python: exe, storage, readOnly: !writes, planDrafts, edgeUploadUsers, edgeReviewUsers, grantSocket,
  });
  let now = Date.now();
  const accounts = new Accounts(vault, owner, () => now);
  const socket = join(base, "account.sock");
  const server = accountServer((actor, c) => accounts.run(actor, c), owner);
  await new Promise((ok, fail) => server.once("error", fail).listen(socket, ok));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
    owner.close();
    await rm(base, { recursive: true, force: true });
  });
  return {
    socket,
    storage,
    base,
    owner,
    port: accountPort(socket),
    advance: () => {
      now += 9000;
    },
  };
}
