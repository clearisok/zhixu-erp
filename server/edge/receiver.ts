import { diagnostics } from "./diagnostics.js";
import { sourceUuidValid } from "../ainuoke-source/contract.js";
import { createPublicKey, randomUUID } from "node:crypto";
import { join } from "node:path";
import { hash } from "../ainuoke-source/contract.js";
import {
  installation,
  isPresent,
  field,
  siteFeed,
  secret,
  state,
  feedPath,
  scratch,
} from "./installation.js";
import { endpoint, leases, Temporary, upload, type Role } from "./network.js";
import { atomic, ensure, directory } from "./files.js";
import { pruneReceipts, receiver } from "./journal.js";
import { accept } from "./accept.js";
import { consumed } from "./consumption.js";
import { relay, listen } from "./relay.js";
import { code, freshness, pulse, register } from "./status.js";

async function main() {
  process.umask(0o077);
  await diagnostics(state);
  const { grant, cfg, tls, enabled, revision } = await installation("receiver");
  const { install, scope, feed } = await siteFeed(grant);
  const live = grant.phase === "live";
  await directory(scratch);
  await register(state, grant, cfg);
  const active = async () => {
    await enabled();
    ensure(!(await isPresent(join(feedPath, "paused"))), "edge_paused");
  };
  const lease = leases(grant, cfg.owners, active);
  const last = { public: 0, personal: 0 };
  let personalBoot: string | undefined;
  let recovery = randomUUID();
  const fence = async (role: Role) => {
    if (!last[role]) throw new Temporary("edge_lease_wait");
    await lease.fence(role);
  };
  const key = createPublicKey(await secret("sender.pub"));
  const receipts = join(state, "receipts");
  await directory(receipts);
  const store = receiver({
    root: receipts,
    feed: feedPath,
    grant,
    key,
    fence: () => fence("public"),
    accept: (h, p) => accept(feedPath, install, scope, grant, h, p),
    consumed: (_, p) => consumed("/edge-observed", grant.binding, p),
  });
  const deliver = upload(grant, key, store);
  function service(role: Role) {
    return relay(role, async () => {
      if (
        !live ||
        !(await isPresent("/private/allow-" + role)) ||
        (await field("allow-" + role)) !== hash(grant)
      )
        throw new Temporary("edge_disabled");
      await fence(role);
      if (role === "public") {
        const plan = await feed.loadSchedule();
        if (!plan || freshness(plan, Date.now()).status === "protected")
          throw new Temporary("edge_disabled");
      }
    }, async (permission) => {
      ensure(live && role === "personal" && (await field(permission)) === hash(grant));
    });
  }
  const hosts = { public: service("public"), personal: service("personal") };
  const stop = live
    ? [
        await listen("/edge-cost", hosts.public),
        await listen("/edge-personal", hosts.personal),
      ]
    : [];
  const server = endpoint(
    tls,
    cfg.peer,
    cfg.clientPins,
    async (role, path, body) => {
      if (path === "/lease") {
        ensure(role === "public" || live);
        const proof = await lease.renew(role, body);
        last[role] = proof.issued;
        return proof;
      }
      ensure(live);
      await fence(role);
      if (path === "/poll") {
        if (role === "personal") {
          const { boot } = body as { boot?: unknown };
          if (sourceUuidValid(boot) && boot !== personalBoot) {
            personalBoot = boot;
            recovery = randomUUID();
          }
        }
        const job = await hosts[role].poll((body as { wait: number }).wait);
        return role === "personal" ? { job, keep: hosts.personal.keep() } : job;
      }
      if (path === "/plan-permit") {
        ensure(role === "personal");
        return hosts.personal.permit(body as { id: string; step: string });
      }
      if (path === "/reply")
        return hosts[role].reply(body as { id: string; result: unknown });
      ensure(role === "public");
      try {
        const result = await deliver(path, body);
        if ("state" in result && result.state === "consumed")
          console.log(
            JSON.stringify({
              event: "edge_commit",
              at: result.consumedAt,
              seq: result.seq,
              channel: result.channel,
              publishedAt: result.publishedAt,
              created: result.created,
            }),
          );
        return result;
      } catch (e) {
        console.warn(
          JSON.stringify({ event: "edge_delivery_refused", code: code(e) }),
        );
        throw e;
      }
    },
  );
  let busy = false,
    pruned = 0;
  async function report() {
    if (busy) return;
    busy = true;
    try {
      const now = Date.now();
      const plan = await feed.loadSchedule();
      ensure(plan);
      const summary = freshness(plan, now);
      const linked = now - last.public < 35000;
      const ready = await active().then(
        () => true,
        () => false,
      );
      const status = !ready
        ? "paused"
        : !live
          ? "verify"
          : !linked
            ? "offline"
            : summary.status;
      await pulse(scratch, revision, status);
      if (live)
        await atomic(
          "/edge-status/continuity.json",
          Buffer.from(
            JSON.stringify({
              ...summary,
              status,
              now,
              binding: grant.binding,
              personal: now - last.personal < 35000,
              // Only a fenced, waiting personal reader may trigger recovery.
              // Never expose the reader's own boot ID through the site.
              ...(ready && now - last.personal < 35000 && hosts.personal.available()
                ? { recovery } : {}),
            }),
          ),
          0o640,
        );
      if (now - pruned >= 86400000) {
        await pruneReceipts(receipts, now);
        pruned = now;
      }
    } finally {
      busy = false;
    }
  }
  await report();
  const timer = setInterval(
    () => void report().catch((e) => console.error(code(e))),
    10000,
  );
  const shutdown = () => {
    clearInterval(timer);
    for (const close of stop) close();
    server.close();
    server.closeAllConnections();
  };
  server.once("error", () => {
    process.exitCode = 1;
    shutdown();
  });
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
  server.listen(18443, cfg.local, () =>
    console.log(
      JSON.stringify({ event: "edge_listening", revision, phase: grant.phase }),
    ),
  );
}
main().catch((e) => {
  console.error(code(e));
  process.exit(1);
});
