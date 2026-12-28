"use client";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { Button } from "@/components/foundation";
import { useServerSession } from "@/features/server-auth";
import { Grid, Loading, money, rate, useLedger } from "@/features/quote-center/components/fx-ledger/shared";
import { sourceKey } from "@/features/quote-center/model/fx-ledger";
import type { QuotePriceGroup, QuotePriceRow, QuotePriceSummary } from "@/features/quote-center/model/quote-price-summary";
import type { PricePosition } from "@/features/quote-center/server/quote-board-return";
import type { QuoteServerListItem } from "@/features/quote-center/server/quote-server-client";
import { units } from "../model";
import { priceLabel, priceSelection, toggleHistory } from "./price-selection";
import "./quote-price-inspector.css";

type Actions = { archived: boolean; file: () => void; open: (price?: PricePosition) => void };

export function QuoteActions({ archived, file, open, getPrice }: Actions & { getPrice?: () => PricePosition }) {
  return <div className="wn-file-buttons">
    <Button variant="secondary" onClick={file}>{archived ? "恢复跟进" : "归档报价"}</Button>
    <Button onClick={() => open(getPrice?.())}>打开报价 <ArrowUpRight size={15} /></Button>
  </div>;
}

type Props = {
  quote: QuoteServerListItem;
  initial?: PricePosition;
  target?: () => void;
  actions: Actions;
  onStale: (automatic: boolean) => void;
};

function yuan(value?: number | string | null) {
  return value == null || value === "" ? "—" : "¥" + money(value);
}
function delivery({ startsOn, until, replaced }: QuotePriceRow) {
  if (!startsOn) return until ? until + " 前" : "";
  if (replaced) return startsOn + " 同日已替代";
  if (!until) return startsOn + " 起";
  const end = new Date(Date.parse(until) - 86400000).toISOString().slice(0, 10);
  if (end === startsOn) return startsOn;
  return startsOn + " 至 " + (startsOn.slice(0, 4) === end.slice(0, 4) ? end.slice(5) : end);
}
function Change({ value }: { value?: string | number | null }) {
  if (value == null) return null;
  const n = Number(value);
  return <small className={n > 0 ? "increase" : n < 0 ? "decrease" : undefined}>
    {n === 0 ? "持平" : (n > 0 ? "+" : "−") + money(Math.abs(n))}
  </small>;
}
function Estimate({ estimate }: Pick<QuotePriceSummary, "estimate">) {
  if (estimate === undefined) return null;
  return <div className="wp-estimate">估算总成本
    <strong>{yuan(estimate?.total?.toFixed(2))}</strong>
    {!estimate && <small>未生成估算</small>}
    {estimate?.total === null && <small>估算待补全</small>}
    {estimate?.source && <small>来源 {estimate.source}</small>}
  </div>;
}
function PlanInfo({ group, all }: { group: QuotePriceGroup; all: boolean }) {
  return <>
    <b>{all && group.revisionShortName + " · "}{group.shortName}</b>
    <span>{units(group.quantity)} 件</span>
    {group.target !== undefined && <span>目标 {yuan(group.target)}</span>}
    {group.conflict && <strong>待核</strong>}
  </>;
}
function Breakdown({ group, row }: { group: QuotePriceGroup; row: QuotePriceRow }) {
  const fields: [string, string][] = [
    ["修订", group.revision],
    ["方案全名", group.name],
  ];
  if (row.batchSeq !== undefined) fields.push(["调价批次", String(row.batchSeq)]);
  if (row.fabric !== undefined) fields.push(["面料", yuan(row.fabric)]);
  if (row.trim !== undefined) fields.push(["辅料", yuan(row.trim)]);
  if (row.labor !== undefined) fields.push(["工价", row.labor == null ? "—" : (row.currency === "USD" ? "$" : "¥") + money(row.labor)]);
  if (row.laborCny !== undefined && row.currency === "USD") fields.push(["折合工价", yuan(row.laborCny)]);
  if (row.other !== undefined) fields.push(["其他费用", yuan(row.other)]);
  if (row.markup !== undefined) fields.push(["加成率", row.markup == null ? "—" : units(row.markup) + "%"]);
  return <details className="wp-breakdown">
    <summary>{row.cost === undefined ? "方案信息" : "方案成本构成"}</summary>
    <dl>{fields.map(([name, value]) => <Fragment key={name}><dt>{name}</dt><dd>{value}</dd></Fragment>)}</dl>
  </details>;
}

