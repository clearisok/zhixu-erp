import { sourceUuidValid } from "../ainuoke-source/contract.js";
import { ensure } from "./files.js";

export const planLimit = 512 * 1024;
const uuid4 = (value: unknown) =>
  sourceUuidValid(value) && value[14] === "4" && /[89ab]/.test(value[19]);
const exact = (value: unknown, wanted: string): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value) &&
  JSON.stringify(Object.keys(value).sort()) === JSON.stringify(wanted.split(" "));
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
    (exact(plan, "count domestic expected ids reason scope supplier version") ||
      exact(plan, "count domestic expected ids purposes reason scope supplier version") ||
      exact(plan, "count domestic existing expected ids reason scope supplier version") ||
      exact(plan, "count domestic existing expected ids purposes reason scope supplier version")) &&
    plan.reason === "" && Number.isSafeInteger(plan.version) &&
    Number(plan.version) >= 0 && label(plan.supplier) && decimal(plan.expected) &&
    typeof plan.domestic === "boolean" && Array.isArray(plan.ids) && Array.isArray(plan.scope) &&
    plan.ids.length === plan.count && plan.scope.length === plan.count &&
    plan.count > 0 && plan.count <= 1000,
  );
  if (Object.hasOwn(plan, "existing")) {
    const source = plan.existing;
    ensure(exact(source, "pp stamp") && typeof source.pp === "string" && /^PP[0-9]{7}$/.test(source.pp)
      && typeof source.stamp === "string" && /^[a-f0-9]{64}$/.test(source.stamp));
  }
  const ids = new Set(plan.ids);
  ensure(ids.size === plan.count);
  const purposes = plan.purposes;
  if (Object.hasOwn(plan, "purposes")) {
    ensure(Array.isArray(purposes) && purposes.length > 0 && purposes.length <= plan.count &&
      Array.from(purposes).every(p => p === "内销" || p === "退税候选") &&
      plan.domestic === purposes.every(p => p === "内销"));
  }
  const tickets = new Set<number>();
  for (const [index, row] of plan.scope.entries()) {
    ensure(
      exact(row, "adjustment base bgQty contract declaration declared id item name pay qty ticket unit") &&
      typeof row.id === "string" && /^[1-9][0-9]{0,15}$/.test(row.id) &&
      Number.isSafeInteger(Number(row.id)) && row.id === plan.ids[index] && ids.delete(row.id) &&
      Number.isSafeInteger(row.ticket) && Number(row.ticket) > 0 &&
      [row.contract, row.declaration, row.name, row.unit].every(label) &&
      [row.adjustment, row.base, row.bgQty, row.declared, row.pay, row.qty].every(decimal),
    );
    const ticket = Number(row.ticket);
    tickets.add(ticket);
    ensure(ticket <= plan.count && Number(row.qty) > 0 && Number(row.base) > 0 && Number(row.pay) > 0);
    if (row.item === "") {
      ensure(Array.isArray(purposes) && purposes[ticket - 1] === "内销" &&
        (row.declaration === "样衣" || row.declaration === "内销") &&
        Number(row.bgQty) === 0 && Number(row.declared) === 0);
    } else {
      ensure(label(row.item) && Number(row.bgQty) > 0 && Number(row.declared) > 0);
    }
  }
  ensure(Math.max(...tickets) === tickets.size && (!Array.isArray(purposes) || purposes.length === tickets.size));
}

// A receiver issues each mutating permit once and only for the currently
// outstanding job. A timeout, dropped session or lost answer is never retried.
export function planSteps(existing?: string) {
  const steps = existing ? ["save", "finish"] : ["generate", "save", "finish"];
  let next = 0, reads = 0;
  return {
    permit(step: unknown) {
      if (step === "read") {
        reads++;
        return;
      }
      // A manual PP starts at save after profile, department, supplier
      // report, exact PP and form reads. It has no generate permit.
      ensure(next < steps.length && steps[next] === step);
      if (next === 0) ensure(reads >= (existing ? 5 : 4));
      else if (step === "save") ensure(reads >= 2);
      reads = 0;
      next++;
    },
    accepts(value: object) {
      const result = value as Record<string, unknown>;
      if (!exact(result, "message pp state") || typeof result.message !== "string" ||
          result.message.length > 300 || typeof result.pp !== "string" ||
          !/^(?:PP[0-9]{7})?$/.test(result.pp)) return false;
      if (existing && result.pp && result.pp !== existing) return false;
      if (result.state === "draft") {
        if (existing && next === 0) return reads >= 5 && result.pp === existing;
        return next === steps.length && reads >= 2 && !!result.pp;
      }
      if (result.state === "rejected") return next === 0 && !result.pp;
      return result.state === "uncertain";
    },
  };
}
