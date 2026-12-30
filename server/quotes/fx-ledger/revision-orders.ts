import type { PoolClient } from "pg";
import type { TrustedIdentity } from "../../auth/session.js";
import { requirePermission } from "../../auth/permissions.js";
import type { FxIntent, RevisionOrderOptions, RevisionOrderSelection } from "../../../features/quote-center/model/fx-ledger.js";
import { productHash } from "../../sales-orders/product-snapshot.js";
import { loadBooks, type Entry } from "./books.js";
import { conflict, has, revisionAccess } from "./common.js";
import { matchingColors } from "./intent.js";
import { orderHeads, readCandidates, type Candidate } from "./orders.js";
import { adoptedTarget, currentPlan, inheritableEntries } from "./quote-orders.js";
import { canFollowRevision, followedPlans, readRevisionChoices } from "./quote-lineage.js";

type SavedIntent = { id: string; seq: string; selection: FxIntent; binding: string };

/** Take only the latest choice for an unpriced order. A more recent selection
 * from another quote supersedes this one, even though it has a different id. */
async function currentIntents(c: PoolClient, quoteId: string) {
  return (await c.query<SavedIntent>(
    `SELECT d.sales_order_id::text AS id, d.seq::text, d.evidence->'selection' AS selection, d.evidence->>'binding' AS binding
       FROM quote_fx_decisions d
      WHERE d.kind='intent' AND d.evidence#>>'{selection,quoteId}'=$1
        AND NOT EXISTS (SELECT 1 FROM sales_order_commercial_heads h WHERE h.sales_order_id=d.sales_order_id)
        AND NOT EXISTS (SELECT 1 FROM quote_fx_decisions later WHERE later.kind='intent'
          AND later.sales_order_id=d.sales_order_id AND later.seq>d.seq)`, [quoteId],
  )).rows;
}

/** Join by stable IDs only. Neither the order of a saved selection nor a plan's
 * displayed name identifies the plan for a color. Never expose commercial snapshots. */
function colorLines({ colors, basis }: Candidate, assignments: FxIntent["assignments"], matches: Entry[]) {
  if (!matchingColors(colors, assignments)) return;
  const plans = new Map(matches.map(entry => [entry.priceVersionId, entry.plan]));
  const selected = new Map(assignments.map(line => [line.colorId, line.priceVersionId]));
  const lines: RevisionOrderOptions["orders"][number]["lines"] = [];
  const shades = colors.length ? colors : [{ id: null, colorName: null, quantity: basis.quantity }];
  for (const { id: colorId, colorName, quantity } of shades) {
    const priceVersionId = selected.get(colorId);
    const plan = priceVersionId && plans.get(priceVersionId);
    if (!priceVersionId || !plan) return;
    lines.push({ colorId, colorName, quantity: basis.quantity === null ? null : quantity,
      priceVersionId, planName: plan.shortName || plan.name });
  }
  return lines;
}

async function selectable(c: PoolClient, actor: TrustedIdentity, quoteId: string, revisionId: string) {
  requirePermission(actor.permissions, "order.view");
  requirePermission(actor.permissions, "quote.revision.update");
  requirePermission(actor.permissions, "quote.edit");
  const books = await loadBooks(c, [quoteId], { published: true, allowDomestic: true, fullSnapshot: true });
  const entries = inheritableEntries(books);
  const source = [...entries.values()].find(entry => entry.revisionId === revisionId);
  if (!source) conflict("报价版本已变化，请重新打开");
  revisionAccess(actor, !source.current);
  const choices = await readRevisionChoices(c, quoteId);
  const visible = (id: string) => id === revisionId || has(actor, "quote.revision.view");
  const adopted = has(actor, "commercial.sale.view")
    ? (await orderHeads(c, { quotes: [quoteId] })).filter(h => h.head && h.adoptionId && visible(h.revisionId)) : [];
  const intents = has(actor, "order.commercial.adopt")
    ? (await currentIntents(c, quoteId)).filter(row => visible(row.selection.revisionId)) : [];
  const byOrder = new Map(intents.map(intent => [intent.id, intent]));
  const pending = intents.length ? await orderHeads(c, { orders: [...byOrder.keys()] }) : [];
  const orders: RevisionOrderOptions["orders"] = [];
  const bindings = new Map<string, string>();
  const evidence: unknown[] = [];
  for (const candidate of await readCandidates(c, [...adopted, ...pending])) {
    const { head, basis } = candidate;
    if (!canFollowRevision(basis) || head.business !== "ainuoke_contract") continue;
    const intent = byOrder.get(head.id);
    const binding = intent ? "intent:" + intent.seq : "adoption:" + head.adoptionId;
    if (intent && (head.head || intent.binding !== basis.binding)) continue;
    const matches = intent
      ? followedPlans(entries, e => e.revision.parentRevisionId, choices, {
          quoteId, revisionId: intent.selection.revisionId, orderId: head.id, binding,
          plans: [...new Set(intent.selection.assignments.map(line => line.priceVersionId))],
        }, revisionId)
      : adoptedTarget(candidate, currentPlan(candidate, books).proposal, entries, choices, revisionId);
    if (matches?.[0]?.revisionId !== revisionId) continue;
    const lines = colorLines(candidate, intent?.selection.assignments ?? candidate.lines, matches);
    if (!lines) continue;
    orders.push({ id: head.id, number: basis.number, contractNo: basis.contractNo,
      kind: intent ? "intent" : "adoption", quantity: basis.quantity, lines });
    bindings.set(head.id, binding);
    evidence.push([head.id, binding, basis.binding, head.head, basis.quantity, lines]);
  }
  return { options: { orders, token: productHash([quoteId, revisionId, evidence]) }, bindings };
}

