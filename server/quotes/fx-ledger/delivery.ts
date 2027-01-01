import type { PoolClient } from "pg";
import { effectiveOrderJoins, sourceOwnerSql } from "../../sales-orders/effective-order-sql.js";
import { productHash } from "../../sales-orders/product-snapshot.js";
import { validDay, type FxDate, type FxVerification } from "../../../features/quote-center/model/fx-ledger.js";
import { assertLedgerWrite, conflict, ledgerReadOnly } from "./common.js";

export type DateBasis = {
  id: string;
  number: string;
  contractNo: string | null;
  quantity: string | null;
  lifecycle: string;
  date: FxDate;
  generation: string;
  directoryTarget: string;
  binding: string;
  locked: boolean;
  skipped: string | null;
  keep: string | null;
  lastDecision: string | null;
  verified: { scope: string; items: FxVerification[] } | null;
  months: string[];
  frozen: boolean;
  financeHash: string;
  changed: boolean;
};
type SourceRow = {
  id: string;
  number: string;
  lifecycle: string;
  quantity: string | null;
  owner: string | null;
  link: string | null;
  contract: string | null;
  source: string | null;
  bill: string | null;
  aliases: number;
  attribution: number;
  hash: string;
  fetched: Date | null;
  observed: Date | null;
  directory: string | null;
  trust: boolean | null;
  generation: string;
  catalogSeq: string;
  profile: string | null;
  simultaneous: boolean;
  configured: boolean;
  present: boolean;
  quarantined: boolean;
  account: string | null;
  operator: string | null;
  pendingQuantity: boolean;
};
type Decision = {
  seq: string;
  orderId: string;
  kind: string;
  target: string;
  evidence: { scope: string; items: FxVerification[]; binding?: string; date?: FxDate };
};
type Month = { orderId: string; month: string; status: string | null; allocation: string | null; plan: string | null };
function project(row: SourceRow, decisions: Decision[], months: Month[]): DateBasis {
  const locked = decisions.find((d) => ["lock", "unlock"].includes(d.kind))?.kind === "lock";
  const verify = decisions.find((d) => d.kind === "verify")?.evidence ?? null;
  const adopted = decisions.find((d) => d.kind === "date" || d.kind === "keep_date");
  const binding = productHash([
    row.owner,
    row.link,
    row.source,
    row.bill,
    row.attribution,
    row.profile,
    row.account,
    row.operator,
  ]);
  const generation = productHash([binding, row.generation, row.contract, row.directory]);
  let day = row.contract,
    warning: string | null = null,
    pending = false;
  const observed = row.observed?.getTime() ?? 0,
    fetched = row.fetched?.getTime() ?? 0;
  // Same-day polls and a late, older detail must not cancel a reviewed date.
  // Only a genuine transition of this directory identity advances its target.
  const relevant = row.configured;
  const directoryTarget = productHash([binding, row.catalogSeq, row.directory]);
  const lastObservation =
    adopted?.evidence.binding === binding && adopted.evidence.date?.observedAt
      ? Date.parse(adopted.evidence.date.observedAt)
      : 0;
  const sameEvidence =
    adopted?.target === directoryTarget &&
    (row.contract === adopted.evidence.date?.contract || (adopted.kind === "date" && fetched < lastObservation));
  if (!row.link || !row.owner || !row.source || row.aliases !== 1) warning = "合同绑定或有效归属待核";
  else if (row.simultaneous) warning = "同一时点的合同交期相互矛盾";
  else if (relevant && (!row.trust || !row.present || row.quarantined)) warning = "目录缺席、隔离或来源身份待核";
  else if (relevant && observed < lastObservation && fetched < lastObservation)
    warning = "目录早于已核实交期，请等待最新证据";
  else if (relevant && observed >= fetched && row.directory !== row.contract) {
    if (!validDay(row.directory)) warning = "艾诺科交期待补";
    else if (observed === fetched) warning = "同一时点的合同交期相互矛盾";
    else if (sameEvidence) day = adopted.kind === "date" ? row.directory : row.contract;
    else pending = true;
  }
  if (!warning && !pending && !validDay(day)) warning = "缺少成衣交期";
  const fingerprint = productHash([
    generation,
    row.hash,
    row.quantity,
    row.pendingQuantity,
    day,
    pending,
    warning,
    adopted?.seq,
  ]);
  return {
    id: row.id,
    number: row.number,
    contractNo: row.bill,
    quantity: row.pendingQuantity ? null : row.quantity,
    lifecycle: row.lifecycle,
    date: {
      contract: row.contract,
      directory: row.trust ? row.directory : null,
      day,
      pending,
      warning,
      fingerprint,
      observedAt: row.trust && row.observed ? row.observed.toISOString() : null,
    },
    binding,
    generation,
    directoryTarget,
    locked,
    verified: verify,
    skipped: decisions.find((d) => d.kind === "skip")?.target ?? null,
    keep: decisions.find((d) => d.kind === "keep")?.target ?? null,
    lastDecision: decisions[0]?.seq ?? null,
    changed: row.generation !== "0",
    months: [...new Set(months.map((m) => m.month))].sort(),
    frozen: months.some((m) => m.status === "locked" || m.status === "confirmed"),
    financeHash: productHash(months),
  };
}

