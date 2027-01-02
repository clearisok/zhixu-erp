"use client";
import { NextHeader } from "@/components/foundation/app-shell";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { boardRange } from "./board/price-selection";
import { QuotePriceInspector, QuoteActions } from "./board/quote-price-inspector";
import type { PricePosition, QuoteBoardPosition } from "@/features/quote-center/server/quote-board-return";
import { boardTasks, type BoardTask, type BoardTaskCounts } from "@/features/quote-center/model/board-tasks";
import {
  ArrowUpRight,
  ChevronRight,
  LayoutDashboard,
  Table2,
} from "lucide-react";
import { Button } from "@/components/foundation";
import { scrollToQuoteSection } from "@/features/quote-center/components/quote-quick-navigation";
import { Counter } from "./board/counter";
import { StatusDot } from "./board/status-dot";
import { type Cargo, todayCN, units, flag } from "./model";
import type { QuoteServerListItem as Quote } from "@/features/quote-center/server/quote-server-client";
import type { OrderCenterServerListViewModel as Order } from "@/features/order-center/server/sales-order-server-model";
import { useServerSession } from "@/features/server-auth";
import { readiness, risks } from "./readiness";
import {
  productionPlanClient,
  type PlanOrderRead,
} from "@/features/production-scheduling/server/production-plan-client";

export function Badge({
  children,
  tone = "indigo",
}: {
  children: ReactNode;
  tone?: "indigo" | "green" | "yellow";
}) {
  return (
    <span className={"wn-tag " + tone}>
      <StatusDot color={tone} halo={false} />
      {children}
    </span>
  );
}
export function SwitchView({
  label,
  board,
  set,
  children,
}: {
  label: string;
  board: boolean;
  set: (v: boolean) => void;
  children?: ReactNode;
}) {
  return (
    <>
      <NextHeader slot="views"><div className="wb-tabs" role="group" aria-label="页面视图">
        <button type="button" aria-pressed={board} onClick={() => set(true)}>
          <LayoutDashboard />
          {label}
        </button>
        <button type="button" aria-pressed={!board} onClick={() => set(false)}>
          <Table2 />
          明细表
        </button>
      </div></NextHeader>
      {children && <NextHeader>{children}</NextHeader>}
    </>
  );
}
function Filters({
  choices,
  selected,
  set,
}: {
  choices: [string, number][];
  selected: string;
  set: (s: string) => void;
}) {
  return (
    <div className="wb-filter" aria-label="本页筛选">
      {choices.map(([label, n]) => (
        <button
          type="button"
          key={label}
          onClick={() => set(label)}
          aria-pressed={selected === label}
        >
          {label}
          <Counter>{n}</Counter>
        </button>
      ))}
    </div>
  );
}
const taskLabels: Record<BoardTask | "all", string> = {
  all: "全部跟进",
  quote: "待报价",
  confirm: "待客户确认",
  adopt: "待采用新版",
  cost: "成本待复核",
  negative: "负差额",
  fx: "汇率待核",
};

export function QuoteTaskFilter({ counts, selected = "all", onChange }: {
  counts: BoardTaskCounts;
  selected?: BoardTask | "all";
  onChange: (task?: BoardTask) => void;
}) {
  const current = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const button = current.current;
    const rail = button?.parentElement;
    if (!button || !rail || rail.scrollWidth <= rail.clientWidth) return;
    const { left, right } = button.getBoundingClientRect();
    const bounds = rail.getBoundingClientRect();
    if (left < bounds.left || right > bounds.right) rail.scrollLeft += (left + right - bounds.left - bounds.right) / 2;
  }, [selected]);
  return (
    <div className="wb-filter wp-task-filter" role="group" aria-label="报价待办与异常">
      {(["all", ...boardTasks] as const).map(task => counts[task] !== undefined && (
        <button key={task} type="button" data-task={task} aria-pressed={selected === task}
          ref={selected === task ? current : undefined}
          onClick={() => onChange(task === "all" ? undefined : task)}>
          {taskLabels[task]}
          <Counter className="wb-counter">{counts[task]}</Counter>
        </button>
      ))}
    </div>
  );
}

const quotePhase = (q: Quote) =>
  ({
    draft: "草稿",
    quoting: "报价中",
    partially_confirmed: "部分确认",
    confirmed: "已确认",
  })[q.summary?.status ?? ""] ?? "待核实";
