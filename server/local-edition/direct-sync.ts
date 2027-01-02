import { attachIssues } from "./issue-capture.js";
import { domesticEnabled, type IssueEvidence } from "./issue-evidence.js";
import { explicitCancellation, unusualLoss } from "../ainuoke-source/cancellation-policy.js";
import { isolateLedgerRows, unqueryableBills } from "./freight-isolation.js";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type { AdditionDiscoveryBundle } from "../ainuoke-source/additions.js";
import {
  previewCatalog,
  publishNextCatalog,
} from "../ainuoke-source/catalog.js";
import { normalizeAinuokeSalesContractNo } from "../../features/ainuoke-sync/source/ainuoke-garment-color-size-adapter.js";
import { directoryScope } from "../ainuoke-source/next-directory.js";
import {
  SourceError,
  hash,
  inspect,
  sourceIdText,
} from "../ainuoke-source/contract.js";
import type { CollectorConfig } from "../ainuoke-source/collector.js";
import type { createSessionCollector } from "../ainuoke-source/session-collector.js";
import type { materialFeed } from "./material-feed.js";
import type { OrderBatch } from "../ainuoke-source/next-order-batch.js";
import { checkOrderReplay } from "../ainuoke-source/next-order-publication.js";
export type Directory = {
  orders?: OrderBatch;
  requestId: string;
  bundle: AdditionDiscoveryBundle;
  pending?: [string, string][];
  // Opaque identity memory. Never a command to cancel a business order.
  withdrawn?: string[];
};
export type DirectSink = (input: AdditionDiscoveryBundle) => Promise<void | ReadonlySet<string>>;
export type Dataset = { report: string; fields: string[]; rows: unknown[][]; issues?: IssueEvidence };
export type Freight = {
  requestId: string;
  at: string;
  contracts: [string, string, string][];
  isolated?: string[];
  materials: Dataset;
  invoices: Dataset;
  declarations: Dataset;
  ledgers?: Record<string, Dataset>;
};
type Feed = ReturnType<typeof materialFeed>;

export function validateDataset(input: unknown, id: string): Dataset {
  const d = input as Dataset;
  inspect(input);
  if (
    !d ||
    d.report !== id ||
    (id !== "6087051" && d.issues !== undefined) ||
    !Array.isArray(d.fields) ||
    new Set(d.fields).size !== d.fields.length ||
    !d.fields.every(
      (k) => typeof k === "string" && /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(k),
    ) ||
    !Array.isArray(d.rows) ||
    !d.rows.length ||
    d.rows.length > 100000 ||
    d.rows.some(
      (r) =>
        !Array.isArray(r) ||
        r.length !== d.fields.length ||
        r.some(
          (v) =>
            v != null && !["number", "string", "boolean"].includes(typeof v),
        ),
    )
  )
    throw new SourceError("direct_report_invalid");
  return d;
}

// Blank invoice cells occur on unfinished declarations. Never let an
// empty or malformed master turn the entire shipment ledger into exceptions.
export function declaredNumbers(input: unknown) {
  const d = validateDataset(input, "6086020");
  const bill = d.fields.indexOf("BillNo"),
    invoice = d.fields.indexOf("InvoiceNo");
  const ids = new Set<string>(),
    numbers = new Set<string>();
  if (bill < 0 || invoice < 0 || d.fields.length !== 2)
    throw new SourceError("logistics_declarations");
  for (const row of d.rows) {
    const id = row[bill],
      number = row[invoice];
    if (
      typeof id !== "string" ||
      !id.trim() ||
      ids.has(id.trim()) ||
      (number != null && typeof number !== "string")
    )
      throw new SourceError("logistics_declarations");
    ids.add(id.trim());
    if (number?.trim()) numbers.add(number.trim());
  }
  if (!numbers.size) throw new SourceError("logistics_declarations");
  return numbers;
}

// Missing is not a deletion. Keep the old binding across any number of absent
// snapshots, without copying business rows into a new capture or its query scope.
export function pendingIdentities(
  checked: Awaited<ReturnType<typeof previewCatalog>>,
  binding: string,
  previous?: Directory,
) {
  if (!previous) return [];
  const prior = previous.bundle.discoveryAfter.flatMap((p) =>
    p.rows.map((r) => r.values),
  );
  if (
    !prior.length ||
    hash(directoryScope(prior[0])) !==
      hash(directoryScope(checked.bundle.discoveryAfter[0].rows[0].values))
  )
    throw new SourceError("source_scope_mismatch");
  const key = (field: string, value: string) => hash([binding, field, value]);
  const byId = new Map<string, string>(),
    byNo = new Map<string, string>();
  for (const r of checked.rows) {
    const id = key("id", r.sourceId),
      no = key("bill", r.salesContractNo);
    byId.set(id, no);
    byNo.set(no, id);
  }
  const pending: [string, string][] = [];
  const compare = (id: string, no: string) => {
    if (!byId.has(id) && !byNo.has(no)) pending.push([id, no]);
    else if (byId.get(id) !== no || byNo.get(no) !== id)
      throw new SourceError("catalog_identity_changed");
  };
  for (const r of prior)
    compare(
      key("id", sourceIdText(r.id)),
      key("bill", normalizeAinuokeSalesContractNo(r.BillNo)),
    );
  for (const [id, no] of previous.pending ?? []) compare(id, no);
  return pending;
}

