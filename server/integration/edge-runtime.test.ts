import test from "node:test";
import assert from "node:assert/strict";
import {
  generateKeyPairSync,
  randomBytes,
  randomUUID,
  sign,
} from "node:crypto";
import { mkdir, writeFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { discovery, edgeFixture } from "./edge-fixture.js";
import {
  compare,
  snapshot,
  packageSeed,
  restoreSeed,
} from "../edge/handover.js";
import { redacted, pruneDiagnostics } from "../edge/diagnostics.js";
import { relay, validate, receive } from "../edge/relay.js";
import { freshness, pulse, healthy } from "../edge/status.js";
import { materialFeed } from "../local-edition/material-feed.js";
import { attest, confirmed } from "../edge/attestation.js";
import { verifyGrant } from "../ainuoke-source/edge-policy.js";
import { canonical, hash } from "../ainuoke-source/contract.js";
import type { Evidence } from "../edge/handover.js";
import { initialSchedule } from "../local-edition/next-schedule.js";

test("sealed, bound, expiring handover contains only the current validated snapshots", async (t) => {
  const x = await edgeFixture(t),
    root = join(x.target, "isolated");
  const copies = await snapshot(x.target, x.remote);
  assert.deepEqual(
    copies.map((p) => p.channel),
    ["directory", "material", "freight", "schedule"],
  );
  const data = packageSeed(x.secret, x.remote.binding, copies);
  assert.equal(data.includes(x.remote.binding), false);
  await mkdir(root, { mode: 0o700 });
  const feed = materialFeed(root, "synthetic", x.scope);
  await assert.rejects(restoreSeed(data, randomBytes(32), root, feed));
  await assert.rejects(
    restoreSeed(data, x.secret, root, feed, Date.now() + 1800001),
  );
  assert.deepEqual(await restoreSeed(data, x.secret, root, feed), copies);
  await assert.rejects(restoreSeed(data, x.secret, root, feed));
  assert.deepEqual(await feed.previous(), await x.remote.previous());
});
test("comparison forbids incomplete or stale directories, unexpected changes and unresolved identity", async (t) => {
  const x = await edgeFixture(t);
  const old = (await x.remote.directory.load())!.value;
  await assert.rejects(compare(x.grant, old, old));
  await sleep(5);
  const next = await discovery();
  const check = await compare(x.grant, old, next);
  assert.equal(check.count, 14);
  await assert.rejects(compare(x.grant, old, await discovery(13)));
  await assert.rejects(
    compare(x.grant, old, { ...next, pending: [["missing", "unknown"]] }),
  );
  next.bundle.discoveryAfter[0].rows.pop();
  await assert.rejects(compare(x.grant, old, next));
});
test("volatile offers are bound to roles, handed out once, revoked on disconnect and never retried", async () => {
  const actor = randomUUID(),
    generation = randomUUID();
  const msg = {
    action: "login",
    actor,
    generation,
    username: "synthetic",
    password: "example",
  };
  const c = new AbortController();
  const r = relay("personal", async () => {});
  assert.throws(() => validate("public", msg));
  assert.throws(() => validate("personal", { ...msg, url: "invalid" }));
  assert.throws(() =>
    validate("personal", {
      action: "read",
      actor,
      generation,
      op: "save",
      args: {},
    }),
  );
  assert.throws(() => validate("public", { action: "cost", style: "\n" }));
  assert.throws(() =>
    validate("public", { action: "cost", style: "ok", password: "no" }),
  );
  const waiting = r.poll(500);
  const answer = r.offer(msg, c.signal);
  const request = await waiting;
  assert(request);
  await assert.rejects(r.offer(msg, c.signal));
  assert.equal(await r.poll(0), null);
  assert.equal(
    (await r.reply({ id: randomUUID(), result: { status: "connected" } }))
      .accepted,
    false,
  );
  c.abort();
  assert.deepEqual(await answer, { error: "unavailable" });
  assert.equal(
    (await r.reply({ id: request.id, result: { status: "connected" } }))
      .accepted,
    false,
  );
  assert.equal(await r.poll(0), null);
});
test("only an explicitly requested cost style can run in the idle window", async () => {
  const r = relay("public", async () => {});
  const request = r.offer(
    { action: "cost", style: "SYN-XY" },
    new AbortController().signal,
  );
  await receive(
    async (path, data) =>
      path === "/poll" ? r.poll(1) : r.reply(data as never),
    "public",
    0,
    async () => {},
    async (job) => {
      assert.equal(job.input.style, "SYN-XY");
      return { lines: [{ result: "synthetic" }] };
    },
  );
  assert.deepEqual(await request, { lines: [{ result: "synthetic" }] });
  assert.equal(await r.poll(0), null);
});
test("health uses actual successes, independent of heartbeat and revision", async (t) => {
  const x = await edgeFixture(t);
  const now = Date.now(),
    plan = initialSchedule();
  assert.equal(freshness(plan, now).status, "protected");
  for (const slot of Object.values(plan)) {
    slot.observation = {
      lastSuccessAt: new Date(now).toISOString(),
      lastAttemptAt: new Date(now).toISOString(),
      attempted: 1,
      succeeded: 1,
      review: 0,
    };
  }
  assert.equal(freshness(plan, now).status, "ok");
  assert.equal(freshness(plan, now + 2700000).status, "delayed");
  assert.equal(freshness(plan, now + 3600000).status, "protected");
  await pulse(x.receipts, "a", "ok");
  assert(await healthy(x.receipts, "a"));
  assert(!(await healthy(x.receipts, "b")));
  assert(!(await healthy(x.receipts, "a", Date.now() + 46000)));
});

test("a local revocation invalidates the outstanding remote result and the next lease loses the handle", async () => {
  const actor = randomUUID(),
    generation = randomUUID(),
    r = relay("personal", async () => {});
  const signal = new AbortController().signal;
  const login = r.offer(
    {
      action: "login",
      actor,
      generation,
      username: "SYN",
      password: "example",
    },
    signal,
  );
  const first = await r.poll(50);
  assert(first);
  assert.deepEqual(
    await r.reply({ id: first.id, result: { status: "connected" } }),
    { accepted: true },
  );
  assert.deepEqual(await login, { status: "connected" });
  assert.deepEqual(r.keep(), [generation]);
  const query = { action: "read", op: "profile", args: {}, actor, generation };
  const read = r.offer(query, signal);
  const request = await r.poll(50);
  assert(request);
  assert.deepEqual(
    await r.offer({ action: "drop", actor, generation }, signal),
    { status: "idle" },
  );
  assert.deepEqual(await read, { error: "expired" });
  assert.equal(
    (await r.reply({ id: request.id, result: { body: "do-not-use" } }))
      .accepted,
    false,
  );
  assert.deepEqual(r.keep(), []);
  assert.deepEqual(await r.offer(query, signal), {
    error: "expired",
    status: "idle",
  });
  assert.equal(await r.poll(0), null);
});

test("web freshness is independently recomputed, with stale service heartbeat and wrong installation rejected", async () => {
  const { readStatus } = await import("../edge/continuity.js");
  const now = Date.now();
  const x = {
    binding: "one",
    status: "ok",
    now,
    times: [now, now, now - 47 * 60000],
  };
  assert.equal(readStatus(x, "one", now).status, "delayed");
  assert.equal(readStatus(x, "one", now + 46000).status, "offline");
  assert.equal(
    readStatus({ ...x, times: [now, now - 3600000, now] }, "one", now).status,
    "protected",
  );
  assert.equal(
    readStatus({ ...x, times: [now, null, now] }, "one", now).at,
    null,
  );
  assert.throws(() => readStatus(x, "two", now));
});

test("live enrollment needs the bound, timely, signed verification result and a real detail match", async (t) => {
  const f = await edgeFixture(t);
  const keys = generateKeyPairSync("ed25519");
  const draft = {
    ...f.grant,
    phase: "verify" as const,
    comparisonEvidence: null,
  };
  const g = verifyGrant(
    {
      grant: draft,
      signature: sign(
        null,
        Buffer.from(canonical(draft)),
        keys.privateKey,
      ).toString("base64"),
    },
    keys.publicKey,
    { ...draft, pin: hash(draft) },
  );
  const now = Date.now();
  const next = await discovery();
  const result: Evidence = {
    physical: g.physical,
    logical: g.logical,
    authority: g.authorityEvidence,
    source: g.sourceKey,
    epoch: g.epoch,
    binding: g.binding,
    prior: hash("anchor"),
    next,
    detail: hash("detail"),
    match: {
      at: new Date(now).toISOString(),
      count: 14,
      content: hash("catalog"),
    },
  };
  const receipt = attest(g, result, f.privateKey);
  assert.equal(confirmed(g, receipt, f.publicKey), hash(result));
  assert.throws(
    () => attest(g, { ...result, detail: null }, f.privateKey),
    /edge_sample_required/,
  );
  assert.throws(
    () => confirmed(g, receipt, f.publicKey, now + 540000),
    /edge_unconfirmed_origin/,
  );
  assert.throws(
    () => confirmed(g, receipt, keys.publicKey),
    /edge_unconfirmed_origin/,
  );
  assert.throws(
    () =>
      confirmed(
        g,
        { ...receipt, match: { ...receipt.match, proof: hash("other") } },
        f.publicKey,
      ),
    /edge_unconfirmed_origin/,
  );
});

test("only bounded material counters pass the issue diagnostic filter", () => {
  const counters = { requests: 420, bytes: 256 * 1024 * 1024, activeMs: 300000 };
  const stage = "domestic_issues";
  assert.deepEqual(redacted({ stage, ...counters, requestId: "private", secret: "x" }), { stage, ...counters });
  assert.deepEqual(redacted({ stage: "freight", ...counters }), { stage: "freight" });
  assert.deepEqual(redacted({ stage, requests: 421, bytes: -1, activeMs: 1.5 }), { stage });
  assert.deepEqual(redacted({ stage, requests: "1", bytes: counters.bytes + 1, activeMs: 300001 }), { stage });
});

test("edge diagnostics persist only counters and codes, rotation never touches pending files", async (t) => {
  const f = await edgeFixture(t);
  assert.deepEqual(
    redacted(
      JSON.stringify({
        event: "edge_commit",
        style: "PRIVATE",
        password: "SECRET",
        actor: "id",
        seq: 2,
        problems: ["raw"],
      }),
    ),
    { event: "edge_commit", seq: 2, problems: 1 },
  );
  assert.deepEqual(redacted("full sensitive error body"), {
    code: "edge_diagnostic",
  });
  for (const name of [
    "20000.ndjson",
    "20001.ndjson",
    "pending.bin",
    "20000.held",
  ])
    await writeFile(join(f.receipts, name), "s", { mode: 0o600 });
  pruneDiagnostics(f.receipts, 20014);
  assert.deepEqual((await readdir(f.receipts)).sort(), [
    "20000.held",
    "20001.ndjson",
    "pending.bin",
  ]);
});

test("personal PP reader accepts an exact identifier or an ordered continuation only", () => {
  const input = { action: "read", actor: randomUUID(), generation: randomUUID(), op: "payment-open" };
  const ticket = "0".repeat(48);
  for (const pp of ["PP0", "PP0000001", "PP00000001", "PP000000001", "PP" + "0".repeat(77)])
    assert.equal(validate("personal", { ...input, args: { pp } }), 90000);
  for (const args of [{ pp: "PP0", fileId: 7 }, { pp: "PP0", url: "/other" },
    { pp: "PP001*" }, { pp: "PP０" }, { pp: "PP001 PP002" }, {}, null])
    assert.throws(() => validate("personal", { ...input, args }));
  assert.throws(() => validate("public", { ...input, args: { pp: "PP1" } }));
  const next = { ...input, op: "payment-next" };
  assert.equal(validate("personal", { ...next, args: { ticket, seq: 0 } }), 90000);
  for (const args of [{ ticket, seq: -1 }, { ticket, seq: 0.1 }, { ticket, seq: 1025 },
    { ticket, seq: 1, url: "/other" }, { ticket: "", seq: 1 }])
    assert.throws(() => validate("personal", { ...next, args }));
});
