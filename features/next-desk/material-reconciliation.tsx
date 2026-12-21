"use client";
import { useEffect, useState, type ReactNode } from "react";
import { useServerSession } from "@/features/server-auth";
import { productionPlanClient } from "@/features/production-scheduling/server/production-plan-client";
import { quoteServerEditorAdapter } from "@/features/quote-center/server/quote-server-editor-adapter";
import { readOrderMaterial } from "@/features/ainuoke-material-progress/http-client";
import {
  compareJournal,
  consumption,
  exposure,
  labels,
  type Ledger,
} from "./reconciliation";
import { units, type Order } from "./model";

import {
  materialReadFeedback,
  materialReadTime as stamp,
} from "@/features/ainuoke-material-progress/material-read-feedback";

class LedgerError extends Error {}
const amount = (n: string | number | null, unit: string | null) =>
  n === null ? "待核" : units(n) + " " + (unit || "单位待核");
const docKind: Record<string, string> = {
  purchase: "采购",
  receive: "入库",
  issue: "出库",
  ship: "物料发运",
};

async function loadReport(
  order: Order,
  schedule: boolean,
  cost: boolean,
  signal: AbortSignal,
) {
  const response = await fetch(
    "/api/v1/cargo/orders/" + encodeURIComponent(order.id) + "/reconciliation",
    { cache: "no-store", credentials: "same-origin", signal },
  );
  if (!response.ok)
    throw new LedgerError(
      response.status === 403
        ? "无物料查看权限"
        : response.status === 401
          ? "登录已失效"
          : "无法读取本单台账",
    );
  const ledger: Ledger = await response.json();
  if (
    ledger.orderId !== order.id ||
    ledger.contract !== order.salesContractNo ||
    ledger.lines.some((l) => l.order_id !== order.id)
  )
    throw new LedgerError("订单信息有变化，请刷新工作区");
  const [source, plan, quote] = await Promise.all([
    readOrderMaterial(order.id, signal).catch(materialReadFeedback),
    schedule
      ? productionPlanClient
          .order(order.id, () => !signal.aborted)
          .catch(() => undefined)
      : undefined,
    cost && ledger.canEstimate && ledger.deal
      ? quoteServerEditorAdapter
          .load(ledger.deal.quoteId)
          .catch(() => undefined)
      : undefined,
  ]);
  const journal = compareJournal(
    ledger,
    typeof source === "string" ? undefined : source,
  );
  const unavailable =
    typeof source === "string"
      ? source
      : "订单或来源合同版本不一致，请刷新核对";
  return {
    ledger,
    journal,
    unavailable,
    usage: consumption(ledger, quote),
    risk: exposure(ledger, plan),
    planStatus: !schedule
      ? "无排单查看权限"
      : plan?.order.id !== order.id
        ? "排单读取失败"
        : "暂无在排窗口",
  };
}

