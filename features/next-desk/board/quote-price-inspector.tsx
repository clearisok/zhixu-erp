"use client";
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { Button, Modal } from "@/components/foundation";
import { useServerSession } from "@/features/server-auth";
import {
  Facts,
  Grid,
  Loading,
  money,
  period,
  rate,
  status,
  useLedger,
} from "@/features/quote-center/components/fx-ledger/shared";
import { ReviewDialog } from "@/features/quote-center/components/fx-ledger/review";
import { sourceKey, type OrderProposal } from "@/features/quote-center/model/fx-ledger";
import type { QuotePriceGroup, QuotePriceRow, QuotePriceSummary } from "@/features/quote-center/model/quote-price-summary";
import type { PricePosition } from "@/features/quote-center/server/quote-board-return";
import type { QuoteServerListItem } from "@/features/quote-center/server/quote-server-client";
import { units } from "../model";
import { planState, priceLabel, priceSelection, toggleHistory, unitGap } from "./price-selection";
import { PlanEstimateDialog } from "./plan-estimate-dialog";
import { PriceActions, canAdjustPlan, canConfirmPlan } from "./price-actions";
import "./quote-price-inspector.css";

type Actions = { archived: boolean; file: () => void; open: (price?: PricePosition, sheet?: boolean) => void };

export function QuoteActions({ archived, file, open }: Actions) {
  return (
    <div className="wn-file-buttons">
      <Button variant="secondary" onClick={file}>
        {archived ? "恢复跟进" : "归档报价"}
      </Button>
      <Button onClick={() => open()}>
        打开报价 <ArrowUpRight size={15} />
      </Button>
    </div>
  );
}

type Props = {
  quote: QuoteServerListItem;
  initial?: PricePosition;
  target?: () => void;
  picture: ReactNode;
  actions: Actions;
  onStale: (automatic: boolean, notice?: string, price?: PricePosition) => void;
};
type Dialog =
  | { kind: "estimate" | "confirm" | "trial" | "pending"; group: QuotePriceGroup }
  | { kind: "basis"; group: QuotePriceGroup; row: QuotePriceRow }
  | { kind: "order"; order: OrderProposal };

function yuan(value?: number | string | null) {
  return value == null || value === "" ? "—" : "¥" + money(Number(value).toFixed(2));
}
function Gap({ value }: { value: number | null }) {
  if (value == null) return <>—</>;
  return (
    <span data-tone={value > 0 ? "gain" : value < 0 ? "loss" : undefined}>
      {value > 0 ? "+" : value < 0 ? "−" : ""}
      {yuan(Math.abs(value))}
    </span>
  );
}

function Basis({
  group,
  row,
  close,
  open,
}: {
  group: QuotePriceGroup;
  row: QuotePriceRow;
  close: () => void;
  open: () => void;
}) {
  const fields: [string, ReactNode][] = [
    ["方案全名", group.name],
    ["适用交期", period(row.startsOn, row.until)],
  ];
  if (row.batchSeq !== undefined) fields.push(["调价批次", String(row.batchSeq)]);
  if (row.currency === "USD") fields.push(["汇率", rate(row.rate)]);
  if (row.quoted !== undefined) fields.push(["报价", yuan(row.quoted)]);
  if (row.confirmed !== undefined) fields.push(["确认价", group.conflict ? "待核" : yuan(row.confirmed)]);
  if (row.fabric !== undefined) fields.push(["面料", yuan(row.fabric)]);
  if (row.trim !== undefined) fields.push(["辅料", yuan(row.trim)]);
  if (row.labor !== undefined)
    fields.push(["工价", row.labor == null ? "—" : (row.currency === "USD" ? "$" : "¥") + money(row.labor)]);
  if (row.laborCny !== undefined && row.currency === "USD") fields.push(["折合工价", yuan(row.laborCny)]);
  if (row.other !== undefined) fields.push(["其他费用", yuan(row.other)]);
  if (row.markup !== undefined) fields.push(["报价加成率", row.markup == null ? "—" : units(row.markup) + "%"]);
  if (row.cost !== undefined) fields.push(["报价底稿（含加成）", row.missingSnapshot ? "未留存" : yuan(row.cost)]);
  if (row.frozenEstimate !== undefined && row.confirmed != null)
    fields.push(["确认时成本价", row.frozenEstimate == null ? "未留存" : yuan(row.frozenEstimate)]);
  if (row.estimateTotal !== undefined) fields.push(["成本价", yuan(row.estimateTotal)]);
  const title = [group.revisionShortName || group.revision, group.shortName, row.shortReason, "报价依据"]
    .filter(Boolean)
    .join(" · ");
  return (
    <Modal open className="fx5 wp-basis" title={title} onClose={close} footer={<Button onClick={open}>版本与价格</Button>}>
      <Facts items={fields} />
    </Modal>
  );
}

