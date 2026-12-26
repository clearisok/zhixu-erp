import { isDeepStrictEqual } from "node:util";
import { SourceError, hash, sourceIdText } from "./contract.js";
import type { previewCatalog } from "./catalog.js";
import type { ReliableRead } from "./reliable-capture.js";

type Proof = Awaited<ReturnType<typeof previewCatalog>>;
export type NextWindow = { key: string; directory?: Proof };
// Only an in-process, accepted double read can supply the detail validator.
// Neither an archived file nor a same-key object reconstructed from JSON can.
const accepted = new WeakMap<
  Proof,
  { key: string; fingerprint: string; digest: string }
>();
export function bindDirectory(p: Proof, key: string, fingerprint: string) {
  accepted.set(p, { key, fingerprint, digest: hash(p) });
}
export function sharedDirectory(
  w: NextWindow,
  fingerprint: string,
  contract: string,
  now: number,
) {
  const p = w.directory;
  const proof = p && accepted.get(p);
  if (
    !p ||
    !proof ||
    proof.key !== w.key ||
    proof.fingerprint !== fingerprint ||
    proof.digest !== hash(p) ||
    !p.rows.some((r) => r.salesContractNo === contract)
  )
    throw new SourceError("selected_source_scope_mismatch");
  const first = Date.parse(p.bundle.discoveryBefore[0].fetchedAt);
  if (!Number.isFinite(first) || now - first > 600000 || now < first)
    throw new SourceError("next_directory_expired");
  return p;
}
type Position = { phase: ReliableRead["phase"]; page: number; row: number };
export class DirectoryIssue extends SourceError {
  constructor(
    readonly kind: "missing" | "duplicate" | "conflict" | "boundary",
    readonly position: Position,
    readonly prior?: Position,
  ) {
    super(
      kind === "boundary" ? "next_page_overlap" : "catalog_identity_ambiguous",
    );
  }
}

// Only one exact repeat at adjoining page edges, with the other full read
// independently unique and corroborating every retained row. Never deduplicate
// and publish. An ambiguous, empty, conflicting or mixed result still blocks.
export function checkNextDirectory(before: ReliableRead, after: ReliableRead) {
  type Row = ReliableRead["pages"][number]["rows"][number];
  const ids = new Map<string, string>(),
    bills = new Map<string, string>();
  let overlap: DirectoryIssue | undefined;
  const passes = [before, after].map((read) => {
    const seen = new Map<string, { position: Position; record: Row }>();
    for (const p of read.pages) {
      for (const [i, r] of p.rows.entries()) {
        const pos = { phase: read.phase, page: p.page, row: i + 1 };
        const id = sourceIdText(r.values.id),
          bill = sourceIdText(r.values.BillNo)
            .toUpperCase()
            .replace(/\s/gu, "");
        if (!id || !bill) throw new DirectoryIssue("missing", pos);
        if (
          (ids.has(id) && ids.get(id) !== bill) ||
          (bills.has(bill) && bills.get(bill) !== id)
        )
          throw new DirectoryIssue("conflict", pos, seen.get(id)?.position);
        ids.set(id, bill);
        bills.set(bill, id);
        const first = seen.get(id);
        if (first) {
          if (
            overlap ||
            i !== 0 ||
            first.position.page !== p.page - 1 ||
            first.position.row !== p.pageSize ||
            !isDeepStrictEqual(first.record, r)
          )
            throw new DirectoryIssue("duplicate", pos, first.position);
          overlap = new DirectoryIssue("boundary", pos, first.position);
        } else seen.set(id, { position: pos, record: r });
      }
    }
    return seen;
  });
  if (overlap) {
    const bad = overlap.position.phase === "primary" ? 0 : 1;
    const complete = passes[1 - bad],
      other = passes[bad];
    if (
      complete.size !== other.size + 1 ||
      [...other].some(
        ([id, v]) => !isDeepStrictEqual(complete.get(id)?.record, v.record),
      )
    )
      throw new DirectoryIssue("duplicate", overlap.position, overlap.prior);
    throw overlap;
  }
}
