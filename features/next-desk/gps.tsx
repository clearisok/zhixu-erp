"use client";
import { buildInfo } from "../runtime/build-info";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, CalendarDays, FileDown } from "lucide-react";
import { TransitFilters, useTransitExpiry } from "./transit-calendar";
import { arrivalWindow } from "./transit-model";
import { useSearchParams } from "next/navigation";
import type {
  GpsOverview,
  GpsOrderSummary,
  GpsFilter,
  GpsMaterials,
  GpsDetail,
  GpsSchedule,
} from "../../server/cargo/gps-view";
import { useServerSession } from "@/features/server-auth";
import { columns, units } from "./model";
import { followPath, sourceOf } from "./flow-model";
import { exportRows } from "./data";
import { Badge } from "./boards";
import { TrackingTable, TrackingFilters } from "./material-tracking";
import { LiveMaterials, showLiveMaterials } from "./live-materials";
import { materialRange } from "./material-range";
import { FreightDialog, type FreightDraft } from "./freight-dialog";
import { factoryProgress, freightFilters, freightRows } from "./freight-model";
import { BatchArrival, type ArrivalDraft } from "./batch-arrival";
import { ShipmentMerge, type MergeDraft } from "./shipment-merge";
import { ShipmentReviewDialog, type ReviewDraft } from "./shipment-review";
import { ShipmentItemsDialog } from "./shipment-items";
import { GpsDrawer, type PickGps } from "./gps-details";
import {
  amount,
  filters,
  rateText,
  lineTitle,
  materialState,
  mode,
  pendingReason,
  range,
  arrivalLabel,
  reviewLabel,
  shipmentTitle,
  shipmentFields,
  shipmentMatches,
  compareShipments,
} from "./gps-model";
import {
  GpsPending,
  GpsPager,
  GpsMissing,
  GpsSource,
  GpsTable,
  useGps,
  useGpsQuery,
  type GpsKind,
  type GpsNav,
} from "./gps-client";

