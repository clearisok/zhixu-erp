"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { Drawer } from "@/components/foundation";
import { factoryProgress } from "./freight-model";
import { ShipmentStart } from "./start-links";

import type { GpsDetail, GpsShipment } from "../../server/cargo/gps-view";
import { followPath } from "./flow-model";
import {
  amount,
  rateText,
  lineTitle,
  mode,
  pendingReason,
  arrivalLabel,
  receipt,
  shipmentTitle,
  unassignedLabel,
  stamp,
} from "./gps-model";
import {
  useGps,
  GpsPager,
  GpsPending,
  GpsTable,
  useGpsQuery,
} from "./gps-client";

export type PickGps =
  | { type: "item"; orderId: string; id: string; allocationId?: string }
  | { type: "plan"; orderId: string; id: string }
  | { type: "shipment"; orderId: string; id: string; transitRevision?: string; sample?: boolean };
type Nav = { go: (path: string) => void; pick: (item: PickGps) => void };
export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="wg-facts">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v || v === 0 ? v : "—"}</dd>
        </div>
      ))}
    </dl>
  );
}
function Contract({
  contract,
  style,
  id,
  go,
}: {
  contract: string;
  style: string;
  id: string;
  go: Nav["go"];
}) {
  return (
    <button className="wn-link" onClick={() => go(followPath(id, "gps"))}>
      {contract} · {style || "款号待核"} <ArrowUpRight />
    </button>
  );
}

