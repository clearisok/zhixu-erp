import { request } from "node:http";
import { HttpError } from "./http/errors.js";
import { readJsonBody } from "./http/request.js";
import type { PlanRule } from "./toolbox-plan-rules.js";

export type PaymentPlan = {
  version: number;
  ids: string[];
  count: number;
  reason: string;
  supplier: string;
  expected: string;
  domestic: boolean;
  existing?: { pp: string; stamp: string };
  purposes?: ("内销" | "退税候选")[];
  scope: unknown[];
};
export type Receipt = {
  state: "draft" | "rejected" | "uncertain";
  message: string;
  pp: string;
};

// Reads cannot acquire a write permit. The durable server-side snapshot
// determines whether a confirmed command can create or only update one PP.
function planCall(
  socketPath: string, actor: string, revision: string, rule: PlanRule,
  cmd:
    | { kind: "existing"; input: Record<string, unknown> }
    | { kind: "check"; plan: PaymentPlan }
    | { kind: "readback"; pp: string; plan: PaymentPlan }
    | { kind: "draft"; requestId: string; plan: PaymentPlan },
) {
  const header = { existing: "X-Plan-Existing", check: "X-Plan-Check", readback: "X-Plan-Readback", draft: "X-Plan-Drafts" }[cmd.kind];
  const body = JSON.stringify(cmd.kind === "existing" ? cmd.input : {
    plan: cmd.plan,
    ...(cmd.kind === "draft" ? { requestId: cmd.requestId } : {}),
    ...(cmd.kind === "readback" ? { pp: cmd.pp } : {}),
  });
  return new Promise<import("node:http").IncomingMessage>((resolve, reject) => {
    const call = request({
      socketPath, method: "POST", agent: false,
      path: "/tasks/plan-" + cmd.kind,
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(body),
        "X-Tool-Actor": actor,
        "X-Tool-Revision": revision,
        "X-Plan-Rule": JSON.stringify(rule),
        [header]: "1",
      },
    }, resolve);
    call.once("error", reject);
    call.setTimeout(cmd.kind === "draft" ? 245000 : 185000, () => call.destroy(new Error("plan_timeout")));
    call.end(body);
  });
}

export async function calculateExisting(
  socket: string, actor: string, revision: string, rule: PlanRule, input: Record<string, unknown>,
) {
  try {
    const response = await planCall(socket, actor, revision, rule, { kind: "existing", input });
    const result = await readJsonBody(response, 12 * 1024 * 1024);
    if (response.statusCode === 200 && result.originalPP && result._plan) return result;
    if ([400, 409, 422].includes(response.statusCode ?? 0) &&
        typeof result.error === "string" && result.error.length < 260)
      throw new HttpError(409, "plan_existing_changed", result.error);
  } catch (err) {
    if (err instanceof HttpError && err.code === "plan_existing_changed") throw err;
  }
  throw new HttpError(503, "plan_existing_unavailable", "未能读取本人草稿，请检查内网连接和单号。");
}

// Only fixed labels and bounded counts may leave the personal service.
// A row can fail several comparisons, but contributes once to 'changed'.
const fields = new Map(Object.entries({
  company: "付款主体", supplier: "供应商", currency: "采购币种", category: "采购类别",
  reconciliation: "对账状态", restriction: "限制状态", source: "来源 ID", outQty: "出库数量",
  contract: "采购合同号", declaration: "报关发票号", item: "报关项号", name: "报关品名",
  unit: "报关单位", qty: "开票数量", base: "采购金额", invoiced: "开票金额",
  bgQty: "报关数量", declared: "报关金额", AdditionalPrice: "额外费用", tzamount: "调整金额",
  YFAmount: "YFAmount", PaidAmount: "已付金额", PrePayAmount: "预付金额",
  PayBankCharge: "银行手续费", tzjg: "tzjg", dycamt: "dycamt", cdamtounts: "cdamtounts",
}));
const messages = new Map(Object.entries({
  schema: "报表字段异常", invoice: "已关联发票", "invoice.invalid": "发票号格式异常", bill: "付款单关联信息异常",
  reconciliation: "对账状态不符", restriction: "限制状态未通过", source: "来源 ID 格式异常",
  sample: "样衣报关信息异常", outQty: "出库数量非正数", currency: "采购币种非人民币",
  category: "采购类别非面料或辅料",
}));
for (const [key, name] of fields) {
  messages.set(key + ".missing", name + "字段缺失");
  messages.set(key + ".blank", name + "为空");
  messages.set(key + ".invalid", name + "格式异常");
  if (!messages.has(key)) messages.set(key, name + "不符");
}

function checkReasons(input: unknown, changed: number) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("check_reasons");
  let total = 0;
  const reasons = Object.entries(input).sort(([a], [b]) => a.localeCompare(b, "en")).map(([code, count]) => {
    const label = messages.get(code);
    if (!label || !Number.isSafeInteger(count) || count < 1 || count > changed)
      throw new Error("check_reason");
    total += count;
    return { label, count: count as number };
  });
  if (total < changed) throw new Error("incomplete_check_reasons");
  return reasons;
}