type ViewProps = GpsNav & {
  pick: (p: PickGps) => void;
  overview: GpsOverview;
  index: Map<string, GpsOrderSummary>;
  order?: GpsOrderSummary;
};
const size = 25;
const scope = (id: string) => (id ? "?orderId=" + encodeURIComponent(id) : "");
export function SearchBox({
  value,
  placeholder,
  set,
}: {
  value: string;
  placeholder: string;
  set: (q: string) => void;
}) {
  return (
    <input
      type="search"
      className="wg-input"
      aria-label={placeholder}
      placeholder={placeholder}
      value={value}
      maxLength={160}
      onChange={(e) => set(e.target.value)}
    />
  );
}
function OrderLink({
  id,
  go,
  index,
}: { id: string } & Pick<ViewProps, "index" | "go">) {
  const row = index.get(id);
  return row ? (
    <button className="wn-link" onClick={() => go(followPath(id, "gps"))}>
      {row.contract}
      <ArrowUpRight />
    </button>
  ) : (
    "合同待核"
  );
}
function Materials({ orderId, order, index, overview, go, pick }: ViewProps) {
  const query = useSearchParams();
  const risk = query.get("gpsRisk");
  const edition = useGps()?.edition;
  const [filter, choose] = useState<GpsFilter>(
    orderId && (risk === "chase" || risk === "check") ? risk : "all",
  );
  const [q, find] = useState("");
  const [start, page] = useState(0);
  const params = new URLSearchParams({
    q,
    filter,
    offset: String(start),
    limit: String(size),
  });
  if (orderId) params.set("orderId", orderId);
  if (!orderId && edition?.trialOrders && query.get("materialRange") === "all")
    params.set("range", "all");
  const tracking = !!edition?.materialSync;
  if (tracking) params.set("view", "tracking");
  const req = useGpsQuery<GpsMaterials>("/materials?" + params, q ? 180 : 0);
  const data = req.data;
  if (orderId && data?.rows.some((line) => line.orderId !== orderId))
    return <GpsPending retry={req.retry} error="返回物料与当前合同不一致" />;
  const scope = order ? [order] : overview.orders;
  const counts = [
    ["all", "物料", scope.reduce((n, o) => n + o.items, 0)],
    ["chase", "自购待催", scope.reduce((n, o) => n + o.chase, 0)],
    ["check", "待核对", scope.reduce((n, o) => n + o.needsCheck, 0)],
  ] as const;
  const set = (f: GpsFilter) => {
    page(0);
    choose(f);
  };
  return (
    <>
      {!order && !tracking && (
        <div className="wg-metrics" role="group" aria-label="物料关注项">
          {counts.map(([k, label, n]) => (
            <button key={k} aria-pressed={filter === k} onClick={() => set(k)}>
              {label} <b>{units(n)}</b>
            </button>
          ))}
        </div>
      )}
      <div className={tracking ? "wg-row wg-track-tools" : "wg-row"}>
        {tracking && (
          <TrackingFilters<GpsFilter>
            active={filter}
            select={set}
            choices={[
              ["all", "全部", data?.counts?.all ?? 0],
              ["chase", "自购待催", data?.counts?.chase ?? 0],
              ["follow", "差额待跟进", data?.counts?.follow ?? 0],
              ["transit", "到厂待确认", data?.counts?.transit ?? 0],
              ["check", "待核对", data?.counts?.check ?? 0],
            ]}
          />
        )}
        <select
          aria-label="筛选来源物料"
          value={filter}
          onChange={(e) => set(e.target.value as GpsFilter)}
        >
          {Object.entries(filters)
            .filter(([k]) => tracking || k !== "follow")
            .map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
        </select>
        <SearchBox
          value={q}
          set={(v) => {
            page(0);
            find(v);
          }}
          placeholder="合同、款号、物料、供应商、单号"
        />
        {data && <small aria-live="polite">共 {units(data.total)} 行</small>}
      </div>
      {!data ? (
        <GpsPending {...req} />
      ) : (
        <>
          {tracking ? (
            <TrackingTable
              label={overview.direct?"艾诺科物料":"Cargo-GPS 物料"}
              rows={data.rows.map((d) => {
                const issue = pendingReason(d);
                const arrival =
                  !d.needsCheck &&
                  !d.excluded &&
                  d.dispatched &&
                  d.lines > d.confirmed;
                const follow =
                  !d.needsCheck &&
                  !d.excluded &&
                  !d.chase &&
                  !d.stocked &&
                  !d.dispatched &&
                  d.supply === "自购" &&
                  d.demandGap !== null &&
                  d.demandGap > 0;
                const state = arrival
                  ? "到厂待确认"
                  : follow
                    ? "差额待跟进"
                    : materialState(d);
                return {
                  id: d.id,
                  group: {
                    id: JSON.stringify([d.orderId, d.style]),
                    heading: (
                      <>
                        <OrderLink id={d.orderId} {...{ go, index }} />
                        {d.style && <span>款号 {d.style}</span>}
                      </>
                    ),
                  },
                  name: lineTitle(d),
                  info: [d.kind, d.supply, d.supplier]
                    .filter(Boolean)
                    .join(" · "),
                  open: () =>
                    pick({ type: "item", id: d.id, orderId: d.orderId }),
                  need:
                    amount(d.need) +
                    " " +
                    (d.unitConflict ? "单位冲突" : d.unit || "单位待核"),
                  purchase: amount(d.purchase),
                  inbound: amount(d.inbound),
                  gap: d.needsCheck ? null : d.demandGap,
                  outbound: amount(d.outbound),
                  sent: amount(d.sent),
                  arrival: d.lines ? (
                    <>
                      {d.confirmed} / {d.lines}
                      <small>
                        {d.undated
                          ? "含未填日期"
                          : d.confirmed === 0
                            ? "尚未登记"
                            : d.confirmed === d.lines
                              ? "已登记"
                              : "部分登记"}
                      </small>
                    </>
                  ) : (
                    "—"
                  ),
                  status: state,
                  tone:
                    d.needsCheck || d.chase
                      ? "yellow"
                      : arrival || d.excluded
                        ? "indigo"
                        : d.stocked || d.dispatched
                          ? "green"
                          : "indigo",
                  note:
                    issue ||
                    (arrival
                      ? "出运量已满足"
                      : (d.chase || follow) && d.rate !== null
                        ? "入库率 " + rateText(d.rate)
                        : ""),
                };
              })}
            />
          ) : (
            <GpsTable
              label={overview.direct?"艾诺科物料":"Cargo-GPS 物料"}
              columns={[
                ...(order ? [] : ["合同 / 款号"]),
                "物料 / 规格",
                "供料 / 供应商",
                "需求",
                "采购",
                "入库",
                "出库",
                "已出运",
                "进度",
              ]}
              rows={data.rows.map((d) => {
                const state = materialState(d);
                const note = pendingReason(d);
                return {
                  id: d.id,
                  cells: [
                    ...(order
                      ? []
                      : [
                          <div key="o">
                            <OrderLink id={d.orderId} {...{ go, index }} />
                            <small>{d.style}</small>
                          </div>,
                        ]),
                    <div key="i">
                      <button
                        className="wn-link"
                        onClick={() =>
                          pick({ type: "item", id: d.id, orderId: d.orderId })
                        }
                      >
                        {lineTitle(d)}
                      </button>
                      <small>
                        {[order && order.tracks > 1 && d.style, d.kind, note]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    </div>,
                    <div key="s">
                      {d.supply || "待核"}
                      <small>{d.supplier || "—"}</small>
                    </div>,
                    amount(d.need) +
                      " " +
                      (d.unitConflict ? "单位冲突" : d.unit || "单位待核"),
                    amount(d.purchase),
                    amount(d.inbound),
                    amount(d.outbound),
                    amount(d.sent),
                    <div key="r">
                      <Badge
                        tone={
                          d.excluded
                            ? "indigo"
                            : d.needsCheck || d.chase
                              ? "yellow"
                              : d.stocked || d.dispatched
                                ? "green"
                                : "indigo"
                        }
                      >
                        {state}
                      </Badge>
                      {!!d.lines && (
                        <small>
                          到厂记录 {d.confirmed}/{d.lines}
                          {d.undated ? " · 含无日期" : ""}
                        </small>
                      )}
                    </div>,
                  ],
                };
              })}
            />
          )}
          <GpsPager total={data.total} start={start} size={size} set={page} />
        </>
      )}
    </>
  );
}

function Shipments({ go, orderId, order, index, overview, pick }: ViewProps) {
  const req = useGpsQuery<GpsDetail>(orderId ? "/order" + scope(orderId) : null);
  const ctx = useGps();
  const freightEnabled = !!(ctx?.ledger && overview.direct && overview.freight);
  const [freight, setFreight] = useState<FreightDraft>();
  const [checked, check] = useState<Record<string, string>>({});
  const [freightNotice, report] = useState("");
  const [draft, setDraft] = useState<ArrivalDraft>();
  const [merge, setMerge] = useState<MergeDraft>();
  const [review, setReview] = useState<ReviewDraft>();
  const [merged, setMerged] = useState("");
  const [reviewed, setReviewed] = useState<{ group: string; message: string }>();
  const reviewedBatch = reviewed && overview.shipments.find((b) => b.id === reviewed.group);
  const [itemsBatch, showItems] = useState<{
    batch: GpsOverview["shipments"][number];
    capturedAt: string;
    transitRevision?: string;
    whole?: boolean;
  }>();
  const calendar = overview.direct && !orderId && ctx?.ledger ? overview.calendar : undefined;
  const [showDates, toggle] = useState(false);
  const active = showDates ? calendar : undefined;
  const stale = useTransitExpiry(calendar);
  const [selected, selectDate] = useState("today");
  const [dateOffset, datePage] = useState(0);
  const [ticket, inspect] = useState<PickGps>();
  const [saved, notice] = useState("");
  const result = useRef<HTMLDivElement>(null);
  const receipt =
    saved &&
    overview.shipments.find((row) => row.id === saved && (row.confirmed || overview.freight?.[saved]?.last));
  const receiptId = receipt && receipt.id;
  useEffect(() => {
    if (receiptId) result.current?.focus({ preventScroll: true });
  }, [receiptId]);
  function openTicket(id: string) {
    const batch = overview.shipments.find((b) => b.id === id);
    if (active || (overview.direct && ctx?.ledger && batch && reviewLabel(batch)))
      inspect({ type: "shipment", id, orderId, transitRevision: active?.revision });
    else pick({ type: "shipment", id, orderId });
  }
  function openReview(batch: GpsOverview["shipments"][number]) {
    setReviewed(undefined);
    setReview({
      batch,
      capturedAt: overview.capturedAt,
      transitRevision: active?.revision,
      decisionVersion: overview.decisions?.[batch.id]?.version,
    });
  }
  function changeDate(key: string) {
    selectDate(key);
    datePage(0);
    notice("");
    setReviewed(undefined);
  }
  function openFreight(ids: string[], portOnly = false) {
    const tickets = ids.map((id) => {
      const batch = overview.shipments.find((s) => s.id === id)!;
      return {
        batch,
        option: overview.freight![id],
        contracts: batch.orderIds.map((k) => index.get(k)!.contract).sort(),
      };
    });
    report("");
    setFreight({ tickets, capturedAt: overview.capturedAt, transitRevision: active?.revision, portOnly });
  }
  function arrival(s: GpsOverview["shipments"][number]) {
    if (!overview.direct || !ctx?.ledger) return arrivalAction(s);
    if (active && stale) return <small key="arrival">请刷新快照</small>;
    // An order can show only a subset of this ticket. Actions cover the whole ticket.
    const batch = orderId ? overview.shipments.find((b) => b.id === s.id) : s;
    if (!batch || (orderId && req.data?.capturedAt !== overview.capturedAt))
      return <small key="arrival">批次已变更，请刷新</small>;
    const decision = overview.decisions?.[batch.id];
    if (overview.decisions && !decision && (batch.unresolved || batch.mergeConflict || batch.expressConflict))
      return <small key="arrival">合同范围待核，请核实归属后刷新</small>;
    const option = overview.arrivals?.[batch.id];
    const label = decision && !batch.checkCount && !batch.removedCount ? decision.label : reviewLabel(batch);
    if (freightEnabled) {
      const o = overview.freight?.[batch.id];
      const locked = !!(o?.port || o?.last);
      const legacy = !o && (batch.confirmed || batch.arrivalSource);
      const extra = decision?.allowMerge && !locked && batch.unresolved === "pending";
      const sameShip = o?.voyage && voyages.get(o.voyage);
      return (
        <div key="arrival" className="wg-freight-cell">
          {o?.port && <span>{o.port} 到港</span>}
          {sameShip && sameShip.length > 1 && (
            <details>
              <summary>同船 {sameShip.length} 票</summary>
              {sameShip.map((b) => (
                <small key={b.id}>{shipmentTitle(b)}</small>
              ))}
            </details>
          )}
          {o?.last && (
            <span>
              {o.last} {o.complete < batch.lines ? "最近到厂" : "到厂"}
            </span>
          )}
          {!!o?.held && (
            <button
              className="wn-link"
              onClick={() => showItems({ batch, capturedAt: overview.capturedAt, whole: true })}
            >
              到厂数量待核（{o.held}）
            </button>
          )}
          {o?.historical && !o.last && batch.arrivalSource === "eta" && (
            <small>{batch.arrivals[0]} 按预计日补录</small>
          )}
          {o?.signature ? (
            <button className="wn-link" aria-haspopup="dialog" onClick={() => openFreight([batch.id])}>
              {o.last ? "继续登记到厂" : o.canPort ? "登记到货" : "确认到厂"}
            </button>
          ) : legacy ? (
            arrivalAction(batch)
          ) : o?.reason ? (
            <small>{o.reason}</small>
          ) : !o ? (
            <small>合同范围待核，请刷新</small>
          ) : null}
          {(label || extra) && (
            <details>
              <summary>
                {batch.unresolved === "undeclared-express" && !locked ? "独立快递 / 核对" : "单据核对"}
              </summary>
              {extra && arrivalAction(batch)}
              {label && (
                <button className="wn-link" aria-haspopup="dialog" onClick={() => openReview(batch)}>
                  {label}
                </button>
              )}
              {decision?.result && <small>{decision.result}</small>}
            </details>
          )}
        </div>
      );
    }
    const primary = decision
      ? batch.confirmed || decision.allowMerge || (option && "signature" in option)
        ? arrivalAction(s)
        : null
      : batch.phase === "待出库" || (batch.checkCount && !batch.confirmed)
        ? null
        : arrivalAction(s);
    if (!label) return primary ?? "—";
    return (
      <div key="arrival" className="wg-review-actions">
        {primary}
        <button className="wn-link" aria-haspopup="dialog" onClick={() => openReview(batch)}>
          {label}
        </button>
        {decision?.result && <small>{decision.result}</small>}
      </div>
    );
  }
  function arrivalAction(s: GpsOverview["shipments"][number]) {
    if (s.arrivalSource)
      return (
        <div key="arrival">
          {s.arrivals[0]}
          <small>{arrivalLabel(s.arrivalSource)}</small>
        </div>
      );
    if (!overview.direct || !ctx?.ledger || s.confirmed)
      return range(s.arrivals) || (s.undated ? "未录日期" : "—");
    if (s.expressConflict) return <small key="arrival">快递归属待复核</small>;
    if (s.mergeConflict) return <small key="arrival">归并待复核</small>;
    if (s.unresolved === "pending") {
      if (!overview.arrivals) return <small key="arrival">无归并权限</small>;
      const source = overview.shipments.find((b) => b.id === s.id);
      if (source?.unresolved !== "pending") return <small key="arrival">批次已变更</small>;
      if (source.removedCount) return <small key="arrival">归并前需恢复已移出物料</small>;
      return (
        <button
          key="arrival"
          className="wn-link"
          onClick={() => {
            setMerged("");
            setMerge({ batch: source, capturedAt: overview.capturedAt });
          }}
        >
          归并发票
        </button>
      );
    }
    if (s.unresolved) return <small key="arrival">待归批</small>;
    const option = overview.arrivals?.[s.id];
    const batch = overview.shipments.find((b) => b.id === s.id);
    if (!overview.arrivals) return <small key="arrival">无登记权限</small>;
    if (!batch || !option || "reason" in option)
      return <small key="arrival">{option && "reason" in option ? option.reason : "批次已变更"}</small>;
    return (
      <button
        key="arrival"
        className="wn-link"
        onClick={() =>
          setDraft({
            transitRevision: active?.revision,
            batch,
            ...option,
            contracts: batch.orderIds.map((id) => index.get(id)!.contract).sort(),
          })
        }
      >
        确认到厂
      </button>
    );
  }
  const risk = useSearchParams().get("gpsRisk");
  const [q, find] = useState(""),
    [filter, choose] = useState(
      orderId && risk === "late"
        ? "逾期待核实"
        : orderId && risk === "review"
          ? freightEnabled
            ? "单据核对"
            : overview.direct
              ? "需跟进"
              : "待复核"
          : freightEnabled
            ? "待到货"
            : "全部批次",
    );
  const [offset, page] = useState(0);
  const [busy, lock] = useState(false),
    [error, fail] = useState("");
  const rows = orderId ? req.data?.shipments : overview.shipments;
  if (orderId && req.data && req.data.order.id !== orderId)
    return <GpsPending retry={req.retry} error="返回批次与当前合同不一致" />;
  if (!rows) return <GpsPending {...req} />;
  const actions = ["逾期待核实", "待核对", "待复核", "待补时效", "今日预计", "部分到厂"];
  const flow = freightEnabled ? freightRows(rows, overview) : undefined;
  const voyages = new Map<string, typeof overview.shipments>();
  if (flow)
    for (const b of overview.shipments) {
      const id = overview.freight?.[b.id]?.voyage;
      if (id) {
        const group = voyages.get(id) ?? [];
        group.push(b);
        voyages.set(id, group);
      }
    }
  const ids = Object.keys(checked);
  const mismatch = !!(orderId && overview.capturedAt !== req.data?.capturedAt);
  const invalidSelection =
    mismatch ||
    ids.some((id) => overview.freight?.[id]?.signature !== checked[id] || !rows.some((b) => b.id === id));
  const searched = rows.filter((s) => shipmentMatches(s, index, q));
  const dates = active && arrivalWindow(searched, active, overview.day, selected);
  const list =
    dates?.list ??
    (flow
      ? searched.filter((b) => flow.matches(b, filter))
      : searched.filter(
          (s) =>
            filter === "全部批次" ||
            (filter === "需跟进"
              ? actions.includes(s.phase)
              : filter === s.phase || (!overview.direct && filter === "待复核" && s.reviewLines > 0)),
        ));
  if (overview.direct) list.sort(flow?.compare ?? compareShipments);
  const start = Math.min(active ? dateOffset : offset, Math.max(0, Math.ceil(list.length / size) - 1) * size);
  const current = ticket && rows.find((r) => r.id === ticket.id);
  const mergedTarget = merged && rows.find((r) => r.invoices.includes(merged));
  const conflicts = list.filter((s) => s.unresolved === "ambiguous").length;
  const unreported = list.filter((s) => s.unresolved && s.unresolved !== "ambiguous").length;
  async function download() {
    lock(true);
    fail("");
    try {
      await exportRows((overview.direct ? "艾诺科出运 " : "Cargo-GPS 出运 ") + overview.day, [
        overview.direct
          ? [
              "发票号 / 快递批次",
              ...columns.slice(1),
              "原发票号",
              "到厂依据",
              ...(flow ? ["到港日", "最近到厂日", "到货状态", "到厂进度", "到厂数量待核行数"] : []),
            ]
          : columns,
        ...list.map((s) => {
          const fields = shipmentFields(s);
          if (!overview.direct) return fields;
          const f = flow?.get(s);
          if (f && s.arrivalSource === "eta") {
            fields[5] = 0;
            fields[7] = "";
          }
          return [
            ...fields,
            s.originals?.join(" / ") || "",
            arrivalLabel(s.arrivalSource),
            ...(f
              ? [
                  f.o?.port || "",
                  f.o?.last || (s.arrivalSource === "eta" ? "" : s.arrivals.at(-1) || ""),
                  f.status,
                  factoryProgress(s),
                  f.o?.held ?? 0,
                ]
              : []),
          ];
        }),
      ]);
    } catch {
      fail("出运导出失败，请重试");
    } finally {
      lock(false);
    }
  }
  return (
    <>
      <div className="wg-row">
        {!active && (
          <select
            aria-label="筛选来源批次"
            value={filter}
            onChange={(e) => {
              choose(e.target.value);
              page(0);
              setReviewed(undefined);
            }}
          >
            {flow
              ? [...new Set([...freightFilters, "逾期待核实", "今日预计", filter])].map((k) => (
                  <option key={k} value={k}>
                    {k} · {rows.filter((b) => flow.matches(b, k)).length}
                  </option>
                ))
              : [...new Set(["全部批次", "需跟进", ...rows.map((s) => s.phase), filter])].map((k) => (
                  <option key={k} value={k}>
                    {k}
                    {k === "需跟进" ? " · " + rows.filter((s) => actions.includes(s.phase)).length : ""}
                  </option>
                ))}
          </select>
        )}
        {calendar && (
          <button
            className="wn-btn wg-arrival-toggle"
            aria-pressed={!!active}
            onClick={() => {
              toggle(!active);
              notice("");
              setMerged("");
              setReviewed(undefined);
            }}
          >
            <CalendarDays />
            到厂日历
          </button>
        )}
        <SearchBox
          value={q}
          set={(v) => {
            find(v);
            page(0);
            datePage(0);
            notice("");
            setReviewed(undefined);
          }}
          placeholder="发票、合同、款号、运输方式"
        />
        <small aria-live="polite">
          {flow ? (
            "共 " + list.length + " 批"
          ) : (
            <>
              共 {list.length - conflicts - unreported} 批{unreported ? " · " + unreported + " 组未报关" : ""}
              {conflicts ? " · " + conflicts + " 组跨票待核" : ""}
            </>
          )}
        </small>
        <button className="wn-btn" disabled={!list.length || busy} onClick={download}>
          <FileDown /> {busy ? "正在导出" : "导出筛选结果"}
        </button>
      </div>
      {flow && ids.length > 0 && (
        <div className="wg-arrival-result wg-voyage-actions">
          <button
            className="wn-btn solid"
            disabled={invalidSelection || !!(active && stale)}
            onClick={() => openFreight(ids, true)}
          >
            同船登记到港（{ids.length}）
          </button>
          <button className="wn-link" onClick={() => check({})}>
            清除勾选
          </button>
          {invalidSelection && <span role="alert">批次已变更，请重新勾选</span>}
        </div>
      )}
      {freightNotice && (
        <div className="wg-arrival-result" role="status">
          {freightNotice}
        </div>
      )}
      {active && dates && (
        <TransitFilters
          day={overview.day}
          calendar={active}
          rows={rows}
          count={dates.count}
          choose={changeDate}
          {...{ selected, stale, go }}
        />
      )}
      {receipt && (
        <div role="status" tabIndex={-1} ref={result} className="wg-arrival-result">
          {shipmentTitle(receipt)} 已登记到厂 · {receipt.lines} 行
          <button className="wn-link" onClick={() => pick({ type: "shipment", orderId, id: receipt.id })}>
            查看记录
          </button>
        </div>
      )}
      {merged && (
        <div role="status" className="wg-arrival-result">
          已归入 {merged}
          {mergedTarget && (
            <button
              className="wn-link"
              onClick={() => inspect({ type: "shipment", id: mergedTarget.id, orderId })}
            >
              查看目标票
            </button>
          )}
        </div>
      )}
      {reviewed && (
        <div role="status" className="wg-arrival-result">
          {reviewed.message}
          {reviewedBatch?.independentWaybill &&
            !reviewedBatch.confirmed &&
            !flow &&
            arrivalAction(reviewedBatch)}
          {reviewedBatch?.hasActions && !list.some((s) => s.id === reviewed.group) && (
            <button className="wn-link" aria-haspopup="dialog" onClick={() => openReview(reviewedBatch)}>
              查看本票记录
            </button>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {active && !list.length ? (
        <div className="wg-pending" role="status">
          {q.trim() ? "没有符合搜索条件的批次" : "当前范围暂无待到厂批次"}
          {q.trim() ? (
            <button
              className="wn-link"
              onClick={() => {
                find("");
                page(0);
                datePage(0);
              }}
            >
              清除搜索
            </button>
          ) : (
            selected !== "today" && (
              <button className="wn-link" onClick={() => changeDate("today")}>
                回到今天
              </button>
            )
          )}
        </div>
      ) : (
        <GpsTable
          key={overview.direct && ctx?.ledger ? (active ? selected : filter) + start : undefined}
          label={overview.direct ? "艾诺科出运" : "Cargo-GPS 出运"}
          columns={[
            overview.direct ? "发票号 / 快递批次" : "报关发票号",
            overview.direct ? "最晚出库日" : "出库日",
            "运输方式",
            ...(order ? [] : ["关联合同"]),
            ...(overview.direct ? ["关联物料"] : []),
            flow ? "到厂 / 分配" : "已记到厂 / 分配",
            "预计到厂",
            flow ? "到港 / 到厂" : "实际到厂",
            flow ? "到货状态" : "快照状态",
          ]}
          rows={list.slice(start, start + size).map((s) => ({
            id: s.id,
            cells: [
              <div key="invoice">
                <div className={flow ? "wg-freight-invoice" : undefined}>
                  {flow?.get(s).o?.batchPort && !mismatch && !(active && stale) && (
                    <input
                      type="checkbox"
                      aria-label={"同船到港 " + shipmentTitle(s)}
                      disabled={!checked[s.id] && ids.length >= 100}
                      checked={!!checked[s.id]}
                      onChange={(e) => {
                        const next = { ...checked };
                        if (e.target.checked) next[s.id] = flow.get(s).o!.signature!;
                        else delete next[s.id];
                        check(next);
                      }}
                    />
                  )}
                  <button className="wn-link" onClick={() => openTicket(s.id)}>
                    {shipmentTitle(s)}
                  </button>
                </div>
                {s.expressByDay && <small>按出库日归批</small>}
                {!!s.mergedIssues?.length && <small>含人工归并</small>}
                {s.unassignedIssue ? (
                  <small>{s.unassignedIssue}</small>
                ) : (
                  !!s.unmatched && <small>{s.unmatched} 行未匹配发票</small>
                )}
              </div>,
              s.day || "—",
              mode(s.mode),
              ...(order
                ? []
                : [
                    s.orderIds.length === 1 ? (
                      <OrderLink key="o" id={s.orderIds[0]} {...{ go, index }} />
                    ) : (
                      <button key="o" className="wn-link" onClick={() => openTicket(s.id)}>
                        {s.orderIds.length} 份合同
                      </button>
                    ),
                  ]),
              ...(overview.direct
                ? [
                    <button
                      key="materials"
                      className="wn-link wg-shipment-preview"
                      aria-haspopup="dialog"
                      onClick={() =>
                        showItems({
                          batch: s,
                          capturedAt: req.data?.capturedAt ?? overview.capturedAt,
                          transitRevision: active?.revision,
                        })
                      }
                    >
                      <span>{s.materialPreview?.names.join("、") || "品名待核"}</span>
                      {s.materialPreview && s.materialPreview.count > 2 && (
                        <span>等 {s.materialPreview.count} 种</span>
                      )}
                    </button>,
                  ]
                : []),
              <div key="qty">
                {flow ? factoryProgress(s) : s.confirmed + " / " + s.lines + " 行"}
                {!!s.undated && <small>其中 {s.undated} 行无日期</small>}
                {!!s.unitWarnings && <small>{s.unitWarnings} 行单位不同，未换算</small>}
              </div>,
              <div key="eta">
                {range(s.eta) || (active?.dates[s.id] === null ? "运输方式待核" : "—")}
                {flow?.get(s).late ? (
                  <small>已过预计日</small>
                ) : flow?.get(s).due ? (
                  <small>今日预计</small>
                ) : null}
              </div>,
              arrival(s),
              <Badge
                key="status"
                tone={
                  flow
                    ? flow.get(s).status === "已到厂"
                      ? "green"
                      : flow.get(s).late || flow.get(s).due
                        ? "yellow"
                        : "indigo"
                    : s.phase === "全部到厂"
                      ? "green"
                      : actions.includes(s.phase)
                        ? "yellow"
                        : "indigo"
                }
              >
                {flow ? flow.get(s).status : s.phase === "今日预计" ? "当日预计" : s.phase}
              </Badge>,
            ],
          }))}
        />
      )}
      <GpsPager total={list.length} start={start} size={size} set={active ? datePage : page} />
      {ticket && (
        <GpsDrawer
          value={ticket}
          go={go}
          close={() => inspect(undefined)}
          action={current ? arrival(current) : undefined}
        />
      )}
      {itemsBatch && (
        <ShipmentItemsDialog
          {...itemsBatch}
          orderId={itemsBatch.whole ? "" : orderId}
          close={() => showItems(undefined)}
        />
      )}
      {merge && (
        <ShipmentMerge
          draft={merge}
          close={() => setMerge(undefined)}
          refresh={(invoice) => {
            if (invoice) {
              setMerged(invoice);
              inspect(undefined);
            }
            ctx?.refresh();
            if (orderId) req.refresh();
          }}
        />
      )}
      {review && (
        <ShipmentReviewDialog
          draft={review}
          close={() => setReview(undefined)}
          expired={!!active && stale}
          refresh={(message) => {
            if (message) {
              inspect(undefined);
              setReviewed({ group: review.batch.id, message });
            }
            ctx?.refresh();
            if (orderId) req.refresh();
          }}
        />
      )}
      {freight && (
        <FreightDialog
          draft={freight}
          expired={(!!active && stale) || mismatch}
          close={() => setFreight(undefined)}
          refresh={() => {
            ctx?.refresh();
            if (orderId) req.refresh();
          }}
          reviewExpress={
            freight.tickets[0].batch.unresolved === "undeclared-express" && !freight.tickets[0].option.last
              ? () => {
                  setFreight(undefined);
                  openReview(freight.tickets[0].batch);
                }
              : undefined
          }
          saved={(message, atFactory) => {
            setReviewed(undefined);
            setMerged("");
            inspect(undefined);
            check({});
            if (active && atFactory) notice(freight.tickets[0].batch.id);
            else report(message);
          }}
        />
      )}
      {draft && (
        <BatchArrival
          draft={draft}
          close={() => setDraft(undefined)}
          expired={!!active && stale}
          saved={() => {
            inspect(undefined);
            setReviewed(undefined);
            if (active) notice(draft.batch.id);
          }}
          refresh={() => {
            ctx?.refresh();
            if (orderId) req.refresh();
          }}
        />
      )}
    </>
  );
}

function Plans({ go, orderId, index, pick }: ViewProps) {
  const req = useGpsQuery<GpsSchedule>("/schedule" + scope(orderId));
  if (!req.data) return <GpsPending {...req} />;
  const { plans } = req.data;
  if (orderId && plans.some((plan) => plan.orderId !== orderId))
    return <GpsPending retry={req.retry} error="返回排单与当前合同不一致" />;
  return !plans.length ? (
    <p className="wg-pending">暂无匹配的排单</p>
  ) : (
    <GpsTable
      label="排单备料"
      columns={[
        "合同 / 款号",
        "工厂 / 产线",
        "上线日",
        "包装日",
        "排单量",
        "备料截止",
        "覆盖日",
        "需跟进",
        "备料风险",
      ]}
      rows={plans.map((p) => ({
        id: p.id,
        cells: [
          <div key="o">
            <OrderLink id={p.orderId} {...{ go, index }} />
            <small>{p.style}</small>
          </div>,
          [p.factory, p.line].filter(Boolean).join(" · ") || "待核",
          p.start,
          p.pack || "—",
          amount(p.qty),
          p.deadline || "—",
          p.estimate || "日期不足",
          p.issues + " / " + p.total + " 行",
          <button
            key="plan"
            className="wn-link"
            onClick={() => pick({ type: "plan", id: p.id, orderId: p.orderId })}
          >
            {p.risk}
            <ArrowUpRight />
          </button>,
        ],
      }))}
    />
  );
}

const views = { materials: Materials, transit: Shipments, schedule: Plans };
export function GpsPanel({
  go,
  orderId,
  kind,
  initialItem,
  initialAllocation,
  clearItem,
}: GpsNav & {
  kind: GpsKind;
  initialItem?: string;
  initialAllocation?: string;
  clearItem?: () => void;
}) {
  const ctx = useGps();
  const query = useSearchParams();
  const [detail, pick] = useState<PickGps | undefined>(() =>
    kind === "materials" &&
    orderId &&
    initialItem &&
    /^[a-f0-9]{32}$/.test(initialItem)
      ? {
          type: "item",
          id: initialItem,
          orderId,
          allocationId: initialAllocation,
        }
      : undefined,
  );
  if (!ctx) return null;
  const range =
    kind === "materials" && !orderId ? materialRange(ctx.edition, query) : null;
  const data =
    range && ctx.data
      ? { ...ctx.data, orders: ctx.data.orders.filter((o) => range.has(o.id)) }
      : ctx.data;
  const { index } = ctx,
    order = index.get(orderId);
  const View = views[kind];
  return (
    <div className={kind === "transit" && ctx.ledger && ctx.edition.direct
      ? "wg-panel wg-ledger"
      : "wg-panel"}>
      {!data ? (
        <GpsPending {...ctx} />
      ) : orderId && !order ? (
        <GpsMissing />
      ) : (
        <>
          {order?.failed && (
            <p className="wg-warning">来源追踪异常，以下为留存记录</p>
          )}
          {!order && (
            <small className="wg-line">
              匹配 {data.orders.length} 份合同
              {kind === "materials" && ctx.edition.materialSync
                ? ""
                : " · 业务日 " + data.day + " · 仅统计匹配范围"}
            </small>
          )}
          <View
            key={orderId + kind}
            {...{ go, orderId, pick, overview: data, index, order }}
          />
          {detail && (
            <GpsDrawer
              value={detail}
              go={(path) => {
                pick(undefined);
                go(path);
              }}
              close={() => {
                pick(undefined);
                if (initialItem) clearItem?.();
              }}
            />
          )}
        </>
      )}
    </div>
  );
}

// Source data never enters editable journal or scheduling components.
export function GpsWorkspace({
  children,
  kind,
  go,
  orderId,
}: GpsNav & { kind: GpsKind; children: ReactNode }) {
  const ctx = useGps();
  const query = useSearchParams();
  const source = sourceOf(query);
  const select = (gps: boolean) => {
    const params = new URLSearchParams(query.toString());
    params.set("source", gps ? "gps" : "manual");
    for (const k of ["line", "batch", "gpsRisk", "gpsItem", "gpsAllocation"])
      params.delete(k);
    go("/workbench?" + params);
  };
  if (!ctx) return children;
  const matched = !orderId || !ctx.data || ctx.index.has(orderId);
  const live =
    kind === "materials" && showLiveMaterials(ctx.edition, query, orderId);
  const on = source ? source === "gps" : matched;
  return (
    <>
      <GpsSource
        active={on}
        live={live}
        choose={select}
        materialGo={kind === "materials" ? go : undefined}
        orderId={orderId}
        manual={
          kind === "schedule"
            ? buildInfo.buildId === "weaveops-next-junto-v5"
              ? "本站排单"
              : "本机排单"
            : "手工台账"
        }
      />
      {!live && !matched && !on && <GpsMissing />}
      {live ? (
        <LiveMaterials key={orderId} orderId={orderId} />
      ) : on ? (
        <GpsPanel {...{ kind, go, orderId }} />
      ) : (
        children
      )}
    </>
  );
}
export function GpsCase({ go, orderId }: GpsNav) {
  const ctx = useGps();
  const { hasPermission: can } = useServerSession();
  const risk = useSearchParams().get("gpsRisk");
  const [kind, choose] = useState<GpsKind>(
    risk === "late" || risk === "review" ? "transit" : "materials",
  );
  if (!ctx?.data) return ctx ? <GpsPending {...ctx} /> : null;
  const order = ctx.index.get(orderId);
  if (!order) return <GpsMissing />;
  return (
    <>
      <div className="wf-tabs">
        <button
          aria-pressed={kind === "materials"}
          onClick={() => choose("materials")}
        >
          物料 {order.items}
        </button>
        <button
          aria-pressed={kind === "transit"}
          onClick={() => choose("transit")}
        >
          出运 {order.batches}
        </button>
        {can("schedule.view") && (
          <button
            aria-pressed={kind === "schedule"}
            onClick={() => choose("schedule")}
          >
            排单备料
          </button>
        )}
        {kind !== "schedule" && (
          <button
            className="wf-add"
            onClick={() =>
              go(
                "/" +
                  kind +
                  "?order=" +
                  encodeURIComponent(orderId) +
                  "&source=gps",
              )
            }
          >
            打开台账
            <ArrowUpRight />
          </button>
        )}
      </div>
      <GpsPanel key={kind} {...{ go, orderId, kind }} />
    </>
  );
}
