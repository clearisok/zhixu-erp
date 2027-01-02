// Order here is also the display order. Destinations and grants stay on the server.
export const toolbox = [
  {
    id: "upload",
    path: "/toolbox/upload",
    group: "upload",
    icon: "file",
    title: "发票与合同上传",
    detail: "识别文件，查重并核对单据信息",
    aliases: "单据上传 发票上传 合同上传 上传发票 上传合同",
  },
  {
    id: "plan",
    path: "/toolbox/plan",
    group: "reconcile",
    icon: "list",
    title: "开票需求",
    detail: "开票前，整理给供应商的开票明细",
    aliases: "对账助手 开票前 待应付",
  },
  {
    id: "review",
    path: "/toolbox/reconcile",
    group: "reconcile",
    icon: "check",
    title: "付款资料核对",
    detail: "按 PP 单号核对实票和合同，下载付款资料",
    aliases: "付款申请单 pp 对账助手 发票对账 收票后 核对发票 收票对账",
  },
] as const;

// The subsidiary invoice workflow shares the review tool's visibility and grants.
export const invoiceReviewPath = "/toolbox/reconcile/invoices";

export type Tool = (typeof toolbox)[number];
export type ToolEntry = { id: Tool["id"]; state: "available" | "disabled" | "unconfigured"; site?: true };
export type VisibleTool = Tool & Pick<ToolEntry, "state" | "site">;

export function toolMatches(entries: readonly VisibleTool[], text: string) {
  if (!text.trim()) return [];
  const terms = text.trim().split(/\s+/);
  return entries
    .filter((tool) =>
      terms.every((word) =>
        [tool.title, tool.aliases, tool.detail].some((value) => value.includes(word)),
      ),
    )
    .map((tool) => ({
      kind: "工具箱",
      title: tool.title,
      detail: tool.detail,
      path: "/toolbox?tool=" + tool.id,
    }));
}