/** One current proposal per effective order is a projection of durable evidence.
 * Read on demand and on dashboard refresh, including after a crash; consuming
 * an observation never depends on advancing an in-memory worker cursor. */
export async function deliveryBases(c: PoolClient, ids: string[]) {
  const bases = new Map<string, DateBasis>();
  if (!ids.length) return bases;
  const rows = (
    await c.query<SourceRow>(
      `WITH profiles AS (
 SELECT p.*,count(*) OVER()::int AS n FROM ainuoke_source_profiles p WHERE p.enabled
 ), chosen AS (SELECT * FROM profiles ORDER BY source_key LIMIT 1)
 SELECT so.id::text,so.order_no AS number,so.lifecycle_state AS lifecycle,m.sales_order_id::text AS owner,
  m.quantity::text,m.contract_delivery_date::text AS contract,m.source_id AS source,m.sales_contract_no AS bill,m.source_hash AS hash,
  m.fetched_at AS fetched,l.id::text AS link,attribution.attribution_version AS attribution,
  (SELECT count(*)::int FROM sales_order_effective_identities i JOIN ainuoke_sales_order_contract_mirrors mm
    ON mm.sales_order_id=i.original_order_id WHERE i.effective_order_id=so.id) AS aliases,
  EXISTS(SELECT 1 FROM ainuoke_sales_order_color_mirrors cm WHERE cm.sales_order_id=m.sales_order_id
    AND cm.source_metadata->>'quantityPendingConfirmation'='true') AS "pendingQuantity",
  EXISTS(SELECT 1 FROM ainuoke_source_profiles) AS configured,p.source_key AS profile,p.account_fingerprint AS account,s.operator_id::text AS operator,
  e.delivery_date AS directory,r.captured_at AS observed,
  (p.n=1 AND r.account_fingerprint=p.account_fingerprint AND s.operator_id=r.actor_user_id
   AND EXISTS(SELECT 1 FROM app_users u WHERE u.id=r.actor_user_id AND u.active)
   AND e.sales_contract_no=m.sales_contract_no AND e.observed_run_id=p.catalog_run_id AND e.visible) AS trust,
  e.source_lifecycle_state='present' AS present, st.quarantined_job_id IS NOT NULL AS quarantined,
  EXISTS(SELECT 1 FROM quote_fx_observations o WHERE o.source_id=m.source_id AND o.contract_no=m.sales_contract_no
    AND o.kind='mirror' AND o.conflicting_at=m.fetched_at) AS simultaneous,
  coalesce((SELECT max(o.seq) FROM quote_fx_observations o
    WHERE o.source_key=p.source_key AND o.source_id=m.source_id AND o.contract_no=m.sales_contract_no AND o.kind='catalog'),0)::text AS "catalogSeq",
  coalesce((SELECT max(o.seq) FROM quote_fx_observations o WHERE o.source_id=m.source_id AND o.contract_no=m.sales_contract_no),0)::text AS generation
 FROM sales_orders so ${effectiveOrderJoins(true)}
 LEFT JOIN ainuoke_sales_order_contract_mirrors m ON m.sales_order_id=${sourceOwnerSql(true)}
 LEFT JOIN sales_order_source_links l ON l.sales_order_id=m.sales_order_id AND l.source_system='ainuoke' AND l.source_entity_type='sales_contract'
 AND l.external_id=m.source_id AND l.sales_contract_no=m.sales_contract_no
 LEFT JOIN chosen p ON TRUE LEFT JOIN ainuoke_sync_controls s ON s.source_key=p.source_key
 LEFT JOIN ainuoke_catalog_entries e ON e.source_key=p.source_key AND e.source_id=m.source_id
 LEFT JOIN ainuoke_catalog_runs r ON r.source_key=p.source_key AND r.id=p.catalog_run_id
 LEFT JOIN ainuoke_contract_sync_state st ON st.source_key=p.source_key AND st.source_id=m.source_id
 WHERE so.id=ANY($1::uuid[]) AND so.id=attribution.effective_order_id ORDER BY so.id`,
      [ids],
    )
  ).rows;
  const decisions = (
    await c.query<Decision>(
      `SELECT DISTINCT ON (sales_order_id,kind)
  seq::text,sales_order_id::text AS "orderId",kind,target,evidence FROM quote_fx_decisions d
  WHERE sales_order_id=ANY($1::uuid[]) AND kind<>'finance' ORDER BY sales_order_id,kind,d.seq DESC`,
      [ids],
    )
  ).rows;
  const months = (
    await c.query<Month>(
      `WITH assigned AS (
   SELECT h.sales_order_id AS id,l->>'month' AS month,h.current_version_id::text AS plan,NULL::text AS allocation
   FROM server_closing_month_plan_heads h JOIN server_closing_month_plan_versions v ON v.id=h.current_version_id
   CROSS JOIN LATERAL jsonb_array_elements(v.lines) AS l WHERE h.sales_order_id=ANY($1::uuid[]) AND l->>'month' IS NOT NULL
   UNION ALL
   SELECT a.sales_order_id,p.month,NULL::text,v.id::text FROM server_closing_allocations a
   JOIN server_closing_periods p ON p.id=a.period_id JOIN server_closing_allocation_heads h ON h.allocation_id=a.id
   JOIN server_closing_allocation_versions v ON v.id=h.current_version_id AND v.status='active' WHERE a.sales_order_id=ANY($1::uuid[])
  ) SELECT DISTINCT assigned.id::text AS "orderId",assigned.month,pv.status,plan,allocation FROM assigned
   LEFT JOIN server_closing_periods p ON p.month=assigned.month
   LEFT JOIN server_closing_period_heads ph ON ph.period_id=p.id LEFT JOIN server_closing_period_versions pv ON pv.id=ph.current_version_id
   ORDER BY 1,2,3,4,5`,
      [ids],
    )
  ).rows;
  for (const row of rows) {
    const ds = decisions.filter((d) => d.orderId === row.id).sort((a, b) => Number(b.seq) - Number(a.seq));
    bases.set(
      row.id,
      project(
        row,
        ds,
        months.filter((m) => m.orderId === row.id),
      ),
    );
  }
  return bases;
}
// During a ledger pause, ordinary orders with no relevant event remain usable.
export async function protectCommercialChange(
  c: PoolClient,
  id: string,
  basis: DateBasis | undefined,
  selectedFx = false,
) {
  if (ledgerReadOnly()) {
    if (selectedFx) assertLedgerWrite();
    const linked = await c.query(
      `SELECT 1
      FROM sales_order_commercial_heads h
      JOIN sales_order_commercial_versions v ON v.id=h.current_version_id
      JOIN quote_fx_prices p ON p.quote_id=v.quote_id AND p.revision_id=v.revision_id
      WHERE h.sales_order_id=$1 AND p.event_id IS NOT NULL
        AND (p.price_version_id=v.price_version_id OR EXISTS (
          SELECT 1 FROM sales_order_commercial_lines l WHERE l.commercial_version_id=v.id
            AND (l.price_version_id=p.price_version_id OR l.source_snapshot?'fx'))) LIMIT 1`,
      [id],
    );
    if (linked.rowCount) assertLedgerWrite();
  }
  validateDeal(basis);
}
export function protectDeal(basis: DateBasis | undefined) {
  assertLedgerWrite();
  validateDeal(basis);
}
function validateDeal(basis: DateBasis | undefined) {
  if (!basis) conflict("订单归属已变更");
  if (basis.locked) conflict("订单已锁价，请先在报价中心解锁");
  if (basis.frozen) conflict("部分或全部数量已确认或锁月，不能调整整单成交");
  if (["cancelled", "completed"].includes(basis.lifecycle)) conflict("已完成或取消的订单不可调价");
}
export function pricedDay(basis: DateBasis | undefined) {
  if (!basis || basis.date.warning || basis.date.pending || !basis.date.day)
    conflict(basis?.date.warning ?? "请先核对艾诺科成衣交期");
  return basis.date.day;
}

