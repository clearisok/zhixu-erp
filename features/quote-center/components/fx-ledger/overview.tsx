"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useProtectedRouter } from "@/components/foundation/server-navigation-protection";
import { AppShell, Button, Card, PageContainer, Modal, StatusTag } from "@/components/foundation";
import { useServerSession } from "@/features/server-auth";
import { quoteListReturn, readQuoteBoard } from "../../server/quote-board-return";
import { changeQuote, QuoteServerError } from "../../server/quote-server-client";
import { QuoteOrderPricingDialog } from "../quote-order-pricing";
import { sourceKey } from "../../model/fx-ledger";
import type { FxOverview, OrderProposal, PriceSummary, QuoteOrder } from "../../model/fx-ledger";
import { ReviewDialog } from "./review";
import { FollowUpAdoption } from "./follow-up-adoption";
import { orderPricingRequest } from "@/features/order-center/components/order-business-source-button";
import { eventName, Facts, Loading, money, period, rate, status, useLedger } from "./shared";
import { ServerListThumbnail } from "../server-list-thumbnail";
import { createListImageLoader } from "../../server/list-image-loader";
import { PlanEstimateDialog } from "@/features/next-desk/board/plan-estimate-dialog";
import { unitGap } from "@/features/next-desk/board/price-selection";
import { canConfirmPlan, PlanConfirmation } from "@/features/next-desk/board/price-actions";
import type { QuotePriceGroup } from "../../model/quote-price-summary";
import { units } from "@/features/next-desk/model";
import "./overview.css";

function matches(p: PriceSummary, o: OrderProposal) {
  return (
    p.revisionId === o.revisionId && o.lines.some((l) => l.priceVersionId === p.priceVersionId && l.priceId === p.price.id)
  );
}
const cash = (n?: number | string | null) => (n == null || n === "" ? "—" : "¥" + money(Number(n).toFixed(2)));
const delta = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "") + cash(Math.abs(n));
const amount = (p: PriceSummary) => p.price.confirmed || p.price.quoted || null;
const title = (p: PriceSummary) => p.shortName || p.name;
const reason = (p: PriceSummary) =>
  p.price.startsOn ? p.shortReason || (p.batchSeq ? eventName(p.batchSeq) : "调价") : "原价";
const revisionName = (p: PriceSummary) => p.revisionShortName || p.revision;

// Both dialogs use the same price and estimate versions as the row the user reviewed.
function planGroup(p: PriceSummary): QuotePriceGroup | undefined {
  if (p.currency !== "USD" && p.currency !== "CNY") return;
  return {
    ...p,
    conflict: !!p.conflict,
    revisionShortName: p.revisionShortName || "",
    shortName: title(p),
    quantity: p.quantity ?? null,
    rows: [
      {
        ...p.price,
        until: p.until,
        replaced: false,
        currency: p.currency,
        labor: p.labor,
        quoted: p.price.quoted || null,
        estimateTotal: p.estimateTotal,
        costNeedsReview: p.costNeedsReview,
        confirmed: p.price.confirmed || null,
      },
    ],
  };
}

function Metric({ title, children, tone }: { title: string; children: ReactNode; tone?: string }) {
  return (
    <div className="lv-value">
      <span>{title}</span>
      <strong data-tone={tone}>{children}</strong>
    </div>
  );
}

function DeleteQuote({ id, data, list, reload }: Pick<OverviewProps, "id" | "data" | "list" | "reload">) {
  const session = useServerSession();
  const router = useProtectedRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!session.hasPermission("quote.delete") || data.readOnly || data.deleteBlocked === undefined) return null;
  const reason = "已有确认价或关联订单，不能删除整张报价";
  async function remove() {
    if (busy || data.deleteBlocked !== false || error) return;
    setBusy(true);
    try {
      await changeQuote(id, data.version, { action: "delete" });
      // Keep the view and filing filter, without restoring a deleted selection.
      const target = new URL(list, window.location.origin);
      target.searchParams.delete("back");
      router.replace(target.pathname + target.search);
    } catch (e) {
      if (e instanceof QuoteServerError && e.status === 401) session.invalidate();
      setError(e instanceof QuoteServerError && e.code === "quote_in_use"
        ? reason
        : "无法确认删除结果，请刷新后核对报价状态。");
      setBusy(false);
    }
  }
  return <>
    <Button variant="danger" disabled={data.deleteBlocked} title={data.deleteBlocked ? reason : undefined}
      aria-describedby={data.deleteBlocked ? "lv-delete-reason" : undefined} onClick={() => setOpen(true)}>
      删除报价
    </Button>
    {data.deleteBlocked && <span id="lv-delete-reason" className="qc-visually-hidden">{reason}</span>}
    <Modal open={open} title="确认删除整张报价？" tone="danger" onClose={() => setOpen(false)} closeDisabled={busy}
      footer={<>
        <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>取消</Button>
        {error ? <Button onClick={reload}>刷新核对</Button> :
          <Button variant="danger" disabled={busy} onClick={remove}>{busy ? "正在删除…" : "确认删除"}</Button>}
      </>}>
      <p><strong>{data.style} {data.styleName}</strong>　{data.quoteCode}</p>
      <p>删除后，这张报价的所有版本和方案都会移出报价中心，无法在页面恢复。</p>
      {error && <p role="alert">{error}</p>}
    </Modal>
  </>;
}

