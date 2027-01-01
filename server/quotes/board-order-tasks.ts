import type { PoolClient } from "pg";
import { difference, eligiblePrice, sourceKey } from "../../features/quote-center/model/fx-ledger.js";
import type { TrustedIdentity } from "../auth/session.js";
import { loadBooks, type Books } from "./fx-ledger/books.js";
import { has, ledgerEnabled } from "./fx-ledger/common.js";
import { matchingColors } from "./fx-ledger/intent.js";
import { orderHeads, readCandidates } from "./fx-ledger/orders.js";
import { canFollowRevision, type RevisionChoices } from "./fx-ledger/quote-lineage.js";
import { adoptedTarget, currentPlan, inheritableEntries } from "./fx-ledger/quote-orders.js";

type Counts = { adopt: number; fx: number };

export function canSeeFxTasks(actor: TrustedIdentity) {
  return ledgerEnabled() && has(actor, "quote.view", "order.view", "commercial.sale.view");
}

export function canSeeAdoptionTasks(actor: TrustedIdentity) {
  return canSeeFxTasks(actor) && has(actor, "quote.revision.view");
}

async function followChoices(client: PoolClient, ids: string[]) {
  const choices = new Map<string, RevisionChoices>();
  if (!ids.length) return choices;
  const { rows } = await client.query<{ quote_id: string; revision_id: string; selections: Record<string, string> }>(
    "SELECT quote_id,revision_id,selections FROM quote_revision_followups WHERE quote_id=ANY($1::text[])", [ids],
  );
  for (const row of rows) {
    if (!choices.has(row.quote_id)) choices.set(row.quote_id, new Map());
    choices.get(row.quote_id)!.set(row.revision_id, row.selections);
  }
  return choices;
}

async function taskHeads(client: PoolClient, current: Map<string, string>, history: boolean) {
  // An undated base price alone can never create an FX review. Avoid loading
  // full product snapshots for ordinary orders already on the current revision.
  const { rows } = await client.query<{ id: string; revision: string; adjusted: boolean }>(
    `SELECT q.id, q.default_revision_id AS revision, EXISTS(
       SELECT 1 FROM quote_fx_prices p WHERE p.quote_id=q.id
         AND p.revision_id=q.default_revision_id AND p.starts_on IS NOT NULL
     ) AS adjusted
     FROM quote_center_quotes q JOIN quote_center_revisions r ON r.quote_id=q.id AND r.id=q.default_revision_id
     WHERE q.id=ANY($1::text[]) AND q.metadata->>'deletedAt' IS NULL
       AND r.metadata#>>'{baseInfo,quoteType}'='distribution'`, [[...current.keys()]],
  );
  const visible = rows.filter(row => row.revision === current.get(row.id) && (history || row.adjusted));
  if (!visible.length) return [];
  const adjusted = new Set(visible.filter(row => row.adjusted).map(row => row.id));
  return (await orderHeads(client, { quotes: visible.map(row => row.id) })).filter(h =>
    h.head && h.adoptionId && h.business === "ainuoke_contract" && h.lifecycle !== "completed" &&
    h.lifecycle !== "cancelled" && (h.revisionId === current.get(h.quoteId) ? adjusted.has(h.quoteId) : history));
}

/** One effective commercial head counts once, regardless of its colors. Read
 * the same evidence as the order preview, batched across the board page. */
export async function readBoardOrderTasks(
  client: PoolClient, refs: { id: string; defaultRevisionId: string }[], actor: TrustedIdentity,
): Promise<Map<string, Counts>> {
  const result = new Map<string, Counts>();
  if (!refs.length || !canSeeFxTasks(actor)) return result;
  const current = new Map(refs.map(ref => [ref.id, ref.defaultRevisionId]));
  const heads = await taskHeads(client, current, canSeeAdoptionTasks(actor));
  if (!heads.length) return result;

  const ids = [...new Set(heads.map(h => h.quoteId))];
  const older = [...new Set(heads.filter(h => h.revisionId !== current.get(h.quoteId)).map(h => h.quoteId))];
  const choices = await followChoices(client, older);
  const books = await loadBooks(client, ids, { published: true, allowDomestic: true, fullSnapshot: true,
    revisionIds: older.length ? undefined : ids.map(id => current.get(id)!),
  });
  const byQuote = new Map<string, Books["entries"]>();
  for (const [key, entry] of inheritableEntries(books)) {
    if (!byQuote.has(entry.quoteId)) byQuote.set(entry.quoteId, new Map());
    byQuote.get(entry.quoteId)!.set(key, entry);
  }

  // A quote page can contain many more orders than quotes. Use the same
  // bounded candidate batches as the review queue for commercial snapshots.
  for (let i = 0; i < heads.length; i += 200) {
    const batch = await readCandidates(client, heads.slice(i, i + 200));
    for (const candidate of batch) {
      const { head, basis, lines, colors } = candidate;
      const target = current.get(head.quoteId);
      const entries = byQuote.get(head.quoteId);
      if (!target || !entries || candidate.problem || !canFollowRevision(basis) || !matchingColors(colors, lines)) continue;
      const { proposal } = currentPlan(candidate, books);
      const counts = result.get(head.quoteId) ?? { adopt: 0, fx: 0 };
      // Review the price actually in use. A historical deal can need both
      // a price review and adoption of the current quote, independently.
      // The price queue also contains negotiation-only adjustments. Compare
      // adopted and applicable rates exactly, once across all order colors.
      if (proposal.pending && lines.every(line => entries.has(sourceKey(line.source))) &&
          proposal.lines.some(({ rate, target }) => rate && target?.rate && difference(target.rate, rate) !== "0")) {
        counts.fx++;
      }
      if (head.revisionId !== target) {
        // A selection can stop at an intermediate revision. Only a complete
        // match to the actual current revision is a new adoption task.
        const plans = adoptedTarget(candidate, proposal, entries, choices.get(head.quoteId) ?? new Map(), target);
        if (plans?.every(plan => {
          if (!plan.current || plan.revisionId !== target || !plan.confirmedComplete) return false;
          const prices = books.book.get(sourceKey(plan));
          return prices && (prices.length === 1 ||
            (!basis.date.warning && !basis.date.pending && eligiblePrice(prices, basis.date.day)));
        })) counts.adopt++;
      }
      result.set(head.quoteId, counts);
    }
  }
  return result;
}
