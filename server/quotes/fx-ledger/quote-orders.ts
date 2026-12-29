import type { PoolClient } from "pg";
import { sourceKey, type QuoteOrder } from "../../../features/quote-center/model/fx-ledger.js";
import type { Books } from "./books.js";
import { propose, type Candidate } from "./orders.js";
import { canFollowRevision, followedPlans, readRevisionChoices, type RevisionChoices } from "./quote-lineage.js";

export function currentPlan(candidate: Candidate, books: Books) {
  const p = propose(candidate, books.book);
  const changed = candidate.lines.some((l) => l.source && books.entries.get(sourceKey(l.source))?.conflict);
  if (changed) {
    p.proposal.reason = "原确认或成本已变更，请先核实新来源";
    p.proposal.pending = false;
  }
  return p;
}

export function inheritableEntries(books: Books) {
  return new Map([...books.entries].filter(([, e]) =>
    !e.deleted && !e.conflict && e.revision.baseInfo.quoteType === "distribution"));
}

export function adoptedTarget(candidate: Candidate, proposal: QuoteOrder, entries: Books["entries"],
  choices: RevisionChoices, target: string) {
  const { head, basis, lines } = candidate;
  if (!head.head || !head.adoptionId || candidate.problem || !lines.length || proposal.needsBasis ||
      !canFollowRevision(basis) || lines.some(line => !line.source)) return;
  return followedPlans(entries, entry => entry.revision.parentRevisionId, choices, {
    quoteId: head.quoteId, revisionId: head.revisionId, orderId: head.id, binding: "adoption:" + head.adoptionId,
    plans: [...new Set(lines.map(line => line.source.priceVersionId))],
  }, target);
}

/** A follow-up never becomes an adoption or a substitute for the commercial head. */
export async function quoteOrders(c: PoolClient, quoteId: string, candidates: Candidate[], books: Books): Promise<QuoteOrder[]> {
  if (!candidates.length) return [];
  const entries = inheritableEntries(books);
  const target = [...entries.values()].find(e => e.current)?.revisionId;
  const choices = await readRevisionChoices(c, quoteId);
  return candidates.map(candidate => {
    const { proposal } = currentPlan(candidate, books);
    const plans = target && adoptedTarget(candidate, proposal, entries, choices, target);
    if (!plans || plans[0].revisionId === candidate.head.revisionId) return proposal;
    return { ...proposal, followUp: {
      revisionId: plans[0].revisionId, awaitingConfirmation: plans.some(plan => !plan.confirmedComplete),
    } };
  });
}
