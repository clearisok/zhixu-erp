import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { IncomingMessage } from "node:http";
import type { Pool, PoolClient } from "pg";
import type { TrustedIdentity } from "./auth/session.js";
import { HttpError } from "./http/errors.js";
import { readJsonBody } from "./http/request.js";
import { readPlanRule, type PlanRule } from "./toolbox-plan-rules.js";
import { accountPort } from "./personal-ainuoke/route.js";
import { calculateExisting, checkPayables, issueDraft, readPayment, type PaymentPlan, type Receipt } from "./toolbox-plan-draft.js";

const uuid = "[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}";
const route = new RegExp(
  "^/api/v1/toolbox/plan-records(?:[?]before=(" + uuid + ")|/(" + uuid + ")(/draft|/update|/confirm|/readback)?|(/check|/existing))?$",
);
export function recordsRoute(raw: string) {
  const match = route.exec(raw);
  return match && { before: match[1], id: match[2], action: match[3] ?? match[4] };
}
type Context = { pool: Pool; actor: TrustedIdentity; socket: string; drafts: boolean };
type Snapshot = { rule: PlanRule; data: Record<string, unknown>; plan: PaymentPlan };
type Preview = Snapshot & { id: string; expires: number };
type Grant = {
  generation?: symbol;
  revision: string;
  id: string;
  owner: string;
  expires: number;
  attempt: number;
  update: boolean;
};
type Row = Snapshot & {
  id: string;
  createdAt: Date;
  supplier: string;
  target: string;
  count: number;
  correctedBy: string | null;
  corrects: string | null;
  state: "saved" | "processing" | Receipt["state"];
  pp: string;
  message: string;
  attempt: number;
};

function conflict(message: string): never {
  throw new HttpError(409, "plan_record_conflict", message);
}
function invalid(): never {
  throw new HttpError(400, "invalid_plan_operation", "请检查开票操作和确认信息。");
}

// Calculations are private, short-lived and replaceable. No workbook or
// unconfirmed calculation is written to the business database.
class PlanStore {
  current = new Map<string, Preview>();
  calculations = new Map<string, symbol>();
  originals = new Map<string, { pp: string; stamp: string; revision: string; expires: number }>();
  grants = new Map<string, Grant>();
  sweep() {
    const now = Date.now();
    for (const [key, item] of this.originals) if (item.expires <= now) this.originals.delete(key);
    for (const [key, item] of this.current) if (item.expires <= now) this.current.delete(key);
    for (const [key, item] of this.grants) if (item.expires <= now) this.grants.delete(key);
  }
}
const stores = new WeakMap<Pool, PlanStore>();
function storeFor(pool: Pool) {
  let store = stores.get(pool);
  if (!store) {
    store = new PlanStore();
    stores.set(pool, store);
  }
  store.sweep();
  return store;
}

export function planResult(ctx: Context, rule: PlanRule) {
  const store = storeFor(ctx.pool);
  const owner = ctx.actor.userId;
  const generation = Symbol();
  store.calculations.set(owner, generation);
  store.current.delete(owner);
  store.originals.delete(owner);
  for (const [token, grant] of store.grants) if (grant.owner === owner) store.grants.delete(token);
  return (body: Record<string, unknown>) => {
    const { _plan, ...data } = body;
    const plan = _plan as PaymentPlan | undefined;
    const extra = {
      drafts: ctx.drafts,
      sourceCount: plan?.count ?? 0,
      reason: plan?.reason ?? "请重新核算开票需求。",
    };
    if (
      store.calculations.get(owner) !== generation ||
      !plan ||
      !data.text ||
      data.trial !== false ||
      data.difference !== "0.00" ||
      data.ruleVersion !== rule.version ||
      plan.version !== rule.version ||
      !Array.isArray(plan.ids) ||
      !Array.isArray(data.groups)
    )
      return { ...data, ...extra };
    const id = randomUUID();
    store.current.set(owner, { id, rule, data, plan, expires: Date.now() + 15 * 60_000 });
    // Expire the in-memory snapshot even when no later request sweeps it.
    setTimeout(() => {
      if (store.current.get(owner)?.id === id) store.current.delete(owner);
    }, 15 * 60_000).unref();
    return { ...data, ...extra, preview: id };
  };
}