function PriceTable({ data, quote, initial, target, actions }: Props & { data: QuotePriceSummary }) {
  const [position, set] = useState<Partial<PricePosition> | undefined>(initial);
  const view = priceSelection(data.groups, position);
  const { revisions, current, plans, display, selected, row, state, compact } = view;
  const scroll = useRef<HTMLDivElement>(null);
  const scroller = () => scroll.current?.querySelector<HTMLElement>(".qc-fx-scroll");
  useLayoutEffect(() => {
    const el = scroller();
    if (el) el.scrollTop = initial?.scrollTop ?? 0;
  }, [initial]);
  if (!selected || !row) return <>
    <div className="wp-totals"><Estimate estimate={data.estimate} /></div>
    <div role="status">{data.limited ? "价格记录较多，请打开报价查看全部。" : "暂无可查看的价格方案"}</div>
    <QuoteActions {...actions} />
  </>;
  const { group } = selected;
  const multiple = revisions.size > 1;
  const { revisionId, planKey } = state;
  const filter = (revisionId: string, planKey = "") => {
    set({ revisionId, planKey });
    const el = scroller();
    if (el) el.scrollTop = 0;
  };
  const showRate = display.some(g => g.rows.some(r => r.currency === "USD" && r.rate !== undefined));
  const columns = [
    display.some(g => g.group.rows.length > 1) ? "事由 / 成衣交期" : "状态",
    ...(showRate ? ["USD/CNY"] : []),
    ...(row.cost !== undefined ? [<Fragment key="cost">方案成本<span className="wp-markup">（含加成）</span></Fragment>] : []),
    ...(row.quoted !== undefined ? ["成衣报价"] : []),
  ];
  // Incomplete order provenance applies to this entire quote. Existing
  // published calendars carry their own frozen confirmations.
  const unknown = quote.confirmationSources?.some(p => p.linkage === "unknown");
  const labelFor = (r: QuotePriceRow, g: QuotePriceGroup) =>
    unknown && g.rows.length === 1 && r.confirmed !== undefined ? "待核" : priceLabel(r, g);
  const description = [multiple && group.revisionShortName, group.shortName, labelFor(row, group)].filter(Boolean).join(" · ");
  return <>
    <div className="wp-prices">
      <div className="wp-totals">
        <Estimate estimate={data.estimate} />
        {(row.quoted !== undefined || row.confirmed !== undefined) && <div className="wp-selected" aria-live="polite">
          {row.quoted !== undefined && <span>成衣报价<strong>{yuan(row.quoted)}</strong></span>}
          {row.confirmed !== undefined && <span>客户确认<strong>{unknown && group.rows.length === 1 ? "关联未核实" : yuan(row.confirmed)}</strong></span>}
          <small>{description}</small>
        </div>}
      </div>
      {view.disappeared && <p role="alert">原价格已变化或不可见，请重新选择。</p>}
      <div className="wp-tools">
        {multiple ? <select className="qc-control" aria-label="筛选修订" value={revisionId} onChange={e => filter(e.target.value)}>
          {[...revisions].map(([id, label]) => <option key={id} value={id}>{label}{id === current ? "（默认）" : ""}</option>)}
          <option value="">全部修订</option>
        </select> : group.revisionShortName && <b>{group.revisionShortName}</b>}
        {plans.length > 4 && <select className="qc-control" aria-label="筛选方案" value={planKey} onChange={e => filter(revisionId, e.target.value)}>
          <option value="">全部方案 ({plans.length})</option>
          {plans.map(p => <option key={sourceKey(p)} value={sourceKey(p)}>{!revisionId && p.revisionShortName + " · "}{p.shortName}</option>)}
        </select>}
        {compact && <PlanInfo group={group} all={false} />}
        {target && revisionId === current && <Button variant="text" onClick={target}>维护目标价</Button>}
      </div>
      <div ref={scroll}>
        <Grid label="方案价格对照" heads={columns} className="wp-grid">
          {display.map(({ group: g, key, expanded, fold, rows }) => (
            <Fragment key={key}>
              {!compact && <tr><td colSpan={columns.length}>
                <div className="wp-tools">
                  <PlanInfo group={g} all={!revisionId} />
                  {fold && <Button variant="text" aria-expanded={expanded}
                    aria-label={[g.revisionShortName, g.shortName, expanded ? "收起历史" : "展开历史"].filter(Boolean).join(" ")}
                    onClick={() => set(toggleHistory(view, key))}>
                    {expanded ? "收起历史" : "历史 (" + (g.rows.length - 1) + ")"}
                  </Button>}
                </div>
              </td></tr>}
              {rows.map(r => {
                const label = labelFor(r, g);
                const dates = delivery(r);
                const choose = () => set({ ...state, rowId: r.id });
                return <tr key={r.id} data-selected={row.id === r.id} onClick={e => {
                  if (!(e.target as HTMLElement).closest("button")) choose();
                }}>
                  <td><button type="button" aria-pressed={row.id === r.id} onClick={choose}
                    aria-label={["查看", g.revisionShortName, g.shortName, label, dates].filter(Boolean).join(" ")}>
                    {label || dates}
                    {dates && label && <small>{dates}</small>}
                  </button></td>
                  {showRate && <td>{r.currency === "USD" ? rate(r.rate) : "不适用"}
                    {r.previousRate != null && <small>上档 {rate(r.previousRate)}</small>}
                  </td>}
                  {row.cost !== undefined && <td>{r.missingSnapshot ? "未留存" : r.cost == null ? "待核" : yuan(r.cost.toFixed(2))}
                    <Change value={r.costDelta} /></td>}
                  {row.quoted !== undefined && <td>{yuan(r.quoted)}<Change value={r.quoteDelta} /></td>}
                </tr>;
              })}
            </Fragment>
          ))}
        </Grid>
      </div>
      <Breakdown group={group} row={row} />
    </div>
    <QuoteActions {...actions} getPrice={() => ({ ...state, scrollTop: scroller()?.scrollTop ?? 0 })} />
  </>;
}

export function QuotePriceInspector(props: Props) {
  const { quote, actions, onStale } = props;
  const session = useServerSession();
  const enabled = session.hasPermission("commercial.sale.view") || session.hasPermission("quote.cost.view");
  const { value, error, reload } = useLedger<QuotePriceSummary>("priceSummary", { quoteId: quote.id }, enabled);
  const stale = !!value && (value.quoteId !== quote.id || value.version !== quote.version);
  useEffect(() => {
    if (stale) onStale(true);
  }, [stale, onStale]);
  if (!enabled) return <><QuoteActions {...actions} /></>;
  if (stale) return <>
    <Loading error="报价已变化，请刷新后核对。" reload={() => onStale(false)} />
    <QuoteActions {...actions} />
  </>;
  if (!value) return <>
    <Loading error={error ? "暂时无法读取方案价格。" : undefined} reload={reload} />
    <QuoteActions {...actions} />
  </>;
  return <PriceTable {...props} data={value} />;
}
