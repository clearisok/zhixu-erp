import type { Pool, PoolClient } from "pg";
import type { TrustedIdentity } from "../auth/session.js";
import { HttpError } from "../http/errors.js";
import { appendOperationLog } from "../operation-logs/repository.js";
import { adaptAinuokeGarmentColorSizeSnapshots } from "../../features/ainuoke-sync/source/ainuoke-garment-color-size-adapter.js";
import { bindCollectedAddition, type AdditionBundle } from "./additions.js";
import { refreshCollectedBoundOrderInTransaction } from "./bound-order-refresh.js";
import type { previewCatalog } from "./catalog.js";
import type { OrderBatch } from "./next-order-batch.js";
import { SourceError, hash } from "./contract.js";
import { auditPublished } from "./sync-audit.js";
type Directory = Awaited<ReturnType<typeof previewCatalog>>;
const code = "next_order_details_v1";
export async function checkOrderReplay(
  c: PoolClient | Pool,
  id: string,
  batch?: OrderBatch,
) {
  const { rows } = await c.query(
    `SELECT metadata->>'batchHash' AS digest FROM operation_logs
 WHERE entity_type='AinuokeCatalogRun' AND entity_id=$1 AND metadata->>'code'=$2`,
    [id, code],
  );
  if (
    rows.length !== (batch ? 1 : 0) ||
    (batch && rows[0]?.digest !== hash(batch))
  )
    throw new SourceError("catalog_request_conflict");
}
export async function publishOrderDetails(
  pool: Pool,
  c: PoolClient,
  actor: TrustedIdentity,
  sourceKey: string,
  accountFingerprint: string,
  id: string,
  requestId: string,
  directory: Directory,
  batch: OrderBatch,
) {
  const entries = new Map(directory.rows.map((r) => [r.salesContractNo, r]));
  const results: Record<string, unknown>[] = [];
  for (const read of batch.reads) {
    const { contract } = read,
      row = entries.get(contract);
    if (!row || !entries.delete(contract))
      throw new SourceError("source_scope_mismatch");
    const flags = {
      identity: hash([row.sourceId, contract]),
      missingDetail: false,
      missingSize: false,
      quantityMismatch: false,
      pendingColors: 0,
      colorLines: 0,
    };
    const retain = (problem: string) =>
      results.push({ status: "retained", problem, ...flags });
    const target = (
      await c.query(
        `SELECT a.effective_order_id::text AS id, l.sales_order_id AS owner,
     EXISTS(SELECT 1 FROM sales_orders so WHERE so.id=a.effective_order_id AND so.lifecycle_state='cancelled') AS cancelled,
     EXISTS(SELECT 1 FROM ainuoke_sales_order_color_mirrors x WHERE x.sales_order_id=l.sales_order_id
       AND x.source_metadata->>'sizeMatrixStatus' IN ('SIZE_MATRIX_VALID','ZERO_QUANTITY_WITH_SIZE')) AS sized
    FROM sales_order_source_links l JOIN sales_order_effective_identities a ON a.original_order_id=l.sales_order_id
    WHERE l.source_system='ainuoke' AND l.source_entity_type='sales_contract' AND l.external_id=$1 AND l.sales_contract_no=$2`,
        [row.sourceId, contract],
      )
    ).rows;
    if (target.length > 1) throw new SourceError("source_binding_conflict");
    if (!target.length) {
      retain("order_intake_pending");
      continue;
    }
    if (target[0].cancelled) {
      results.push({ status: "cancelled", ...flags });
      continue;
    }
    if ("problem" in read) {
      retain(read.problem);
      continue;
    }
    const source = await adaptAinuokeGarmentColorSizeSnapshots({
      snapshots: read.pages,
      requestedSalesContractNo: contract,
      discoveryInsideOrderNo: row.insideOrderNo,
      expectedStyleNo: row.styleNo,
    });
    if (source.containsFalsePositiveRows)
      throw new SourceError("source_scope_mismatch");
    const colors = source.usableRows;
    flags.colorLines = colors.length;
    flags.missingDetail = source.colorDetailStatus === "missing";
    flags.missingSize = colors.some(
      (r) =>
        r.sizeMatrixStatus !== "SIZE_MATRIX_VALID" &&
        r.sizeMatrixStatus !== "ZERO_QUANTITY_WITH_SIZE" &&
        r.sizeMatrixStatus !== "ZERO_QUANTITY_WITHOUT_SIZE",
    );
    const pending = colors.filter((r) => r.quantityPendingConfirmation);
    flags.pendingColors = pending.length;
    flags.quantityMismatch =
      !!colors.length &&
      (row.quantity === null ||
        colors.reduce((n, r) => n + (r.quantity ?? 0), 0) !== row.quantity);
    if (!colors.length || flags.quantityMismatch) {
      retain(
        flags.quantityMismatch
          ? "order_quantity_mismatch"
          : flags.missingDetail
            ? "order_color_empty"
            : "order_color_invalid",
      );
      continue;
    }
    if (flags.missingSize && target[0].sized) {
      retain("order_size_incomplete");
      continue;
    }
    if (pending.length) {
      // D-117 projects a named, wholly blank quantity as a provisional zero.
      // The catalog transaction holds the attribution and source locks. Only
      // keep identical provisional lines or enrich an empty initial slice.
      const current = (
        await c.query(
          `SELECT source_line_identity, color_name,
             quantity=0 AND source_metadata->'sourceQuantity'='null'::jsonb
              AND source_metadata->'quantityPendingConfirmation'='true'::jsonb AS pending
           FROM ainuoke_sales_order_color_mirrors WHERE sales_order_id=$1 FOR UPDATE`,
          [target[0].owner],
        )
      ).rows;
      if (
        current.length &&
        pending.some(
          (r) =>
            !current.some(
              (x) =>
                x.pending === true &&
                x.source_line_identity === r.sourceRowIdentity &&
                x.color_name === r.colorName,
            ),
        )
      ) {
        retain("order_pending_color_changed");
        continue;
      }
    }
    await c.query("SAVEPOINT next_order_detail");
    try {
      const evidence: AdditionBundle = {
        ...directory.bundle,
        schemaVersion: "ainuoke-order-addition.v1",
        colors: { [contract]: read.pages },
      };
      // Only the checked Next directory and verified order read reach this point.
      // Register this exact object before the transactional preview clones it.
      bindCollectedAddition(evidence, { sourceKey, accountFingerprint }, contract);
      const { sourceChanged } = await refreshCollectedBoundOrderInTransaction(
        pool,
        c,
        actor,
        { sourceKey, accountFingerprint, salesOrderId: target[0].id },
        evidence,
        requestId + ":" + results.length,
        Date.now(),
        true,
      );
      await auditPublished(c, sourceKey, id, read.pages, contract, [
        "ainuoke_sales_order_contract_mirrors",
        "ainuoke_sales_order_color_mirrors",
      ]);
      results.push({
        status: sourceChanged ? "applied" : "unchanged",
        fetchedAt: source.fetchedAt,
        ...flags,
      });
    } catch (e) {
      if (
        !(e instanceof SourceError || e instanceof HttpError) ||
        ![
          "binding_quantity_missing",
          "binding_date_invalid",
          "bound_refresh_evidence_regressed",
          "bound_refresh_color_evidence_incomplete",
          "bound_refresh_color_limit",
          "invalid_source_refresh",
          "source_version_conflict",
          "delivery_plan_version_conflict",
          "addition_mapping_invalid",
        ].includes(e.code)
      )
        throw e;
      await c.query("ROLLBACK TO SAVEPOINT next_order_detail");
      retain(e.code);
    }
    await c.query("RELEASE SAVEPOINT next_order_detail");
  }
  await appendOperationLog(c, actor, {
    module: "艾诺科同步",
    action: "艾诺科同步订单",
    entityType: "AinuokeCatalogRun",
    entityId: id,
    metadata: {
      code,
      requestId,
      phase: batch.phase,
      batchHash: hash(batch),
      results,
    },
  });
}