function OrderRows({ data, inspect }: { data: QuotePriceSummary; inspect: (order: OrderProposal) => void }) {
  return (
    <Grid
      label="在用订单"
      className="wp-records"
      heads={["订单 / 方案", "计价交期", "颜色 / 件数", "采用确认价", "实际成交", "状态"]}
    >
      {data.orders?.flatMap((o) =>
        o.lines.map((l, i) => {
          const g = data.groups.find((p) => p.revisionId === o.revisionId && p.priceVersionId === l.priceVersionId);
          const next = o.followUp && data.groups.find((p) => p.revisionId === o.followUp?.revisionId);
          return (
            <tr key={JSON.stringify([o.id, l.colorId, l.priceVersionId])}>
              <td>
                <Button variant="text" onClick={() => inspect(o)}>
                  {o.number}
                </Button>
                {i === 0 && next && <small className="wp-follow">跟进 {next.revisionShortName || next.revision}</small>}
                <small>{[next ? "订单按 " + g?.revision + " 计价" : g?.revisionShortName || g?.revision, g?.shortName || l.name].filter(Boolean).join(" · ")}</small>
              </td>
              <td>{o.date.day || "待核"}</td>
              <td>
                {l.colorName || "整单"}
                <small>{units(l.quantity)} 件</small>
              </td>
              <td>{yuan(l.basis)}</td>
              <td>{yuan(l.before)}</td>
              <td>
                {status(o)}
                {i === 0 && next && <small>{o.followUp?.awaitingConfirmation ? "新价待确认" : "新价已确认"}</small>}
              </td>
            </tr>
          );
        }),
      )}
    </Grid>
  );
}

