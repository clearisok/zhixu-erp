import { createHash } from "node:crypto";
import { sourceUuidValid } from "../ainuoke-source/contract.js";
import { ensure, MiB } from "./files.js";

const exact = (v: unknown, keys: string): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v) &&
  JSON.stringify(Object.keys(v).sort()) === JSON.stringify(keys.split(" "));
const digest = (v: unknown) => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
const text = (v: unknown, limit: number) =>
  typeof v === "string" && v.trim().length > 0 && v.length <= limit && !/[\x00-\x1f\x7f]/.test(v);
const positive = (v: unknown, money = false) =>
  typeof v === "string" && v.length <= 26 && Number(v) > 0 &&
  (money ? /^[0-9]+(?:\.[0-9]{1,2})?$/ : /^[0-9]+(?:\.[0-9]+)?$/).test(v);
const uuid4 = (v: unknown) => sourceUuidValid(v) && v[14] === "4" && /[89ab]/.test(v[19]);

// A document, its business keys, and the digest of the approved records.
// No ERP URL, multipart fields, storage path, forms, headers or caller-supplied actions.
export function checkUpload(input: Record<string, unknown>) {
  const doc = input.payload;
  ensure(process.env.WEAVEOPS_EDGE_UPLOADS === "1" && input.action === "upload" &&
    exact(input, "action actor generation payload requestId") &&
    sourceUuidValid(input.actor) && uuid4(input.generation) && uuid4(input.requestId) &&
    Buffer.byteLength(JSON.stringify(input)) <= 16 * MiB &&
    (exact(doc, "kind number pdf recordsHash sha") ||
      exact(doc, "kind number pdf recordsHash removedReview sha") ||
      exact(doc, "buyer choices group ids items kind number pdf recordsHash sha singleReview supplier total")) &&
    typeof doc.number === "string" && digest(doc.recordsHash) && digest(doc.sha) &&
    typeof doc.pdf === "string");
  const pdf = Buffer.from(doc.pdf, "base64");
  ensure(pdf.subarray(0, 5).equals(Buffer.from("%PDF-")) && pdf.toString("base64") === doc.pdf &&
    createHash("sha256").update(pdf).digest("hex") === doc.sha);
  if (doc.kind === "contract") {
    ensure(/^[MF][0-9]{7,8}$/.test(doc.number) && (Object.keys(doc).length === 5 ||
      (doc.number.startsWith("M") && digest(doc.removedReview))));
    return;
  }
  const { ids, items, choices } = doc;
  ensure(doc.kind === "invoice" && /^(?:[0-9]{8}|[0-9]{20})$/.test(doc.number) &&
    text(doc.supplier, 70) && positive(doc.total, true) &&
    typeof doc.singleReview === "boolean" && !(doc.singleReview && doc.group) &&
    (text(doc.buyer, 256) || (doc.singleReview && doc.buyer === "")) &&
    Array.isArray(ids) && ids.length >= 1 && ids.length <= 60 && new Set(ids).size === ids.length &&
    Array.isArray(items) && items.length === ids.length && Array.isArray(choices) &&
    typeof doc.group === "boolean" && (choices.length === ids.length || (!doc.group && !choices.length)));
  for (const [i, id] of ids.entries()) {
    const row = items[i];
    ensure(typeof id === "string" && /^[1-9][0-9]{0,15}$/.test(id) && Number.isSafeInteger(Number(id)) &&
      exact(row, "name qty total unit") && text(row.name, 100) && text(row.unit, 12) &&
      positive(row.qty) && positive(row.total, true));
    if (choices.length) {
      const choice = choices[i];
      ensure(exact(choice, "fields id") && choice.id === id && Array.isArray(choice.fields) &&
        choice.fields.length >= 2 && choice.fields.length <= 4 &&
        new Set(choice.fields).size === choice.fields.length &&
        choice.fields.every((k: unknown) => typeof k === "string" && ["name", "unit", "qty", "total"].includes(k)));
    }
  }
}

// One upload per approved line. A contract may need an additional confirmation,
// but only after a successful attachment readback. The engine checks the contents.
export function uploadSteps(input: Record<string, unknown>) {
  const doc = input.payload as {kind: string; ids?: string[]};
  const contract = doc.kind === "contract";
  const n = contract ? 1 : doc.ids!.length;
  let next = 0, reads = 0;
  return {
    permit(step: unknown) {
      if (step === "read") {
        reads++;
        return;
      }
      if (contract) {
        ensure((next === 0 && step === "file" && reads >= 4) ||
          (next === 1 && step === "confirm" && reads >= 2));
      } else {
        const expected = ["file", "save", "finish"][next % 3];
        ensure(next < 3 * n && step === expected &&
          reads >= (next === 0 ? 3 + n : expected === "file" ? 2 : expected === "save" ? 1 : 0));
      }
      next++;
      reads = 0;
    },
    accepts(value: object) {
      if (!exact(value, "attachment confirmed proofs state") ||
          typeof value.confirmed !== "boolean" || typeof value.attachment !== "string" ||
          !Array.isArray(value.proofs)) return false;
      if (value.state !== "verified")
        return (value.state === "uncertain" || (value.state === "rejected" && next === 0)) &&
          !value.confirmed && !value.attachment && !value.proofs.length;
      if (value.proofs.length !== n || !value.proofs.every(digest) ||
          new Set(value.proofs).size !== n || reads < 2) return false;
      return contract
        ? next === (value.confirmed ? 2 : 1) && /^[1-9][0-9]{0,19}$/.test(value.attachment)
        : next === 3 * n && !value.confirmed && value.attachment === "";
    },
  };
}
