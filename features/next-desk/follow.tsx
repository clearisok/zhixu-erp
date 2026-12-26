"use client";
import { NextHeader } from "@/components/foundation/app-shell";
import { useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  Search,
  CalendarDays,
  Check,
  Copy,
  ChevronRight,
  ChevronDown,
  Plus,
  Truck,
  ArrowLeft,
  PackageOpen,
  ClipboardList,
  ReceiptText,
  AlertCircle,
  Clock3,
} from "lucide-react";
import { useServerSession } from "@/features/server-auth";
import { useSearchParams } from "next/navigation";
import { followPath, sourceOf, spacePath } from "./flow-model";
import { Counter } from "./board/counter";
import { OrderRisk, Badge } from "./boards";
import { GpsCase } from "./gps";
import { GpsMissing, GpsSource, useGps, useGpsSearch } from "./gps-client";
import { followAlerts, gpsText } from "./gps-model";
import {
  followOrders,
  covers,
  followText,
  type FollowOrder,
  type Line,
  type Quote,
  type Workbook,
  type Batch,
  units,
  stage,
  blocked,
  status,
  qurl,
  flag,
  procurement,
} from "./model";
import type { Editor } from "./editor";
import { distance } from "./readiness";
import { Modal } from "@/components/foundation/modal";

