import { HttpError } from "../http/errors.js";
import { canonicalDecimal, isWritableDefaultRevision, type ServerQuote } from "./model.js";
import type { Quote, PriceVersion, QuoteRevision, QuoteRevisionReason } from "../../features/quote-center/model/quote-view-model.js";
import { normalizeSinglePriceVersionName } from "../../features/quote-center/model/quote-view-model.js";
import { createRevisionFromSnapshot, removePriceVersion, summarizeRevisionConfirmations, aggregateStatusAfterRevisionEdit } from "../../features/quote-center/model/quote-workflows.js";
import { validateRevisionUpdate } from "../../features/quote-center/model/quote-validation.js";
import { copyPriceVersion } from "../../features/quote-center/model/quote-calculations.js";
import { ensurePriceVersionLineGroups } from "../../features/quote-center/model/price-version-cost-sync.js";
import { normalizeShortLabel } from "../../features/quote-center/model/quote-short-label.js";
import type { RevisionOrderSelection } from "../../features/quote-center/model/fx-ledger.js";
import { uuid, ledgerEnabled } from "./fx-ledger/common.js";

export type QuoteVersionCommand = { expectedVersion: number } & (
  | { action: "revision.create"; sourceRevisionId: string; reason: QuoteRevisionReason; note: string; shortName?: string; followOrders?: RevisionOrderSelection }
  | { action: "price.create" | "price.update"; revisionId: string; priceVersionId: string; name: string; quantity: string; description: string; shortName?: string }
  | { action: "price.delete"; revisionId: string; priceVersionId: string }
);
const invalid = () => new HttpError(400, "invalid_quote_version_command", "Invalid Quote version command");
export function parseQuoteVersionCommand(body: Record<string, unknown>): QuoteVersionCommand {
  const action = body.action;
  const keys = action === "revision.create" ? ["action", "expectedVersion", "sourceRevisionId", "reason", "note"]
    : action === "price.create" || action === "price.update" ? ["action", "expectedVersion", "revisionId", "priceVersionId", "name", "quantity", "description"]
    : action === "price.delete" ? ["action", "expectedVersion", "revisionId", "priceVersionId"] : null;
  if (keys && ledgerEnabled() && (action === "revision.create" || action === "price.create") && Object.hasOwn(body, "shortName")) {
    const shortName = normalizeShortLabel(body.shortName);
    if (!shortName) throw invalid();
    keys.push("shortName");
    body = { ...body, shortName };
  }
  if (ledgerEnabled() && action === "revision.create" && Object.hasOwn(body, "followOrders")) {
    const choice = body.followOrders as RevisionOrderSelection;
    if (!choice || typeof choice !== "object" || Object.keys(choice).length !== 2 ||
        !Array.isArray(choice.ids) || typeof choice.token !== "string" || !/^[0-9a-f]{64}$/u.test(choice.token)) throw invalid();
    const ids = choice.ids.map(uuid);
    if (new Set(ids).size !== ids.length) throw invalid();
    keys?.push("followOrders");
    body = { ...body, followOrders: { ids, token: choice.token } };
  }
  if (!keys || Object.keys(body).some(key => !keys.includes(key)) || keys.some(key => !(key in body))
    || !Number.isSafeInteger(body.expectedVersion) || Number(body.expectedVersion) < 1
    || keys.filter(key => key !== "expectedVersion" && key !== "followOrders").some(key => typeof body[key] !== "string")) throw invalid();
  if (action === "revision.create") {
    if (!["客户调价", "面料价格变化", "辅料价格变化", "工价调整", "交期变化", "基础信息调整", "其他"].includes(String(body.reason))) throw invalid();
  } else if (action !== "price.delete") {
    if (!String(body.name).trim() || !/^\d+(?:\.\d+)?$/u.test(String(body.quantity))) throw invalid();
    body = { ...body, quantity: canonicalDecimal(String(body.quantity)), name: String(body.name).trim() };
  }
  return body as QuoteVersionCommand;
}

/** Only the persisted source determines whether the Next creation rule applies. */
function creationLabel(revision: ServerQuote["revisions"][number], value: unknown) {
  if (!ledgerEnabled() || revision.baseInfo.quoteType !== "distribution") {
    if (value !== undefined) throw invalid();
    return undefined;
  }
  const label = normalizeShortLabel(value);
  if (!label) throw new HttpError(400, "invalid_quote_short_name", "请填写 1 至 5 字的简称");
  return label;
}

