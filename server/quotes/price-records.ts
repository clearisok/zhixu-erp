import { freezeConfirmationEstimate } from "./plan-estimates.js";
import { ledgerEnabled, assertLedgerWrite } from "./fx-ledger/common.js";
import type { Pool, PoolClient } from "pg";
import type { TrustedIdentity } from "../auth/session.js";
import { requirePermission } from "../auth/permissions.js";
import { HttpError } from "../http/errors.js";
import { transaction } from "./repository.js";
import { appendOperationLog } from "../operation-logs/repository.js";
import { validateImage } from "./customer-export.js";

type Ref = { quoteId: string; revisionId: string; priceVersionId: string };
type Evidence = { businessDate?: string; proof?: string; estimateVersion?: number; confirmationEvidence?: string };
const invalid = () => new HttpError(400, "invalid_quote_price_record", "请核对日期、金额和图片格式");
function checkProof(value: unknown) {
  if (value === undefined) return null;
  if (
    typeof value !== "string" ||
    value.length > 1500000 ||
    !/^data:image\/(png|jpeg);base64,[a-zA-Z0-9+/]+=*$/.test(value)
  )
    throw invalid();
  try {
    const image = validateImage(Buffer.from(value.split(",")[1], "base64"));
    if (!value.startsWith("data:image/" + image.extension + ";")) throw invalid();
    return value;
  } catch {
    throw invalid();
  }
}
export async function recordConfirmation(client: PoolClient, actor: TrustedIdentity, ref: Ref, input: Evidence) {
  const { estimateVersion, confirmationEvidence } = input;
  if (estimateVersion !== undefined || confirmationEvidence !== undefined) {
    if (!ledgerEnabled()) throw invalid();
    assertLedgerWrite();
  }
  if (estimateVersion !== undefined) {
    for (const key of ["quote.cost.view", "estimate.view", "commercial.labor.view"] as const)
      requirePermission(actor.permissions, key);
  }
  if ((estimateVersion !== undefined && (!Number.isSafeInteger(estimateVersion) || estimateVersion < 0)) ||
      (confirmationEvidence !== undefined && (typeof confirmationEvidence !== "string" ||
        !confirmationEvidence.trim() || confirmationEvidence.length > 256 ||
        /[\u0000-\u001f]|^(data:|javascript:)/i.test(confirmationEvidence.trim()) || input.businessDate === undefined))) throw invalid();
  if (input.businessDate === undefined && input.proof === undefined)
    return freezeConfirmationEstimate(client, actor.internalUserId, ref, estimateVersion);
  const d = input.businessDate;
  if (
    typeof d !== "string" ||
    !/^\d{4}-\d\d-\d\d$/.test(d) ||
    !Number.isFinite(Date.parse(d)) ||
    new Date(d).toISOString().slice(0, 10) !== d
  )
    throw invalid();
  const record = await client.query(
    `INSERT INTO quote_price_records(quote_id,revision_id,price_version_id,kind,business_date,proof,actor_id,actor_name)
    VALUES($1,$2,$3,'confirmation',$4,$5,$6,$7) RETURNING id::text`,
    [
      ref.quoteId,
      ref.revisionId,
      ref.priceVersionId,
      d,
      checkProof(input.proof),
      actor.internalUserId,
      actor.userName,
    ],
  );
  await freezeConfirmationEstimate(client, actor.internalUserId, ref, estimateVersion, record.rows[0].id, confirmationEvidence?.trim());
}
export function priceRecords(pool: Pool, actor: TrustedIdentity, id: string, body: Record<string, unknown>) {
  requirePermission(actor.permissions, "quote.view");
  const { revisionId, priceVersionId, kind, action, target } = body;
  if (
    typeof revisionId !== "string" ||
    typeof priceVersionId !== "string" ||
    (action !== "history" && action !== "save")
  )
    throw invalid();
  if (kind === "confirmation") {
    requirePermission(actor.permissions, "quote.confirm");
    requirePermission(actor.permissions, "commercial.labor.view");
  } else if (kind !== "target") throw invalid();
  return transaction(pool, action === "history", async (c) => {
    const row = (
      await c.query(
        `SELECT q.version,q.default_revision_id,r.metadata->'baseInfo'->>'quoteType' AS type
      FROM quote_center_quotes q JOIN quote_center_revisions r ON r.quote_id=q.id
      JOIN quote_center_price_versions p ON p.quote_id=q.id AND p.revision_id=r.id
      WHERE q.id=$1 AND q.metadata->>'deletedAt' IS NULL AND r.id=$2 AND p.id=$3 ${action === "save" ? "FOR UPDATE OF q" : ""}`,
        [id, revisionId, priceVersionId],
      )
    ).rows[0];
    if (!row) throw new HttpError(404, "quote_price_missing", "报价方案不存在");
    if (row.type !== "processing" || kind === "target") requirePermission(actor.permissions, "commercial.sale.view");
    if (row.default_revision_id !== revisionId) requirePermission(actor.permissions, "quote.revision.view");
    const params = [id, revisionId, priceVersionId, kind];
    const history = async () =>
      (
        await c.query(
          `SELECT id::text, business_date::text AS date,target::text,actor_name AS actor,recorded_at AS time,proof
      ${ledgerEnabled() && kind === "confirmation"
        ? ', (SELECT evidence FROM quote_plan_estimate_confirmations WHERE record_id=quote_price_records.id) AS "confirmationEvidence"'
        : ""}
      FROM quote_price_records WHERE quote_id=$1 AND revision_id=$2 AND price_version_id=$3 AND kind=$4 ORDER BY quote_price_records.id DESC`,
          params,
        )
      ).rows;
    if (action === "history") return history();
    requirePermission(actor.permissions, "quote.edit");
    requirePermission(actor.permissions, "commercial.sale.edit");
    if (kind !== "target" || typeof target !== "string" || !/^\d{1,12}(?:\.\d{1,2})?$/.test(target)) throw invalid();
    const previous = (await history())[0];
    if (
      row.default_revision_id !== revisionId ||
      row.version !== body.expectedVersion ||
      (previous?.id ?? null) !== body.previousId
    )
      throw new HttpError(409, "price_changed", "报价或目标价已变化，请重新读取");
    const saved = await c.query(
      `INSERT INTO quote_price_records(quote_id,revision_id,price_version_id,kind,target,proof,actor_id,actor_name)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [...params, target, checkProof(body.proof), actor.internalUserId, actor.userName],
    );
    await appendOperationLog(c, actor, {
      module: "报价中心",
      action: "修改目标价",
      entityType: "Quote",
      entityId: id,
      quoteId: id,
      beforeData: null,
      afterData: { values: { recordId: saved.rows[0].id } },
      metadata: { revisionId, priceVersionId },
    });
    return history();
  });
}