// Order by the database timestamp and id, without losing microseconds on a
// browser round trip. Fetch large snapshots for an owned detail only.
const summary = `r.id, r.created_at AS "createdAt", r.supplier, r.target::text, r.invoice_count AS count,
  (SELECT src.id FROM toolbox_plan_records src WHERE src.owner_id=r.owner_id
     AND src.id::text=r.calculation->>'corrects' AND src.supplier=r.supplier AND src.target=r.target) AS corrects,
  (SELECT fixed.id FROM toolbox_plan_records fixed WHERE fixed.owner_id=r.owner_id
     AND fixed.calculation->>'corrects'=r.id::text AND fixed.supplier=r.supplier AND fixed.target=r.target
     ORDER BY fixed.created_at DESC, fixed.id DESC LIMIT 1) AS "correctedBy",
  CASE WHEN e.state='processing' AND e.created_at < now() - interval '5 minutes' THEN 'uncertain'
    ELSE COALESCE(e.state,'saved') END AS state,
  r.application ? 'existing' AS "fromPP",
  COALESCE(NULLIF(e.pp,''), r.application->'existing'->>'pp','') AS pp, COALESCE(e.message,'') AS message`;
const latest = `LEFT JOIN LATERAL (
    SELECT * FROM toolbox_plan_events ev WHERE ev.record_id=r.id
    ORDER BY attempt DESC, receipt DESC LIMIT 1
  ) e ON true`;
async function find(db: Pool | PoolClient, actor: TrustedIdentity, id: string) {
  const { rows } = await db.query<Row>(
    `SELECT ${summary}, COALESCE(e.attempt,0) AS attempt, r.calculation AS data,
      r.application AS plan, r.rule FROM toolbox_plan_records r ${latest}
      WHERE r.owner_id=$1 AND r.id=$2`,
    [actor.internalUserId, id],
  );
  if (!rows.length) throw new HttpError(404, "plan_not_found", "未找到开票记录。");
  return rows[0];
}

// Match the pinned engine's normalized declaration keys. Quantities can
// have 14 decimal places, so never compare floating point subtotals.
function sourceText(value: unknown) {
  return typeof value === "string" ? value.normalize("NFKC").replace(/\s+/g, "").toLowerCase() : null;
}
function quantity(value: unknown) {
  if (typeof value !== "string" || !/^\d{1,18}(?:\.\d{1,14})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole + fraction.padEnd(14, "0"));
}

