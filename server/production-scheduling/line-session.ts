import type { Pool, PoolClient } from "pg";
import type { TrustedIdentity } from "../auth/session.js";
import { readCurrentActor } from "../auth/current-actor.js";
import type { LocalEdition } from "../cargo/gps-routes.js";
import { productionResourceUuid } from "../production-resources/contract.js";
import { boardPermissions, requireProductionPermissions, runProductionCommand } from "./command-transaction.js";
import { planHash, planFail } from "./repository.js";
import { boardSource, type Bindings } from "./line-source.js";
import { boardKits } from "./line-kits.js";
import { syncLines } from "./line-native.js";
import { applyLink, withFacts } from "../../features/production-scheduling/line-link.js";
import { applyFeedback } from "../../features/production-scheduling/line-feedback.js";
import {
  applyEdit,
  checkPlan,
  groupDirty,
  requireLine,
  type Action,
  type Workspace,
} from "../../features/production-scheduling/line-plan.js";
import { buildTrial, type BatchPreview } from "../../features/production-scheduling/line-batch.js";
import { accountedQuantity, type BatchSpec, type Plan, type Release, type Seed } from "../../features/production-scheduling/line-types.js";

const view = ["order.view", "schedule.view"] as const;
type Data = Omit<Workspace, "undo" | "redo" | "rows" | "source"> & { bindings: Bindings; back: number[]; forward: number[] };
const same = (a: unknown, b: unknown) => planHash(a) === planHash(b);
function release(v: number, name: string, note: string, plan: Plan): Release {
  return { v, name, note, plan, time: new Date().toISOString() };
}
async function load(c: PoolClient, actor: TrustedIdentity, edition?: LocalEdition) {
  const prior = (await c.query<{ data: Data }>("SELECT data FROM production_board_workspace WHERE singleton")).rows[0]?.data;
  const { live, rows: raw, bindings, source } = await boardSource(c, prior);
  const kits = await boardKits(c, raw, actor.permissions.includes("style_progress.read") ? edition : undefined);
  const data: Data = prior ?? {
    revision: 1,
    back: [],
    forward: [],
    editing: false,
    base: release(1, "生产计划", "当前排单", live),
    live,
    plan: live,
    reports: 0,
    bindings,
  };
  // Native changes made through order details must never be overwritten by a stale draft.
  const drift = !!prior && (!same(prior.bindings, bindings) || !same(prior.live.groups, live.groups));
  const quantities = new Map(raw.map((r) => [r.j, r.q - (r.reserved ?? 0)]));
  for (const l of data.plan.slots)
    quantities.set(l.order, (quantities.get(l.order) ?? 0) - accountedQuantity(l));
  const conflict = !!prior?.editing && (drift || [...quantities.values()].some((n) => n < 0));
  if (drift) {
    data.live = live;
    data.bindings = bindings;
    if (!conflict) {
      data.plan = live;
      data.back = [];
      data.forward = [];
      data.base = { ...data.base, plan: live };
    }
  }
  const { back, forward, bindings: _, ...publicData } = data;
  void _;
  const w: Workspace = {
    ...publicData,
    plan: conflict ? live : data.plan,
    conflict,
    rows: kits.rows,
    source: planHash({ source, kits: kits.rows.map((r) => r.kit) }),
    undo: back.length,
    redo: forward.length,
  };
  return { data, w, detail: kits.detail, initial: !prior };
}
async function read<T>(pool: Pool, actor: TrustedIdentity, run: (c: PoolClient, user: TrustedIdentity) => Promise<T>) {
  requireProductionPermissions(actor, view);
  const c = await pool.connect();
  try {
    await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const current = await readCurrentActor(c, actor);
    requireProductionPermissions(current, view);
    const value = await run(c, { ...current, permissions: current.permissions.filter((k) => actor.permissions.includes(k)) });
    await c.query("COMMIT");
    return value;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
export function readLines(pool: Pool, actor: TrustedIdentity, edition?: LocalEdition) {
  return read(pool, actor, async (c, user) => (await load(c, user, edition)).w);
}
export function readLineKits(pool: Pool, actor: TrustedIdentity, query: URLSearchParams, edition?: LocalEdition) {
  return read(pool, actor, async (c, user) => {
    requireProductionPermissions(user, ["style_progress.read"]);
    const key = query.get("order") ?? "";
    if (query.size !== 1 || !/^[1-9]\d*$/.test(key) || !Number.isSafeInteger(Number(key)))
      return planFail(400, "invalid_board_order");
    const { w, detail } = await load(c, user, edition);
    return detail(w.rows.find((r) => r.j === Number(key)) ?? planFail(404, "board_order_not_found"));
  });
}
export function lineHistory(pool: Pool, actor: TrustedIdentity) {
  return read(pool, actor, async (c) =>
    (
      await c.query<{ release: Release }>(
        "SELECT release FROM production_board_journal WHERE release IS NOT NULL ORDER BY revision",
      )
    ).rows.map((r) => r.release),
  );
}
async function recordJournal(
  c: PoolClient,
  user: TrustedIdentity,
  s: Data,
  action: Record<string, unknown>,
  publish: boolean,
  initial: boolean,
) {
  if (initial)
    await c.query("INSERT INTO production_board_journal(revision,actor_id,action,plan,release) VALUES(1,$1,$2,$3,$4)", [
      user.internalUserId,
      { mode: "baseline" },
      s.base.plan,
      s.base,
    ]);
  await c.query(
    "INSERT INTO production_board_journal(revision,actor_id,request_id,action,plan,release) VALUES($1,$2,$3,$4,$5,$6)",
    [s.revision, user.internalUserId, action.requestId, action, s.plan, publish ? s.base : null],
  );
}
async function recordWorkspace(c: PoolClient, s: Data) {
  await c.query(
    "INSERT INTO production_board_workspace(data) VALUES($1) ON CONFLICT(singleton) DO UPDATE SET data=excluded.data",
    [s],
  );
}
function calculate(w: Pick<Data, "plan" | "revision">, rows: Seed[], spec: BatchSpec) {
  requireLine(spec && ["ready", "conditional", "forecast"].includes(spec.materialMode ?? "ready"), "请选择供料条件");
  const result = buildTrial(w.plan, rows, spec);
  const preview: BatchPreview = {
    ...result,
    digest: planHash({ plan: w.plan, rows, spec, revision: w.revision, after: result.plan }),
  };
  return preview;
}
export async function previewLines(pool: Pool, actor: TrustedIdentity, body: Record<string, unknown>, edition?: LocalEdition) {
  requireProductionPermissions(actor, boardPermissions);
  const w = await readLines(pool, actor, edition);
  if (body.revision !== w.revision || body.source !== w.source || w.conflict) planFail(409, "board_stale");
  try {
    return calculate(w, w.rows, body.spec as BatchSpec);
  } catch (e) {
    return invalid(e);
  }
}
function invalid(e: unknown): never {
  if (e instanceof Error && /^[\u4e00-\u9fff\d]/.test(e.message)) return planFail(422, "board_rule_" + e.message.slice(0, 120));
  return planFail(422, "board_invalid");
}
function overlay(plan: Plan, live: Plan) {
  return withFacts(
    plan,
    live.slots.filter((l) => l.state !== "planned"),
  );
}
export async function writeLines(pool: Pool, actor: TrustedIdentity, body: Record<string, unknown>, edition?: LocalEdition) {
  requireProductionPermissions(actor, boardPermissions);
  const id = productionResourceUuid(body.requestId);
  const a = body as unknown as Action;
  const command = { requestId: id, previewHash: planHash(body), intent: { action: "board" } };
  const result = await runProductionCommand(pool, actor, command, boardPermissions, async (c, user) => {
    const { data: s, w, initial } = await load(c, user, edition);
    const rows = w.rows;
    if (body.revision !== s.revision || body.source !== w.source || (w.conflict && a.mode !== "discard"))
      planFail(409, "board_stale");
    const current = s.plan,
      prev = s.live,
      rev = s.revision;
    let publish = false;
    try {
      if (a.mode === "feedback") {
        if (a.input.action === "start") {
          const slot = s.live.slots.find((x) => x.id === a.input.id);
          requireLine(
            slot && s.live.slots.find((x) => x.group === slot.group && x.state === "planned")?.id === slot.id,
            "请按已保存的生产顺序上线",
          );
          requireLine(!groupDirty(s.live, s.plan, slot.group), "本组排单有变更，请先保存或放弃草稿");
          // A history entry from before the start may have moved the new online slot.
          // Keep the contiguous safe history on each side, including unrelated edits.
          const stack = [...s.back, ...s.forward];
          if (stack.length) {
            const old = await c.query<{ revision: number; plan: Plan }>(
              "SELECT revision,plan FROM production_board_journal WHERE revision=ANY($1::int[])",
              [stack],
            );
            const safe = new Set(
              old.rows.filter((t) => !groupDirty(s.live, overlay(t.plan, s.live), slot.group)).map((t) => t.revision),
            );
            for (const path of [s.back, s.forward]) {
              let boundary = path.length - 1;
              while (boundary >= 0 && safe.has(path[boundary])) boundary--;
              if (boundary >= 0) path.splice(0, boundary + 1);
            }
          }
        }
        s.live = applyFeedback(s.live, rows, a.input);
        s.plan = overlay(s.plan, s.live);
        requireLine(
          s.plan.slots.some((x) => x.id === a.input.id && x.state !== "planned"),
          "草稿已移走本段，请先核对",
        );
        if (a.choice) {
          const currentLine = s.live.slots.find((l) => l.id === a.input.id)!;
          s.plan = applyLink(s.plan, rows, currentLine.group, a.choice);
          s.editing = true;
          s.back.push(rev);
          s.forward = [];
        }
        s.reports++;
        s.last = a.input.shortClose
          ? "短装结单"
          : { pause: "暂停返排", start: "确认上线", progress: "登记进度", forecast: "调整预计", finish: "确认下线" }[
              a.input.action
            ];
      } else if (a.mode === "link") {
        s.plan = applyLink(s.plan, rows, a.group, a.choice);
        s.editing = true;
        s.back.push(rev);
        s.forward = [];
      } else if (a.mode === "start") {
        requireLine(!s.editing, "已在排单中");
        s.editing = true;
      } else if (a.mode === "batch") {
        requireLine(a.spec?.materialMode !== "forecast", "全量推演只读，不能写入草稿");
        const preview = calculate(s, rows, a.spec);
        requireLine(preview.digest === a.digest, "试排条件已变化，请重新生成");
        requireLine(preview.list.some((t) => t.id) && !same(current, preview.plan), "没有可放入草稿的变化");
        s.plan = preview.plan;
        s.editing = true;
        s.back.push(rev);
        s.forward = [];
      } else if (a.mode === "save") {
        requireLine(s.editing || s.reports > 0, "请先开始排单");
        requireLine(typeof a.note === "string" && a.note.length <= 200, "请核对版本说明");
        requireLine(!same(s.base.plan, s.plan) || s.reports > 0, "计划未变化");
        s.live = s.plan;
        s.base = release(s.base.v + 1, "生产计划", a.note.trim(), s.plan);
        publish = true;
      } else {
        requireLine(s.editing, "请先开始排单");
        if (a.mode === "discard") {
          s.plan = s.live;
          s.editing = false;
          if (w.conflict) s.base = { ...s.base, plan: s.live };
          s.back = [];
          s.forward = [];
        } else if (a.mode === "edit") {
          s.plan = applyEdit(s.plan, rows, a.edit);
          requireLine(!same(current, s.plan), "计划没有改变");
          s.back.push(rev);
          s.forward = [];
        } else if (a.mode === "undo" || a.mode === "redo") {
          const [source, dest] = a.mode === "undo" ? [s.back, s.forward] : [s.forward, s.back];
          const target = source.pop();
          requireLine(target, "没有可撤销或重做的修改");
          const prior = await c.query<{ plan: Plan }>("SELECT plan FROM production_board_journal WHERE revision=$1", [target]);
          s.plan = overlay(prior.rows[0].plan, s.live);
          dest.push(rev);
        } else throw new Error("操作无效");
      }
      if (publish) {
        s.editing = false;
        s.back = [];
        s.forward = [];
        s.reports = 0;
        delete s.last;
      }
      checkPlan(s.live, rows, publish);
      checkPlan(s.plan, rows, publish);
    } catch (e) {
      return invalid(e);
    }
    // The receipt, execution, journal and workspace commit or roll back together.
    // The native balance check needs to see this revision's finish disposition.
    s.revision++;
    await recordJournal(c, user, s, body, publish, initial);
    const orderIds = publish || a.mode === "feedback" ? await syncLines(c, user, id, rows, prev, s.live, s.bindings) : [];
    await recordWorkspace(c, s);
    return { result: { status: "applied" as const, requestId: id }, orderIds };
  });
  if (result.status === "rejected") return { error: result.error, receipt: result };
  return { ...await readLines(pool, actor, edition), receipt: result };
}
