import { orderCycle } from "./order-cycle.js";
import { diagnostics } from "./diagnostics.js";
import { createPrivateKey } from "node:crypto";
import { join } from "node:path";
import { readdir, unlink } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { hash } from "../ainuoke-source/contract.js";
import { APPROVED_HTTP_ORIGIN } from "../ainuoke-source/collector.js";
import { edgeConfig } from "../ainuoke-source/edge-policy.js";
import { createSessionCollector } from "../ainuoke-source/session-collector.js";
import { materialFeed } from "../local-edition/material-feed.js";
import { runNextTick, wakeAt } from "../local-edition/next-schedule.js";
import { attest } from "./attestation.js";
import { authority } from "./authority.js";
import { pointers } from "./batch.js";
import {
  ensure,
  directory,
  read,
  atomic,
  seal,
  unseal,
  storage,
} from "./files.js";
import {
  probe,
  restoreSeed,
  validateEvidence,
  type Evidence,
} from "./handover.js";
import {
  feedPath,
  privateRoot,
  field,
  isPresent,
  scratch,
  secret,
  siteFeed,
  state,
} from "./installation.js";
import { flight } from "./recovery.js";
import {
  ExpiredDirectory,
  pruneConfirmed,
  outbox,
  senderDisk,
} from "./journal.js";
import { retry, Temporary, transfer } from "./network.js";
import { receive } from "./relay.js";
import { audit, code, freshness, pulse, register } from "./status.js";

const abort = new AbortController();
const { signal } = abort;
const folder = join(state, "outbox"),
  flag = join(state, "paused");
const proofPath = join(state, "comparison.bin"),
  applied = join(state, "applied");
let owner = createSessionCollector(undefined, true);
const close = () => owner.close();
process.once("SIGTERM", () => abort.abort());
process.once("SIGINT", () => abort.abort());
const warn = (n: number) =>
  console.warn(
    JSON.stringify({
      event: n > 5 ? "edge_isolated" : "edge_wait",
      attempt: n,
      at: Date.now(),
    }),
  );

// Only the sender's disposable tmpfs. Never run over the persistent Next feed.
async function trim() {
  const keep = new Set<string>();
  for (const path of [
    pointers.directory,
    pointers.material,
    pointers.freight,
  ]) {
    const x = JSON.parse(
      (await read(join(feedPath, path), undefined, true)).toString(),
    );
    keep.add((x.meta ?? x.manifest).file);
  }
  for (const name of await readdir(feedPath)) {
    if (
      !keep.has(name) &&
      /^(?:(?:next-(?:directory|declared-freight)-|\d+-)[a-f0-9-]{36}(?:\.json)?\.gz|next-publication-[a-f0-9]{64}\.json)$/.test(
        name,
      )
    )
      await unlink(join(feedPath, name));
  }
}