export function PriceOverview({ id }: { id: string }) {
  const session = useServerSession();
  const list = quoteListReturn(session, useSearchParams(), id);
  const { value, ...load } = useLedger<FxOverview>("overview", { quoteId: id });
  const [notice, setNotice] = useState("");
  const [updatedOrder, setUpdatedOrder] = useState("");
  function onConfirmed(message: string, orderId = "") {
    setNotice(message);
    setUpdatedOrder(orderId);
    load.reload();
  }
  return (
    <>
      <span role="status" className="qc-visually-hidden">{notice}</span>
      {value ? (
        <LoadedOverview id={id} list={list} data={value} reload={load.reload} onConfirmed={onConfirmed} updatedOrder={updatedOrder} />
      ) : (
        <AppShell title="报价版本与价格" backTarget={{ href: list, label: "返回报价中心" }}>
          <PageContainer>
            <Loading {...load} />
          </PageContainer>
        </AppShell>
      )}
    </>
  );
}

type OverviewProps = {
  id: string;
  list: string;
  data: FxOverview;
  reload: () => void;
  onConfirmed: (message: string, orderId?: string) => void;
  updatedOrder: string;
};

function LoadedOverview({ id, list, data, reload, onConfirmed, updatedOrder }: OverviewProps) {
  const query = useSearchParams(),
    router = useProtectedRouter(),
    session = useServerSession();
  const identity = JSON.stringify([session.user?.id, session.permissions]);
  const loader = useMemo(() => createListImageLoader({ scope: identity }), [identity]);
  useEffect(() => () => loader.dispose(), [loader]);
  const cost = session.hasPermission("quote.cost.view");
  const sale = session.hasPermission("commercial.sale.view") && (cost || data.quoteType !== "distribution");
  const current = data.prices.find((p) => p.current)?.revisionId ?? "";
  const revisions = new Map(
    [...data.prices].sort((a, b) => Number(b.current) - Number(a.current)).map((p) => [p.revisionId, revisionName(p)]),
  );
  const revisionLabels = new Map(data.prices.map((p) => [p.revisionId, p.revision]));
  const back = readQuoteBoard(session, query)?.position;
  // Browser Back can restore the original URL after the editor has created a revision.
  const origin = typeof window !== "undefined" && window.history.state?.quoteOverview;
  const changed = origin?.id === id && origin.current !== current;
  const requestedGroup = changed ? current : query.get("group");
  const base = !sale && !changed && back?.selectedId === id ? back.price?.selectedKey : undefined;
  const requested = changed ? null : query.get("row");
  const first = data.prices.find((p) =>
    (!requestedGroup || requestedGroup === p.revisionId) &&
    (requested ? p.price.id === requested : base && !p.price.startsOn && sourceKey(p) === base),
  );
  const [rev, setRev] = useState(
    first?.revisionId || (requestedGroup && revisions.has(requestedGroup) ? requestedGroup : current),
  );
  const [expanded, expand] = useState(first?.priceVersionId);
  const [marked, mark] = useState(first?.price.id);
  const [basis, show] = useState<PriceSummary>();
  const [costDetail, setCostDetail] = useState<QuotePriceGroup>();
  const [confirming, setConfirming] = useState<QuotePriceGroup>();
  const [order, inspect] = useState(query.get("order") || "");
  const [commercial, manage] = useState(false);
  const [term, setTerm] = useState(query.get("find") || "");
  // Board links can point at the new price before a following order has adopted it.
  // Keep those orders visible in the revision, without counting them as using that price.
  const [filter, pick] = useState<PriceSummary | undefined>(() => first && data.orders.some(o =>
    o.followUp?.revisionId === first.revisionId && o.lines.some(l => l.priceVersionId === first.priceVersionId)
  ) ? undefined : first);
  const [orderRev, setOrderRev] = useState(first?.revisionId || "");
  const orderRef = useRef<HTMLDivElement>(null);
  const focused = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (marked) focused.current?.scrollIntoView({ block: "nearest" });
  }, [marked]);
  const plans = new Map<string, PriceSummary[]>();
  for (const p of data.prices) {
    if (p.revisionId !== rev) continue;
    if (!plans.has(p.priceVersionId)) plans.set(p.priceVersionId, []);
    plans.get(p.priceVersionId)!.push(p);
  }
  for (const entries of plans.values())
    entries.sort((a, b) => (b.price.startsOn || "").localeCompare(a.price.startsOn || "") || b.price.seq - a.price.seq);
  const orders = data.canSeeOrders ? data.orders : [];
  const active = new Set(data.activeOrderIds);
  const eligible = (o: QuoteOrder) =>
    !!o.followUp && !o.followUp.awaitingConfirmation && active.has(o.id) && !o.locked && !o.frozen && !o.needsBasis;
  const canAdopt = !data.readOnly && data.canAdjust && session.hasPermission("order.commercial.adopt")
    && session.hasPermission("commercial.labor.view") && session.hasPermission("quote.revision.view") && orders.some(eligible);
  const [writable, setWritable] = useState(false);
  const [adopting, setAdopting] = useState<string>();
  const target = orders.find(o => o.id === adopting);
  const savedOrder = useRef<HTMLElement>(null);
  useEffect(() => {
    savedOrder.current?.scrollIntoView({ block: "nearest" });
  }, [updatedOrder]);
  useEffect(() => {
    if (!canAdopt) return;
    let live = true;
    orderPricingRequest<{ mode: string }>("/api/v1/order-command-state")
      .then(({ mode }) => { if (live) setWritable(mode === "enabled"); })
      .catch(() => { if (live) setWritable(false); });
    return () => { live = false; };
  }, [canAdopt]);
  const byPrice = new Map(data.prices.map((p) => [p.price.id, p]));
  const filtered = orders.filter(
    (o) =>
      (!filter || matches(filter, o)) &&
      (!orderRev || o.revisionId === orderRev || o.followUp?.revisionId === orderRev) &&
      o.number.toLowerCase().includes(term.trim().toLowerCase()),
  );
  const find = order ? orders.find((o) => o.id === order) : null;
  const [exporting, setExporting] = useState(""),
    [result, tell] = useState("");
  const canExport = (["quote.export", "quote.cost.view", "commercial.sale.view", "commercial.labor.view"] as const).every(
    (x) => session.hasPermission(x),
  );
  async function download(p: PriceSummary) {
    if (!data || exporting) return;
    setExporting(p.price.id);
    tell("");
    try {
      const { customerExport, downloadCustomerFile } = await import("../../server/customer-export-client");
      const { revisionId, priceVersionId, price } = p;
      const latest = Math.max(...data.prices.filter((x) => x.revisionId === revisionId).map((x) => x.price.seq));
      const output = {
        revisionId,
        latest,
        choices: price.seq ? [{ priceVersionId, priceId: price.id, seq: price.seq }] : [],
      };
      const file = await customerExport(id, {
        expectedVersion: data.version,
        revisionId,
        priceVersionIds: [priceVersionId],
        output,
      });
      downloadCustomerFile(file);
      tell([file.fileName + " 已生成", ...file.warnings].join(" · "));
    } catch {
      tell("导出未完成，请刷新并核对所选版本与价格。");
    } finally {
      setExporting("");
    }
  }
  function open(p?: PriceSummary) {
    const scope = list.split("?")[1];
    const detail = "/quote-center/detail?id=" + encodeURIComponent(id) + (scope ? "&" + scope : "");
    const params = new URLSearchParams({ group: rev });
    const selected = p?.price.id || marked || (expanded && plans.get(expanded)?.[0]?.price.id);
    if (selected && sale) params.set("row", selected);
    if (term) params.set("find", term);
    window.history.replaceState({ ...window.history.state, quoteOverview: { id, current } }, "", detail + "&prices=1&" + params);
    params.set("fromPrices", "1");
    if (p) {
      params.set("revision", p.revisionId);
      params.set("plan", p.priceVersionId);
      if (p.price.seq) params.set("frozen", p.price.id);
    }
    router.push(detail + "&" + params);
  }
  function closeOrder() {
    inspect("");
    if (query.get("order")) {
      const url = new URL(window.location.href);
      url.searchParams.delete("order");
      window.history.replaceState(window.history.state, "", url.pathname + url.search);
    }
  }
  function switchRev(next: string) {
    setRev(next);
    expand(undefined);
    mark(undefined);
    pick(undefined);
    setOrderRev("");
    setTerm("");
  }
  function confirmedPlan(group: QuotePriceGroup, message: string) {
    // The provisional row ID is replaced when its first confirmed price is created.
    const url = new URL(window.location.href);
    if (url.searchParams.get("row") === group.rows[0].id || (requestedGroup && requestedGroup !== group.revisionId)) {
      url.searchParams.delete("row");
    }
    url.searchParams.set("group", group.revisionId);
    window.history.replaceState(window.history.state, "", url.pathname + url.search);
    onConfirmed(message);
  }
  function adoptedOrder(orderId: string, number: string, revisionId: string) {
    const url = new URL(window.location.href);
    url.searchParams.delete("row");
    url.searchParams.set("group", revisionId);
    window.history.replaceState(window.history.state, "", url.pathname + url.search);
    onConfirmed(number + " 已采用新版价格", orderId);
  }
  function trackPrice(p: PriceSummary) {
    setRev(p.revisionId);
    expand(p.priceVersionId);
    mark(p.price.id);
    if (marked === p.price.id) focused.current?.scrollIntoView({ block: "center" });
  }
  function trackOrders(p: PriceSummary) {
    pick(p);
    setOrderRev(p.revisionId);
    setTerm("");
    show(undefined);
    requestAnimationFrame(() => orderRef.current?.scrollIntoView({ block: "nearest" }));
  }
  function orderLink(p: PriceSummary) {
    const number = orders.filter((o) => active.has(o.id) && matches(p, o)).length;
    return number ? (
      <Button variant="text" size="compact" onClick={() => trackOrders(p)}>
        {number} 单在用
      </Button>
    ) : null;
  }
  function history(rows: PriceSummary[]) {
    return (
      <ol className="lv-history" aria-label={title(rows[0]) + "价格历史"}>
        {rows.map((p, i) => {
          const prev = rows[i + 1];
          const change =
            !p.conflict && prev && !prev.conflict && amount(prev) != null ? unitGap(amount(p), Number(amount(prev))) : null;
          return (
            <li
              key={p.price.id}
              ref={
                marked === p.price.id
                  ? (el) => {
                      focused.current = el;
                    }
                  : undefined
              }
              data-current={i === 0}
              data-focus={marked === p.price.id}
            >
              <div className="lv-event">
                <div>
                  <b>{reason(p)}</b>
                  {!i && p.price.confirmed && <small>最新确认</small>}
                </div>
                <span>
                  {p.until && p.until === p.price.startsOn ? p.until + " · 同日已替代" : period(p.price.startsOn, p.until)}
                  {p.currency === "USD" && p.price.rate && " · 汇率 " + rate(p.price.rate)}
                </span>
              </div>
              <div className="lv-then">
                {sale && (
                  <span>
                    报价 <b>{cash(p.price.quoted)}</b>　确认价 <b>{cash(p.price.confirmed)}</b>
                    {change != null && change !== 0 && <small>{delta(change)}</small>}
                  </span>
                )}
                {p.frozenEstimate !== undefined && (
                  <span>确认时成本价 {p.frozenEstimate == null ? "未留存" : cash(p.frozenEstimate)}</span>
                )}
              </div>
              <div className="lv-links">
                {orderLink(p)}
                <Button variant="text" size="compact" onClick={() => show(p)}>
                  价格依据
                </Button>
                <Button variant="text" size="compact" onClick={() => open(p)}>
                  查看报价单
                </Button>
              </div>
            </li>
          );
        })}
      </ol>
    );
  }
  function planItem(rows: PriceSummary[]) {
    const p = rows[0],
      group = planGroup(p),
      estimate = p.estimateTotal;
    const diff = p.conflict ? null : unitGap(p.price.confirmed, estimate);
    const isOpen = expanded === p.priceVersionId,
      confirmed = p.confirmedStatus ?? !!p.price.confirmed;
    const focus = rows.length === 1 && marked === p.price.id;
    const pending = group && data.quoteType === "distribution" && !data.readOnly && !confirmed &&
      rows.length === 1 && !p.archived && !p.price.startsOn && canConfirmPlan(group, session.permissions)
      ? group : undefined;
    const historyId = "lv-h-" + encodeURIComponent(p.priceVersionId);
    return (
      <section
        className="lv-plan"
        key={p.priceVersionId}
        data-focus={focus}
        aria-label={title(p)}
        ref={
          focus
            ? (el) => {
                focused.current = el;
              }
            : undefined
        }
      >
        <div className="lv-summary">
          <div className="lv-name">
            <div>
              <h3>{title(p)}</h3>
              {p.conflict ? (
                <StatusTag tone="warning">待核</StatusTag>
              ) : (
                (sale || p.confirmedStatus !== undefined) && <StatusTag tone={confirmed ? "success" : "warning"}>{confirmed ? "已确认" : "待确认"}</StatusTag>
              )}
            </div>
            <span>
              {units(p.quantity ?? null)} 件{rows.length > 1 && " · " + reason(p)}
            </span>
          </div>
          {estimate !== undefined && (
            <Metric title="成本价">
              {estimate === null ? "待补" : cash(estimate)}
              {estimate !== null && p.costNeedsReview && <small>未复核</small>}
            </Metric>
          )}
          {sale && <Metric title="报价">{cash(p.price.quoted)}</Metric>}
          {sale && <Metric title="确认价">{p.conflict ? "待核" : cash(p.price.confirmed)}</Metric>}
          {sale && estimate !== undefined && (
            <Metric title="单件差额" tone={diff && diff > 0 ? "gain" : diff && diff < 0 ? "loss" : undefined}>
              {diff == null ? "—" : delta(diff)}
            </Metric>
          )}
          <div className="lv-links">
            {pending && (
              <Button variant="secondary" size="compact" className="lv-confirm" onClick={() => setConfirming(pending)}>
                确认价格
              </Button>
            )}
            {estimate !== undefined && group && (
              <Button variant="text" size="compact" onClick={() => setCostDetail(sale ? group : { ...group, rows: [] })}>成本明细</Button>
            )}
            {rows.length > 1 ? (
              <Button
                variant="text"
                size="compact"
                aria-expanded={isOpen}
                aria-controls={historyId}
                onClick={() => {
                  expand(isOpen ? undefined : p.priceVersionId);
                  mark(undefined);
                }}
              >
                {isOpen ? "收起历史" : "调价 " + (rows.length - 1) + " 次"}
                <ChevronDown size={15} aria-hidden="true" />
              </Button>
            ) : (
              <Button variant="text" size="compact" onClick={() => show(p)}>
                价格依据
              </Button>
            )}
            <Button variant="text" size="compact" onClick={() => open(p)}>
              查看报价单
            </Button>
          </div>
        </div>
        {(sale || cost) && (
          <div className="lv-context">
            {sale && p.target != null && <span>目标价 <b>{cash(p.target)}</b></span>}
            {p.currency === "USD" && <span>美元汇率 <b>{rate(p.price.rate)}</b></span>}
            {cost && p.labor != null && <span>报价工价 <b>{p.currency === "USD" ? "$" : "¥"}{money(p.labor)}</b></span>}
            {sale && confirmed && p.price.confirmedOn && <span>确认日期 <b>{p.price.confirmedOn}</b></span>}
            {p.price.startsOn && <span>生效日期 <b>{p.price.startsOn}</b></span>}
            {data.canSeeOrders && (orderLink(p) || <span>在用订单 <b>0</b></span>)}
          </div>
        )}
        {rows.length > 1 && (
          <div id={historyId} hidden={!isOpen}>
            {isOpen && history(rows)}
          </div>
        )}
      </section>
    );
  }
  return (
    <AppShell
      title="报价版本与价格"
      backTarget={{ href: list, label: "返回报价中心" }}
      headerActions={
        <>
          <DeleteQuote id={id} data={data} list={list} reload={reload} />
          {data.canSeeOrders && (
            <Button variant="secondary" onClick={() => manage(true)}>
              议价与改配
            </Button>
          )}
          <Button onClick={() => open()}>{data.canEdit ? "维护报价版本" : "查看当前报价"}</Button>
        </>
      }
    >
      <PageContainer className="qc-fx fx5 fx5-page lv-page">
        <Card>
          <header className="lv-identity">
            <ServerListThumbnail row={{ id, defaultRevisionId: current, styleImage: data.styleImage }} loader={loader} />
            <div>
              <h2>
                {data.style || data.quoteCode}
                <span>{data.styleName}</span>
              </h2>
              <small>
                {data.brand}　·　{data.quoteCode}
              </small>
            </div>
            <small>
              {revisions.size} 个修订　·　{plans.size} 个方案
            </small>
          </header>
          {result && (
            <p role="status" className="lv-result">
              {result}
            </p>
          )}
          {(requested || base) && !first && (
            <p role="alert" className="lv-result">
              该价格已变化或不可见，请重新选择。
            </p>
          )}
          <nav aria-label="切换报价修订" className="lv-revisions">
            <div>
              {[...revisions].map(([key, name]) => {
                const used = orders.filter((o) => active.has(o.id) && o.revisionId === key).length;
                const createdOn = data.revisionDates?.[key];
                return (
                  <Button key={key} variant="text" aria-pressed={rev === key} onClick={() => switchRev(key)}>
                    <span className="lv-revision-name">
                      {name}
                      {key === current ? <small>当前</small> : used > 0 ? <small>{used} 单在用</small> : null}
                    </span>
                    {createdOn ? (
                      <time dateTime={createdOn} aria-label={"版本创建日期 " + createdOn}>{createdOn}</time>
                    ) : (
                      <span className="lv-date-missing">—</span>
                    )}
                  </Button>
                );
              })}
            </div>
          </nav>
          {[...plans.values()].map(planItem)}
        </Card>
        {orders.length > 0 && (
          <div ref={orderRef} className="lv-orders">
            <Card>
              <header className="lv-tools">
                <h3>关联订单 · {filtered.length}</h3>
                {filter && (
                  <Button
                    variant="text"
                    size="compact"
                    onClick={() => {
                      setOrderRev("");
                      pick(undefined);
                    }}
                  >
                    {revisionName(filter)} · {title(filter)} · {reason(filter)}　清除筛选 ×
                  </Button>
                )}
                <div>
                  {revisions.size > 1 && (
                    <select
                      aria-label="按报价版本筛选订单"
                      value={orderRev}
                      className="qc-control"
                      onChange={(e) => {
                        pick(undefined);
                        setOrderRev(e.target.value);
                      }}
                    >
                      <option value="">全部修订</option>
                      {[...revisions].map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  )}
                  <input
                    className="qc-control"
                    aria-label="查找关联订单"
                    type="search"
                    value={term}
                    placeholder="搜索订单号"
                    onChange={(e) => setTerm(e.target.value)}
                  />
                </div>
              </header>
              {!filtered.length && <p className="lv-empty">没有匹配的订单</p>}
              {filtered.map((o) => (
                <article className="lv-order" key={o.id} ref={o.id === updatedOrder ? savedOrder : undefined}>
                  <div className="lv-ord-label">
                    <Button variant="text" onClick={() => inspect(o.id)}>
                      {o.number}
                    </Button>
                    {o.followUp ? (
                      <>
                        <span className="lv-follow">
                          跟进 {revisions.get(o.followUp.revisionId)} · {o.followUp.awaitingConfirmation ? "待确认" : "新价已确认"}
                        </span>
                        <span>订单按 {revisionLabels.get(o.revisionId)} 计价</span>
                      </>
                    ) : (
                      <span>
                        {revisions.get(o.revisionId)}
                        {o.revisionId !== current && active.has(o.id) && " · 旧版在用"}
                      </span>
                    )}
                    <small>
                      {(!o.followUp || status(o) !== "已采用") && status(o) + " · "}{o.date.day || "交期待核"}
                    </small>
                  </div>
                  <div className="lv-lines">
                    {o.lines
                      .filter((l) => !filter || l.priceId === filter.price.id)
                      .map((l) => {
                        const p = l.priceId && byPrice.get(l.priceId);
                        return (
                          <div key={l.colorId ?? "whole"}>
                            <span>
                              {l.name} · {l.colorName || "整单"} {units(l.quantity)} 件
                            </span>
                            <span>
                              成交 <b>{cash(l.before)}</b>
                            </span>
                            {p && (
                              <Button variant="text" size="compact" onClick={() => trackPrice(p)}>
                                查看采用价
                              </Button>
                            )}
                          </div>
                        );
                      })}
                  </div>
                  <div className="lv-order-actions">
                    {canAdopt && writable && eligible(o) && (
                      <Button variant="secondary" size="compact" onClick={() => setAdopting(o.id)}>采用新版价格</Button>
                    )}
                    <Button variant="text" size="compact" onClick={() => inspect(o.id)}>
                      {o.pending || o.needsBasis || o.date.pending ? "复核订单" : "查看订单"}
                    </Button>
                  </div>
                </article>
              ))}
            </Card>
          </div>
        )}
        {basis && (
          <Modal
            open
            title={revisionName(basis) + " · " + title(basis) + " · 价格依据"}
            onClose={() => show(undefined)}
            className="fx5 lv-modal"
            footer={
              <div className="lv-basis-actions">
                {canExport && !basis.archived && (
                  <Button variant="secondary" disabled={!!exporting} onClick={() => void download(basis)}>
                    {exporting ? "生成中" : "导出客户报价"}
                  </Button>
                )}
                <Button onClick={() => open(basis)}>查看报价单</Button>
              </div>
            }
          >
            <Facts
              items={[
                ["事由", reason(basis)],
                ["适用期", period(basis.price.startsOn, basis.until)],
                ["汇率", basis.currency === "USD" ? rate(basis.price.rate) : "不适用"],
                ...(sale
                  ? ([
                      ["报价", cash(basis.price.quoted)],
                      ["确认价", cash(basis.price.confirmed)],
                      ["确认日", basis.price.confirmedOn || "—"],
                    ] as [string, string][])
                  : []),
                ...(basis.frozenEstimate !== undefined && basis.price.confirmed
                  ? ([["确认时成本价", basis.frozenEstimate == null ? "未留存" : cash(basis.frozenEstimate)]] as [
                      string,
                      string,
                    ][])
                  : []),
                ...(basis.estimateTotal !== undefined
                  ? ([["成本价", cash(basis.estimateTotal)]] as [string, string][])
                  : []),
                ...(basis.evidence ? ([["确认依据", basis.evidence]] as [string, string][]) : []),
              ]}
            />
            {cost && (
              <Facts
                items={[
                  ["面料", cash(basis.fabric)],
                  ["辅料", cash(basis.trim)],
                  ...(basis.labor !== null
                    ? ([["工价", basis.currency + " " + money(basis.labor)]] as [string, string][])
                    : []),
                  ["其他费用", cash(basis.other)],
                ]}
              />
            )}
            {basis.conflict && <p role="alert">{basis.conflict}</p>}
            {orders.some((o) => matches(basis, o)) && (
              <Button variant="text" onClick={() => trackOrders(basis)}>
                筛选采用此价格的订单
              </Button>
            )}
            {result && <p role="status">{result}</p>}
          </Modal>
        )}
        {costDetail && (
          <PlanEstimateDialog group={costDetail} version={data.version} onClose={() => setCostDetail(undefined)} onSaved={reload} />
        )}
        {confirming && (
          <PlanConfirmation
            group={confirming}
            style={data.style || data.quoteCode}
            version={data.version}
            onClose={() => setConfirming(undefined)}
            onSaved={(message) => confirmedPlan(confirming, message)}
          />
        )}
        {target?.followUp && canAdopt && writable && (
          <FollowUpAdoption
            order={target}
            revisionId={target.followUp.revisionId}
            from={revisionLabels.get(target.revisionId) || "原版"}
            to={[revisionLabels.get(target.followUp.revisionId), revisions.get(target.followUp.revisionId)]
              .filter((name, index, names) => name && names.indexOf(name) === index).join(" ")}
            onClose={() => setAdopting(undefined)}
            onSaved={() => adoptedOrder(target.id, target.number, target.followUp!.revisionId)}
            reload={reload}
          />
        )}
        {find && <ReviewDialog orderId={find.id} quoteId={id} onClose={closeOrder} onSaved={reload} />}
        {order && !find && <p role="alert">此订单的报价来源已变化，请重新选择。</p>}
        {commercial && (
          <QuoteOrderPricingDialog
            key={session.user?.id}
            quoteId={id}
            open
            onClose={() => {
              manage(false);
              reload();
            }}
          />
        )}
      </PageContainer>
    </AppShell>
  );
}