// Bind the user-visible tickets to the exact, ordered payable rows again at
// confirmation and at reservation. A v1 payload may only express one purpose.
function problem(row: Pick<Row, "rule" | "data" | "plan" | "supplier" | "target" | "count" | "correctedBy">, version: number) {
  const { plan, data } = row;
  if (row.correctedBy) return "原记录已更正，请使用更正记录。";
  if (row.rule.version !== version || plan.version !== version)
    return "上限规则已更新，请重新核算。";
  if (plan.reason) return plan.reason;
  const mismatch = "待应付来源与开票明细不一致，请重新核实。";
  if (
    plan.supplier !== row.supplier || plan.expected !== row.target ||
    data.supplier !== row.supplier || data.target !== row.target ||
    data.ruleVersion !== version || data.trial !== false || data.difference !== "0.00" ||
    !Array.isArray(plan.scope) || plan.scope.length !== plan.count || !plan.count ||
    !Array.isArray(plan.ids) || plan.ids.length !== plan.count ||
    new Set(plan.ids).size !== plan.count ||
    !Array.isArray(data.groups) || data.groups.length !== row.count ||
    (plan.purposes !== undefined &&
      (!Array.isArray(plan.purposes) || plan.purposes.length !== row.count))
  ) return mismatch;
  const pp = data.originalPP as Record<string, unknown> | undefined;
  if (pp || plan.existing) {
    if (!pp || !plan.existing || pp.pp !== plan.existing.pp ||
        !/^PP[0-9]{7}$/.test(plan.existing.pp) || !/^[a-f0-9]{64}$/.test(plan.existing.stamp) ||
        data.count !== plan.count) return mismatch;
  }
  const cents = (value: unknown) =>
    typeof value === "string" && /^-?\d{1,14}\.\d{2}$/.test(value)
      ? Number(value.replace(".", ""))
      : NaN;
  const used = new Set<string>();
  let offset = 0, total = 0, adjustment = 0;
  for (const [index, group] of data.groups.entries()) {
    const purpose = plan.purposes ? plan.purposes[index] : plan.domestic ? "内销" : "退税候选";
    if (!group?.selected || group.issue || !["内销", "退税候选"].includes(purpose) ||
        group.purpose !== purpose || !Array.isArray(group.lines) || !group.lines.length)
      return mismatch;
    let ticket = 0;
    for (const line of group.lines) {
      if (typeof line?.source !== "string" || !line.source) return mismatch;
      const contracts = new Set<string>();
      let qty = BigInt(0);
      let linePay = 0, original = 0;
      for (const source of line.source.split("、")) {
        const key = plan.ids[offset];
        const part = plan.scope[offset++] as Record<string, unknown>;
        if (!/^\d+$/.test(source) || typeof key !== "string" || !/^[1-9]\d{0,15}$/.test(key) ||
            used.has(source) || part?.id !== key || part.ticket !== index + 1 ||
            typeof part.contract !== "string" || !part.contract ||
            sourceText(part.declaration) !== sourceText(line.declaration) ||
            sourceText(part.item) !== sourceText(line.item) ||
            (purpose === "退税候选" && (sourceText(part.name) !== sourceText(line.name) ||
              sourceText(part.unit) !== sourceText(line.unit))) ||
            cents(part.base) + cents(part.adjustment) !== cents(part.pay)) return mismatch;
        const amount = quantity(part.qty);
        if (amount === null || amount <= 0) return mismatch;
        qty += amount;
        contracts.add(part.contract);
        used.add(source);
        linePay += cents(part.pay);
        original += cents(part.base);
      }
      if (qty !== quantity(line.qty) || [...contracts].join("、") !== line.contract ||
          !Number.isSafeInteger(linePay) || linePay !== cents(line.value) ||
          !Number.isSafeInteger(original) || original !== cents(line.original)) return mismatch;
      ticket += linePay;
      adjustment += linePay - original;
    }
    if (ticket !== cents(group.sum)) return mismatch;
    total += ticket;
  }
  return offset === plan.count && total === cents(row.target) && adjustment === cents(data.net) &&
    plan.domestic === data.groups.every(g => g.purpose === "内销") ? "" : mismatch;
}

function publicDetail(ctx: Context, row: Row, version: number, revision?: string) {
  const { plan, attempt, ...detail } = row;
  const reason = problem(row, version);
  let confirmation = "";
  if (revision && ctx.drafts && !reason && ["saved", "rejected"].includes(row.state)) {
    const store = storeFor(ctx.pool);
    if (store.grants.size >= 4096) store.grants.delete(store.grants.keys().next().value!);
    confirmation = randomUUID();
    store.grants.set(confirmation, {
      generation: store.calculations.get(ctx.actor.userId),
      revision,
      id: row.id,
      owner: ctx.actor.userId,
      attempt,
      update: !!plan.existing,
      expires: Date.now() + 5 * 60_000,
    });
  }
  return { ...detail, drafts: ctx.drafts, reason, sourceCount: plan.count, confirmation };
}

// Serialize only reservation and rule checks, never hold database locks while
// waiting for ERP. The committed intent is the crash barrier.
async function transact<T>(pool: Pool, work: (client: PoolClient, version: number) => Promise<T>) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(289, 1)");
    const result = await work(client, (await readPlanRule(client)).version);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

function selectedGroups(data: Record<string, unknown>) {
  const groups = data.groups as { selected: boolean; issue: string }[];
  return groups.filter((g) => g.selected && !g.issue);
}

async function requireFree(db: Pool | PoolClient, plan: PaymentPlan, current?: string) {
  const held = await db.query(
    `SELECT 1 FROM toolbox_plan_records r ${latest}
    WHERE r.id IS DISTINCT FROM $3::uuid AND (
      ((r.application->'ids') ?| $1::text[] AND
        (e.state IN ('processing','draft','uncertain') OR r.application ? 'existing'))
      OR ($2::text IS NOT NULL AND (r.application->'existing'->>'pp'=$2 OR e.pp=$2)))
    LIMIT 1`,
    [plan.ids, plan.existing?.pp ?? null, current ?? null],
  );
  if (held.rowCount) conflict("所选待应付明细已有付款申请或正在核实，请先查单。");
}

