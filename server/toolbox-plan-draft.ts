import { request } from "node:http";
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
  purposes?: ("内销" | "退税候选")[];
  scope: unknown[];
};
export type Receipt = {
  state: "draft" | "rejected" | "uncertain";
  message: string;
  pp: string;
};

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
    pp: "",
    message: "未能确认建单结果，请先在艾诺科核对原单，勿重复生成。",
  };
  const body = JSON.stringify({ requestId, plan });
  try {
    const response = await new Promise<import("node:http").IncomingMessage>((resolve, reject) => {
      const call = request(
        {
          socketPath,
          method: "POST",
          path: "/tasks/plan-draft",
          agent: false,
          headers: {
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(body),
            "X-Tool-Actor": actor,
            "X-Tool-Revision": revision,
            "X-Plan-Rule": JSON.stringify(rule),
            "X-Plan-Drafts": "1",
          },
        },
        resolve,
      );
      call.once("error", reject);
      call.setTimeout(245000, () => call.destroy(new Error("plan_timeout")));
      call.end(body);
    });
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
    if (state === "draft" && pp) return { state, pp, message: "" };
    if (state === "rejected" && !pp)
      return { state, pp, message: message || "预检未通过，请核实明细。" };
    if (state === "uncertain") return { ...unknown, pp, message: message || unknown.message };
    return unknown;
  } catch {
    return unknown;
  }
}