type Report = Awaited<ReturnType<typeof loadReport>>;
function Table({
  title,
  columns,
  children,
}: {
  title: string;
  columns: string[];
  children: ReactNode;
}) {
  return (
    <>
      <strong>{title}</strong>
      <div className="v5-scroll" tabIndex={0} role="region" aria-label={title}>
        <table aria-label={title}>
          <thead>
            <tr>
              {columns.map((s) => (
                <th scope="col" key={s}>
                  {s}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
    </>
  );
}

function Evidence({ report }: { report: Report }) {
  const { ledger, journal, usage, risk, planStatus, unavailable } = report;
  const source = journal.source,
    progress = source?.progress;
  const lines = new Map(ledger.lines.map((l) => [l.id, l]));
  return (
    <>
      <p>
        <b>{ledger.contract || "无来源合同号"}</b> · 台账读取{" "}
        {stamp(ledger.readAt)}
        {ledger.restricted ? " · 受限订单，仅供核对" : ""}
      </p>
      <p role="status">
        {source?.provenance === "synthetic" ? "合成样例" : "艾诺科"} ·{" "}
        {progress
          ? (progress.fetchedAt
              ? stamp(progress.fetchedAt) + " · "
              : "来源时间待核 · ") +
            (journal.current
              ? "来源与手工记录分列，未合并"
              : progress.insideOrderDrift
                ? "内单号有变化，待核"
                : progress.sourceStatus === "ready"
                  ? "当前来源或订单状态待核"
                  : progress.message)
          : unavailable}
      </p>

      {risk.rows.length ? (
        <Table
          title={
            "手工台账 · " + (risk.start ? "最早上线 " + risk.start : planStatus)
          }
          columns={[
            "物料 / 规格",
            "供料",
            "需求",
            "采购差额",
            "入库差额",
            "已发 / 到厂 / 未到",
            "备料截止",
            "预计覆盖",
            "到厂与排单风险",
          ]}
        >
          {risk.rows.map(({ line: l, risk: r, pending }) => (
            <tr key={l.id}>
              <td>
                {l.name}
                <small>
                  {l.variant} {l.supplier}
                </small>
              </td>
              <td>{l.supply}</td>
              <td>{amount(l.demand, l.unit)}</td>
              <td>
                {l.supply === "自购" ? amount(l.purchase_gap, l.unit) : "—"}
              </td>
              <td>{r ? amount(l.gap, l.unit) : "—"}</td>
              <td>
                {r
                  ? [units(l.shipped), units(r.received), units(pending)].join(
                      " / ",
                    ) +
                    " " +
                    l.unit
                  : "—"}
              </td>
              <td>{r?.deadline || "—"}</td>
              <td>{r?.eta || "—"}</td>
              <td>
                {r?.reason ?? "厂供单列"}
                {r?.unverified.map((b, i) => (
                  <small key={i}>
                    {b.invoice} · {amount(b.amount, l.unit)} · {b.reason}
                  </small>
                ))}
              </td>
            </tr>
          ))}
        </Table>
      ) : (
        <p>本单尚无手工需求</p>
      )}
      {risk.rows.length > 0 && (
        <p>
          差额为需求减已登记数量，负数表示超额。到厂和排单风险仅按手工批次推算。
        </p>
      )}

      {progress?.rows.length ? (
        <Table
          title="来源需求"
          columns={[
            "物料 / 规格",
            "来源行",
            "供料",
            "来源需求",
            "手工候选",
            "手工减来源",
            "采购缺口",
            "待核原因",
          ]}
        >
          {journal.demands.map(({ row, line, delta, reason }, i) => {
            const d = row.demand,
              gap = row.business?.purchaseGap;
            const self =
              d.supplyMethod === "自购" &&
              row.procurementResponsibility !== "factory_confirmed";
            return (
              <tr key={i}>
                <td>
                  {d.materialName}
                  <small>
                    {d.materialColor} {d.specification}
                  </small>
                </td>
                <td>{d.sourceDetailId || d.id}</td>
                <td>
                  {d.supplyMethod || "待核"}
                  {row.procurementResponsibility === "factory_confirmed" && (
                    <small>已确认工厂自采</small>
                  )}
                </td>
                <td>{amount(d.requiredQuantity, row.unit)}</td>
                <td>{line ? amount(line.demand, line.unit) : "—"}</td>
                <td>{delta === null ? "—" : amount(delta, row.unit)}</td>
                <td>
                  {!self
                    ? "—"
                    : !journal.current || row.confirmationStatus === "stale"
                      ? "待核"
                      : gap
                        ? amount(gap.quantity, gap.unit)
                        : amount(row.purchaseShortfall, row.unit)}
                </td>
                <td>
                  {reason}
                  {row.issues.map((issue, j) => (
                    <small key={j}>{issue}</small>
                  ))}
                </td>
              </tr>
            );
          })}
        </Table>
      ) : journal.current ? (
        <p>来源未返回需求行，齐套待核</p>
      ) : null}

      {journal.comparisons.length + journal.manualOnly.length > 0 && (
        <Table
          title="单据核对"
          columns={[
            "类型 / 单号",
            "物料 / 规格",
            "来源日期",
            "来源数量",
            "台账日期",
            "台账数量",
            "手工减来源",
            "待核原因",
          ]}
        >
          {journal.comparisons.map(
            ({ item: v, candidate: m, line, reason, delta }, i) => (
              <tr key={i}>
                <td>
                  {labels[v.flow]}
                  <small>{v.reference || "缺单号"}</small>
                </td>
                <td>
                  {v.name} · {v.variant} {v.supplier}
                  <small>
                    需求 {v.demand}
                    {v.detail ? " · 明细 " + v.detail : ""}
                  </small>
                  {line && (
                    <small>
                      手工 {line.name} · {line.variant} {line.supplier}
                    </small>
                  )}
                </td>
                <td>{v.date || "—"}</td>
                <td>{amount(v.quantity, v.unit)}</td>
                <td>
                  {m?.date || "—"}
                  {m?.arrival && <small>{m.arrival}</small>}
                </td>
                <td>{m && line ? amount(m.amount, line.unit) : "—"}</td>
                <td>{delta === null ? "—" : amount(delta, v.unit)}</td>
                <td>{reason}</td>
              </tr>
            ),
          )}
          {journal.manualOnly.map((m, i) => {
            const l = lines.get(m.line)!;
            return (
              <tr key={"m" + i}>
                <td>
                  {docKind[m.kind]}
                  <small>{m.reference}</small>
                </td>
                <td>
                  {l.name} · {l.variant}
                </td>
                <td>—</td>
                <td>—</td>
                <td>
                  {m.date}
                  {m.arrival && <small>{m.arrival}</small>}
                </td>
                <td>{amount(m.amount, l.unit)}</td>
                <td>—</td>
                <td>来源明细未唯一对应</td>
              </tr>
            );
          })}
        </Table>
      )}
      {usage.rows.length ? (
        <Table
          title={
            "成交用料试算 · " +
            usage.reason +
            " · " +
            units(usage.pieces) +
            " 件"
          }
          columns={[
            "方案",
            "物料",
            "颜色 / 规格",
            "件数",
            "含损单耗",
            "试算需求",
          ]}
        >
          {usage.rows.map((v, i) => (
            <tr key={i}>
              <td>{v.plan}</td>
              <td>{v.name || "品名待核"}</td>
              <td>{v.variant}</td>
              <td>{units(v.pieces)}</td>
              <td>{v.amount ? units(v.usage.toFixed(6)) : "待核"}</td>
              <td>{amount(v.amount, v.unit)}</td>
            </tr>
          ))}
        </Table>
      ) : (
        <p>成交用料 · {usage.pieces ? "未记录面辅料" : usage.reason}</p>
      )}
    </>
  );
}

export function MaterialReconciliation({
  order,
  schedule,
}: {
  order: Order;
  schedule: boolean;
}) {
  const { hasPermission: can } = useServerSession();
  const cost = can("quote.view") && can("quote.cost.view");
  const [open, setOpen] = useState(false);
  return (
    <details
      className="v5-proposal"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>物料对账</summary>
      {open && (
        <ReportBody
          key={[order.id, schedule, cost].join("/")}
          order={order}
          schedule={schedule}
          cost={cost}
        />
      )}
    </details>
  );
}
function ReportBody({
  order,
  schedule,
  cost,
}: {
  order: Order;
  schedule: boolean;
  cost: boolean;
}) {
  const [result, publish] = useState<{
    order: Order;
    retry: number;
    value: Report | string;
  }>();
  const [retry, refresh] = useState(0);
  const value =
    result?.order === order && result.retry === retry
      ? result.value
      : undefined;
  useEffect(() => {
    const set = (value: Report | string) => publish({ order, retry, value });
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
      set("物料核对超时");
    }, 15000);
    loadReport(order, schedule, cost, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) set(result);
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          set(
            error instanceof LedgerError
              ? error.message
              : "无法读取台账，请重试",
          );
      })
      .finally(() => clearTimeout(timer));
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [order, schedule, cost, retry]);
  return value === undefined ? (
    <p role="status">正在核对物料…</p>
  ) : (
    <>
      {typeof value === "string" ? (
        <p role="alert">{value}</p>
      ) : (
        <Evidence report={value} />
      )}
      <button
        type="button"
        className="wn-link"
        onClick={() => refresh((n) => n + 1)}
      >
        重新核对
      </button>
    </>
  );
}