// Only a lookup key, target and whole-ticket edits come from the browser.
async function existing(ctx: Context, body: Record<string, unknown>, revision: string) {
  if (!ctx.drafts) throw new HttpError(403, "plan_existing_disabled", "未启用内网草稿核算。");
  const { pp, target, choices = null, trial = false, version } = body;
  const money = (a: unknown) => typeof a === "string" && /^\d{1,12}(?:\.\d{1,2})?$/.test(a) && Number(a) > 0;
  if (Object.keys(body).some(k => !["pp", "target", "choices", "trial", "version"].includes(k)) ||
      typeof pp !== "string" || !/^PP[0-9]{7}$/.test(pp) || !money(target) ||
      typeof trial !== "boolean" || !Number.isSafeInteger(version)) invalid();
  if (choices !== null) {
    if (typeof choices !== "object" || Array.isArray(choices)) invalid();
    for (const [key, edits] of Object.entries(choices)) {
      if (!/^[1-9]\d{0,3}$/.test(key) || !edits || typeof edits !== "object" || Array.isArray(edits)) invalid();
      for (const [index, amount] of Object.entries(edits))
        if (!/^[1-9]\d{0,3}$/.test(index) || !money(amount)) invalid();
    }
  }
  const { pool, actor } = ctx;
  const rule = await readPlanRule(pool);
  const store = storeFor(pool);
  const prior = store.originals.get(actor.userId);
  if (choices !== null && (!prior || prior.pp !== pp || prior.revision !== revision))
    conflict("请先读取本人原单，再调整分摊。");
  const finish = planResult(ctx, rule);
  const generation = store.calculations.get(actor.userId);
  if (rule.version !== version) throw new HttpError(409, "plan_rule_conflict", "上限规则已变化，请重新读取。");
  const linked = await pool.query<{ id: string }>(
    `SELECT r.id FROM toolbox_plan_records r ${latest}
     WHERE r.owner_id=$1 AND (r.application->'existing'->>'pp'=$2 OR e.pp=$2) LIMIT 1`,
    [actor.internalUserId, pp],
  );
  if (linked.rows.length) return { related: linked.rows[0].id };
  await requireConnection(ctx, revision);
  const result = await calculateExisting(ctx.socket, actor.userId, revision, rule, { pp, target, trial, choices });
  await requireConnection(ctx, revision);
  const plan = result._plan as PaymentPlan;
  if (plan.existing?.pp !== pp || !Array.isArray(plan.ids) || result.count !== plan.count ||
      Number(result.target) !== Number(target) || result.ruleVersion !== (await readPlanRule(pool)).version)
    conflict("原单明细或上限已变化，请重新读取。");
  await requireFree(pool, plan);
  if (generation !== store.calculations.get(actor.userId) ||
      (choices !== null && plan.existing.stamp !== prior?.stamp))
    conflict("草稿或核算范围有变化，请重新读取原单。");
  store.originals.set(actor.userId, { ...plan.existing, revision, expires: Date.now() + 15 * 60_000 });
  return finish(result);
}

async function requireConnection(ctx: Context, revision: string) {
  const view = await accountPort(ctx.socket)(ctx.actor.userId, { action: "view" });
  if ("error" in view || view.revision !== revision || view.state !== "enabled" || !view.connected)
    conflict("本人连接已变化，请重新核对。");
}

// The original receipt and calculation are immutable. Use their historical
// rule and keep every reservation, even if the ERP now matches the plan.
async function readback(ctx: Context, id: string, revision: string) {
  if (!ctx.drafts) throw new HttpError(403, "plan_readback_disabled", "当前未开放内网原单回查。");
  const { actor, pool, socket } = ctx;
  const row = await find(pool, actor, id);
  if (!["draft", "uncertain"].includes(row.state) || !/^PP[0-9]{7}$/.test(row.pp))
    conflict("当前记录没有可回查的付款单号。");
  const reason = problem(row, row.rule.version);
  if (reason) conflict(reason);
  await requireConnection(ctx, revision);
  const result = await readPayment(socket, actor.userId, revision, row.rule, row.plan, row.pp);
  await requireConnection(ctx, revision);
  if (!isDeepStrictEqual(row, await find(pool, actor, id)))
    conflict("办理状态已变化，请重新核对记录。");
  const matches = result.draft && result.payment === "wire" && result.rows === row.plan.count &&
    result.linked === row.plan.count && result.mismatched === 0 &&
    result.header === row.target && result.total === row.target && result.adjustment === row.data.net;
  return { ...result, pp: row.pp, matches, checkedAt: new Date().toISOString() };
}