function planAmount(row: Quote, field: "price" | "confirmed") {
  const amounts = row.planAmounts?.map(plan => plan[field] ?? "—");
  if (!amounts?.length || amounts.every(x => x === "—")) return "—";
  if (amounts.every(x => x === "关联未核实")) return "关联未核实";
  return amounts.join(" / ");
}
function quoteRowPrice(row: Quote) {
  if (row.summary?.quoteType !== "processing") return boardRange(row.planAmounts);
  return planAmount(row, ["confirmed", "partially_confirmed"].includes(row.summary?.status ?? "")
    ? "confirmed" : "price");
}

export function Quotes({
  initialPosition,
  refresh,
  onCurrent,
  onFile,
  archived,
  rows,
  open,
  picture,
  target,
}: {
  initialPosition?: QuoteBoardPosition;
  refresh: (position: QuoteBoardPosition, automatic: boolean, notice?: string) => void;
  onCurrent: (row?: Quote) => void;
  onFile: (row: Quote) => void;
  archived: boolean;
  rows: Quote[];
  open: (q: Quote, position: QuoteBoardPosition, sheet?: boolean) => void;
  picture: (q: Quote) => ReactNode;
  target?: (q: Quote) => void;
}) {
  const pane = useRef<HTMLElement>(null);
  const [selected, set] = useState(initialPosition?.selectedId ?? "");
  const [filter, choose] = useState(() => initialPosition && rows.some(row => quotePhase(row) === initialPosition.filter)
    ? initialPosition.filter : "本页全部");
  const [initialTop] = useState(initialPosition?.scrollTop ?? 0);
  useLayoutEffect(() => {
    if (pane.current) pane.current.scrollTop = initialTop;
  }, [initialTop]);
  const [restored, setRestored] = useState(initialPosition);
  const position = (row: Quote, price?: PricePosition) => ({
    selectedId: row.id, filter, scrollTop: pane.current?.scrollTop ?? 0, price,
  });
  const openDetails = (row: Quote, price?: PricePosition) => open(row, position(row, price));
  const list = rows.filter(
    (q) => filter === "本页全部" || quotePhase(q) === filter,
  );
  const q = list.find((q) => q.id === selected) ?? list[0];
  useEffect(() => {
    onCurrent(q);
    return () => onCurrent(undefined);
  }, [onCurrent, q]);
  const processing = q?.summary?.quoteType === "processing";
  const actions = { archived, file: () => onFile(q), open: (price?: PricePosition, sheet?: boolean) => open(q, position(q, price), sheet) };
  return (
    <div className="wb-split wp-workspace">
      <section className="wb-pane" ref={pane}>
        <div className="wb-row wp-rail-title">
          <select value={filter} aria-label="本页筛选" onChange={e => { setRestored(undefined); choose(e.target.value); }}>
            <option value="本页全部">{archived ? "已归档" : "跟进中"}</option>
            {[...new Set(rows.map(quotePhase))].map(k => <option key={k} value={k}>{k}</option>)}
          </select>
          <span>{list.length} 款</span>
        </div>
        {list.map((r) => (
          <div className="wb-quote-row" key={r.id}>
            <button
              type="button"
              className="wb-quote"
              aria-pressed={q?.id === r.id}
              onClick={() => { setRestored(undefined); set(r.id); }}
            >
              {picture(r)}
              <span>
                <b>{r.summary?.quoteStyleNo || r.quoteCode}</b>
                <small>
                  {r.summary?.styleName || "未命名"} ·{" "}
                  {r.summary?.brandName || "—"}
                </small>
              </span>
              <span className="wp-rail-price">
                <b title={r.summary?.quoteType === "processing" ? "工价" :
                   ["已确认","部分确认"].includes(quotePhase(r)) ? "客户确认价" : "拟报价"}>{quoteRowPrice(r)}</b>
                <Badge tone={quotePhase(r) === "已确认" ? "green" :
                  ["草稿", "报价中"].includes(quotePhase(r)) ? "yellow" : "indigo"}>
                  {r.summary?.quoteType !== "processing" && ["草稿", "报价中"].includes(quotePhase(r)) ? "未确认" : quotePhase(r)}
                </Badge>
              </span>
              {!archived && r.nextAction && (
                <span className="wp-next-action" data-task={r.nextTask}>{r.nextAction}</span>
              )}
            </button>
            <button type="button" className="wb-quote-open" onClick={() => openDetails(r)}
              aria-label={`打开报价 ${r.summary?.quoteStyleNo || r.quoteCode}`} title="打开报价">
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        ))}
        {!list.length && <p className="wb-empty">{archived && !rows.length ? "暂无归档报价" : "当前筛选没有报价"}</p>}
      </section>
      {q && (
        <aside className="wb-pane wb-inspector">
          {processing ? (
            <>
              <div className="wb-row">
                <b>方案速览</b>
                <span>{q.quoteCode}</span>
              </div>
              <div className="wb-feature">
                {picture(q)}
                <div>
                  <h2>{q.summary?.quoteStyleNo || "待填写"}</h2>
                  {q.summary?.styleName}
                  <small>
                    {q.summary?.brandName} · {q.summary?.salespersonName} ·{" "}
                    {q.summary?.quoteDate}
                  </small>
                </div>
              </div>
              <div className="wb-pair wn-unit-prices">
                <span>
                  报价工价
                  <strong>{planAmount(q, "price")}</strong>
                </span>
                <span>
                  客户确认
                  <strong>
                    {planAmount(q, "confirmed")}
                  </strong>
                </span>
              </div>
              <div className="wb-row">
                <b>价格方案</b>
                {!!q.plans?.length && target && (
                  <Button variant="text" onClick={() => target(q)}>
                    维护目标价
                  </Button>
                )}
              </div>
              {Array.from({ length: q.summary?.priceVersionCount || 0 }, (_, i) => (
                <div key={i} className="wb-plan">
                  <b>{q.plans?.[i]?.name || "方案 " + (i + 1)}
                    {q.summary?.status === "partially_confirmed" && q.planAmounts?.[i]?.confirmed &&
                      <small>{q.planAmounts[i].confirmed === "—" ? "未确认" : q.planAmounts[i].confirmed === "关联未核实"
                        ? "关联未核实" : "已确认 " + q.planAmounts[i].confirmed}</small>}
                  </b>
                  <span>{units(q.schemeQuantities?.[i] ?? null)} 件</span>
                  {target && (
                    <span>
                      目标价{" "}
                      {q.plans?.[i]?.target != null ? "¥" + Number(q.plans[i].target).toFixed(2) : "—"}
                    </span>
                  )}
                </div>
              ))}
              <QuoteActions {...actions} />
            </>
          ) : (
            <QuotePriceInspector key={JSON.stringify([q.id, q.version])}
              quote={q} initial={restored?.selectedId === q.id ? restored.price : undefined}
              picture={picture(q)}
              onStale={(automatic, notice, price) => refresh(position(q, price), automatic, notice)}
              target={target && q.plans?.length ? () => target(q) : undefined}
              actions={actions} />
          )}
        </aside>
      )}
    </div>
  );
}
export function useCargo() {
  const session = useServerSession();
  const can =
    session.hasPermission("style_progress.read") &&
    session.hasPermission("order.view");
  const [loaded, set] = useState<{ owner: typeof session; data?: Cargo }>();
  useEffect(() => {
    if (!can) return;
    const c = new AbortController();
    fetch("/api/v1/cargo", {
      signal: c.signal,
      cache: "no-store",
      credentials: "same-origin",
    })
      .then(async (r) => {
        if (r.status === 401 && !c.signal.aborted) session.invalidate();
        if (!r.ok) throw Error();
        const data = await r.json();
        if (!c.signal.aborted) set({ owner: session, data });
      })
      .catch(() => {
        if (!c.signal.aborted) set({ owner: session });
      });
    return () => c.abort();
  }, [session, can]);
  const data = loaded?.owner === session ? loaded.data : undefined;
  return {
    data,
    info: !can
      ? "无物料权限"
      : loaded?.owner !== session
        ? "读取物料中…"
        : data
          ? ""
          : "物料读取失败，请刷新",
  };
}
export function RiskRows({ result }: { result: ReturnType<typeof readiness> }) {
  return (
    <>
      <div className="wb-risk">
        {result.rows.map(
          ({
            line,
            rank,
            deadline,
            eta,
            reason,
            received,
            events,
            unverified,
          }) => (
            <details key={line.id}>
              <summary>
                <span>
                  <b>{line.name}</b> {line.variant}
                  <small>{reason}</small>
                </span>
                <span>
                  备料截止<b>{deadline || "待排单"}</b>
                </span>
                <span>
                  覆盖日<b>{eta || "待核实"}</b>
                </span>
                <Badge tone={rank < 3 ? "yellow" : "green"}>
                  {risks[rank]}
                </Badge>
              </summary>
              <div>
                {line.supplier} · {line.supply} · 需求 {units(line.demand)}{" "}
                {line.unit} · 已记到厂 {units(received)} {line.unit}
                {unverified.map((e) => (
                  <small key={e.invoice}>
                    {e.invoice} · {e.reason} · {units(e.amount)} {line.unit}
                    （未计入）
                  </small>
                ))}
                {events.map((e) => (
                  <small key={e.invoice}>
                    {e.invoice} · {e.day} {e.actual ? "已到" : "预计"} ·{" "}
                    {units(e.amount)} {line.unit}
                  </small>
                ))}
              </div>
            </details>
          ),
        )}
      </div>
      <small>
        整单需求 · 厂供另列 {result.excluded} 项 · 未拆分到各段排单。
        {!result.rows.length ? "没有可判断的需求行。" : "到厂记录仍需验收。"}
      </small>
    </>
  );
}
export function OrderRisk({
  id,
  cargo,
  allow,
}: {
  id: string;
  cargo: Cargo;
  allow: boolean;
}) {
  const [plan, set] = useState<PlanOrderRead | null>(),
    [choice, pick] = useState("");
  useEffect(() => {
    if (!allow) return;
    let active = true;
    productionPlanClient
      .order(id, () => active)
      .then((v) => {
        if (active) set(v);
      })
      .catch(() => {
        if (active) set(null);
      });
    return () => {
      active = false;
    };
  }, [id, allow]);
  const assignments =
    plan?.assignments.filter((a) => a.status === "planned") ?? [];
  const row = assignments.find((a) => a.id === choice) ?? assignments[0];
  return (
    <>
      <div className="wb-row">
        <b>整单备料</b>
        {row ? (
          <select
            aria-label="按排单查看备料"
            value={row.id}
            onChange={(e) => pick(e.target.value)}
          >
            {assignments.map((a) => (
              <option key={a.id} value={a.id}>
                {a.plannedStartDate} 上线 · {a.colorNameSnapshot || "整单"} ·{" "}
                {units(a.plannedQuantity)} 件
              </option>
            ))}
          </select>
        ) : (
          <small>
            {!allow
              ? "无可用排单依据"
              : plan === null
                ? "排单读取失败"
                : plan
                  ? "未排单"
                  : "读取排单中…"}
          </small>
        )}
      </div>
      <RiskRows
        result={readiness(cargo, id, row?.plannedStartDate ?? null, todayCN())}
      />
    </>
  );
}
export function Orders({
  items,
  open,
  state,
  alerts,
}: {
  items: Order[];
  open: (o: Order) => void;
  state: (o: Order) => string;
  alerts: (o: Order) => ReactNode;
}) {
  const { data, info } = useCargo(),
    session = useServerSession();
  const [selection, set] = useState(""),
    [filter, choose] = useState("本页全部");
  const rows = items.map((o) => {
    const lines =
      data?.lines.filter((l) => l.order_id === o.id && l.supply !== "厂供") ??
      [];
    const ids = new Set(lines.map((l) => l.id));
    const batches =
      data?.shipments.filter((s) =>
        s.items.some((i) => ids.has(i.line) && !i.arrived),
      ) ?? [];
    const short = lines.filter((l) => flag(l) === "入库不足").length;
    const received = data
      ? readiness(data, o.id, null, todayCN()).rows.filter((r) => r.rank === 4)
          .length
      : 0;
    const status = o.lifecycleState === "cancelled" ? "已取消" : !data
      ? info
      : !lines.length
        ? data.lines.some((l) => l.order_id === o.id)
          ? "仅厂供"
          : "待登记需求"
        : short
          ? "入库不足"
          : lines.some((l) => flag(l) === "待核实")
            ? "待核实"
            : received === lines.length
              ? "到厂已覆盖"
              : batches.length
                ? "待到厂"
                : "待出运";
    return { o, lines, batches, received, status };
  });
  const list = rows.filter(
    (r) => !data || filter === "本页全部" || r.status === filter,
  );
  const current = list.find((r) => r.o.id === selection) ?? list[0];
  return (
    <div className="wb-orders">
      <Filters
        choices={[
          "本页全部",
          ...new Set(data ? rows.map((r) => r.status) : []),
        ].map((k) => [
          k,
          k === "本页全部"
            ? rows.length
            : rows.filter((r) => r.status === k).length,
        ])}
        selected={filter}
        set={choose}
      />
      <div className="wb-contracts">
        {list.map(({ o, lines, batches, received, status }) => (
          <button
            key={o.id}
            type="button"
            aria-pressed={current?.o.id === o.id}
            onClick={() => set(o.id)}
          >
            <div className="wb-row">
              <strong>{o.styleNo || o.factoryStyleNo || "款号待核实"}</strong>
              <Badge
                tone={
                  status === "到厂已覆盖"
                    ? "green"
                    : status === "待到厂"
                      ? "indigo"
                      : "yellow"
                }
              >
                {status}
              </Badge>
            </div>
            <small>
              {o.orderNo} · {o.customerName}{o.lifecycleState !== "cancelled" && " · " + state(o)}
              {o.attribution?.historicalDuplicate ? " · 历史重复" : ""}
            </small>
            <div className="wb-row">
              <b>{units(o.initialQuantity)} 件</b>
              <span>{o.lifecycleState === "cancelled" ? "原交期 " + (o.contractDeliveryDate || "待核实") : (o.contractDeliveryDate || "待核实") + " 交付"}</span>
            </div>
            {data && o.lifecycleState !== "cancelled" && (
              <>
                <progress
                  max={lines.length || 1}
                  value={received}
                  aria-label="到厂覆盖需求行"
                />
                <div className="wb-row">
                  <span>
                    到厂覆盖 {received} / {lines.length} 项
                  </span>
                  <span>{batches.length} 批未到齐</span>
                </div>
              </>
            )}
          </button>
        ))}
      </div>
      {current ? (
        <section className="wb-inspector">
          <div className="wb-row">
            <span>
              <b>
                {current.o.factoryStyleNo} ·{" "}
                {current.o.billNo || current.o.orderNo}
              </b>
              　{current.o.brandName} · {current.o.colorCount} 色
            </span>
            {alerts(current.o)}
            <Button onClick={() => open(current.o)}>
              查看订单 <ArrowUpRight size={15} />
            </Button>
          </div>
          {data && current.o.lifecycleState !== "cancelled" && (
            <OrderRisk
              key={current.o.id}
              cargo={data}
              id={current.o.id}
              allow={
                session.hasPermission("schedule.view") &&
                !current.o.attribution?.historicalDuplicate
              }
            />
          )}
        </section>
      ) : (
        <p className="wb-empty">本页没有匹配的订单</p>
      )}
    </div>
  );
}
export function QuoteRail({
  extra,
  sections,
  hasPlanBar,
}: {
  extra?: ReactNode;
  sections: { id: string; label: string }[];
  hasPlanBar: boolean;
}) {
  const [index, set] = useState(0);
  const key = sections.map((s) => s.id).join(",");
  useEffect(() => {
    const nodes = key.split(",").map((id) => document.getElementById(id));
    const planBar = hasPlanBar ? document.getElementById("quote-section-price-versions") : null;
    const watch = () => {
      const trigger = planBar && getComputedStyle(planBar).position === "sticky"
        ? Math.max(220, parseFloat(getComputedStyle(planBar).top) + planBar.offsetHeight + 32)
        : 220;
      set(
        Math.max(
          0,
          nodes.reduce(
            (result, n, i) =>
              n && n.getBoundingClientRect().top < trigger ? i : result,
            0,
          ),
        ),
      );
    };
    watch();
    window.addEventListener("scroll", watch, true);
    return () => window.removeEventListener("scroll", watch, true);
  }, [key, hasPlanBar]);
  return (
    <nav className="wb-rail" aria-label="报价编辑分区">
      {sections.map(({ id, label }, i) => (
        <button
          type="button"
          key={id}
          aria-current={i === index ? "location" : undefined}
          onClick={() => scrollToQuoteSection(id)}
        >
          {label}
        </button>
      ))}
      {extra}
    </nav>
  );
}