type Options = {
  book: Workbook;
  now: string;
  go: (path: string) => void;
  open: (e: Editor) => void;
  cover: (q?: Quote) => ReactNode;
};
const day = (d: string | null) => (d ? d.slice(5).replace("-", "/") : "待核实");
const count = (n: number) => <Counter>{n}</Counter>;
export function FollowDesk({
  book,
  now,
  go,
  open,
  cover,
  focus,
  line,
  batch,
}: {
  focus: string;
  line: string;
  batch: string;
} & Options) {
  const { hasPermission: can } = useServerSession();
  const read = can("style_progress.read") && can("order.view");
  const gps = useGps();
  const source = sourceOf(useSearchParams());
  const [tab, pick] = useState(can("order.view") ? "订单" : "报价");
  const [filter, choose] = useState(
    book.orders.some((o) => o.id === focus && blocked(o))
      ? "全部订单"
      : "进行中",
  );
  const [q, find] = useState("");
  const [selected, remember] = useState("");
  const [detail, show] = useState(!!focus);
  const all = followOrders(book, now)
    .map((f) => {
      const data = gps?.index.get(f.order.id);
      const alerts =
        read && gps && !blocked(f.order)
          ? followAlerts(f, data, now, gps.data?.day)
          : [];
      return {
        ...f,
        alerts,
        rank: alerts[0]?.rank ?? f.rank,
        index:
          data && !blocked(f.order)
            ? f.index + " " + data.styles.join(" ")
            : f.index,
      };
    })
    .sort((a, b) => a.rank - b.rank);
  const matches = (s: string) =>
    q
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .every((w) => s.toLowerCase().includes(w));
  const gpsSearch = useGpsSearch(
    !!gps && tab === "订单",
    q,
    1,
    !!book.edition?.trialOrders,
  );
  const matching = new Set(gpsSearch.data?.orderIds);
  const candidates = all.filter(
    (f) => matches(f.index) || matching.has(f.order.id),
  );
  const quotes = book.quotes.filter((x) =>
    matches(
      [
        x.summary.quoteStyleNo,
        x.summary.styleName,
        x.summary.brandName,
        x.quoteCode,
      ].join(" "),
    ),
  );
  const views =
    tab === "订单"
      ? [
          "进行中",
          ...(gps?.data
            ? [
                "已关联 GPS",
                "GPS 逾期待核",
                "GPS 自购待催",
                "GPS 物料待核",
                "未关联 GPS",
              ]
            : []),
          ...(read ? ["到厂待核", "入库待跟进", "采购待核", "出库待发"] : []),
          "全部订单",
        ]
      : ["全部报价", "待确认", "已确认"];
  const check = (f: FollowOrder, k: string) =>
    k === "全部订单" ||
    (k === "已关联 GPS" && gps?.index.has(f.order.id)) ||
    (k === "未关联 GPS" && gps?.data && !gps.index.has(f.order.id)) ||
    (!blocked(f.order) &&
      (k === "进行中" ||
        (k === "GPS 逾期待核"
          ? gps?.index.get(f.order.id)?.late
          : k === "GPS 自购待催"
            ? gps?.index.get(f.order.id)?.chase
            : k === "GPS 物料待核"
              ? gps?.index.get(f.order.id)?.needsCheck
              : k === "到厂待核"
                ? !!f.attention
                : k === "入库待跟进"
                  ? f.inbound.length
                  : k === "采购待核"
                    ? f.purchase.length
                    : k === "出库待发" && f.staged.length)));
  const visible = candidates.filter((f) => check(f, filter));
  const missingFocus = focus && !all.some((f) => f.order.id === focus);
  // A filtered or not-yet-loaded selection must never fall through to row one.
  const current = focus
    ? visible.find((f) => f.order.id === focus)
    : visible[0];
  const selectOrder = (id: string) => {
    show(true);
    go(followPath(id, source));
  };
  const plans = quotes.filter((x) =>
    filter === "已确认"
      ? x.summary.status === "confirmed"
      : filter === "待确认"
        ? x.summary.status !== "confirmed"
        : true,
  );
  const quote = plans.find((x) => x.id === selected) || plans[0];
  const tabs = [
    ...(can("order.view") ? ["订单"] : []),
    ...(can("quote.view") ? ["报价"] : []),
  ];
  const change = (t: string) => {
    pick(t);
    choose(t === "订单" ? "进行中" : "全部报价");
    remember("");
    show(false);
  };
  const select = (id: string) => {
    remember(id);
    show(true);
  };
  const active = tab === "订单" ? current : quote;
  const back = (
    <button className="wf-back" onClick={() => show(false)}>
      <ArrowLeft />
      返回列表
    </button>
  );
  return (
    <div className="wf" data-detail={detail && !!active}>
      <NextHeader slot="views">
        <div className="wf-switch" role="group" aria-label="跟单视图">
          {tabs.map((t) => (
            <button key={t} aria-pressed={tab === t} onClick={() => change(t)}>
              {t === "订单" ? <ClipboardList /> : <ReceiptText />}
              {t}
              {!book.partial &&
                count(
                  t === "订单"
                    ? all.filter((f) => !blocked(f.order)).length
                    : book.quotes.length,
                )}
            </button>
          ))}
        </div>
      </NextHeader>
      <aside className="wf-queue">
        <label className="wf-search">
          <Search />
          <input
            type="search"
            aria-label="筛选当前列表"
            placeholder={
              tab === "订单"
                ? "款号、物料、单号、供应商"
                : "款号、品牌、报价编号"
            }
            value={q}
            onChange={(e) => find(e.target.value)}
          />
        </label>
        <div className="wf-count">
          <select
            aria-label="选择跟进范围"
            value={views.includes(filter) ? filter : views[0]}
            onChange={(e) => {
              choose(e.target.value);
              remember("");
            }}
          >
            {views.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <small>
            {gpsSearch.pending
              ? "查询物料…"
              : book.partial
                ? "部分记录"
                : tab === "订单"
                  ? visible.length + " 单 · 按跟进优先级"
                  : plans.length + " 份报价"}
          </small>
        </div>
        {gpsSearch.error && (
          <button className="wn-link" onClick={gpsSearch.retry}>
            物流搜索失败，重试
          </button>
        )}
        <div className="wf-list">
          {tab === "订单"
            ? visible.map((f) => {
                const id = f.order.id;
                const linked = gps?.index.get(id);
                const alerts = f.alerts;
                return (
                  <div className="wf-order" key={id}>
                    <button
                      aria-pressed={f === current}
                      onClick={() => selectOrder(id)}
                    >
                      {cover(f.quote)}
                      <span>
                        <b>{f.order.styleNo || "未填款号"}</b>
                        <small>
                          {f.order.salesContractNo || f.order.orderNo}
                        </small>
                        {linked && !alerts.some((a) => a.gps) && (
                          <small className="wg-linked">{book.edition?.direct?"艾诺科":"Cargo-GPS"}</small>
                        )}
                        {!alerts.length && (
                          <em
                            data-tone={
                              f.rank === 0
                                ? "hot"
                                : f.rank < 5
                                  ? "warn"
                                  : "normal"
                            }
                          >
                            {f.label}
                          </em>
                        )}
                      </span>
                      <time>{day(f.order.contractDeliveryDate)} 交</time>
                    </button>
                    {alerts.map((a) => (
                      <a
                        key={a.href}
                        href={a.href}
                        aria-label={
                          a.label +
                          " · " +
                          (f.order.salesContractNo || f.order.orderNo)
                        }
                        onClick={(event) => {
                          if (
                            event.metaKey ||
                            event.ctrlKey ||
                            event.shiftKey ||
                            event.altKey
                          )
                            return;
                          event.preventDefault();
                          show(true);
                          go(a.href);
                        }}
                      >
                        <em data-tone={a.rank === 0 ? "hot" : "warn"}>
                          {a.label} ↗
                        </em>
                      </a>
                    ))}
                  </div>
                );
              })
            : plans.map((x) => (
                <button
                  key={x.id}
                  aria-pressed={x === quote}
                  onClick={() => select(x.id)}
                >
                  {cover(x)}
                  <span>
                    <b>{x.summary.quoteStyleNo || x.quoteCode}</b>
                    <small>{x.summary.styleName}</small>
                    <em>{status(x)}</em>
                  </span>
                  <time>{day(x.summary.quoteDate)}</time>
                </button>
              ))}
          {!active &&
            !book.partial &&
            !gpsSearch.pending &&
            !gpsSearch.error && <p className="wf-empty">没有符合条件的记录</p>}
        </div>
      </aside>
      <div className="wf-content">
        {back}
        {tab === "订单" && focus && !current && (
          <p role={missingFocus && !book.partial?.orders ? "alert" : "status"}>
            {missingFocus
              ? book.partial?.orders
                ? "当前订单待读取"
                : "找不到对应订单，请核对访问权限。"
              : "当前订单不在筛选范围内。"}
            <button
              className="wn-link"
              onClick={() => go(followPath("", source))}
            >
              查看全部
            </button>
          </p>
        )}
        {tab === "订单" && current ? (
          <Case
            key={current.order.id}
            {...{ book, now, go, cover }}
            open={open}
            f={current}
            line={focus === current.order.id ? line : ""}
            batch={focus === current.order.id ? batch : ""}
            read={read}
          />
        ) : tab === "报价" && quote ? (
          <div className="wf-story">
            {cover(quote)}
            <div>
              <Badge>{status(quote)}</Badge>
              <h1>
                {quote.summary.quoteStyleNo}　{quote.summary.styleName}
              </h1>
              <p>
                {quote.summary.brandName} · {quote.quoteCode} ·{" "}
                {quote.summary.revisionLabel}
              </p>
              <button className="wn-btn solid" onClick={() => go(qurl(quote))}>
                打开报价 <ArrowUpRight />
              </button>
              <h3>报价方案</h3>
              {quote.plans?.map((p, i) => (
                <p key={i}>
                  {p.name}　目标价{" "}
                  {p.target === null ? "待填写" : "¥" + p.target}
                </p>
              ))}
              {!quote.plans?.length && (
                <p>{quote.summary.priceVersionCount} 个版本</p>
              )}
              {!book.partial?.orders && can("order.view") && (
                <>
                  <h3>实际采用的订单</h3>
                  {all
                    .filter((f) => f.quote?.id === quote.id)
                    .map((f) => (
                      <button
                        key={f.order.id}
                        className="wf-related"
                        onClick={() => {
                          find("");
                          change("订单");
                          choose("全部订单");
                          selectOrder(f.order.id);
                        }}
                      >
                        {f.order.salesContractNo || f.order.orderNo} ·{" "}
                        {units(f.order.quantity)} 件 <ChevronRight />
                      </button>
                    ))}
                  {!all.some((f) => f.quote?.id === quote.id) && (
                    <p>暂无采用记录</p>
                  )}
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="wf-empty">
            {book.partial ? "列表尚未读全" : "切换筛选范围或搜索记录"}
          </div>
        )}
      </div>
    </div>
  );
}
function Case({
  f,
  book,
  now,
  open,
  go,
  cover,
  line,
  batch,
  read,
}: Options & { f: FollowOrder; line: string; batch: string; read: boolean }) {
  const { hasPermission: can } = useServerSession();
  const o = f.order,
    write = !book.partial && read && can("style_progress.edit") && !blocked(o);
  const [view, set] = useState(batch ? "出运" : "物料");
  const [row, pick] = useState(line);
  const [copied, copy] = useState("");
  const [fallback, show] = useState(false);
  const attention = f.attention;
  const left =
    attention?.items.filter(
      (i) => !i.arrived && f.lines.some((l) => l.id === i.line),
    ) || [];
  const gps = useGps();
  const linked = gps?.index.get(o.id);
  const source = sourceOf(useSearchParams());
  const switchSource = (on: boolean) =>
    go(followPath(o.id, on ? "gps" : "manual"));
  const active = !!gps && (source ? source === "gps" : !gps.data || !!linked);
  const summary =
    followText(f, now) +
    (linked && gps?.data ? "\n" + gpsText(linked, gps.data.day,gps.data.direct) : "");
  const openBatch = (b: Batch) =>
    open({ kind: !write ? "view" : !b.eta ? "eta" : "arrive", batch: b });
  const links = [
    ["物料", f.lines.length],
    ["出运", f.batches.length],
    ...(can("schedule.view") ? [["排单备料", -1]] : []),
  ] as [string, number][];
  const hint = attention
    ? attention.eta
      ? attention.eta < now
        ? "到厂逾期 " + distance(attention.eta, now) + " 天"
        : "今日预计到厂"
      : "待补预计到厂日"
    : "";
  const only = (k: "materials" | "transit") =>
    go(
      k === "transit" && book.edition?.direct
        ? spacePath("ship", o.id, "", "manual")
        : "/" + k + "?order=" + encodeURIComponent(o.id) + (gps ? "&source=manual" : ""),
    );
  const mark = f.lines.filter((l) => flag(l) === "入库满足").length;
  return (
    <>
      <div className="wf-summary">
        {cover(f.quote)}
        <div className="wf-title">
          <div>
            <b>{o.styleNo || o.orderNo}</b>
            <span>{f.quote?.summary.styleName || o.brandName}</span>
          </div>
          <small>
            {o.salesContractNo || o.orderNo}　·　{units(o.quantity)} 件　·　
            {f.quote ? o.brandName : o.businessSource ? "已匹配" : "待匹配报价"}
          </small>
        </div>
        <div className="wf-tools">
          <button
            className="wn-btn"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(summary);
                copy(summary);
                setTimeout(() => copy(""), 2500);
              } catch {
                show(true);
              }
            }}
          >
            {copied === summary ? <Check /> : <Copy />}
            {copied === summary ? "已复制" : "复制进度"}
          </button>
          <button
            className="wn-btn solid"
            onClick={() => go(spacePath("orders", o.id, "", source))}
          >
            履约路径
            <ArrowUpRight />
          </button>
        </div>
      </div>
      <div className="wf-facts">
        <span>
          <CalendarDays />
          合同交期 <b>{o.contractDeliveryDate || "待核实"}</b>
        </span>
        {read && linked && active && !linked.failed ? (
          <>
            <span>
              <PackageOpen />
              自购待催 <b>{linked.chase} 行</b>
            </span>
            <span>
              <Truck />
              GPS 逾期待核 <b>{linked.late} 批</b>
            </span>
            <span>
              已记到厂{" "}
              <b>
                {linked.confirmed} / {linked.lines} 行
              </b>
              {linked.undated > 0 && "含 " + linked.undated + " 行无日期"}
            </span>
          </>
        ) : (
          read &&
          !active &&
          (!gps || f.lines.length > 0) && (
            <>
              <span>
                <PackageOpen />
                入库满足{" "}
                <b>
                  {mark} / {f.lines.filter((l) => l.supply !== "厂供").length}{" "}
                  行
                </b>
              </span>
              <span>
                <Truck />
                待到厂 <b>{f.due.length} 批</b>
              </span>
            </>
          )
        )}
        {f.quote && (
          <button onClick={() => go(qurl(f.quote!))}>
            关联报价
            <ArrowUpRight />
          </button>
        )}
      </div>
      {blocked(o) && <p>订单为只读状态，不能变更物料和出运。</p>}
      {read && gps && (
        <GpsSource active={active} choose={switchSource} orderId={o.id} />
      )}
      {read && gps?.data && !linked && !active && <GpsMissing />}
      {read && active ? (
        <GpsCase orderId={o.id} go={go} />
      ) : (
        read && (
          <>
            {attention && (
              <div className="wf-event" data-late={!!f.late.length}>
                <i>{f.late.length ? <AlertCircle /> : <Clock3 />}</i>
                <div>
                  <b>{hint}</b>
                  <button
                    onClick={() => open({ kind: "view", batch: attention })}
                  >
                    {attention.invoice} ↗
                  </button>
                  <p>
                    {left
                      .map((i) => {
                        const l = f.lines.find((l) => l.id === i.line)!;
                        return l.name + " " + units(i.amount) + l.unit;
                      })
                      .join("、")}{" "}
                    · {attention.mode} · {day(attention.departed)} 发运
                  </p>
                </div>
                <button
                  className="wf-action"
                  onClick={() => openBatch(attention)}
                >
                  {!write
                    ? "查看批次"
                    : attention.eta
                      ? "核对到厂"
                      : "补预计日"}
                  <ChevronRight />
                </button>
              </div>
            )}
            <div className="wf-tabs">
              {links.map(([k, n]) => (
                <button
                  key={k}
                  aria-pressed={view === k}
                  onClick={() => set(k)}
                >
                  {k}
                  {n >= 0 && count(n)}
                </button>
              ))}
              {write && view !== "排单备料" && (
                <button
                  className="wf-add"
                  onClick={() =>
                    open({
                      kind: view === "物料" ? "line" : "ship",
                      order: o.id,
                    })
                  }
                >
                  <Plus />
                  {view === "物料"
                    ? book.edition
                      ? "新增本站需求"
                      : "新增需求"
                    : "新建出运"}
                </button>
              )}
            </div>
            {view === "物料" ? (
              <>
                <div className="wf-grid">
                  <div className="wf-grid-row wf-head">
                    <span>物料 / 需求</span>
                    {["采购", "入库", "出库", "发运", "到厂"].map((s) => (
                      <span key={s}>{s}</span>
                    ))}
                    <span />
                  </div>
                  {f.lines.map((l) => (
                    <Flow
                      key={l.id}
                      {...{ l, write, open, book, now }}
                      active={row === l.id}
                      toggle={() => pick(row === l.id ? "" : l.id)}
                    />
                  ))}
                  {!f.lines.length && (
                    <div className="wf-empty">本单还没有物料需求</div>
                  )}
                </div>
                <div className="wf-footer">
                  <span>
                    采购待核或不足 {f.purchase.length} 行　·　入库待跟进{" "}
                    {f.inbound.length} 行
                  </span>
                  <button onClick={() => only("materials")}>
                    完整台账 <ArrowUpRight />
                  </button>
                </div>
              </>
            ) : view === "出运" ? (
              <div>
                {[...f.batches]
                  .sort(
                    (a, b) => Number(b.id === batch) - Number(a.id === batch),
                  )
                  .map((b) => {
                    const waiting = f.due.includes(b);
                    return (
                      <div
                        className="wf-batch"
                        key={b.id}
                        data-focus={b.id === batch}
                      >
                        <Truck />
                        <div>
                          <button
                            onClick={() => open({ kind: "view", batch: b })}
                          >
                            {b.invoice} <ArrowUpRight />
                          </button>
                          <small>
                            {b.mode} · {day(b.departed)} 发运 · 预计{" "}
                            {day(b.eta)} 到厂
                          </small>
                        </div>
                        <Badge
                          tone={
                            waiting
                              ? "yellow"
                              : stage(b, now) === "全部到厂"
                                ? "green"
                                : "indigo"
                          }
                        >
                          {stage(b, now)}
                        </Badge>
                        {waiting && write && (
                          <button
                            className="wn-btn"
                            onClick={() => openBatch(b)}
                          >
                            {b.eta ? "核对到厂" : "补预计日"}
                          </button>
                        )}
                      </div>
                    );
                  })}
                {!f.batches.length && (
                  <div className="wf-empty">尚无出运批次</div>
                )}
                <div className="wf-footer">
                  <button onClick={() => only("transit")}>
                    出运台账 <ArrowUpRight />
                  </button>
                </div>
              </div>
            ) : (
              <div className="wf-risk">
                <OrderRisk
                  id={o.id}
                  cargo={book}
                  allow={can("schedule.view")}
                />
              </div>
            )}
          </>
        )
      )}
      <Modal title="复制订单进度" open={fallback} onClose={() => show(false)}>
        <textarea
          aria-label="订单进度"
          readOnly
          rows={10}
          style={{ width: "100%" }}
          value={summary}
          onFocus={(e) => e.target.select()}
        />
      </Modal>
    </>
  );
}
function Flow({
  l,
  active,
  toggle,
  write,
  open,
  book,
  now,
}: {
  l: Line;
  active: boolean;
  toggle: () => void;
  write: boolean;
  open: Options["open"];
  book: Workbook;
  now: string;
}) {
  const docs =
    book.documents?.filter((d) => d.line === l.id && !d.voided_at) || [];
  const batches = book.shipments.filter((b) =>
    b.items.some((i) => i.line === l.id),
  );
  const issue = Number(l.staged) > 0;
  const actions = [
    ...(l.supply === "自购" ? ["purchase" as const] : []),
    "receive" as const,
    "issue" as const,
  ];
  const cells = [l.purchased, l.inbound, l.outbound, l.shipped, l.arrived];
  return (
    <div data-active={active}>
      <button className="wf-grid-row" aria-expanded={active} onClick={toggle}>
        <span>
          <b>{l.name}</b>
          <small>
            {units(l.demand)} {l.unit} · {l.variant || l.supply}
          </small>
          {l.supply !== "厂供" && Number(l.gap) > 0 && (
            <small className="wf-short">
              入库缺 {units(l.gap)} {l.unit}
            </small>
          )}
        </span>
        {cells.map((v, i) => {
          const exempt = i === 0 && l.supply !== "自购";
          const full =
            i === 0
              ? procurement(l) === "采购覆盖"
              : i === 1
                ? l.gap !== null && +l.gap <= 0
                : v !== null && covers(v, l.demand);
          return (
            <span
              key={i}
              data-level={
                exempt
                  ? "na"
                  : v === null
                    ? "none"
                    : full
                      ? "met"
                      : i < 2
                        ? "low"
                        : "part"
              }
            >
              <small>{["采购", "入库", "出库", "发运", "到厂"][i]}</small>
              {exempt ? l.supply : v === null ? "未登记" : units(v)}
              <i>
                <b
                  style={{
                    width:
                      !exempt && v
                        ? Math.min(100, (+v * 100) / +l.demand) + "%"
                        : "0%",
                  }}
                />
              </i>
            </span>
          );
        })}
        {active ? <ChevronDown /> : <ChevronRight />}
      </button>
      {active && (
        <div className="wf-more">
          <div>
            <b>{l.supplier || "供应商待核"}</b> · 库存 {units(l.stock)} · 可用{" "}
            {units(l.available)} {l.unit}
            {issue && " · 待发 " + units(l.staged) + l.unit}
            {Number(l.gap) > 0 && " · 入库还差 " + units(l.gap) + l.unit}
          </div>
          {write && (
            <div className="wf-tools">
              {actions.map((kind) => (
                <button
                  key={kind}
                  disabled={kind === "issue" && !(Number(l.available) > 0)}
                  className="wn-btn"
                  onClick={() => open({ kind, line: l })}
                >
                  {kind === "purchase"
                    ? "登记采购"
                    : kind === "receive"
                      ? "登记入库"
                      : "登记出库"}
                </button>
              ))}
              <button
                className="wn-btn"
                disabled={!issue && !(Number(l.available) > 0)}
                onClick={() => open({ kind: "ship", order: l.order_id })}
              >
                新建出运
              </button>
            </div>
          )}
          <div className="wf-docs">
            {docs.map((d) => (
              <span key={d.id}>
                {{ purchase: "采购", receive: "入库", issue: "出库" }[d.kind]}{" "}
                {d.reference} · {units(d.amount)} {l.unit}
                {d.expected && " · 预计到仓 " + d.expected}
              </span>
            ))}
            {batches.map((b) => (
              <button
                key={b.id}
                onClick={() => open({ kind: "view", batch: b })}
              >
                {b.invoice} · {stage(b, now)} ↗
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
