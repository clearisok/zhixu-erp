import { sourceKey, type QuoteOrder } from "../../../features/quote-center/model/fx-ledger.js";
import type { Books } from "./books.js";
import type { Candidate } from "./orders.js";
import { canFollowRevision, inheritedPlans } from "./quote-lineage.js";
import { currentPlan } from "./reviews.js";

/** Only enrich the two quote views. A follow-up never becomes a pricing
 * proposal, an adoption, or a substitute for the original commercial head. */
export function quoteOrders(candidates: Candidate[], books: Books): QuoteOrder[] {
  const next = inheritedPlans(
    new Map([...books.entries].filter(([, e]) => !e.deleted && !e.conflict && e.revision.baseInfo.quoteType === "distribution")),
    (entry) => entry.revision.parentRevisionId,
  );
  return candidates.map((candidate) => {
    const { proposal } = currentPlan(candidate, books);
    const { head, basis, lines } = candidate;
    if (!head.head || !head.adoptionId || candidate.problem || !lines.length || proposal.needsBasis ||
        !canFollowRevision(basis)) {
      return proposal;
    }
    let revisionId: string | undefined;
    let awaitingConfirmation = false;
    for (const line of lines) {
      const tip = line.source && next.get(sourceKey(line.source));
      if (!tip || (revisionId && revisionId !== tip.revisionId)) return proposal;
      revisionId = tip.revisionId;
      if (!tip.confirmedComplete) awaitingConfirmation = true;
    }
    return revisionId ? { ...proposal, followUp: { revisionId, awaitingConfirmation } } : proposal;
  });
}
