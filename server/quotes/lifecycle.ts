import type { Pool } from "pg";
import type { TrustedIdentity } from "../auth/session.js";
import { requirePermission } from "../auth/permissions.js";
import { HttpError } from "../http/errors.js";
import { ledgerEnabled } from "./fx-ledger/common.js";
import {
  copyQuoteFromDefaultRevision,
  normalizeCopyQuoteStyleNo,
} from "../../features/quote-center/model/quote-copy.js";
import type { Quote } from "../../features/quote-center/model/quote-view-model.js";
import { confirmationAggregateStatus } from "../../features/quote-center/model/quote-workflows.js";
import { QuoteConflictError, validateQuote, type ServerQuote } from "./model.js";
import { allocateQuoteCode, shanghaiDate } from "./numbering.js";
import {
  createQuoteRepository,
  readQuoteAggregateInTransaction,
  transaction,
  type QuoteMutationHook,
} from "./repository.js";

export function lifecycle(
  pool: Pool,
  actor: TrustedIdentity,
  id: string,
  body: Record<string, unknown>,
  audit: QuoteMutationHook,
  now: Date,
  uuid: () => string,
) {
  requirePermission(actor.permissions, "quote.view");
  const { action, expectedVersion, styleNo, revisionId } = body;
  const invalid = new HttpError(400, "invalid_lifecycle", "请核对操作、款号和版本");
  if (!Number.isSafeInteger(expectedVersion) || !["copy", "delete", "default"].includes(String(action)))
    throw invalid;
  if (action === "copy") {
    requirePermission(actor.permissions, "quote.create");
    requirePermission(actor.permissions, "quote.cost.view");
  } else if (action === "delete") requirePermission(actor.permissions, "quote.delete");
  else if (action === "default") {
    requirePermission(actor.permissions, "quote.edit");
    requirePermission(actor.permissions, "quote.revision.update");
  } else throw invalid;
  return transaction(pool, false, async (client) => {
    const lock = await client.query(
      "SELECT version FROM quote_center_quotes WHERE id=$1 AND metadata->>'deletedAt' IS NULL FOR UPDATE",
      [id],
    );
    if (lock.rows[0]?.version !== expectedVersion) throw new QuoteConflictError();
    const before = await readQuoteAggregateInTransaction(client, id);
    if (!before) throw new QuoteConflictError();
    const quote = structuredClone(before.quote);
    if (action === "copy") {
      if (typeof styleNo !== "string" || !styleNo.trim() || styleNo.length > 200) throw invalid;
      const key = normalizeCopyQuoteStyleNo(styleNo);
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["quote-copy:" + key]);
      const styles =
        await client.query(`SELECT r.metadata->'baseInfo'->>'quoteStyleNo' AS style FROM quote_center_quotes q
        JOIN quote_center_revisions r ON r.quote_id=q.id AND r.id=q.default_revision_id WHERE q.metadata->>'deletedAt' IS NULL`);
      if (styles.rows.some((row) => normalizeCopyQuoteStyleNo(row.style ?? "") === key))
        throw new HttpError(409, "duplicate_style", "请填写未使用的新款号");
      const base = quote.revisions.find((r) => r.revisionId === quote.defaultRevisionId)!.baseInfo;
      // This structural copy never converts decimal strings to JS numbers.
      const copy = copyQuoteFromDefaultRevision(quote as unknown as Quote, {
        ...base,
        id: uuid(),
        quoteCode: await allocateQuoteCode(client, now),
        quoteStyleNo: styleNo,
        createdBy: actor.userName,
        createdAt: now.toISOString(),
        today: shanghaiDate(now).isoDate,
      });
      const first = copy.revisions[0];
      delete first.shortName;
      if (ledgerEnabled() && base.quoteType === "distribution") {
        first.shortName = "初报";
        const source = quote.revisions.find(r => r.revisionId === quote.defaultRevisionId)!;
        // Whole-quote copies re-key plans in source order. Never match by name.
        first.priceVersions.forEach((plan, index) => {
          const label = source.priceVersions[index].shortName;
          if (label) plan.shortName = label;
          else if (first.priceVersions.length === 1 && plan.name === "基础价格") plan.shortName = "基础价";
        });
      }
      return createQuoteRepository(pool).createInTransaction(client, copy as unknown as ServerQuote, audit);
    }
    if (action === "delete") {
      const references = await client.query(
        `SELECT 1 FROM sales_orders WHERE source_quote_id=$1
        UNION ALL SELECT 1 FROM sales_order_commercial_versions WHERE quote_id=$1
        UNION ALL SELECT 1 FROM confirmed_commercial_terms WHERE quote_id=$1
        UNION ALL SELECT 1 FROM quote_price_records WHERE quote_id=$1 AND kind='confirmation'
        UNION ALL SELECT 1 FROM quote_creation_order_contexts WHERE quote_id=$1
        UNION ALL SELECT 1 FROM sales_order_commercial_lines WHERE to_jsonb(sales_order_commercial_lines)->'labor_confirmation_source'->>'quoteId'=$1 LIMIT 1`,
        [id],
      );
      if (
        references.rowCount ||
        quote.revisions.some(
          (r) => r.confirmationSummary.confirmedCount > 0 || r.priceVersions.some((p) => p.confirmation),
        )
      )
        throw new HttpError(409, "quote_in_use", "已有客户确认或订单引用，不能删除");
      quote.deletedAt = now.toISOString();
    } else {
      const target = quote.revisions.find((r) => r.revisionId === revisionId);
      if (!target || target.revisionId === quote.defaultRevisionId) throw invalid;
      quote.currentRevisionId = quote.defaultRevisionId = target.revisionId;
      quote.aggregateStatus = confirmationAggregateStatus(target.confirmationSummary);
      for (const r of quote.revisions) r.readOnly = r !== target;
      await client.query(
        "UPDATE quote_center_revisions SET metadata=metadata||jsonb_build_object('readOnly', id<>$2) WHERE quote_id=$1",
        [id, revisionId],
      );
    }
    validateQuote(quote);
    const { deletedAt, currentRevisionId, aggregateStatus } = quote;
    await client.query(
      "UPDATE quote_center_quotes SET default_revision_id=$2,metadata=metadata||$3::jsonb,version=version+1 WHERE id=$1",
      [id, quote.defaultRevisionId, { deletedAt, currentRevisionId, aggregateStatus }],
    );
    const after = { quote, version: before.version + 1 };
    await audit(client, { kind: "save", before, after });
    return after;
  });
}