/** Generic PUT may omit internal labels, including those hidden by permissions.
 * New versions must go through their own audited creation commands. */
export function preserveVersionLabels(input: ServerQuote, saved: ServerQuote, canViewHistory: boolean) {
  const conflict = () => new HttpError(409, "quote_version_command_required", "请使用报价版本或价格方案操作");
  const next = ledgerEnabled();
  for (const revision of input.revisions) {
    const old = saved.revisions.find(r => r.revisionId === revision.revisionId);
    const distribution = next && revision.baseInfo.quoteType === "distribution";
    if (distribution && (!old || old.priceVersions.some(p => p.shortName && !revision.priceVersions.some(v => v.id === p.id))))
      throw conflict();
    const visible = distribution && (revision.revisionId === saved.defaultRevisionId || canViewHistory);
    function preserve(target: { shortName?: string }, original?: { shortName?: string }) {
      if (Object.hasOwn(target, "shortName") && (!visible || target.shortName !== original?.shortName)) throw conflict();
      if (original?.shortName !== undefined) target.shortName = original.shortName;
    }
    preserve(revision, old);
    for (const plan of revision.priceVersions) {
      const source = old?.priceVersions.find(p => p.id === plan.id);
      if (distribution && !source) throw conflict();
      preserve(plan, source);
    }
  }
}

/** These shared rules only clone/assign, count confirmations and validate presence.
 * Structural views do NOT convert any decimal strings or invoke a calculator. */
export function applyQuoteVersionCommand(quote: ServerQuote, command: QuoteVersionCommand, identity: { id: () => string; actor: string; now: string }): ServerQuote {
  if (command.action === "revision.create") {
    const source = quote.revisions.find(r => r.revisionId === command.sourceRevisionId);
    if (!source) throw new HttpError(404, "quote_revision_not_found", "Source Revision not found in this Quote");
    if (!validateRevisionUpdate(source as unknown as QuoteRevision).valid) throw new HttpError(400, "quote_revision_incomplete", "Complete the source Revision before updating");
    if (command.followOrders && (!ledgerEnabled() || source.baseInfo.quoteType !== "distribution")) throw invalid();
    const shortName = creationLabel(source, command.shortName);
    const next = createRevisionFromSnapshot(quote as unknown as Quote, { sourceRevisionId: source.revisionId, reason: command.reason, note: command.note, createdBy: identity.actor, nowIso: identity.now, revisionId: identity.id() }) as unknown as ServerQuote;
    const created = next.revisions.at(-1)!;
    if (shortName) created.shortName = shortName;
    else delete created.shortName;
    return next;
  }
  if (!isWritableDefaultRevision(quote, command.revisionId)) throw new HttpError(409, "quote_revision_read_only", "Only the writable default Revision may change");
  const next = structuredClone(quote);
  const revision = next.revisions.find(r => r.revisionId === command.revisionId)!;
  const source = revision.priceVersions.find(p => p.id === command.priceVersionId);
  if (!source) throw new HttpError(404, "quote_price_version_not_found", "PriceVersion not found in this Revision");
  if (command.action === "price.create") {
    const shortName = creationLabel(revision, command.shortName);
    const versions = normalizeSinglePriceVersionName(revision.priceVersions as unknown as PriceVersion[]);
    const linked = ensurePriceVersionLineGroups(versions.find(p => p.id === source.id)!, identity.id);
    const copied = copyPriceVersion(linked, { id: identity.id(), name: command.name, quantity: command.quantity as unknown as number, description: command.description });
    if (shortName) copied.shortName = shortName;
    revision.priceVersions = [...versions.map(p => p.id === source.id ? linked : p), copied] as unknown as typeof revision.priceVersions;
  } else if (command.action === "price.update") {
    Object.assign(source, { name: command.name, quantity: command.quantity, description: command.description });
  } else {
    if (revision.priceVersions.length === 1) throw new HttpError(409, "quote_last_price_version", "Cannot delete the last PriceVersion");
    revision.priceVersions = normalizeSinglePriceVersionName(removePriceVersion(revision as unknown as QuoteRevision, source.id).priceVersions) as unknown as typeof revision.priceVersions;
  }
  revision.confirmationSummary = summarizeRevisionConfirmations(revision as unknown as QuoteRevision);
  next.aggregateStatus = aggregateStatusAfterRevisionEdit(quote.aggregateStatus, revision.confirmationSummary);
  return next;
}
