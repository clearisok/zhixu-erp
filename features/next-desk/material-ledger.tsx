"use client";
import { Fragment, useEffect, useRef, type ReactNode } from "react";
import {
  ChevronRight,
  Truck,
  PackageOpen,
  ClipboardList,
  ShoppingBag,
  Warehouse,
} from "lucide-react";
import { Button } from "@/components/foundation";
import {
  type Line,
  type Workbook,
  blocked,
  flag,
  units,
  actions,
  procurement,
  materialFilter,
} from "./model";
import type { Editor } from "./editor";
import { Counter } from "./board/counter";

const purchasing = (l: Line) =>
  l.supply !== "自购"
    ? l.supply
    : l.purchased === null
      ? "未登记"
      : units(l.purchased);
const gap = (value: string | null) =>
  value === null
    ? "待核实"
    : Number(value) > 0
      ? "缺 " + units(value)
      : Number(value) < 0
        ? "超 " + units(value.slice(1))
        : "已覆盖";
export function FlowSummary({ rows }: { rows: Line[] }) {
  return (
    <div className="wm-summary">
      {(
        [
          ["需求", ClipboardList, rows, "物料行"],
          [
            "采购",
            ShoppingBag,
            rows.filter((l) => l.purchased !== null),
            "已登记",
          ],
          [
            "入库",
            Warehouse,
            rows.filter((l) => Number(l.inbound) > 0),
            "已入库",
          ],
          [
            "出库",
            PackageOpen,
            rows.filter((l) => Number(l.outbound) > 0),
            "已出库",
          ],
          ["出运", Truck, rows.filter((l) => Number(l.shipped) > 0), "已出运"],
        ] as const
      ).map(([label, Icon, items, desc]) => (
        <div key={label}>
          <Icon size={18} />
          <span>
            {label}
            <small>{desc}</small>
          </span>
          <b>
            {items.length}
            <small> 项</small>
          </b>
        </div>
      ))}
    </div>
  );
}
export function Ledger({
  book,
  rows,
  now,
  edit,
  open,
  order,
  selected,
  locate,
  select,
}: {
  book: Workbook;
  rows: Line[];
  now: string;
  edit: boolean;
  open: (e: Editor) => void;
  order: (id: string) => ReactNode;
  selected: string;
  locate?: string;
  select: (id: string) => void;
}) {
  const target = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const node = target.current;
    if (!node) return;
    node.focus({ preventScroll: true });
    node.scrollIntoView({ block: "center", inline: "nearest" });
  }, [locate]);
  if (!rows.length) return <div className="wn-empty">没有匹配的物料需求</div>;
  return (
    <div className="wn-scroll">
      <table className="wm-table" aria-label="需求采购入库出库追踪">
        <thead>
          <tr>
            {[
              "物料 / 规格",
              "款号 / 合同",
              "供料 / 供应商",
              "需求",
              "采购",
              "入库",
              "出库",
              "库存",
              "出运",
              "到厂",
              "单据",
            ].map((k) => (
              <th key={k}>{k}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((l) => {
            const o = book.orders.find((x) => x.id === l.order_id);
            const allowed = edit && o && !blocked(o);
            const expanded = selected === l.id;
            const docs = book.documents?.filter((d) => d.line === l.id) ?? [];
            const batches = book.shipments.filter((s) =>
              s.items.some((i) => i.line === l.id),
            );
            const toggle = () => select(expanded ? "" : l.id);
            return (
              <Fragment key={l.id}>
                <tr data-active={expanded}>
                  <td>
                    <button
                      ref={locate === l.id ? target : undefined}
                      className="wm-item"
                      aria-expanded={expanded}
                      onClick={toggle}
                    >
                      <ChevronRight size={16} />
                      <span>
                        {l.name}
                        <small>{l.variant || "未填规格"}</small>
                      </span>
                    </button>
                  </td>
                  <td>
                    {o?.styleNo}
                    <small>{order(l.order_id)}</small>
                  </td>
                  <td>
                    {l.supply}
                    <small>{l.supplier}</small>
                  </td>
                  <td data-label="需求">
                    <b>{units(l.demand)}</b>
                    <small>{l.unit}</small>
                  </td>
                  <td
                    data-label="采购"
                    data-short={
                      l.supply === "自购" && Number(l.purchase_gap) > 0
                    }
                  >
                    {purchasing(l)}
                    <small>
                      {l.supply === "自购" && l.purchased !== null
                        ? gap(l.purchase_gap)
                        : l.supply === "自购"
                          ? "待核对"
                          : "不适用"}
                    </small>
                  </td>
                  <td data-label="入库" data-short={Number(l.gap) > 0}>
                    {units(l.inbound)}
                    <small>{l.supply === "厂供" ? "单列" : gap(l.gap)}</small>
                  </td>
                  <td data-label="出库">
                    {units(l.outbound)}
                    <small>
                      {Number(l.staged) > 0 ? "待发 " + units(l.staged) : ""}
                    </small>
                  </td>
                  <td data-label="库存">
                    {units(l.stock)}
                    <small>可用 {units(l.available)}</small>
                  </td>
                  <td data-label="出运">
                    {units(l.shipped)}
                    <small>
                      {Number(l.reserved) > 0
                        ? "预约 " + units(l.reserved)
                        : ""}
                    </small>
                  </td>
                  <td data-label="到厂">
                    {units(l.arrived)}
                    <small>
                      {l.arrived === null
                        ? "未登记"
                        : Number(l.arrived) < Number(l.shipped)
                          ? "部分到厂"
                          : "已到厂"}
                    </small>
                  </td>
                  <td>
                    <button
                      className="wn-link"
                      aria-expanded={expanded}
                      onClick={toggle}
                    >
                      {expanded ? "收起" : allowed ? "登记" : "查看"}
                    </button>
                  </td>
                </tr>
                {expanded && (
                  <tr className="wm-expanded">
                    <td colSpan={11}>
                      <div className="wm-detail">
                        <div className="wb-row">
                          <b>
                            {l.name} · {l.variant}　{l.supplier}
                          </b>
                          <span>
                            {procurement(l)} · {flag(l)} · 单位 {l.unit}
                          </span>
                          {allowed ? (
                            <div className="wb-tools">
                              {l.supply === "自购" && (
                                <Button
                                  onClick={() =>
                                    open({ kind: "purchase", line: l })
                                  }
                                >
                                  登记采购
                                </Button>
                              )}
                              <Button
                                variant="secondary"
                                onClick={() =>
                                  open({ kind: "receive", line: l })
                                }
                              >
                                登记入库
                              </Button>
                              <Button
                                variant="secondary"
                                disabled={!(Number(l.available) > 0)}
                                onClick={() => open({ kind: "issue", line: l })}
                              >
                                登记出库
                              </Button>
                              <Button
                                variant="secondary"
                                disabled={
                                  !(
                                    Number(l.available) > 0 ||
                                    Number(l.staged) > 0
                                  )
                                }
                                onClick={() =>
                                  open({ kind: "ship", order: l.order_id })
                                }
                              >
                                新建出运
                              </Button>
                              <Button
                                variant="text"
                                onClick={() =>
                                  open({ kind: "demand", line: l })
                                }
                              >
                                调整需求
                              </Button>
                              <Button
                                variant="text"
                                onClick={() =>
                                  open({ kind: "inbound", line: l })
                                }
                              >
                                校正累计入库
                              </Button>
                            </div>
                          ) : (
                            <span>只读</span>
                          )}
                        </div>
                        <div className="wm-docs">
                          <div>
                            <b>需求基准</b>
                            <span>{o?.orderNo}</span>
                            <strong>
                              {units(l.demand)} {l.unit}
                            </strong>
                            <span>
                              累计入库 {units(l.inbound)} · 出库后库存{" "}
                              {units(l.stock)} · 扣除直发预约后可用{" "}
                              {units(l.available)}
                            </span>
                          </div>
                          {docs.map((d) => (
                            <div key={d.id} data-void={!!d.voided_at}>
                              <b>
                                {actions[d.kind].slice(2)} · {d.reference}
                              </b>
                              <span>{d.happened}</span>
                              <strong>
                                {units(d.amount)} {l.unit}
                              </strong>
                              <span>
                                {d.voided_at
                                  ? "已作废 · " + d.void_reason
                                  : [
                                      d.expected
                                        ? "预计到仓 " + d.expected
                                        : "",
                                      d.kind === "issue"
                                        ? "未分配 " + units(d.remaining)
                                        : "",
                                      d.note,
                                    ]
                                      .filter(Boolean)
                                      .join(" · ")}
                              </span>
                              {allowed && !d.voided_at && (
                                <Button
                                  size="compact"
                                  variant="text"
                                  disabled={
                                    d.kind === "issue" &&
                                    d.remaining !== d.amount
                                  }
                                  onClick={() =>
                                    open({ kind: "void", line: l, doc: d })
                                  }
                                >
                                  作废
                                </Button>
                              )}
                            </div>
                          ))}
                          {batches.map((s) => {
                            const i = s.items.find((x) => x.line === l.id)!;
                            return (
                              <div key={s.id}>
                                <b>
                                  {s.departed > now
                                    ? "预约"
                                    : i.issue
                                      ? "出运"
                                      : "直发出库"}{" "}
                                  · {s.invoice}
                                </b>
                                <span>{s.departed}</span>
                                <strong>
                                  {units(i.amount)} {l.unit}
                                </strong>
                                <span>
                                  {i.issue
                                    ? "出库单 " +
                                      docs.find((d) => d.id === i.issue)
                                        ?.reference +
                                      " · "
                                    : ""}
                                  {i.arrived
                                    ? "到厂 " + i.arrived
                                    : s.eta
                                      ? "预计到厂 " + s.eta
                                      : "待补时效"}
                                </span>
                                <Button
                                  size="compact"
                                  variant="text"
                                  onClick={() =>
                                    open({ kind: "view", batch: s })
                                  }
                                >
                                  查看批次
                                </Button>
                              </div>
                            );
                          })}
                        </div>
                        {!docs.length && (
                          <small>
                            暂无独立采购或出入库单据。已有累计量按原记录保留。
                          </small>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
export function FlowFilters({
  rows,
  active,
  choose,
}: {
  rows: Line[];
  active: string;
  choose: (k: string) => void;
}) {
  return (
    <div className="wb-filter">
      {[
        "全部",
        "需处理",
        "采购待核",
        "采购不足",
        "入库不足",
        "待核实",
        "入库满足",
        "待发运",
        "厂供单列",
      ].map((label) => (
        <button
          key={label}
          aria-pressed={label === active}
          onClick={() => choose(label)}
        >
          {label}
          <Counter>
            {rows.filter((l) => materialFilter(l, label)).length}
          </Counter>
        </button>
      ))}
    </div>
  );
}
