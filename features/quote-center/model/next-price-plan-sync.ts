import {
  costSyncValuesEqual,
  createCostSyncCandidates,
  type CostSyncCandidate,
  type CostSyncCategory,
  type CostSyncDecision,
  type CostSyncValue,
  type CostSyncVersionValue,
} from "./price-version-cost-sync.ts";
import { costLineAmount } from "./quote-calculations.ts";
import type { PriceVersion, QuoteRevision } from "./quote-view-model.ts";

type Line = PriceVersion[CostSyncCategory][number];
const unitOf = (line: Line) => "purchaseUnit" in line ? line.purchaseUnit : line.unit;

// Both the saved row and the draft must identify exactly one member of this
// group. Use the same checks again when applying the user's selection.
function resolveLine(
  revision: QuoteRevision,
  candidate: CostSyncCandidate,
  peer: CostSyncVersionValue,
  expected: CostSyncValue,
): Line | undefined {
  const plans = revision.priceVersions.filter(plan => plan.id === peer.priceVersionId);
  if (plans.length !== 1) return;
  const plan = plans[0];
  const lines: Line[] = plan[candidate.category];
  const group = lines.filter(row => row.lineGroupId === candidate.lineGroupId);
  if (group.length !== 1 || group[0].id !== peer.rowId) return;
  const line = group[0];
  if (!costSyncValuesEqual(Reflect.get(line, candidate.field) ?? null, expected)) return;
  if ("amount" in line && (line.source === "global" || line.globalSettingId)) return;
  if (plan.id !== candidate.sourcePriceVersionId &&
      (plan.confirmation || peer.independent || line.independentFields?.includes(candidate.field))) return;
  return line;
}

// New revisions may reuse plan and cost row IDs. A choice belongs only to
// this revision, source row and unit, even when opening another saved copy.
function choiceId(revision: QuoteRevision, candidate: CostSyncCandidate, source: Line) {
  return JSON.stringify([revision.revisionId, candidate.sourcePriceVersionId, candidate.category,
    candidate.lineGroupId, source.id, candidate.field, unitOf(source)]);
}

export function createNextCostSyncCandidates(
  savedRevision: QuoteRevision | null | undefined,
  currentRevision: QuoteRevision,
  sourcePriceVersionId: string,
): CostSyncCandidate[] {
  if (!savedRevision || savedRevision.readOnly || savedRevision.revisionId !== currentRevision.revisionId ||
      currentRevision.baseInfo.quoteType === "processing") return [];

  const candidates = createCostSyncCandidates(savedRevision, currentRevision, sourcePriceVersionId);
  const choices: CostSyncCandidate[] = [];
  for (const candidate of candidates) {
    if (!candidate.lineGroupId.trim() || candidate.field === "purchaseUnit" || candidate.field === "unit") continue;
    const source = candidate.versions.find(peer => peer.priceVersionId === sourcePriceVersionId);
    if (!source) continue;
    const before = resolveLine(savedRevision, candidate, source, candidate.beforeValue);
    const after = resolveLine(currentRevision, candidate, source, candidate.afterValue);
    if (!before || !after || unitOf(before) !== unitOf(after)) continue;

    const versions = candidate.versions.filter(peer => {
      if (peer === source) return true;
      if (costSyncValuesEqual(peer.value, candidate.afterValue)) return false;
      const saved = resolveLine(savedRevision, candidate, peer, peer.value);
      const draft = resolveLine(currentRevision, candidate, peer, peer.value);
      return saved && draft && unitOf(saved) === unitOf(after) && unitOf(draft) === unitOf(after);
    });
    if (versions.length < 2) continue;
    const matchingVersionIds = versions.filter(peer => costSyncValuesEqual(peer.value, candidate.beforeValue))
      .map(peer => peer.priceVersionId);
    choices.push({
      ...candidate, id: choiceId(currentRevision, candidate, after), versions, matchingVersionIds,
      recommendedScope: "current", hasExistingDifferences: versions.length !== matchingVersionIds.length,
    });
  }
  return choices;
}

export function applyNextCostSyncDecisions(
  revision: QuoteRevision,
  candidates: CostSyncCandidate[],
  decisions: Record<string, CostSyncDecision>,
): { revision: QuoteRevision; affectedPriceVersionIds: string[] } {
  const next = structuredClone(revision);
  if (next.readOnly || next.baseInfo.quoteType === "processing") return { revision: next, affectedPriceVersionIds: [] };
  const affected = new Set<string>();
  for (const candidate of candidates) {
    const source = candidate.versions.find(peer => peer.priceVersionId === candidate.sourcePriceVersionId);
    if (!source) continue;
    const line = resolveLine(next, candidate, source, candidate.afterValue);
    if (!line || choiceId(next, candidate, line) !== candidate.id) continue;
    // The source is already edited. Never rewrite it or change independence
    // flags on any plan. Only individual checkboxes authorize a copy.
    affected.add(source.priceVersionId);
    const decision = decisions[candidate.id];
    if (decision?.scope !== "selected") continue;
    const selected = new Set(decision.selectedVersionIds);
    for (const peer of candidate.versions) {
      if (peer === source || !selected.has(peer.priceVersionId)) continue;
      const target = resolveLine(next, candidate, peer, peer.value);
      if (!target || unitOf(target) !== unitOf(line)) continue;
      Object.assign(target, { [candidate.field]: candidate.afterValue });
      if ("amount" in target) target.amount = costLineAmount(target);
      affected.add(peer.priceVersionId);
    }
  }
  return { revision: next, affectedPriceVersionIds: [...affected] };
}