// Inspect an existing owned record or the live preview. No save, advisory
// lock, confirmation grant, reservation or call to the draft endpoint.
async function precheck(ctx: Context, body: Record<string, unknown>, revision: string) {
  if (!ctx.drafts) throw new HttpError(403, "plan_check_disabled", "当前未开放内网建单检查。");
  const { actor, pool } = ctx;
  const preview = Object.hasOwn(body, "preview");
  const id = preview ? body.preview : body.id;
  if (Object.keys(body).length !== 1 || typeof id !== "string" || !new RegExp("^" + uuid + "$").test(id))
    invalid();
  const generation = storeFor(pool).calculations.get(actor.userId);
  async function snapshot() {
    if (!preview) {
      const row = await find(pool, actor, id as string);
      if (!["saved", "rejected"].includes(row.state)) conflict("办理状态已变化，请先核对记录。");
      return row;
    }
    const value = storeFor(pool).current.get(actor.userId);
    if (!value || value.id !== id) conflict("核算结果已失效，请重新核算。");
    const groups = selectedGroups(value.data);
    return {
      ...value, data: { ...value.data, groups }, count: groups.length, correctedBy: null,
      supplier: String(value.data.supplier), target: String(value.data.target), attempt: 0,
    };
  }
  async function verify() {
    const row = await snapshot();
    const rule = await readPlanRule(pool);
    if (row.plan.existing) conflict("原单无需建单前检查。");
    const reason = problem(row, rule.version);
    if (reason) conflict(reason);
    await requireFree(pool, row.plan);
    await requireConnection(ctx, revision);
    if (generation !== storeFor(pool).calculations.get(actor.userId)) conflict("核算结果已变化，请重新检查。");
    return { plan: row.plan, rule, attempt: row.attempt };
  }
  const before = await verify();
  const result = await checkPayables(ctx.socket, actor.userId, revision, before.rule, before.plan);
  // A read may take several report pages. Recheck state after the last page.
  const after = await verify();
  if (after.attempt !== before.attempt) conflict("办理状态已变化，请重新检查。");
  return { ...result, checkedAt: new Date().toISOString() };
}

async function save(ctx: Context, id: string) {
  const { actor, pool } = ctx;
  const value = storeFor(pool).current.get(actor.userId);
  if (!value || value.id !== id) conflict("核算结果已失效，请重新核算。");
  const { data, rule, plan } = value;
  const selected = selectedGroups(data);
  const count = selected.length;
  if (!count || !data.text || !plan || !Number.isSafeInteger(plan.count) || plan.count < 1) invalid();
  await transact(pool, async (db, version) => {
    if (version !== rule.version || storeFor(pool).current.get(actor.userId) !== value)
      conflict("上限规则或明细已更新，请重新核算。");
    if (plan.existing) {
      if (!ctx.drafts || plan.reason || !plan.ids.length || plan.count !== data.count)
        conflict("无法保存原单核算，请重新读取。");
      await requireFree(db, plan, id);
    }
    await db.query(
      `INSERT INTO toolbox_plan_records
      (id, owner_id, supplier, target, invoice_count, calculation, rule, application)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (id) DO NOTHING`,
      [
        id,
        actor.internalUserId,
        data.supplier,
        data.target,
        count,
        { ...data, groups: selected },
        rule,
        plan,
      ],
    );
  });
}