/** Revalidate heads after acquiring physical order locks. A SERIALIZABLE
 * snapshot may predate a concurrent READ COMMITTED month/contract writer.
 * A row changed since the snapshot raises 40001, forcing the full retry.
 * Never wait for a period whose owner may already be waiting on this SO. */
export async function lockAdoptionInputs(c: PoolClient, ids: string[]) {
  if (!ids.length) return;
  await c.query(
    `SELECT sales_order_id FROM sales_order_commercial_heads
     WHERE sales_order_id=ANY($1::uuid[]) ORDER BY sales_order_id FOR SHARE`,
    [ids],
  );
  await c.query(
    `SELECT m.sales_order_id FROM ainuoke_sales_order_contract_mirrors m
     JOIN sales_order_effective_identities i ON i.original_order_id=m.sales_order_id
     WHERE i.effective_order_id=ANY($1::uuid[]) ORDER BY m.sales_order_id FOR SHARE OF m`,
    [ids],
  );
  await c.query("SELECT source_key FROM ainuoke_source_profiles WHERE enabled ORDER BY source_key FOR SHARE NOWAIT");
  await c.query(
    `SELECT sales_order_id FROM server_closing_month_plan_heads
    WHERE sales_order_id=ANY($1::uuid[]) ORDER BY sales_order_id FOR SHARE NOWAIT`,
    [ids],
  );
  await c.query(
    `SELECT h.period_id FROM server_closing_period_heads h
   JOIN server_closing_periods p ON p.id=h.period_id WHERE h.period_id IN (
     SELECT period_id FROM server_closing_allocations WHERE sales_order_id=ANY($1::uuid[])
   ) OR p.month IN (
     SELECT l->>'month' FROM server_closing_month_plan_heads mh JOIN server_closing_month_plan_versions mv
     ON mv.id=mh.current_version_id CROSS JOIN LATERAL jsonb_array_elements(mv.lines) AS l
     WHERE mh.sales_order_id=ANY($1::uuid[])
   ) ORDER BY h.period_id FOR SHARE OF h NOWAIT`,
    [ids],
  );
}
