import type { PoolClient } from "pg";
import { sourceKey, type FxSource } from "../../../features/quote-center/model/fx-ledger.js";
import type { DateBasis } from "./delivery.js";

export function canFollowRevision(basis: DateBasis) {
  return !basis.locked && !basis.frozen && basis.lifecycle !== "completed" && basis.lifecycle !== "cancelled";
}

export type RevisionChoices = Map<string, Record<string, string>>;

export async function readRevisionChoices(c: PoolClient, quoteId: string): Promise<RevisionChoices> {
  const { rows } = await c.query<{ revision_id: string; selections: Record<string, string> }>(
    "SELECT revision_id, selections FROM quote_revision_followups WHERE quote_id=$1", [quoteId],
  );
  return new Map(rows.map(row => [row.revision_id, row.selections]));
}

/** Follow the exact parent chain for every color. Old revisions have no recorded
 * decision. An explicit exclusion stops this order at the last selected revision.
 * Replacing an adoption or saving a fresh intent changes the binding. */
export function followedPlans<T extends FxSource>(
  entries: Map<string, T>,
  parentId: (entry: T) => string | null,
  choices: RevisionChoices,
  source: { quoteId: string; revisionId: string; plans: string[]; orderId: string; binding: string },
  target: string,
): T[] | undefined {
  const { quoteId, revisionId, plans, orderId, binding } = source;
  if (!plans.length) return;
  const parents = new Map<string, string | null>();
  for (const entry of entries.values()) {
    if (entry.quoteId === quoteId) parents.set(entry.revisionId, parentId(entry));
  }
  const path: string[] = [];
  const visited = new Set<string>();
  let cursor: string | null = target;
  while (cursor !== null && !visited.has(cursor)) {
    visited.add(cursor);
    if (!parents.has(cursor)) return;
    path.push(cursor);
    if (cursor === revisionId) break;
    cursor = parents.get(cursor) ?? null;
  }
  if (cursor !== revisionId) return;
  let last: T[] | undefined;
  for (const id of path.reverse()) {
    const selected = choices.get(id);
    if (id !== revisionId && selected && selected[orderId] !== binding) break;
    const matches: T[] = [];
    for (const priceVersionId of plans) {
      const plan = entries.get(sourceKey({ quoteId, revisionId: id, priceVersionId }));
      if (!plan) return;
      matches.push(plan);
    }
    last = matches;
  }
  return last;
}
