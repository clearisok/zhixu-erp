import { randomUUID } from "node:crypto";
import { SourceError } from "../ainuoke-source/contract.js";
import { DirectoryIssue } from "../ainuoke-source/next-directory.js";
import { materialRetry } from "../ainuoke-source/material-recapture.js";
import { DEFAULT_SYNC_POLICY } from "../ainuoke-source/sync-schedule.js";
import { retryDelayMs } from "../ainuoke-source/sync-diagnostics.js";
import {
  runMaterialSync,
  type LiveState,
  type MaterialTrial,
} from "../ainuoke-source/material-trial.js";
import type { CollectorConfig } from "../ainuoke-source/collector.js";
import type { createSessionCollector } from "../ainuoke-source/session-collector.js";
import type { materialFeed } from "./material-feed.js";
import { prepareFreight } from "./direct-sync.js";

const period = DEFAULT_SYNC_POLICY.catalogMinutes * 60000;
// Other rejected views (empty report, unresolved identity, unknown shape)
// retain their previous complete snapshot until the next normal cycle.
const retryableFreight = new Set([
  "logistics_changed",
  "logistics_page",
  "logistics_ledger_changed",
  "logistics_ledger_page",
  "logistics_transport",
  "selected_source_timeout",
]);
type Stage = "directory" | "material" | "freight";
type Slot = { due: number; failures: number; bounded?: boolean };
export type Schedule = Record<Stage, Slot>;
const slot = (due: number): Slot => ({ due, failures: 0 });
export function initialSchedule(
  checkedAt?: string,
  freightAt?: string,
): Schedule {
  const due = checkedAt ? Date.parse(checkedAt) + period : 0;
  return {
    directory: slot(due),
    material: slot(due),
    freight: slot(
      freightAt && Date.parse(freightAt) + period * 2 < due - period ? 0 : due,
    ),
  };
}
export function validateSchedule(s: Schedule) {
  if (
    !s ||
    !["directory", "material", "freight"].every((k) => {
      const item = s[k as Stage];
      return (
        item &&
        Number.isSafeInteger(item.due) &&
        item.due >= 0 &&
        Number.isInteger(item.failures) &&
        item.failures >= 0 &&
        item.failures <= 2 &&
        (item.bounded === undefined || item.bounded === true)
      );
    })
  )
    throw Error("invalid_next_schedule");
  return s;
}
export function wakeAt(s: Schedule) {
  // On a rejected discovery neither dependent task may use an older snapshot.
  return s.directory.failures
    ? s.directory.due
    : Math.min(s.directory.due, s.material.due, s.freight.due);
}
function retain(
  plan: Schedule,
  stage: Stage,
  now: number,
  delay: number | null,
) {
  plan[stage] = {
    due: now + (delay ?? period),
    failures: delay === null ? 0 : plan[stage].failures + 1,
  };
  if (stage === "directory" && delay === null) {
    // The last retry must also block a still-overdue dependent task across a restart.
    for (const dependent of ["material", "freight"] as const)
      plan[dependent].due = Math.max(plan[dependent].due, plan.directory.due);
  }
}
export function evidence(
  stage: Stage,
  e: unknown,
  attempt: number,
  until?: number,
) {
  const issue = e instanceof Error ? e.cause : undefined;
  const code =
    e instanceof SourceError && /^[a-z0-9_]{3,80}$/.test(e.code)
      ? e.code
      : "worker_stopped";
  return {
    stage,
    code,
    attempt,
    at: new Date().toISOString(),
    ...(until ? { retryAt: new Date(until).toISOString() } : {}),
    ...(issue instanceof DirectoryIssue
      ? {
          report: 6086103,
          reason: issue.kind,
          position: issue.position,
          prior: issue.prior,
        }
      : {}),
    ...(e instanceof SourceError && Number.isSafeInteger(e.failure?.page)
      ? { page: e.failure?.page }
      : {}),
  };
}

