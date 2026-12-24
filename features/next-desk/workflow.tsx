"use client";
import { NextHeader } from "@/components/foundation/app-shell";
import { useState } from "react";
import { materialRange } from "./material-range";
import { useSearchParams } from "next/navigation";
import {
  ArrowUpRight,
  ChevronRight,
  Calculator,
  ClipboardList,
  ShoppingBag,
  Factory,
  Truck,
  ChartNoAxesCombined,
  X,
} from "lucide-react";
import { useServerSession } from "@/features/server-auth";
import { followOrders, units, ourl, blocked } from "./model";
import { Heading, Tools, Find, Options, type Context } from "./flow-tools";
import {
  stages,
  stageKeys,
  spacePath,
  followPath,
  sourceOf,
  type Space,
} from "./flow-model";
import { Pricing, Money } from "./commercial";
import { Buy, Logistics } from "./operations";
import { GpsWorkspace } from "./gps";
import { useGps } from "./gps-client";
import { Capacity, OrderPlan } from "./capacity";
import { Badge } from "./boards";

const icons = {
  pricing: Calculator,
  orders: ClipboardList,
  buy: ShoppingBag,
  make: Factory,
  ship: Truck,
  money: ChartNoAxesCombined,
};
export function Workflow(
  p: Omit<
    Context,
    "items" | "current" | "edit" | "read" | "schedule" | "finance" | "goStage"
  > & { space: Space },
) {
  const query = useSearchParams(),
    { book, go, space } = p;
  const { hasPermission: can } = useServerSession();
  const [showSteps, setShowSteps] = useState(false);
  const orders = can("order.view"),
    read = orders && can("style_progress.read"),
    edit = !book.partial && read && can("style_progress.edit"),
    schedule = orders && can("schedule.view"),
    finance = schedule && can("closing.view");
  const allowed = {
    pricing: can("quote.view"),
    orders,
    buy: read,
    make: schedule,
    ship: read,
    money: finance,
  };
  if (!allowed[space]) return <div role="alert">当前账号无权访问此工作区</div>;
  const id = query.get("focus") || "";
  const range = space === "buy" ? materialRange(book.edition, query) : null;
  const items = followOrders(book, p.now).filter(
    (f) => !range || range.has(f.order.id) || f.order.id === id,
  );
  const current = items.find((f) => f.order.id === id);
  const source = sourceOf(query);
  const goStage = (s: Space, order = id) => {
    const suffix =
      space === "buy" &&
      s === "buy" &&
      book.edition?.trialOrders &&
      query.get("materialRange") === "all"
        ? "&materialRange=all"
        : "";
    go(spacePath(s, order, "", source) + suffix);
  };
  const ctx = { ...p, items, current, edit, read, schedule, finance, goStage };
  // A shipment may contain other orders. Global purchasing, capacity and
  // finance order selections also require the complete order index.
  const needsIndex =
    book.partial?.orders &&
    ((id && !current) ||
      (!id && ["buy", "make", "ship", "money"].includes(space)));
  return (
    <div className="v5" data-space={space}>
      <NextHeader slot="views"><div className="v5-nav" data-space={space}>
        {space === "buy" && (
          <button
            type="button"
            className="v5-step-toggle"
            aria-expanded={showSteps}
            aria-controls="v5-workflow-steps"
            onClick={() => setShowSteps(!showSteps)}
          >
            订单流程 <ChevronRight aria-hidden="true" />
          </button>
        )}
        <nav id="v5-workflow-steps" aria-label="订单流程">
          {stageKeys
            .filter((k) => allowed[k])
            .map((k) => {
              const Icon = icons[k];
              return (
                <button
                  key={k}
                  aria-current={k === space ? "step" : undefined}
                  onClick={() => goStage(k)}
                >
                  <Icon />
                  {stages[k]}
                </button>
              );
            })}
        </nav>
      </div></NextHeader>
      <div className="wn-flow-filter">
        {orders && (
          <select
            aria-label="工作区订单范围"
            value={id}
            onChange={(e) => goStage(space, e.target.value)}
          >
            <option value="">{range ? "全部试用合同" : "全部订单"}</option>
            {id && !current && (
              <option value={id} disabled>
                {book.partial?.orders ? "当前订单待读取" : "当前订单不可见"}
              </option>
            )}
            {items.map(({ order: o }) => (
              <option key={o.id} value={o.id}>
                {o.styleNo} · {o.salesContractNo || o.orderNo}
              </option>
            ))}
          </select>
        )}
      </div>
      {needsIndex ? (
        <div className="v5-none">订单列表尚未读全</div>
      ) : id && !current ? (
        <div className="v5-none">
          该订单不存在或不可见{" "}
          <button className="wn-btn" onClick={() => goStage(space, "")}>
            查看全部
          </button>
        </div>
      ) : (
        <>
          {current && (
            <div className="v5-context">
              {p.cover(current.quote)}
              <b>{current.order.styleNo}</b>
              <span>
                {current.order.salesContractNo || current.order.orderNo}
              </span>
              <span>{units(current.order.quantity)} 件</span>
              <span>
                合同交期 {current.order.contractDeliveryDate || "待核实"}
              </span>
              <button onClick={() => go(followPath(id, source))}>
                跟单台 <ArrowUpRight />
              </button>
              <button
                aria-label="取消订单筛选"
                onClick={() => goStage(space, "")}
              >
                <X />
              </button>
            </div>
          )}
          {space === "pricing" ? (
            <Pricing {...ctx} quoteId={query.get("quote") || ""} />
          ) : space === "orders" ? (
            <Orders {...ctx} />
          ) : space === "buy" ? (
            <Buy {...ctx} />
          ) : space === "make" ? (
            <GpsWorkspace kind="schedule" go={go} orderId={id}>
              <Capacity {...ctx} />
            </GpsWorkspace>
          ) : space === "ship" && book.partial?.orders ? (
            <div className="v5-none">订单列表尚未读全</div>
          ) : space === "ship" ? (
            <GpsWorkspace kind="transit" go={go} orderId={id}>
              <Logistics {...ctx} />
            </GpsWorkspace>
          ) : !current && book.partial?.quotes ? (
            <div className="v5-none">报价列表尚未读全</div>
          ) : (
            <Money {...ctx} />
          )}
        </>
      )}
    </div>
  );
}
export function Orders({
  items,
  current,
  goStage,
  go,
  cover,
  schedule,
  read,
  finance,
  now,
  book,
}: Context) {
  const [search, set] = useState(""),
    [filter, choose] = useState("进行中");
  const gps = useGps();
  const { hasPermission: can } = useServerSession();
  const list = items.filter(
    (f) =>
      f.index.includes(search.trim().toLowerCase()) &&
      (filter === "全部" ||
        (!blocked(f.order) &&
          (filter === "进行中" ||
            (filter === "待关联"
              ? !f.order.businessSource
              : filter === "GPS 待核"
                ? !!gps?.index.get(f.order.id)?.needsCheck
                : filter === "待备料"
                  ? f.inbound.length > 0
                  : !!f.attention)))),
  );
  const o = current?.order;
  const source =
    sourceOf(useSearchParams()) !== "manual" && o && gps?.index.get(o.id);
  return (
    <>
      <Heading title={current ? "本单履约路径" : "交付清单"}>
        <button className="wn-btn" onClick={() => go("/order-center")}>
          订单管理与导入 <ArrowUpRight />
        </button>
      </Heading>
      {current && o ? (
        <div className="v5-split">
          <article className="v5-panel">
            <div className="v5-head">
              <h2>
                {o.brandName} · {o.styleNo}
              </h2>
              <button className="wn-btn solid" onClick={() => go(ourl(o))}>
                管理订单 <ArrowUpRight />
              </button>
            </div>
            <div className="v5-steps">
              {stageKeys
                .filter(
                  (k) =>
                    k !== "orders" &&
                    (k === "pricing"
                      ? can("quote.view")
                      : k === "make"
                        ? schedule
                        : k === "money"
                          ? finance
                          : read),
                )
                .map((k) => {
                  const pendingQuote =
                    k === "pricing" && !current.quote && book.partial?.quotes;
                  const text =
                    source && k === "buy"
                      ? (book.edition?.direct?"艾诺科 · ":"Cargo-GPS · ") +
                        source.items +
                        " 行物料 · " +
                        source.chase +
                        " 行待催"
                      : source && k === "ship"
                        ? (book.edition?.direct?"艾诺科 · ":"Cargo-GPS · ") +
                          source.batches +
                          " 批 · " +
                          source.late +
                          " 批逾期待核"
                        : pendingQuote
                          ? "报价列表尚未读全"
                          : k === "pricing"
                            ? current.quote
                              ? current.quote.quoteCode
                              : o.businessSource
                                ? "核对成交来源"
                                : "尚未关联，进入订单管理匹配"
                            : k === "buy"
                              ? current.lines.length
                                ? current.purchase.length +
                                  " 行待核或不足 · " +
                                  current.inbound.length +
                                  " 行入库待跟进"
                                : gps
                                  ? "暂无手工需求"
                                  : "尚无需求"
                              : k === "ship"
                                ? (gps ? "手工台账 · " : "") +
                                  current.batches.length +
                                  " 个批次 · " +
                                  current.due.length +
                                  " 批待到厂"
                                : k === "money"
                                  ? "按采用版本核算毛利、核对关账月份"
                                  : "检查生产组、交期与备料";
                  const Icon = icons[k];
                  return (
                    <button
                      key={k}
                      disabled={pendingQuote}
                      onClick={() =>
                        k === "pricing" && !current.quote
                          ? go(ourl(o))
                          : goStage(k)
                      }
                    >
                      <i>
                        <Icon />
                      </i>
                      <b>{stages[k]}</b>
                      <span>{text}</span>
                      <ChevronRight />
                    </button>
                  );
                })}
            </div>
          </article>
          <article className="v5-panel">
            <h2>生产与交货</h2>
            {schedule ? (
              <OrderPlan {...{ o, now, book, go }} />
            ) : (
              <p>无排单查看权限</p>
            )}
          </article>
        </div>
      ) : (
        <article className="v5-panel">
          <Tools>
            <Options
              items={[
                "进行中",
                "待关联",
                ...(read ? ["待备料", "到厂待核"] : []),
                ...(gps?.data ? ["GPS 待核"] : []),
                "全部",
              ]}
              value={filter}
              set={choose}
            />
            <Find
              value={search}
              set={set}
              placeholder="款号、合同、物料、供应商"
            />
          </Tools>
          <div className="v5-orders">
            {list.map((f) => {
              const o = f.order;
              const linked = gps?.index.get(o.id);
              return (
                <button key={o.id} onClick={() => goStage("orders", o.id)}>
                  {cover(f.quote)}
                  <span>
                    <b>{o.styleNo}</b>
                    <small>{o.salesContractNo || o.orderNo}</small>
                  </span>
                  <span>
                    <b>{units(o.quantity)} 件</b>
                    <small>{o.brandName}</small>
                  </span>
                  <span>
                    <b>{o.contractDeliveryDate || "待核实"}</b>
                    <small>合同交期</small>
                  </span>
                  {read && linked && !f.lines.length ? (
                    <div className="v5-track">
                      <span>{book.edition?.direct?"艾诺科":"Cargo-GPS"}</span>
                      <span>物料 {linked.items}</span>
                      <span>出运 {linked.batches} 批</span>
                      <span>
                        到厂记录 {linked.confirmed}/{linked.lines} 行
                      </span>
                    </div>
                  ) : (
                    read && (
                      <div className="v5-track">
                        {["采购", "入库", "发运", "到厂"].map((s, i) => {
                          const lines = f.lines.filter(
                            (l) =>
                              l.supply !== "厂供" &&
                              (i !== 0 || l.supply === "自购"),
                          );
                          const n = lines.filter((l) =>
                            i === 0
                              ? l.purchase_gap !== null && +l.purchase_gap <= 0
                              : i === 1
                                ? l.gap !== null && +l.gap <= 0
                                : i === 2
                                  ? +l.shipped > 0
                                  : Number(l.arrived) > 0,
                          ).length;
                          return (
                            <span key={s}>
                              <i
                                data-state={
                                  !n
                                    ? "empty"
                                    : n === lines.length
                                      ? "full"
                                      : "partial"
                                }
                              />
                              {s} {lines.length ? n + "/" + lines.length : "—"}
                            </span>
                          );
                        })}
                      </div>
                    )
                  )}
                  <Badge tone={f.rank < 5 ? "yellow" : "indigo"}>
                    {f.label}
                  </Badge>
                  <ChevronRight />
                </button>
              );
            })}
            {!list.length && !book.partial && (
              <div className="v5-none">没有匹配订单</div>
            )}
          </div>
          {read && (
            <small>
              {gps && !book.edition?.direct && "Cargo-GPS 显示快照原行数，含历史无日期到厂。手工台账"}
              按物料行统计。采购、入库显示覆盖需求的行数，发运、到厂显示已有记录的行数。厂供单列。
            </small>
          )}
        </article>
      )}
    </>
  );
}