async function draft(ctx: Context, id: string, token: string, revision: string, update: boolean) {
  const { actor, pool } = ctx;
  if (!ctx.drafts) throw new HttpError(403, "plan_draft_disabled", "当前未开放内网生成付款单。");
  const store = storeFor(pool);
  const grant = store.grants.get(token);
  if (!grant || grant.id !== id || grant.revision !== revision || grant.owner !== actor.userId || grant.update !== update)
    conflict("确认已失效，请重新打开记录核对。");
  store.grants.delete(token);
  const requestId = randomUUID();
  const row = await transact(pool, async (db, version) => {
    const item = await find(db, actor, id);
    const { plan } = item;
    if (
      store.calculations.get(actor.userId) !== grant.generation ||
      update !== !!plan.existing || grant.attempt !== item.attempt ||
      item.rule.version !== version ||
      grant.expires <= Date.now() ||
      !["saved", "rejected"].includes(item.state)
    )
      conflict("单据状态或规则已更新，请先查看原记录。");
    const reason = problem(item, version);
    if (reason) conflict(reason);
    // The lookup spans owners deliberately. Do not disclose who holds a
    // conflicting source or which document it belongs to.
    await requireFree(db, plan, id);
    await db.query(
      `INSERT INTO toolbox_plan_events(record_id, attempt, request_id, state)
      VALUES($1,$2,$3,'processing')`,
      [id, item.attempt + 1, requestId],
    );
    return item;
  });
  const receipt = await issueDraft(ctx.socket, actor.userId, revision, requestId, row.rule, row.plan);
  await pool.query(
    `INSERT INTO toolbox_plan_events(record_id, attempt, request_id, state, pp, message)
    VALUES($1,$2,$3,$4,$5,$6)`,
    [id, row.attempt + 1, requestId, receipt.state, receipt.pp, receipt.message],
  );
}

export async function planRecords(
  ctx: Context,
  request: IncomingMessage,
  path: NonNullable<ReturnType<typeof recordsRoute>>,
) {
  const { pool, actor } = ctx;
  let id = path.id;
  let binding: string | undefined;
  const generation = storeFor(pool).calculations.get(actor.userId);
  if (request.method === "GET" && !path.action) {
    if (!id) {
      const { rows } = await pool.query(
        `SELECT ${summary} FROM toolbox_plan_records r ${latest}
        WHERE r.owner_id=$1 AND ($2::uuid IS NULL OR (r.created_at,r.id) <
          (SELECT created_at,id FROM toolbox_plan_records WHERE owner_id=$1 AND id=$2))
        ORDER BY r.created_at DESC,r.id DESC LIMIT 31`,
        [actor.internalUserId, path.before ?? null],
      );
      return { items: rows.slice(0, 30), more: rows.length > 30, drafts: ctx.drafts };
    }
  } else if (request.method === "POST" && !path.before && (!id || path.action)) {
    const body = await readJsonBody(request, path.action === "/existing" ? 65536 : 512);
    if (id || path.action === "/check" || path.action === "/existing") {
      const revision = request.headers["x-tool-revision"];
      if (typeof revision !== "string" || !/^[a-f0-9]{64}$/.test(revision)) invalid();
      if (path.action === "/existing") return existing(ctx, body, revision);
      if (path.action === "/check") return precheck(ctx, body, revision);
      if (!id) invalid();
      if (path.action === "/readback") {
        if (Object.keys(body).length) invalid();
        return readback(ctx, id, revision);
      }
      if (path.action === "/confirm") {
        if (Object.keys(body).length) invalid();
        if (!ctx.drafts) throw new HttpError(403, "plan_draft_disabled", "当前未开放内网生成付款单。");
        await requireConnection(ctx, revision);
        binding = revision;
      } else {
        if (
          Object.keys(body).length !== 2 ||
          body.confirm !== true ||
          typeof body.confirmation !== "string"
        )
          invalid();
        await draft(ctx, id, body.confirmation, revision, path.action === "/update");
      }
    } else {
      if (Object.keys(body).length !== 1 || typeof body.preview !== "string") invalid();
      id = body.preview;
      await save(ctx, id);
    }
  } else throw new HttpError(405, "method_not_allowed", "不支持此操作。");
  const row = await find(pool, actor, id);
  const version = (await readPlanRule(pool)).version;
  if (binding && generation !== storeFor(pool).calculations.get(actor.userId))
    conflict("核算结果已变化，请重新打开记录。");
  const result = publicDetail(ctx, row, version, binding);
  if (binding && !result.confirmation) conflict(result.reason || "申请状态已变化，请先核对记录。");
  return result;
}
