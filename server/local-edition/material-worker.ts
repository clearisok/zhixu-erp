import { initialSchedule, runNextTick, wakeAt } from "./next-schedule.js";
import { lstat, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { join } from "node:path";
import {
  APPROVED_HTTP_ORIGIN,
  APPROVED_HTTP_POLICY,
  accountFingerprint,
  parseCollectorConfig,
} from "../ainuoke-source/collector.js";
import { SourceError } from "../ainuoke-source/contract.js";
import {
  checkMaterialTrial,
  runMaterialSync,
} from "../ainuoke-source/material-trial.js";
import { createSessionCollector } from "../ainuoke-source/session-collector.js";
import { materialRetry } from "../ainuoke-source/material-recapture.js";
import { DEFAULT_SYNC_POLICY } from "../ainuoke-source/sync-schedule.js";
import { materialFeed, privateInput } from "./material-feed.js";
import { assertJuntoBuild, juntoHost } from "./junto.js";
import { readFile } from "node:fs/promises";

const out = "/material-feed";
const interval = DEFAULT_SYNC_POLICY.catalogMinutes * 60000;
const marker = join(out, "paused");
const safe = (e: unknown) =>
  e instanceof SourceError && /^[a-z0-9_]{3,80}$/.test(e.code)
    ? e.code
    : "worker_stopped";
const abort = new AbortController();
async function checkPause() {
  if (
    await lstat(marker).then(
      () => true,
      (e) => {
        if (e.code === "ENOENT") return false;
        throw e;
      },
    )
  )
    throw Error("paused");
}
async function main() {
  process.umask(0o077);
  const once = process.argv[2] === "--once";
  if (
    (!once && process.argv[2] !== "--junto-next") ||
    process.platform !== "linux" ||
    process.getuid?.() !== 10001 ||
    process.getgid?.() !== 65534 ||
    process.env.WEAVEOPS_NEXT_MATERIAL_SYNC !== "1"
  )
    throw Error("wrong_target");
  assertJuntoBuild(
    JSON.parse(await readFile("dist/client/build-info.json", "utf8")),
    process.env.WEAVEOPS_REVISION ?? "",
  );
  const dir = await lstat(out);
  if (
    !dir.isDirectory() ||
    dir.uid !== 10001 ||
    dir.gid !== 65534 ||
    dir.mode & 0o027
  )
    throw Error("invalid_output");
  await checkPause();
  const target = JSON.parse(await privateInput("/private/install.json"));
  if (
    target.target !== juntoHost ||
    typeof target.id !== "string" ||
    !target.id
  )
    throw Error("invalid_install");
  const pins = JSON.parse(await privateInput("/private/pins.json"));
  const cfg = parseCollectorConfig({
    sourceKey: pins.sourceKey,
    baseUrl: APPROVED_HTTP_ORIGIN,
    transportPolicy: APPROVED_HTTP_POLICY,
    username: await privateInput("/private/username"),
    password: await privateInput("/private/password"),
    operatorUsername: "next-material",
    materialReport: "6087051",
  });
  const scope = checkMaterialTrial(
    pins,
    cfg.sourceKey,
    accountFingerprint(cfg),
  );
  const feed = materialFeed(out, target.id, scope);
  let owner = createSessionCollector();
  const stop = () => {
    abort.abort();
    owner.close();
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    let last = await feed.previous();
    if (process.env.WEAVEOPS_NEXT_DIRECT === "1") {
      const plan =
        (await feed.loadSchedule()) ??
        initialSchedule(
          last?.checkedAt,
          (
            await feed.freight.load().catch((e) => {
              if (e.code !== "ENOENT") throw e;
            })
          )?.value.at,
        );
      const check = async () => {
        if (abort.signal.aborted) throw Error("stopped");
        await checkPause();
      };
      while (!abort.signal.aborted) {
        await check();
        const delay =
          Math.max(wakeAt(plan), await feed.deferredUntil()) - Date.now();
        if (delay > 0) {
          if (once) return;
          await sleep(delay, undefined, { signal: abort.signal });
        }
        if (!owner.available()) owner = createSessionCollector();
        last = await runNextTick(plan, last, feed, scope, cfg, owner, check);
        if (once) {
          if (Object.values(plan).some((x) => x.failures)) process.exitCode = 1;
          return;
        }
      }
      return;
    }
    while (!abort.signal.aborted) {
      {
        const delay =
          Math.max(
            last ? Date.parse(last.checkedAt) + interval : 0,
            await feed.deferredUntil(),
          ) - Date.now();
        if (delay > 0) {
          if (once) return;
          await sleep(delay, undefined, { signal: abort.signal });
        }
      }
      let allowDeferral = true;
      for (let attempt = 0; ; attempt++) {
        await checkPause();
        if (!owner.available()) owner = createSessionCollector();
        try {
          const state = await runMaterialSync(
            scope,
            cfg,
            owner,
            last,
            Date.now,
          );
          if (abort.signal.aborted) return;
          await checkPause();
          await feed.publish(state);
          last = state;
          const active = state.active.map((t) => state.results.get(t.sourceId));
          console.log(
            JSON.stringify({
              at: state.checkedAt,
              matched: active.length,
              review: state.review,
              good: active.filter((r) => r?.lastGood && !r.problem).length,
              items: active.reduce(
                (n, r) => n + (r?.lastGood?.view.rows.length ?? 0),
                0,
              ),
              problems: active
                .filter((r) => !r?.lastGood || r.problem)
                .map((r) => r?.problem ?? "queued"),
            }),
          );
          break;
        } catch (e) {
          if (abort.signal.aborted) return;
          const decision = materialRetry(
            e,
            attempt,
            owner.available(),
            allowDeferral,
          );
          if (!decision) throw e;
          allowDeferral = decision.canDefer;
          const { delay } = decision;
          if (delay === null) {
            const until = Date.now() + interval;
            await feed.defer(until, safe(e));
            console.warn(
              "material deferred",
              safe(e),
              new Date(until).toISOString(),
            );
            if (once) process.exitCode = 1;
            break;
          }
          console.warn("material retry", safe(e));
          await sleep(delay, undefined, { signal: abort.signal });
        }
      }
      if (once) return;
    }
  } finally {
    owner.close();
  }
}

main().catch(async (e) => {
  if (abort.signal.aborted) return;
  const code = safe(e);
  console.error("material sync paused", code);
  await writeFile(
    marker,
    JSON.stringify({ at: new Date().toISOString(), code }),
    { flag: "wx", mode: 0o600 },
  ).catch(() => {});
  // Remain inert across container restarts. Operator review and an explicit
  // restart are required after a source fault. Never enter a login loop.
  if (process.argv[2] === "--junto-next") {
    while (!abort.signal.aborted)
      await sleep(3600000, undefined, { signal: abort.signal }).catch(() => {});
  }
  process.exitCode = 1;
});