export async function checkPayables(
  socketPath: string, actor: string, revision: string, rule: PlanRule, plan: PaymentPlan,
) {
  const unavailable = new HttpError(503, "plan_check_unavailable", "未能完成内网检查，请核对连接后重试。");
  try {
    const response = await planCall(socketPath, actor, revision, rule, { kind: "check", plan });
    const result = await readJsonBody(response, 4096);
    if (response.statusCode !== 200 || Object.keys(result).length !== (result.changed ? 9 : 8)) throw unavailable;
    // A partial or malformed reply must not be interpreted as a green light.
    const { available, occupied, missing, changed, extra, sameAmount, permission, payables } = result;
    const counts = [available, occupied, missing, changed];
    if (!counts.every((n): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0) ||
        typeof extra !== "boolean" || (payables !== "checked" && payables !== "unknown") ||
        (sameAmount !== "found" && sameAmount !== "clear" && sameAmount !== "unknown") ||
        (permission !== "allowed" && permission !== "denied" && permission !== "unknown") ||
        counts.reduce((sum, n) => sum + n, 0) !== (payables === "checked" ? plan.count : 0) ||
        (payables === "unknown" && extra)) throw unavailable;
    const reasons = changed ? checkReasons(result.reasons, changed as number) : [];
    return { available, occupied, missing, changed, extra, sameAmount, permission, payables, reasons };
  } catch {
    throw unavailable;
  }
}

// Expose only bounded, typed summaries. An empty header is meaningful on a
// newly generated PP, so do not convert null to zero or to the planned amount.
export async function readPayment(
  socketPath: string, actor: string, revision: string, rule: PlanRule, plan: PaymentPlan, pp: string,
) {
  const unavailable = new HttpError(503, "plan_readback_unavailable", "未能核实内网原单，请核对连接和单据。");
  try {
    const response = await planCall(socketPath, actor, revision, rule, { kind: "readback", plan, pp });
    const result = await readJsonBody(response, 1024);
    if (response.statusCode !== 200 || Object.keys(result).length !== 8) throw unavailable;
    const { draft, rows, linked, mismatched, payment, header, total, adjustment } = result;
    const count = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
    const money = (v: unknown): v is string | null =>
      v === null || (typeof v === "string" && /^-?(0|[1-9]\d{0,17})\.\d{2}$/.test(v));
    if (typeof draft !== "boolean" || !count(rows) || rows < 1 || rows > 1000 ||
        !count(linked) || linked > Math.min(rows, plan.count) || !count(mismatched) || mismatched > linked ||
        (payment !== "wire" && payment !== "empty" && payment !== "other") ||
        !money(header) || !money(total) || !money(adjustment)) throw unavailable;
    return { draft, rows, linked, mismatched, payment, header, total, adjustment };
  } catch {
    throw unavailable;
  }
}

// The browser never selects a route, supplies ERP rows or calls the personal
// worker directly. This call can create an external document. No reconnect,
// redirects, dispatch on startup, or cancellation/retry on browser disconnect.
export async function issueDraft(
  socketPath: string,
  actor: string,
  revision: string,
  requestId: string,
  rule: PlanRule,
  plan: PaymentPlan,
): Promise<Receipt> {
  const unknown: Receipt = {
    state: "uncertain",
    pp: plan.existing?.pp ?? "",
    message: plan.existing ? "未能确认原草稿保存结果，请先回查原单。" : "未能确认建单结果，请先在艾诺科核对原单，勿重复生成。",
  };
  try {
    const response = await planCall(socketPath, actor, revision, rule, { kind: "draft", requestId, plan });
    const result = await readJsonBody(response, 8192);
    if (response.statusCode === 403 || response.statusCode === 409) {
      // Only a definite pre-dispatch failure from the private daemon is retryable.
      if (
        result.beforeDispatch === true &&
        typeof result.error === "string" &&
        Object.keys(result).length === 2
      )
        return {
          state: "rejected",
          pp: "",
          message: "建单未启用或本人连接已变更，请核实后重新确认。",
        };
    }
    if (response.statusCode !== 200) return unknown;
    const { state, pp, message } = result;
    if (
      Object.keys(result).length !== 3 ||
      typeof message !== "string" ||
      message.length > 300 ||
      /[\u0000-\u001f]/u.test(message) ||
      typeof pp !== "string" ||
      !/^(?:PP[0-9]{7})?$/.test(pp)
    )
      return unknown;
    if (plan.existing && pp && pp !== plan.existing.pp) return unknown;
    if (state === "draft" && pp) return { state, pp, message: "" };
    if (state === "rejected" && !pp)
      return { state, pp, message: message || "预检未通过，请核实明细。" };
    if (state === "uncertain") return { ...unknown, pp: pp || unknown.pp, message: message || unknown.message };
    return unknown;
  } catch {
    return unknown;
  }
}
