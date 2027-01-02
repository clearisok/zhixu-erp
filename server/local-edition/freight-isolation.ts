import { normalizeAinuokeSalesContractNo } from "../../features/ainuoke-sync/source/ainuoke-garment-color-size-adapter.js";
import { SourceError, hash } from "../ainuoke-source/contract.js";
import { nextUnitKey } from "../ainuoke-source/next-directory.js";
import { checkIssueEvidence } from "./issue-evidence.js";
import { previewCatalog } from "../ainuoke-source/catalog.js";
import type { Dataset, Directory, Freight } from "./direct-sync.js";

// Run only after both complete reads, uniqueness and the previous binding
// checks. A long wire value must never be truncated or replaced in a query.
export function unqueryableBills(bundle: Directory["bundle"]) {
  const excluded = new Set<string>();
  for (const page of bundle.discoveryAfter)
    for (const { values } of page.rows) {
      const no = normalizeAinuokeSalesContractNo(values.BillNo);
      if (
        Array.from(no).length > 80 ||
        no.length > 120 ||
        Array.from(String(values.BillNo)).length > 120
      )
        excluded.add(no);
    }
  return excluded;
}

// Keep the raw paired rows as evidence. Only defects with an exact, verified
// sales key can be isolated. An unbound row must still reject the group.
export function isolateLedgerRows(
  data: Dataset,
  requested: Set<string>,
  excluded: Set<string>,
) {
  const main = data.report === "6087051";
  const bill = data.fields.indexOf(
    data.report === "6087047" ? "xshth" : "ExpContractNo",
  );
  if (bill < 0) return; // Inbound ledgers are scoped by style, not sales number.
  const id = data.fields.indexOf("id");
  const style = data.fields.indexOf("insideorderno");
  const kind = data.fields.indexOf("lx");
  const references = ["cgmxid", "rkmxid", "ckmxid", "cymxid"]
    .map((k) => data.fields.indexOf(k))
    .filter((i) => i >= 0);
  for (const row of data.rows) {
    const no = row[bill];
    if (typeof no !== "string" || !requested.has(no))
      throw new SourceError("source_scope_mismatch");
    const key = row[id];
    if (
      id >= 0 &&
      !(
        (typeof key === "string" && key.trim()) ||
        (typeof key === "number" && Number.isSafeInteger(key) && key)
      )
    )
      excluded.add(no);
    if (!main) continue;
    if (
      (kind >= 0 && !String(row[kind] ?? "").trim()) ||
      references.some(
        (i) => row[i] != null && !/^[1-9][0-9]*$/.test(String(row[i]).trim()),
      )
    )
      excluded.add(no);
    if (style >= 0) {
      const raw = String(row[style] ?? "");
      const trimmed = nextUnitKey(raw);
      if (
        !trimmed ||
        Array.from(trimmed).length > 80 ||
        Array.from(raw).length > 120
      )
        excluded.add(no);
    }
  }
}

export function verifyIsolation(directory: Directory, freight: Freight) {
  if (!freight.isolated) return; // Existing complete v5 publications.
  const excluded = unqueryableBills(directory.bundle);
  const requested = new Set(
    freight.contracts.map((c) => c[1]).filter((k) => !excluded.has(k)),
  );
  isolateLedgerRows(freight.materials, requested, excluded);
  const bill = freight.materials.fields.indexOf("ExpContractNo");
  const scoped = new Set(
    freight.materials.rows
      .map((r) => String(r[bill]))
      .filter((k) => !excluded.has(k)),
  );
  for (const ledger of Object.values(freight.ledgers ?? {}))
    isolateLedgerRows(ledger, scoped, excluded);
  if (
    !scoped.size ||
    ![...scoped].some((k) => !excluded.has(k)) ||
    hash([...excluded].sort()) !== hash(freight.isolated)
  )
    throw new SourceError("source_scope_mismatch");
}

export async function verifyFreightDirectory(
  directory: Directory,
  freight: Freight,
  checked: number,
) {
  const catalog = await previewCatalog(directory.bundle, checked);
  if (
    directory.requestId !== freight.requestId ||
    hash(
      catalog.rows.map((r) => [r.sourceId, r.salesContractNo, r.styleNo ?? ""]),
    ) !== hash(freight.contracts)
  )
    throw Error("change_directory_invalid");
  checkIssueEvidence(freight.materials, freight.requestId, catalog.rows);
  verifyIsolation(directory, freight);
}