function Material({
  orderId,
  id,
  allocationId,
  pick,
  go,
}: PickGps & Nav & { allocationId?: string }) {
  const tracking = useGps()?.edition.materialSync;
  const target = useRef<HTMLButtonElement>(null);
  const request = useGpsQuery<GpsDetail>(
    "/order?orderId=" + encodeURIComponent(orderId),
  );
  useEffect(() => {
    if (!allocationId || !request.data) return;
    const frame = requestAnimationFrame(() => {
      target.current?.focus({ preventScroll: true });
      target.current?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [request.data, allocationId]);
  if (!request.data) return <GpsPending {...request} />;
  const { items, order } = request.data,
    d = items.find((r) => r.id === id && r.orderId === orderId);
  if (!d || order.id !== orderId)
    return <p role="alert">找不到对应物料，请刷新记录</p>;
  if (allocationId && !d.batches.some((b) => b.id === allocationId))
    return <p role="alert">找不到匹配的出运分配，请重新搜索</p>;
  const issue = pendingReason(d);
  return (
    <>
      <Contract
        contract={order.contract}
        style={d.style}
        id={order.id}
        go={go}
      />
      <h3>{lineTitle(d)}</h3>
      {issue && <p className="wg-warning">{issue}</p>}
      <Facts
        rows={[
          ["供料", d.supply],
          ["供应商", d.supplier],
          ["类别", d.kind],
          ["单位", d.unitConflict ? "单位冲突" : d.unit || "未确认"],
          ["需求", amount(d.need)],
          ["采购", amount(d.purchase)],
          ["入库", amount(d.inbound)],
          ["补料", amount(d.extra)],
          ["出库", amount(d.outbound)],
          ["出运（含预约）", amount(d.shipment)],
          ["需求未入库", amount(d.demandGap)],
          ["采购未入库", amount(d.purchaseGap)],
          ...(tracking
            ? ([
                [
                  "入库率（按采购）",
                  d.needsCheck || d.rate == null ? "待核" : rateText(d.rate),
                ],
                ["已出运（不含预约）", amount(d.sent)],
                [
                  "跟进依据",
                  issue ||
                    (d.chase
                      ? "自购入库不足采购量的 99%，入库和已出运都未覆盖需求"
                      : d.dispatched
                        ? "已出运量达到需求，仍需单独核对到厂"
                        : d.stocked
                          ? "入库量达到需求"
                          : d.supply === "自购" &&
                              d.rate !== null &&
                              d.rate >= 99
                            ? "已达到采购量的 99%，仍需核对需求差额"
                            : "按供料方式跟进"),
                ],
              ] as [string, ReactNode][])
            : []),
          ["来源核对", stamp(d.checkedAt)],
          ["已记到厂", d.confirmed + " / " + d.lines + " 行"],
        ]}
      />
      <h3>出运分配</h3>
      {d.undated > 0 && <p>{d.undated} 行已记到厂，未录日期。数量仍需验收。</p>}
      {!d.batches.length && <p>本物料暂无出运分配</p>}
      {d.batches.map((b) => (
        <div
          className="wg-allocation"
          key={b.id}
          aria-current={b.id === allocationId || undefined}
        >
          <button
            ref={b.id === allocationId ? target : undefined}
            className="wn-link"
            onClick={() => pick({ type: "shipment", id: b.group, orderId })}
          >
            {b.invoice || unassignedLabel(b.unresolved)} · {mode(b.issueMode??b.mode)} <ArrowUpRight />
          </button>
          <Facts
            rows={[
              ["出库日", b.outbound === "waiting" ? "待出库" : b.issueDay ?? b.day],
              ["发运日", b.shipDay],
              ["分配量", amount(b.qty) + " " + ((b.shipmentUnit ?? d.unit) || "单位待核")],
              ...(b.unitWarning ? [["单位差异", b.unitWarning]] as [string, ReactNode][] : []),
              ["预计到厂", b.eta],
              ["到厂记录", receipt(b)],
              ["出运单", b.dispatch],
              ["出库单", b.issue],
            ]}
          />
        </div>
      ))}
    </>
  );
}
function Shipment({ orderId, id, pick, go, transitRevision, sample, action }: PickGps & Nav & {
  transitRevision?: string; sample?: boolean; action?: ReactNode;
}) {
  const [q, search] = useState(""),
    [start, page] = useState(0);
  const url = new URLSearchParams({ group: id });
  if (orderId) url.set("orderId", orderId);
  if (transitRevision) url.set("transitRevision", transitRevision);
  if (sample) url.set("sample", "1");
  const req = useGpsQuery<GpsShipment>("/shipment?" + url);
  if (!req.data) return <GpsPending {...req} />;
  const { shipment: s, lines } = req.data;
  const factoryDates = lines.flatMap(l=>l.batch.freightParts?.map(p=>p.day)??[]).sort();
  const factoryDay = factoryDates.at(-1) || s.arrivals[0] || "—";
  const words = q.trim().toLowerCase().split(/\s+/);
  const rows = lines.filter((d) => {
    const text = [
      d.style,
      d.contract,
      d.supplier,
      lineTitle(d),
      d.batch.invoice,
      ...(d.batch.originals??[]),
      d.batch.dispatch,
      d.batch.issue,
      receipt(d.batch),
    ]
      .join(" ")
      .toLowerCase();
    return words.every((w) => text.includes(w));
  });
  const size = 20;
  return (
    <>
      <h3>{shipmentTitle(s)}</h3>
      {action}
      {req.data.direct && (
        <ShipmentStart group={id} orderId={orderId} capturedAt={req.data.capturedAt} refresh={req.retry} />
      )}
      <Facts
        rows={[
          [
            "统计范围",
            orderId ? lines[0].contract : s.orderIds.length + " 份合同",
          ],
          ...(s.independentWaybill ? [
            ["独立快递运单", s.independentWaybill],
            ["预计到厂", s.eta[0] || "待核"],
            [factoryDates.length?"最近到厂":"到厂日期",factoryDay],
            ["到厂依据",factoryDates.length?"分批登记":arrivalLabel(s.arrivalSource)||"—"],
          ] as [string, ReactNode][] : []),
          ...(s.expressByDay ? [["归批依据", "快递按出库日归批"]] as [string, ReactNode][] : []),
          ...(s.originals && !s.independentWaybill ? [["原发票号",s.originals.join(" / ")||"未匹配"],[s.expressByDay || s.unresolved ? "预计到厂" : "整票预计到厂",s.eta[0]||"待核"],[factoryDates.length?"最近到厂":s.expressByDay || s.unresolved ? "到厂日" : "整票到厂日",factoryDay],["到厂依据",factoryDates.length?"分批登记":arrivalLabel(s.arrivalSource)||"—"]] as [string, ReactNode][] : []),
          [s.originals?"最晚出库日":"出库日", s.day],
          ["运输方式", mode(s.mode)],
          ["来源状态", s.phase],
          ["已记到厂", factoryProgress(s)],
          ["历史无日期", s.undated + " 行"],
          s.phase === "待出库" ? ["待出库", s.lines + " 行"] :
            s.checkCount ? ["整票待核对", s.checkCount + " 行"] : ["待复核", s.reviewLines + " 行"],
          ...(s.removedCount ? [["整票已移出", s.removedCount + " 行"]] as [string, ReactNode][] : []),
          ...(!s.independentWaybill ? [["未匹配发票", s.unmatched + " 行"]] as [string, ReactNode][] : []),
        ]}
      />
      <div className="wg-row">
        <input
          className="wg-input"
          type="search"
          aria-label="筛选批次明细"
          placeholder="合同、物料、单号、到厂记录"
          value={q}
          onChange={(e) => {
            search(e.target.value);
            page(0);
          }}
        />
        <small>{rows.length} 行</small>
      </div>
      <GpsTable
        label="出运分配"
        columns={[
          "合同 / 款号",
          "物料 / 规格",
          "分配量",
          "预计到厂",
          "到厂记录",
        ]}
        rows={rows.slice(start, start + size).map((d) => ({
          id: d.batch.id,
          cells: [
            <Contract
              key="c"
              contract={d.contract}
              style={d.style}
              id={d.orderId}
              go={go}
            />,
            <div key="m">
              <button
                className="wn-link"
                onClick={() =>
                  pick({ type: "item", orderId: d.orderId, id: d.materialId })
                }
              >
                {lineTitle(d)}
              </button>
              <small>
                {[d.batch.originals?.join(" / ")||d.batch.invoice, d.batch.issue, d.batch.dispatch,d.batch.issueDay]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
              {d.batch.mergeConflict ? <small>归并待复核</small> :
                d.batch.mergedFrom && <small>人工归并</small>}
              {d.failed && <small>来源待核</small>}
            </div>,
            <div key="qty">
              {amount(d.batch.qty)} {(d.batch.shipmentUnit ?? d.unit) || "单位待核"}
              {d.batch.unitWarning && <small>{d.batch.unitWarning}</small>}
            </div>,
            d.batch.eta || "—",
            receipt(d.batch),
          ],
        }))}
      />
      <GpsPager total={rows.length} start={start} size={size} set={page} />
    </>
  );
}
function Plan({ id, orderId, pick, go }: PickGps & Nav) {
  const [issues, limit] = useState(false);
  const req = useGpsQuery<GpsDetail>(
    "/order?orderId=" + encodeURIComponent(orderId),
  );
  if (!req.data) return <GpsPending {...req} />;
  const { order, schedule } = req.data,
    plan = schedule?.plans.find((p) => p.id === id);
  if (!plan)
    return <p role="alert">{schedule ? "该计划未匹配" : "无排单查看权限"}</p>;
  return (
    <>
      <Contract
        contract={order.contract}
        style={plan.style}
        id={orderId}
        go={go}
      />
      <h3>
        {plan.factory || "工厂待核"} · {plan.line || "产线待核"}
      </h3>
      <Facts
        rows={[
          ["上线", plan.start],
          ["结束", plan.end],
          ["包装", plan.pack],
          ["排单量", amount(plan.qty)],
          ["最早备料截止", plan.deadline],
          ["整单覆盖日", plan.estimate || "日期不足"],
          ["风险", plan.risk],
          ["需跟进", plan.issues + " / " + plan.total + " 行"],
        ]}
      />
      {plan.split && <p>多段排单按本段独立评估，需求未分摊。</p>}
      <div className="wn-tabs">
        <button aria-pressed={!issues} onClick={() => limit(false)}>
          全部物料
        </button>
        <button aria-pressed={issues} onClick={() => limit(true)}>
          需跟进 {plan.issues}
        </button>
      </div>
      <GpsTable
        label="备料风险"
        columns={["物料", "需求 / 已记到厂", "备料截止", "覆盖日", "判断依据"]}
        rows={plan.items
          .filter((d) => !issues || d.rank <= 2)
          .map((d) => ({
            id: d.item,
            cells: [
              <button
                key="m"
                className="wn-link"
                onClick={() => pick({ type: "item", id: d.item, orderId })}
              >
                {d.name || "物料待核"} {d.color}
              </button>,
              amount(d.need) +
                " / " +
                amount(d.logged) +
                " " +
                (d.unit || "单位待核"),
              d.deadline,
              d.eta || "—",
              <div key="r">
                <b>{d.risk}</b>
                <small>{d.reason}</small>
              </div>,
            ],
          }))}
      />
    </>
  );
}

export function GpsDrawer({
  value,
  close,
  go,
  action,
}: {
  value: PickGps;
  close: () => void;
  go: Nav["go"];
  action?: ReactNode;
}) {
  const ctx = useGps();
  const direct = ctx?.edition.direct;
  const revision = value.type === "shipment" && value.transitRevision;
  const changed = revision && ctx?.data?.calendar?.revision !== revision;
  const [stack, navigate] = useState([value]);
  const current = stack[stack.length - 1];
  const pick = (item: PickGps) => navigate((list) => [...list.slice(-6), item]);
  const nav = { go, pick };
  const Content =
    current.type === "item"
      ? Material
      : current.type === "shipment"
        ? Shipment
        : Plan;
  return (
    <Drawer
      open
      onClose={revision && stack.length > 1 ? () => navigate(list => list.slice(0, -1)) : close}
      eyebrow={action && stack.length === 1 ? "艾诺科" : direct?"艾诺科 · 只读":"Cargo-GPS · 只读快照"}
      title={
        current.type === "item"
          ? "物料明细"
          : current.type === "shipment"
            ? "出运批次"
            : "排单备料"
      }
      className="wn-drawer wg-drawer"
      footer={
        stack.length > 1 ? (
          <button
            className="wn-btn"
            onClick={() => navigate((list) => list.slice(0, -1))}
          >
            返回上一级
          </button>
        ) : revision ? <button className="wn-btn" onClick={close}>返回</button> : null
      }
    >
      <div
        className="wn wg-detail"
        key={current.type + current.orderId + current.id}
      >
        {changed ? <p role="alert">出运批次已变更，请返回重新核对</p> :
          <Content {...current} {...nav} action={stack.length === 1 ? action : undefined} />}
      </div>
    </Drawer>
  );
}
