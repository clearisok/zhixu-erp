import { sourceUuidValid } from "../ainuoke-source/contract.js";
import { ensure } from "./files.js";
import { planLimit } from "./plan-drafts.js";

const uuid4 = (v: unknown) => sourceUuidValid(v) && v[14] === "4" && /[89ab]/.test(v[19]);
const exact = (v: unknown, fields: string): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v) &&
  JSON.stringify(Object.keys(v).sort()) === JSON.stringify(fields.split(" "));
const digest = (v: unknown) => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
const amount = (v: unknown): v is string => typeof v === "string" && /^[0-9]{1,18}\.[0-9]{2}$/.test(v);
const cents = (v: string) => BigInt(v.replace(".", ""));

// Only a consumed invoice preview can produce this request. The intranet
// rebuilds original rows from the report and checks their fingerprints.
export function checkReview(input: Record<string, unknown>) {
  const { payload } = input;
  ensure(
    process.env.WEAVEOPS_EDGE_REVIEW_DRAFTS === "1" &&
    exact(input, "action actor generation payload requestId") &&
    input.action === "review-draft" && sourceUuidValid(input.actor) &&
    uuid4(input.generation) && uuid4(input.requestId) &&
    Buffer.byteLength(JSON.stringify(input)) <= planLimit &&
    exact(payload, "domestic expected numbers operator scope supplier") &&
    typeof payload.domestic === "boolean" && digest(payload.operator) &&
    typeof payload.supplier === "string" && /^[a-zA-Z0-9㐀-鿿（）()·&. -]{2,70}$/u.test(payload.supplier) &&
    amount(payload.expected) && Array.isArray(payload.numbers) &&
    payload.numbers.length > 0 && payload.numbers.length <= 30 &&
    payload.numbers.every(n => typeof n === "string" && /^(?:[0-9]{8}|[0-9]{20})$/.test(n)) &&
    new Set(payload.numbers).size === payload.numbers.length &&
    Array.isArray(payload.scope) && payload.scope.length >= payload.numbers.length && payload.scope.length <= 1000,
  );
  const ids = new Set<string>();
  let total = BigInt(0);
  for (const item of payload.scope) {
    ensure(
      exact(item, "adjustment digest id pay") && digest(item.digest) &&
      typeof item.id === "string" && /^[1-9][0-9]{0,15}$/.test(item.id) &&
      !ids.has(item.id) && Number.isSafeInteger(Number(item.id)) &&
      typeof item.adjustment === "string" && /^-?[0-9]{1,18}\.[0-9]{2}$/.test(item.adjustment) &&
      amount(item.pay) && cents(item.pay) > BigInt(0),
    );
    ids.add(item.id);
    total += cents(item.pay);
  }
  ensure(total === cents(payload.expected));
}

export function reviewSteps(input: Record<string, unknown>) {
  checkReview(input);
  const { expected, scope } = input.payload as { expected: string; scope: unknown[] };
  const steps = ["generate", "save", "finish"];
  let next = 0, reads = 0;
  return {
    permit(step: unknown) {
      if (step === "read") {
        reads++;
        return;
      }
      // Rebuild from payables, then rerun the engine's independent VAT,
      // permissions and prior PP checks. Locate the new PP before its edit.
      ensure(next < steps.length && steps[next] === step);
      ensure(next === 0 ? reads >= 8 : next !== 1 || reads >= 3);
      next++;
      reads = 0;
    },
    accepts(value: object) {
      const v = value as Record<string, unknown>;
      if (!v || typeof v.message !== "string" || v.message.length > 300 ||
          typeof v.pp !== "string" || v.located !== v.pp || !/^(?:PP[0-9]{7})?$/.test(v.pp)) return false;
      if (v.state === "verified") {
        return exact(v, "expected header located message payment pp rows state status") &&
          next === steps.length && reads >= 2 && !!v.located && v.status === "草拟" &&
          v.payment === "电汇" && v.rows === scope.length && v.header === expected && v.expected === expected;
      }
      if (!exact(v, "located message pp state")) return false;
      return v.state === "blocked" ? next === 0 && !v.pp : v.state === "uncertain" && (!v.pp || next > 0);
    },
  };
}
