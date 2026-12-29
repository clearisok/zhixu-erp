import { sourceUuidValid } from "../ainuoke-source/contract.js";
import { ensure } from "./files.js";

export const planLimit = 512 * 1024;
const uuid4 = (value: unknown) =>
  sourceUuidValid(value) && value[14] === "4" && /[89ab]/.test(value[19]);
const exact = (value: unknown, wanted: string): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).sort().join(" ") === wanted;
const decimal = (value: unknown) =>
  typeof value === "string" && /^-?[0-9]{1,18}(?:\.[0-9]{1,18})?$/.test(value);
const label = (value: unknown) =>
  typeof value === "string" && /^[^\x00-\x1f\x7f]{1,256}$/.test(value);

// Validated at both ends of the authenticated private link. No URL, method,
// headers, forms, SQL, session, or caller-selected remote operation.
export function checkPlan(input: Record<string, unknown>) {
  const { plan } = input;
  ensure(
    process.env.WEAVEOPS_PLAN_DRAFTS === "1" &&
    exact(input, "action actor generation plan requestId") &&
    uuid4(input.generation) && uuid4(input.requestId) &&
    Buffer.byteLength(JSON.stringify(input)) <= planLimit &&
    exact(plan, "count domestic expected ids reason scope supplier version") &&
    plan.reason === "" && Number.isSafeInteger(plan.version) &&
    Number(plan.version) >= 0 && label(plan.supplier) && decimal(plan.expected) &&
    typeof plan.domestic === "boolean" && Array.isArray(plan.ids) && Array.isArray(plan.scope) &&
    plan.ids.length === plan.count && plan.scope.length === plan.count &&
    plan.count > 0 && plan.count <= 1000,
  );
  const ids = new Set(plan.ids);
  ensure(ids.size === plan.count);
  for (const row of plan.scope) {
    ensure(
      exact(row, "adjustment base bgQty contract declaration declared id item name pay qty ticket unit") &&
      typeof row.id === "string" && /^[1-9][0-9]{0,15}$/.test(row.id) &&
      Number.isSafeInteger(Number(row.id)) && ids.delete(row.id) &&
      Number.isSafeInteger(row.ticket) && Number(row.ticket) > 0 &&
      [row.contract, row.declaration, row.item, row.name, row.unit].every(label) &&
      [row.adjustment, row.base, row.bgQty, row.declared, row.pay, row.qty].every(decimal),
    );
  }
}

// A receiver issues each mutating permit once and only for the currently
// outstanding job. A timeout, dropped session or lost answer is never retried.
export function planSteps() {
  const steps = ["generate", "save", "finish"];
  let next = 0, reads = 0;
  return {
    permit(step: unknown) {
      if (step === "read") {
        reads++;
        return;
      }
      // The engine reads profile, department, old applications and payables
      // before generation. The generated PP header and form precede save.
      ensure(next < steps.length && steps[next] === step);
      ensure(next === 0 ? reads >= 4 : next !== 1 || reads >= 2);
      reads = 0;
      next++;
    },
    accepts(value: object) {
      const result = value as Record<string, unknown>;
      if (!exact(result, "message pp state") || typeof result.message !== "string" ||
          result.message.length > 300 || typeof result.pp !== "string" ||
          !/^(?:PP[0-9]{7})?$/.test(result.pp)) return false;
      if (result.state === "draft")
        return next === steps.length && reads >= 2 && !!result.pp;
      if (result.state === "rejected") return next === 0 && !result.pp;
      return result.state === "uncertain";
    },
  };
}