function PriceTable({ data, quote, picture, initial, target, actions, onStale }: Props & { data: QuotePriceSummary }) {
  const { permissions } = useServerSession();
  const [dialog, show] = useState<Dialog>();
  const [position, set] = useState<Partial<PricePosition> | undefined>(initial);
  const [tab, switchTab] = useState<NonNullable<PricePosition["tab"]>>(initial?.tab || "main");
  const [search, searchFor] = useState("");
  const scroll = useRef<HTMLDivElement>(null);
  const scroller = () => scroll.current?.querySelector<HTMLElement>(".wp-records");
  useLayoutEffect(() => {
    const el = scroller();
    if (el) el.scrollTop = initial?.scrollTop ?? 0;
  }, [initial]);
  const view = priceSelection(data.groups, position);
  const { revisions, current, display, selected, row, state } = view;
  const cur = data.groups.filter((g) => g.current && g.rows.length);
  const orders = data.orders ?? [];
  const old = orders.filter((o) => o.revisionId !== current);
  const following = old.filter((o) => o.followUp?.revisionId === current);
  const awaiting = following.filter((o) => o.followUp?.awaitingConfirmation).length;
  const unverified = new Set(quote.confirmationSources?.filter((p) => p.linkage === "unknown").map((p) => p.priceVersionId));
  const stateOf = (g: QuotePriceGroup) => planState(g, g.current && unverified.has(g.priceVersionId));
  const forDetails = (g: QuotePriceGroup) => (stateOf(g) === "check" ? { ...g, conflict: true } : g);
  const canTrial = (g: QuotePriceGroup) => stateOf(g) === "confirmed" && canAdjustPlan(g, permissions);
  const trial = cur.find(canTrial);
  const total = data.groups.reduce((n, g) => n + g.rows.length, 0);
  const close = () => show(undefined);
  const saved = (notice: string) => {
    close();
    onStale(false, notice, tab === "main" ? undefined : { ...state, tab, scrollTop: scroller()?.scrollTop ?? 0 });
  };
  const positionFor = (g: QuotePriceGroup, r: QuotePriceRow) => ({
    ...state,
    selectedKey: sourceKey(g),
    rowId: r.id,
    scrollTop: scroller()?.scrollTop ?? 0,
    tab,
  });
  function go(next: "main" | "orders" | "all") {
    set(next === "all" ? { revisionId: "" } : undefined);
    switchTab(next);
  }
  function history(g: QuotePriceGroup) {
    set({ revisionId: g.revisionId, rowId: g.rows[0].id, expanded: [sourceKey(g)] });
    switchTab("history");
  }
  function planTable(label: string, key: ReturnType<typeof planState>) {
    const list = cur.filter(
      (g) =>
        stateOf(g) === key &&
        [g.shortName, g.name, g.quantity].join(" ").toLowerCase().includes(search.trim().toLowerCase()),
    );
    if (!list.length) return null;
    const sales = list.some((g) => g.rows[0].confirmed !== undefined);
    const cost = list.some((g) => g.rows[0].estimateTotal !== undefined);
    const header = (
      <span key="state" className={"wp-state " + key}>
        {label} <b>{list.length}</b>
      </span>
    );
    return (
      <Grid
        className="wp-grid"
        label={label}
        heads={[
          header,
          ...(cost ? ["成本价"] : []),
          ...(sales ? ["报价", "确认价"] : []),
          ...(sales && cost ? ["单件差额"] : []),
          "操作",
        ]}
      >
        {list.map((g) => {
          const r = g.rows[0];
          const confirmed = key === "confirmed" ? r.confirmed : null;
          return (
            <tr key={sourceKey(g)}>
              <td>
                <b>{g.shortName}</b>
                <small>{units(g.quantity)} 件</small>
                {(g.target != null || quote.plans) && <small>目标价 {yuan(g.target)}</small>}
              </td>
              {cost && (
                <td data-label="成本价">
                  <strong>{r.estimateTotal === null ? "待补" : yuan(r.estimateTotal)}</strong>
                  {r.estimateTotal != null && r.costNeedsReview && <small>未复核</small>}
                  {r.frozenEstimate != null && r.estimateTotal !== r.frozenEstimate && (
                    <small>确认时 {yuan(r.frozenEstimate)}</small>
                  )}
                </td>
              )}
              {sales && (
                <>
                  <td data-label="报价">
                    <strong>{yuan(r.quoted)}</strong>
                  </td>
                  <td data-label="确认价">
                    <strong>{key === "check" ? "待核" : yuan(confirmed)}</strong>
                    {r.shortReason && <small>{r.shortReason}</small>}
                  </td>
                </>
              )}
              {sales && cost && (
                <td data-label="单件差额">
                  <Gap value={unitGap(confirmed, r.estimateTotal)} />
                </td>
              )}
              <td>
                <div className="wp-actions">
                  {r.estimateTotal !== undefined && (
                    <Button variant="text" onClick={() => show({ kind: "estimate", group: g })}>
                      成本明细
                    </Button>
                  )}
                  {g.rows.length > 1 ? (
                    <Button variant="text" onClick={() => history(g)}>
                      调价 {g.rows.length - 1} 次
                    </Button>
                  ) : (
                    <Button variant="text" onClick={() => show({ kind: "basis", group: g, row: r })}>
                      报价依据
                    </Button>
                  )}
                  {key === "pending" && canConfirmPlan(g, permissions) && (
                    <Button variant="secondary" onClick={() => show({ kind: "confirm", group: g })}>
                      确认价格
                    </Button>
                  )}
                  {g.pendingAdjustment && canTrial(g) && (
                    <Button variant="secondary" onClick={() => show({ kind: "pending", group: g })}>
                      待确认调价
                    </Button>
                  )}
                </div>
              </td>
            </tr>
          );
        })}
      </Grid>
    );
  }
  function historyTable() {
    const all = tab === "all";
    const groups = all ? display : display.filter((d) => d.key === selected?.key);
    const rows = groups.flatMap((d) => d.rows);
    const hasAmount = rows.some((r) => r.quoted !== undefined);
    const estimate = rows.some((r) => r.frozenEstimate !== undefined);
    const manual = rows.some((r) => r.cost !== undefined);
    const rateVisible = rows.some((r) => r.currency === "USD");
    const cols = [
      "事由 / 适用交期",
      ...(rateVisible ? ["USD/CNY"] : []),
      ...(hasAmount ? ["报价", "确认价"] : []),
      ...(estimate ? ["确认时成本价"] : manual ? ["报价底稿"] : []),
      "依据",
    ];
    return (
      <>
        <div className="wp-tools">
          {all ? (
            <>
              <b>按修订追溯</b>
              {revisions.size > 1 && (
                <select
                  className="qc-control"
                  aria-label="筛选修订"
                  value={state.revisionId}
                  onChange={(e) => set({ revisionId: e.target.value })}
                >
                  <option value="">全部修订</option>
                  {[...revisions].map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                      {id === current ? "（当前）" : ""}
                    </option>
                  ))}
                </select>
              )}
              {view.plans.length > 4 && (
                <select
                  className="qc-control"
                  aria-label="筛选方案"
                  value={state.planKey}
                  onChange={(e) => set({ revisionId: state.revisionId, planKey: e.target.value })}
                >
                  <option value="">全部方案</option>
                  {view.plans.map((g) => (
                    <option key={sourceKey(g)} value={sourceKey(g)}>
                      {g.revisionShortName || g.revision} · {g.shortName}
                    </option>
                  ))}
                </select>
              )}
            </>
          ) : (
            <>
              <b>
                {[selected?.group.revisionShortName || selected?.group.revision, selected?.group.shortName]
                  .filter(Boolean)
                  .join(" · ")}
              </b>
              <Button variant="text" onClick={() => go("main")}>
                返回价格与成本
              </Button>
            </>
          )}
        </div>
        {view.disappeared && <p role="alert">原价格已变化或不可见，请重新选择。</p>}
        <Grid label="方案价格对照" heads={cols} className="wp-records">
          {groups.map(({ group: g, rows: items, key, expanded, fold }) => (
            <Fragment key={key}>
              {all && (
                <tr>
                  <td colSpan={cols.length}>
                    <div className="wp-tools">
                      <b>
                        {g.revisionShortName || g.revision} · {g.shortName}
                      </b>
                      <span>{units(g.quantity)} 件</span>
                      {g.conflict && <span>待核</span>}
                      {g.rows[0].estimateTotal !== undefined && (
                        <Button variant="text" onClick={() => show({ kind: "estimate", group: g })}>
                          成本明细
                        </Button>
                      )}
                      {fold && (
                        <Button variant="text" aria-expanded={expanded} onClick={() => set(toggleHistory(view, key))}>
                          {expanded ? "收起历史" : "调价 " + (g.rows.length - 1) + " 次"}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              )}
              {items.map((r) => {
                const label = priceLabel(r, g),
                  dates = period(r.startsOn, r.until);
                return (
                  <tr key={r.id} data-selected={row?.id === r.id}>
                    <td>
                      <button
                        type="button"
                        aria-pressed={row?.id === r.id}
                        aria-label={["查看", g.revisionShortName, g.shortName, label, dates].filter(Boolean).join(" ")}
                        onClick={() => set({ ...state, rowId: r.id })}
                      >
                        {label || dates}
                        {label && r.startsOn !== r.until && <small>{dates}</small>}
                        {r.replaced && label && <small>{r.startsOn} · 同日已替代</small>}
                      </button>
                    </td>
                    {rateVisible && <td>{r.currency === "USD" ? rate(r.rate) : "—"}</td>}
                    {hasAmount && (
                      <>
                        <td>
                          {yuan(r.quoted)}
                          {r.quoteDelta != null && Number(r.quoteDelta) !== 0 && (
                            <small>
                              <Gap value={Number(r.quoteDelta)} />
                            </small>
                          )}
                        </td>
                        <td>{stateOf(g) === "check" ? "待核" : yuan(r.confirmed)}</td>
                      </>
                    )}
                    {estimate ? (
                      <td>{r.frozenEstimate == null ? (r.confirmed == null ? "—" : "未留存") : yuan(r.frozenEstimate)}</td>
                    ) : (
                      manual && <td>{r.missingSnapshot ? "未留存" : yuan(r.cost)}</td>
                    )}
                    <td>
                      <Button variant="text" onClick={() => show({ kind: "basis", group: g, row: r })}>
                        查看依据
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </Fragment>
          ))}
        </Grid>
      </>
    );
  }
  return (
    <>
      <Header
        {...{ quote, actions }}
        price={() => (tab !== "main" && tab !== "orders" && selected && row ? positionFor(selected.group, row) : undefined)}
        picture={picture}
        revisions={revisions.size}
        versions={cur.length}
      />
      <div className="wp-prices" ref={scroll}>
        <nav className="wp-tabs" aria-label="查看报价">
          <button type="button" aria-pressed={tab === "main"} onClick={() => go("main")}>
            价格与成本
          </button>
          {orders.length > 0 && (
            <button type="button" aria-pressed={tab === "orders"} onClick={() => go("orders")}>
              在用订单 {orders.length}
            </button>
          )}
          <button type="button" aria-pressed={tab === "all" || tab === "history"} onClick={() => go("all")}>
            全部记录 {total}
          </button>
        </nav>
        {tab === "main" ? (
          <>
            {quote.unitCosts && (
              <div className="wn-quote-estimate">
                <span>加成前单件成本</span>
                <b>{quote.unitCosts.map(yuan).join(" / ")}</b>
              </div>
            )}
            {quote.estimate !== undefined && (
              <div className="wn-quote-estimate">
                <span>估算成本（含加成）{quote.estimateSource && <small>来源 {quote.estimateSource}</small>}</span>
                <b>{quote.estimateDisplay ?? yuan(quote.estimate)}</b>
              </div>
            )}
            <div className="wp-tools">
              <h3>{cur[0]?.revisionShortName || cur[0]?.revision}</h3>
              {cur.length > 4 && (
                <input
                  type="search"
                  className="qc-control"
                  aria-label="查找方案"
                  placeholder="方案或数量"
                  value={search}
                  onChange={(e) => searchFor(e.target.value)}
                />
              )}
              {trial && (
                <Button variant="secondary" onClick={() => show({ kind: "trial", group: trial })}>
                  调价试算
                </Button>
              )}
            </div>
            {planTable("客户已确认", "confirmed")}
            {planTable("待客户确认", "pending")}
            {planTable("关联待核", "check")}
            {planTable("价格方案", "hidden")}
            {search &&
              !cur.some((g) =>
                [g.shortName, g.name, g.quantity].join(" ").toLowerCase().includes(search.trim().toLowerCase()),
              ) && <p>未找到匹配方案</p>}
            {old.length > 0 && (
              <div className="wp-reminder">
                {following.length ? (
                  <>
                    <b className="wp-follow">跟进 {cur[0]?.revisionShortName || cur[0]?.revision}</b>
                    <span>{awaiting ? (following.length > 1 ? awaiting + " 单待确认" : "待确认") : "新价已确认"}</span>
                    <span>
                      {following.length === 1
                        ? "订单按 " + data.groups.find((g) => g.revisionId === following[0].revisionId)?.revision + " 计价"
                        : following.length + " 单按原版本计价"}
                    </span>
                    {old.length > following.length && <span>另有 {old.length - following.length} 单沿用旧版</span>}
                  </>
                ) : (
                  <>
                    <b>{[revisions.get(old[0].revisionId), old[0].lines[0]?.name].filter(Boolean).join(" · ")}</b>
                    <span>{old.length > 1 ? "等 " : ""}{old.length} 单在用</span>
                  </>
                )}
                {old.length === 1 && old[0].lines.length === 1 && <span>成交 {yuan(old[0].lines[0].before)}</span>}
                <Button variant="text" onClick={() => go("orders")}>
                  查看订单
                </Button>
              </div>
            )}
          </>
        ) : tab === "orders" ? (
          <OrderRows data={data} inspect={(order) => show({ kind: "order", order })} />
        ) : (
          historyTable()
        )}
        <div className="wp-footer">
          {tab === "main" && target && (
            <Button variant="text" onClick={target}>
              维护目标价
            </Button>
          )}
          <Button variant="text" onClick={actions.file}>
            {actions.archived ? "恢复跟进" : "归档报价"}
          </Button>
        </div>
      </div>
      {dialog &&
        (dialog.kind === "estimate" ? (
          <PlanEstimateDialog
            group={forDetails(dialog.group)}
            version={data.version}
            onClose={close}
            onSaved={() => saved(dialog.group.shortName + " 成本已复核")}
          />
        ) : dialog.kind === "basis" ? (
          <Basis
            group={forDetails(dialog.group)}
            row={dialog.row}
            close={close}
            open={() => actions.open(positionFor(dialog.group, dialog.row))}
          />
        ) : dialog.kind === "order" ? (
          <ReviewDialog orderId={dialog.order.id} quoteId={quote.id} onClose={close} onSaved={() => saved("订单已更新")} />
        ) : (
          <PriceActions
            action={dialog.kind}
            group={dialog.group}
            groups={cur}
            version={data.version}
            quote={quote}
            onClose={close}
            onSaved={saved}
          />
        ))}
    </>
  );
}

function Header({
  quote,
  actions,
  picture,
  price,
  revisions,
  versions,
}: Pick<Props, "quote" | "actions" | "picture"> & {
  price?: () => PricePosition | undefined;
  revisions?: number;
  versions?: number;
}) {
  const session = useServerSession();
  return (
    <div className="wp-header">
      <div className="wb-feature">
        {picture}
        <div>
          <div>
            <h2>{quote.summary?.quoteStyleNo || quote.quoteCode}</h2>
            <b>{quote.summary?.styleName}</b>
          </div>
          <small>
            {[quote.summary?.brandName, revisions && revisions + " 个修订", versions && versions + " 个方案"]
              .filter(Boolean)
              .join("　·　")}
          </small>
        </div>
      </div>
      <div className="wn-file-buttons">
        {(session.hasPermission("commercial.sale.view") || session.hasPermission("quote.cost.view")) && (
          <Button variant="secondary" onClick={() => actions.open(price?.())}>
            版本与价格
          </Button>
        )}
        <Button onClick={() => actions.open(price?.(), true)}>报价明细</Button>
      </div>
    </div>
  );
}

export function QuotePriceInspector(props: Props) {
  const { quote, actions, onStale } = props;
  const session = useServerSession();
  const enabled = session.hasPermission("commercial.sale.view") || session.hasPermission("quote.cost.view");
  const { value, error, reload } = useLedger<QuotePriceSummary>(
    "priceSummary",
    { quoteId: quote.id, includeOrders: true },
    enabled,
  );
  const stale = !!value && (value.quoteId !== quote.id || value.version !== quote.version);
  useEffect(() => {
    if (stale) onStale(true);
  }, [stale, onStale]);
  if (value && !stale && !value.limited && value.groups.length) return <PriceTable {...props} data={value} />;
  return (
    <>
      <Header {...props} />
      {stale ? (
        <Loading error="报价已变化，请刷新后核对。" reload={() => onStale(false)} />
      ) : enabled && !value ? (
        <Loading error={error ? "暂时无法读取方案价格。" : undefined} reload={reload} />
      ) : (
        enabled && (
          <div role="status">{value?.limited ? "记录较多，请打开版本与价格查看全部。" : "暂无可查看的价格方案"}</div>
        )
      )}
      <Button variant="text" onClick={actions.file}>
        {actions.archived ? "恢复跟进" : "归档报价"}
      </Button>
    </>
  );
}