/** Immutable selection at revision creation, not the current adopted price.
 * Return only order numbers visible to this actor, never the underlying bindings. */
export async function revisionFollowHistory(c: PoolClient, actor: TrustedIdentity, quoteId: string, revisionId: string) {
  requirePermission(actor.permissions, "order.view");
  const adopted = has(actor, "commercial.sale.view");
  const intent = has(actor, "order.commercial.adopt");
  if (!adopted) requirePermission(actor.permissions, "order.commercial.adopt");
  const root = (await c.query(
    `SELECT q.default_revision_id AS current, f.selections IS NOT NULL AS recorded
       FROM quote_center_quotes q JOIN quote_center_revisions r ON r.quote_id=q.id
       LEFT JOIN quote_revision_followups f ON f.quote_id=q.id AND f.revision_id=r.id
      WHERE q.id=$1 AND r.id=$2 AND q.metadata->>'deletedAt' IS NULL`, [quoteId, revisionId],
  )).rows[0];
  if (!root) conflict("找不到该报价版本");
  revisionAccess(actor, root.current !== revisionId);
  const orders = (await c.query<{ number: string }>(
    `SELECT so.order_no AS number FROM quote_revision_followups f
       CROSS JOIN LATERAL jsonb_each_text(f.selections) s
       JOIN sales_orders so ON so.id=s.key::uuid
      WHERE f.quote_id=$1 AND f.revision_id=$2
        AND (($3 AND s.value LIKE 'adoption:%') OR ($4 AND s.value LIKE 'intent:%'))
      ORDER BY so.order_no`, [quoteId, revisionId, adopted, intent],
  )).rows;
  return { recorded: root.recorded, numbers: orders.map(o => o.number), partial: !adopted || !intent };
}

export async function revisionOrders(c: PoolClient, actor: TrustedIdentity, quoteId: string, revisionId: string) {
  return (await selectable(c, actor, quoteId, revisionId)).options;
}

/** Re-read server-owned bindings in the same transaction as the version write.
 * Empty selections are material decisions, distinct from legacy revisions. */
export async function validateFollowOrders(c: PoolClient, actor: TrustedIdentity, quoteId: string,
  revisionId: string, selection: RevisionOrderSelection) {
  const { options, bindings } = await selectable(c, actor, quoteId, revisionId);
  if (selection.token !== options.token || selection.ids.some(id => !bindings.has(id)))
    conflict("关联订单已变化，请重新打开报价版本并核对跟进订单");
  return Object.fromEntries(selection.ids.map(id => [id, bindings.get(id)!]));
}

export async function recordFollowOrders(c: PoolClient, actor: TrustedIdentity, quoteId: string,
  parentRevisionId: string, revisionId: string, selections: Record<string, string>) {
  await c.query(
    `INSERT INTO quote_revision_followups(quote_id, revision_id, parent_revision_id, selections, actor_id)
     VALUES($1,$2,$3,$4,$5)`, [quoteId, revisionId, parentRevisionId, selections, actor.internalUserId],
  );
}
