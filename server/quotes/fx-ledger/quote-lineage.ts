import { sourceKey, type FxSource } from "../../../features/quote-center/model/fx-ledger.js";
import type { DateBasis } from "./delivery.js";

export function canFollowRevision(basis: DateBasis) {
  return !basis.locked && !basis.frozen && basis.lifecycle !== "completed" && basis.lifecycle !== "cancelled";
}

/** Display only. Match a plan ID through every parent, never by name or position. */
export function inheritedPlans<T extends FxSource & { current: boolean }>(
  entries: Map<string, T>,
  parentId: (entry: T) => string | null,
) {
  const byAncestor = new Map<string, T>();
  for (const tip of entries.values()) {
    if (!tip.current) continue;
    let revisionId = parentId(tip);
    while (revisionId) {
      const key = sourceKey({ quoteId: tip.quoteId, revisionId, priceVersionId: tip.priceVersionId });
      const parent = entries.get(key);
      if (!parent || parent.current || byAncestor.has(key)) break;
      byAncestor.set(key, tip);
      revisionId = parentId(parent);
    }
  }
  return byAncestor;
}