async function main() {
  process.umask(0o077);
  if (process.argv[2] === "--run") await diagnostics(state, signal);
  await directory(scratch);
  await directory(feedPath);
  ensure(!(await isPresent(flag)), "edge_paused");
  const auth = await authority("public", abort, close, () =>
    owner.interrupt?.(),
  );
  const { grant, revision, post } = auth;
  ensure(process.argv[2] === (grant.phase === "live" ? "--run" : "--verify"));
  await register(state, grant, auth.cfg);
  await audit(state);
  const { install, scope, feed: base } = await siteFeed(grant);
  const cfg = edgeConfig(
    grant,
    await field("edge-origin"),
    await field("username"),
    await field("password"),
    APPROVED_HTTP_ORIGIN,
  );
  const seed = async () =>
    restoreSeed(
      await read(join(state, "seed.bin")),
      await secret("seed.key"),
      feedPath,
      base,
    );
  const secretKey = await secret("cache.key");
  ensure(secretKey.length === 32);
  if (grant.phase === "verify") {
    await seed();
    const budget = join(state, "probe");
    await directory(budget);
    const planned = await base.loadSchedule();
    ensure(
      planned &&
        freshness(planned, Date.now()).status === "ok" &&
        Object.values(planned).every((s) => !s.failures && !s.bounded) &&
        (await base.deferredUntil()) <= Date.now(),
      "edge_not_idle",
    );
    await auth.check();
    await pulse(scratch, revision, "verify");
    await atomic(
      join(budget, "start"),
      Buffer.from(String(Date.now())),
      0o600,
      true,
    );
    const proof = await probe(grant, base, cfg, owner, auth.check);
    await atomic(
      proofPath,
      seal(secretKey, grant.binding, Buffer.from(JSON.stringify(proof))),
      0o600,
      true,
    );
    const receipt = attest(
      grant,
      proof,
      createPrivateKey(await secret("sender.key")),
    );
    await atomic(
      join(state, "comparison.json"),
      Buffer.from(JSON.stringify(receipt)),
      0o600,
      true,
    );
    console.log(
      JSON.stringify({
        event: "edge_verified",
        proof: hash(proof),
        at: proof.match.at,
        detail: !!proof.detail,
      }),
    );
    return;
  }
  const check = async () => {
    signal.throwIfAborted();
    ensure(
      !(await isPresent(flag)) && !(await isPresent(join(feedPath, "paused"))),
      "edge_paused",
    );
    await retry(auth.check, signal, warn);
  };
  const sender = outbox({
    root: folder,
    feed: feedPath,
    grant,
    secret: secretKey,
    signing: createPrivateKey(await secret("sender.key")),
    send: (packet) =>
      retry(
        async () => {
          await auth.check();
          return transfer(post, packet, signal);
        },
        signal,
        warn,
      ),
  });
  const feed = materialFeed(feedPath, install, scope, sender.transfer);
  let health = "delayed";
  const timer = setInterval(
    () =>
      void auth
        .check()
        .then(() => pulse(scratch, revision, health))
        .catch(() => {}),
    10000,
  );
  signal.addEventListener("abort", () => clearInterval(timer), { once: true });
  const initial = !(await isPresent(applied));
  let proof: Evidence | undefined;
  if (initial) {
    proof = JSON.parse(
      unseal(secretKey, grant.binding, await read(proofPath)).toString(),
    ) as Evidence;
    ensure(hash(proof) === grant.comparisonEvidence);
  }
  if (!(await isPresent(join(folder, "cursor.bin")))) {
    ensure(proof, "edge_missing_seed");
    const copies = await seed();
    await validateEvidence(grant, proof, feed);
    await sender.seed(copies);
  }
  const task = flight(state, secretKey, grant.binding);
  await sender.restore().catch((e) => {
    if (initial || !(e instanceof ExpiredDirectory)) throw e;
    console.warn("edge_transit_expired");
  });
  const plan = await feed.loadSchedule();
  let last = await feed.previous();
  ensure(plan && last);
  if (await task.resume(plan, feed.saveSchedule))
    console.warn("edge_slot_recovered");
  let pruned = 0;
  if (proof) {
    await check();
    const current = await feed.directory.load();
    if (current?.value.requestId !== proof.next.requestId) {
      await validateEvidence(grant, proof, feed);
      await feed.directory.write(proof.next);
    }
    if (plan.directory.observation?.lastSuccessAt !== proof.match.at) {
      plan.directory = {
        due: Date.parse(proof.match.at) + 1800000,
        failures: 0,
        observation: {
          lastAttemptAt: new Date().toISOString(),
          lastSuccessAt: proof.match.at,
          attempted: 1,
          succeeded: 1,
          review: 0,
        },
      };
      await feed.saveSchedule(plan);
    }
    await atomic(applied, Buffer.from(hash(proof)), 0o600, true);
  }
  ensure((await read(applied, 128)).toString() === grant.comparisonEvidence);
  console.log(
    JSON.stringify({ event: "edge_active", at: Date.now(), revision }),
  );
  const orders =
    process.env.WEAVEOPS_NEXT_ORDER_DETAILS === "1"
      ? await orderCycle(
          state,
          privateRoot,
          grant.binding,
          secretKey,
          process.env.WEAVEOPS_NEXT_ORDER_PLAN_SHA256 ?? "",
        )
      : undefined;
  const reconcile = async () => {
    if (!orders) return;
    const latest = await feed.directory.load();
    ensure(latest, "edge_order_directory");
    await orders.confirm(latest.value);
  };
  await reconcile();
  while (!signal.aborted) {
    await check();
    health = freshness(plan, Date.now()).status;
    await pulse(scratch, revision, health);
    const regular = Math.max(wakeAt(plan), await feed.deferredUntil());
    const next =
      !orders || plan.directory.failures || plan.directory.bounded
        ? regular
        : Math.max(
            Math.min(regular, await orders.wake()),
            await feed.deferredUntil(),
          );
    const delay = next - Date.now();
    if (!owner.available()) owner = createSessionCollector(undefined, true);
    if (delay <= 0) {
      if (Date.now() - pruned >= 3600000) {
        await audit(state);
        await pruneConfirmed(folder);
        pruned = Date.now();
      }
      const { warning } = await storage(
        folder,
        senderDisk.quota,
        senderDisk.reserve,
      );
      if (warning) console.warn("edge_capacity_warning");
      const generation = auth.interruptions();
      await task.begin(plan);
      try {
        last = await runNextTick(
          plan,
          last,
          feed,
          scope,
          cfg,
          owner,
          check,
          Date.now,
          orders,
        );
        await reconcile();
        await task.finish();
      } catch (e) {
        signal.throwIfAborted();
        // A confirmed lost lease invalidates the child. Never retry identity,
        // authorization, scope or integrity failures as connectivity problems.
        if (
          !(e instanceof ExpiredDirectory) &&
          !(
            generation !== auth.interruptions() &&
            [
              "edge_lease_lost",
              "capture_session_stopped",
              "capture_session_closed",
              "capture_session_unavailable",
              "source_timeout",
            ].includes(code(e))
          )
        )
          throw e;
        close();
        await check();
        const saved = await feed.loadSchedule();
        ensure(saved);
        Object.assign(plan, saved);
        await task.resume(plan, feed.saveSchedule);
        last = await feed.previous();
        ensure(last);
        console.warn(
          JSON.stringify({
            event: "edge_slot_recovered",
            code: code(e),
            at: Date.now(),
          }),
        );
      }
      await trim();
      continue;
    }
    if (
      regular - Date.now() <= 240000 ||
      health !== "ok" ||
      !(await isPresent("/private/allow-public"))
    ) {
      await sleep(Math.min(15000, delay), undefined, { signal });
      continue;
    }
    try {
      await receive(post, "public", 10000, auth.check, async (job) => {
        if (
          wakeAt(plan) - Date.now() <= 240000 ||
          job.until - Date.now() < 210000
        )
          return { error: "busy" };
        await auth.costMode(true);
        try {
          const v = (await owner.collect(
            cfg,
            { mode: "catalog-discovery", contracts: [] },
            {
              capturePolicy: "integrity-v2",
              nextCost: String(job.input.style),
            },
          )) as { cost: unknown[] };
          ensure(Array.isArray(v.cost) && v.cost.length > 0);
          return { lines: v.cost };
        } finally {
          await auth.costMode(false);
        }
      });
    } catch (e) {
      if (!(e instanceof Temporary)) throw e;
      await sleep(5000, undefined, { signal });
    }
  }
}
main()
  .catch(async (e) => {
    if (signal.aborted) return;
    const reason = code(e);
    console.error(
      JSON.stringify({ event: "edge_suspended", code: reason, at: Date.now() }),
    );
    if (reason !== "edge_paused" && process.argv[2] === "--run")
      await atomic(
        flag,
        Buffer.from(JSON.stringify({ code: reason, at: Date.now() })),
        0o600,
        true,
      ).catch(() => {});
    process.exitCode = 1;
  })
  .finally(() => {
    abort.abort();
    close();
  });