type Feed = ReturnType<typeof materialFeed>;
type Owner = ReturnType<typeof createSessionCollector>;
// One serial owner. A fresh catalog is required whenever either dependent
// channel runs, including a freight-only retry. Never replay a successful lane.
export async function runNextTick(
  plan: Schedule,
  previous: LiveState | undefined,
  feed: Feed,
  scope: MaterialTrial,
  cfg: CollectorConfig,
  owner: Owner,
  check: () => Promise<void>,
  clock = Date.now,
) {
  const started = clock();
  const material = plan.material.due <= started,
    freight = plan.freight.due <= started;
  let stage: Stage = "directory";
  let latest = previous,
    remainder = false;
  let collectFreight: Awaited<ReturnType<typeof prepareFreight>> | undefined;
  const save = async () => {
    await check();
    await feed.saveSchedule(plan);
  };
  const failure = async (
    e: SourceError,
    delay: number | null,
    bounded = false,
  ) => {
    const attempt = plan[stage].failures + 1;
    retain(plan, stage, clock(), delay);
    if (bounded) plan[stage].bounded = true;
    if (stage === "directory" && delay === null)
      await feed.defer(plan.directory.due, e.code);
    console.warn(JSON.stringify(evidence(stage, e, attempt, plan[stage].due)));
    await save();
    if (delay === null && stage !== "material") await feed.endRound();
  };
  try {
    await check();
    // One publication chain entry per freight round, including bounded
    // retries. A detail-only wake must not create a gap in the change log.
    if (
      freight &&
      !feed.roundActive() &&
      process.env.WEAVEOPS_DISABLE_MATERIAL_CHANGES !== "1"
    )
      await feed.beginRound();
    const state = await runMaterialSync(
      scope,
      cfg,
      owner,
      previous,
      clock,
      async (bundle) => {
        collectFreight = await prepareFreight(bundle, feed, cfg, owner, check);
        plan.directory = slot(clock() + period);
        await save();
        stage = "material";
      },
      {
        window: { key: randomUUID() },
        material,
        check,
        onProblem(code, index) {
          if (code === "next_directory_expired") remainder = true;
          console.warn(
            JSON.stringify({
              ...evidence("material", new SourceError(code), 1),
              index,
            }),
          );
        },
      },
    );
    if (material) {
      await check();
      await feed.publish(state);
      latest = state;
      plan.material = slot(clock() + (remainder ? 60000 : period));
      plan.directory = slot(clock() + period);
      await save();
      const entries = state.active.map((t) => state.results.get(t.sourceId));
      console.log(
        JSON.stringify({
          at: state.checkedAt,
          matched: entries.length,
          review: state.review,
          good: entries.filter((x) => x?.lastGood && !x.problem).length,
          items: entries.reduce(
            (n, x) => n + (x?.lastGood?.view.rows.length ?? 0),
            0,
          ),
          problems: entries
            .filter((x) => !x?.lastGood || x.problem)
            .map((x) => x?.problem ?? "queued"),
        }),
      );
    }
    if (freight) {
      stage = "freight";
      await check();
      if (!collectFreight) throw Error("missing_freight_scope");
      const problem = await collectFreight();
      if (problem) {
        await failure(
          new SourceError(problem),
          retryableFreight.has(problem)
            ? retryDelayMs(plan.freight.failures + 1)
            : null,
        );
      } else {
        await feed.endRound();
        plan.freight = slot(clock() + period);
        plan.directory = slot(plan.freight.due);
        if (material && !remainder) plan.material = slot(plan.freight.due);
        await save();
      }
    }
    return latest;
  } catch (e) {
    const canDefer = plan[stage].bounded !== true;
    const decision = materialRetry(
      e,
      plan[stage].failures,
      owner.available(),
      canDefer,
    );
    if (!decision || !(e instanceof SourceError)) {
      console.error(
        JSON.stringify(evidence(stage, e, plan[stage].failures + 1)),
      );
      throw e;
    }
    await check();
    await failure(e, decision.delay, !decision.canDefer);
    return latest;
  }
}