export function inactiveIds(checked: Awaited<ReturnType<typeof previewCatalog>>,
  binding: string, pending: [string,string][], previous?: Directory) {
  const inactive = new Set(previous?.withdrawn);
  const missing = pending.map(([id]) => id).filter(id => !inactive.has(id));
  const key = (id: string) => hash([binding, "id", id]);
  const prior = previous?.bundle.discoveryAfter.flatMap(p => p.rows) ?? [];
  const baseline = prior.filter(r => !inactive.has(key(sourceIdText(r.values.id)))).length
    + (previous?.pending ?? []).filter(([id]) => !inactive.has(id)).length;
  if (!unusualLoss(missing.length, baseline)) for (const id of missing) inactive.add(id);
  for (const row of checked.rows)
    if (explicitCancellation(row.lifecycleStatusRaw)) inactive.add(key(row.sourceId));
  return [...inactive].sort();
}

export function directoryReview(d: Pick<Directory, "pending"|"withdrawn">) {
  const inactive = new Set(d.withdrawn);
  return d.pending?.filter(([id]) => !inactive.has(id)).length ?? 0;
}

export async function prepareFreight(
  bundle: AdditionDiscoveryBundle,
  feed: Feed,
  cfg: CollectorConfig,
  owner: ReturnType<typeof createSessionCollector>,
  check: () => Promise<void>,
  established: boolean,
  orderBatch?: (inactive: ReadonlySet<string>) => Promise<OrderBatch | undefined>,
) {
  const checked = await previewCatalog(bundle);
  if (!checked.rows.length) throw new SourceError("next_catalog_empty");
  const requestId = randomUUID();
  const previous = await feed.directory.load().catch((e) => {
    if (e.code !== "ENOENT") throw e;
  });
  if (
    !previous &&
    (established ||
      (await feed.freight.manifest().catch((e) => {
        if (e.code !== "ENOENT") throw e;
      })))
  )
    throw new SourceError("next_directory_missing");
  const pending = pendingIdentities(checked, feed.binding, previous?.value);
  const withdrawn = inactiveIds(checked, feed.binding, pending, previous?.value);
  const review = directoryReview({ pending, withdrawn });
  const keys = new Set(withdrawn);
  const inactive = new Set(checked.rows.filter(r => keys.has(hash([feed.binding, "id", r.sourceId]))).map(r => r.sourceId));
  const orders = await orderBatch?.(inactive);
  await check();
  await feed.directory.write({
    requestId,
    bundle: checked.bundle,
    pending,
    withdrawn,
    ...(orders ? { orders } : {}),
  });
  console.log(
    JSON.stringify({
      directory: checked.rows.length,
      review,
      at: checked.capturedAt,
    }),
  );
  const collect = async () => {
    // A retry must not replace a successful publication in the same round.
    if (feed.publishedInRound()) throw Error("duplicate_freight_publication");
    const withIssues = domesticEnabled();
    const read = async (
      name: "materials" | "invoices" | "declarations",
      report: string,
      contracts?: string[],
    ) => {
      await check();
      console.log(
        JSON.stringify({
          stage: "freight",
          report,
          startedAt: new Date().toISOString(),
        }),
      );
      const raw = (await owner.collect(
        cfg,
        { mode: "catalog-discovery", contracts: [] },
        {
          capturePolicy: "integrity-v2",
          nextLogistics: name,
          ...(contracts ? { nextLedger: { report, contracts,
            ...(report === "6087051" && withIssues ? { issueRequest: requestId } : {}),
          } } : {}),
        },
      )) as {
        logistics?: {
          problem?: string;
          page?: number;
          pageSize?: number;
          group?: number;
        };
      };
      const code = raw.logistics?.problem;
      if (code) {
        const { page, pageSize, group } = raw.logistics!;
        console.warn(
          JSON.stringify({
            stage: "freight",
            report,
            page: Number.isSafeInteger(page) ? page : undefined,
            pageSize: Number.isSafeInteger(pageSize) ? pageSize : undefined,
            group: Number.isSafeInteger(group) ? group : undefined,
          }),
        );
        if (code === "logistics_ledger_identity")
          throw new SourceError("source_scope_mismatch");
        throw new SourceError(
          /^[a-z_]{1,55}$/.test(code) ? code : "logistics_invalid",
        );
      }
      return validateDataset(raw.logistics, report);
    };
    try {
      const excluded = unqueryableBills(checked.bundle);
      const requested = checked.rows
        .map((r) => r.salesContractNo)
        .filter((k) => !excluded.has(k));
      if (!requested.length) throw new SourceError("logistics_ledger_key");
      const materials = await read("materials", "6087051", requested);
      if (materials.issues !== undefined)
        throw new SourceError("direct_report_invalid");
      const invoices = await read("invoices", "6087119"),
        declarations = await read("declarations", "6086020");
      declaredNumbers(declarations);
      const contracts = checked.rows.map(
        (r) =>
          [r.sourceId, r.salesContractNo, r.styleNo ?? ""] as [
            string,
            string,
            string,
          ],
      );
      isolateLedgerRows(materials, new Set(requested), excluded);
      const active = new Set(
        materials.rows.map((r) => r[materials.fields.indexOf("ExpContractNo")]),
      );
      const scope = contracts
        .map((c) => c[1])
        .filter((k) => active.has(k) && !excluded.has(k));
      if (!scope.length) throw new SourceError("logistics_ledger_key");
      const ledgers: Record<string, Dataset> = {};
      if (scope.length && materials.fields.includes("InStorageNum")) {
        const factory = new Set(
          materials.rows
            .filter((r) => r[materials.fields.indexOf("SupplyType")] === "厂供")
            .map((r) => r[materials.fields.indexOf("ExpContractNo")]),
        );
        for (const report of [
          "6086257",
          "6086259",
          "6087047",
          "6086875",
          "6086354",
          "6086930",
        ]) {
          const keys =
            report === "6087047" ? scope.filter((k) => factory.has(k)) : scope;
          // A report failure keeps the last complete feed. Do not mix generations.
          if (keys.length) {
            const ledger = await read("materials", report, keys);
            isolateLedgerRows(ledger, new Set(keys), excluded);
            ledgers[report] = ledger;
          }
        }
      }
      if (scope.every((k) => excluded.has(k)))
        throw new SourceError("logistics_ledger_key");
      const at = new Date().toISOString();
      const freight: Freight = {
        requestId,
        contracts,
        ...(excluded.size ? { isolated: [...excluded].sort() } : {}),
        materials,
        invoices,
        declarations,
        ledgers,
        at,
      };
      if (withIssues) {
        await check();
        await attachIssues(freight, checked.rows, () => owner.collect(
          cfg,
          { mode: "catalog-discovery", contracts: [] },
          { capturePolicy: "integrity-v2", nextLogistics: "materials", nextIssues: requestId },
        ));
      }
      await check();
      await feed.freight.write(freight);
      console.log(
        JSON.stringify({
          logistics: materials.rows.length,
          review: excluded.size,
          invoices: invoices.rows.length,
          declarations: declarations.rows.length,
          at,
        }),
      );
      return { at, review: excluded.size };
    } catch (e) {
      if (
        !(e instanceof SourceError) ||
        !owner.available() ||
        !(
          e.code.startsWith("logistics_") ||
          [
            "direct_report_invalid",
            "next_directory_expired",
            "selected_source_response_limit",
            "selected_source_timeout",
          ].includes(e.code)
        )
      )
        throw e;
      // The next scheduled cycle can retry the full set. Never publish half a result.
      console.warn("logistics retained", e.code);
      return { problem: e.code };
    }
  };
  return { collect, review, inactive, at: checked.capturedAt };
}

export async function consumeDirectory(
  pool: Pool,
  feed: Feed,
  key: string,
  fingerprint: string,
  previous?: string,
) {
  const updated = await feed.directory.load(previous);
  if (!updated) return previous;
  const { requestId, bundle, orders } = updated.value;
  if (orders !== undefined && process.env.WEAVEOPS_NEXT_ORDER_DETAILS !== "1")
    throw new SourceError("edge_orders_disabled");
  const stored = await pool.query(
    "SELECT id FROM ainuoke_catalog_runs WHERE source_key=$1 AND account_fingerprint=$2 AND request_id=$3",
    [key, fingerprint, requestId],
  );
  if (stored.rowCount) {
    await checkOrderReplay(pool, stored.rows[0].id, orders);
  } else {
    const result = await publishNextCatalog(
      pool,
      key,
      fingerprint,
      requestId,
      bundle,
      orders,
    );
    console.log(
      JSON.stringify({
        catalog: result.contracts,
        created: result.createdOrders,
        pending: result.pendingOrders,
      }),
    );
  }
  return updated.key;
}
