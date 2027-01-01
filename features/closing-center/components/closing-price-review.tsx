"use client";
import { useEffect, useState } from "react";
import { Button, Modal } from "@/components/foundation";
import { ourl } from "@/features/next-desk/model";
import { priceReviewReasons } from "@/server/closing/price-review";
import type { ClosingYear } from "../server/closing-year-projection";
import { closingNumber, closingUiError, useClosingOwner } from "./closing-ui-owner";

type Portion = ClosingYear["items"][number];
const reasons: Record<string, string> = {
  commercial_not_adopted: "原单未采用成交版本",
  commercial_business_type_mismatch: "业务类型与成交依据不符",
  historical_uniform_requires_review: "历史统一价待核",
  color_identity_ambiguous: "颜色身份不明确",
  color_price_mapping_required: "缺颜色对应价格",
  removed_color_requires_review: "原颜色已移除",
  sale_price_unconfirmed: "销售价未确认",
  labor_price_unconfirmed: "工价未确认",
  usd_labor_version_required: "工价币种不是 USD",
  financial_channel_not_adopted: "缺本月财务分配",
  period_tax_required: "缺期间税率",
  commercial_version_changed: "原单已换成交版本",
  month_source_changed: "归月来源已变更",
  month_executor_review_required: "归月执行方待核",
  production_review_required: "制作记录已变更",
  locked_snapshot_with_later_correction: "锁定后有更正",
  quantity_unknown: "数量待确认",
  quantity_unsupported: "数量口径待核",
};

function Price({ row, sales, taxMissing }: { row: Portion; sales: boolean; taxMissing: boolean }) {
  const amount = sales ? row.garmentSale : row.processing;
  if (amount.visibility === "restricted") return <>无金额权限</>;
  if (amount.state === "not_applicable") return <>不适用</>;
  const detail = row.priceReview!;
  const previous = sales ? detail.salesVersion : detail.workVersion;
  const value = amount.state === "known" ? amount.price : sales ? detail.saleReference : null;
  const flags = priceReviewReasons(row, sales ? "sales" : "work", taxMissing);
  const frozen = row.basis.kind === "frozen_financial_snapshot";
  const current = detail.currentVersion;
  return <>
    <strong>{value == null ? "待核" : (sales ? "¥" : "$") + closingNumber(value)}</strong>
    <small>{previous != null && (frozen ? "冻结 V" : "已分配 V") + previous}
      {current != null && (current !== previous || previous == null) && (previous == null ? "" : " · ") + "当前 V" + current}
    </small>
    {flags.length > 0 && <span className="wr-reasons">{flags.map(code => reasons[code] ?? "请核对原单依据").join("、")}</span>}
  </>;
}

const limit = 25;
export function ClosingPriceReview({ month, query, onClose }: {
  month: string; query: ClosingYear["query"]; onClose: () => void;
}) {
  const [filter, setFilter] = useState<"pending" | "all">("pending");
  const [offset, setOffset] = useState(0), [revision, setRevision] = useState(0);
  const { year, scope, production, search } = query;
  const { session, owner, owns, client } = useClosingOwner(JSON.stringify([year, scope, production, search, month, filter, offset, revision]));
  const [result, setResult] = useState<{ owner: object; data?: ClosingYear; failure?: string }>();
  useEffect(() => {
    if (!owns()) return;
    const controller = new AbortController();
    const lease = () => owns() && !controller.signal.aborted;
    const params = new URLSearchParams({ year, scope, production, search, offset: String(offset), limit: String(limit), priceMonth: month, priceFilter: filter });
    void client.year(params, lease, controller.signal).then(data => {
      if (lease()) setResult({ owner, data });
    }).catch((error: unknown) => {
      if (!lease()) return;
      setResult({ owner, failure: closingUiError(error) });
      if ((error as { status?: number })?.status === 401) session.invalidate();
    });
    return () => controller.abort();
  }, [client, owner, owns, session, year, month, scope, production, search, offset, filter]);

  const { data, failure } = result?.owner === owner ? result : {};
  const period = data?.months.find(value => value.month === month)?.period;
  const tax = period?.taxRatePercent;
  const basis = !period ? "未建期间" : period.status === "open" ? "开放中" : period.status === "confirmed" ? "已确认 · 冻结快照" : "已锁定 · 冻结快照";
  const sale = data?.totals.garmentSalesCny.visibility === "allowed";
  const work = data?.totals.processingUsd.visibility === "allowed";
  const page = data && (offset > 0 || data.total > limit) ? <>
    <Button variant="secondary" disabled={!offset} onClick={() => setOffset(Math.max(0, offset-limit))}>上一页</Button>
    <Button variant="secondary" disabled={offset + limit >= data.total} onClick={() => setOffset(offset + limit)}>下一页</Button>
  </> : undefined;
  return <Modal open title={"月度价格核对 · " + month} className="wn-price-review" onClose={onClose}
    footer={page}>
    <div className="wr-bar">
      <div role="group" aria-label="核对范围">
        {(["pending", "all"] as const).map(value => <Button key={value} aria-pressed={value === filter} size="compact"
          variant={value === filter ? "primary" : "secondary"} onClick={() => { setFilter(value); setOffset(0); }}>
          {value === "pending" ? "待核" : "本月全部"}</Button>)}
      </div>
      <Button variant="secondary" size="compact" onClick={() => setRevision(n => n+1)}>刷新清单</Button>
    </div>
    {failure ? <p role="alert">{failure}</p> : !data ? <p role="status">正在读取价格依据…</p> : <>
      <div className="wr-summary" role="status">
        <span>{basis}{sale && (tax == null ? " · 税率待定" : " · 税率 " + closingNumber(tax) + "%")} · 只读</span>
        <span>{search || scope !== "all" || production !== "all" ? "沿用年度筛选 · " : ""}
          {data.items.length > 0 && data.total > limit && (offset + 1) + "–" + (offset + data.items.length) + " / "}共 {data.total} 条</span>
      </div>
      {data.items.length === 0 ? <p>{offset > 0 ? "本页已无记录，请返回上一页。" : filter === "pending" ? "当前范围内没有待核价格" : "当前范围内没有可核对的分配行"}</p> :
        <table aria-label="月度分配价格">
          <thead><tr><th>订单 / 款号</th><th>颜色 / 数量</th>{sale && <th>成衣销售 · CNY / 件</th>}{work && <th>加工 · USD / 件</th>}</tr></thead>
          <tbody>{data.items.map(row => <tr key={row.order.id + "/" + row.id}>
            <td><a href={ourl(row.order)} target="_blank" rel="noreferrer" aria-label={"新窗口打开原单 " + row.order.orderNo}>{row.order.orderNo}</a>
              <small>{row.order.factoryStyleNo || row.order.styleNo || "款号待定"}</small></td>
            <td>{row.colorName || (row.colorId ? "颜色待核" : row.quantity == null ? "待分配" : "整单")}<small>{closingNumber(row.quantity)}{row.quantity != null && " 件"}</small></td>
            {sale && <td data-label="成衣销售 · CNY / 件"><Price row={row} sales taxMissing={tax == null}/></td>}
            {work && <td data-label="加工 · USD / 件"><Price row={row} sales={false} taxMissing={tax == null}/></td>}
          </tr>)}</tbody>
        </table>}
    </>}
  </Modal>;
}
