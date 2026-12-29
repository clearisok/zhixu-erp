"use client";
import "./ledger.css";
import { Children, useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/foundation";
import { workspaceRequest } from "../price-records";
import type { OrderProposal } from "../../model/fx-ledger";

export type Props = { onClose: () => void; onSaved: () => void };
export const money = (v: string | number | null | undefined, n = 2) =>
  v === null || v === undefined || v === ""
    ? "—"
    : Number(v).toLocaleString("zh-CN", { minimumFractionDigits: n, maximumFractionDigits: 8 });
export const rate = (v: string | null | undefined) => money(v, 2);
export const day = (str: string) => new Date(str).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });
export function period(from: string | null, until?: string | null) {
  if (from && until && from === until) return "同日已替代";
  if (!from) return until ? until + " 之前" : "原报价";
  return from + " 起" + (until ? " 至 " + new Date(Date.parse(until) - 86400000).toISOString().slice(0, 10) : "");
}
export const eventName = (seq: number) => "FX-" + String(seq).padStart(3, "0");
export const message = (e: unknown) => (e instanceof Error ? e.message : "操作失败，请重新核对");
export const call = <T,>(action: string, data: object = {}) =>
  workspaceRequest<T>("fx-event", { action: "v5." + action, ...data });
export async function send<T>(action: string, data: object, requestId: string) {
  const payload = { ...data, requestId };
  try {
    return await call<T>(action, payload);
  } catch (e) {
    if (!(e instanceof TypeError || e instanceof SyntaxError)) throw e;
    // A network failure does not establish whether the transaction committed.
    const receipt = await call<T & { found: boolean }>("receipt", { requestId });
    if (receipt.found) return receipt;
    return call<T>(action, payload);
  }
}
export function useLedger<T>(action: string, data: object, enabled = true, version?: number) {
  const [tick, refresh] = useState(0);
  const body = JSON.stringify(data),
    identity = JSON.stringify([action, body, tick]),
    key = JSON.stringify([identity, version]);
  const [stored, put] = useState<{ key: string; identity: string; value?: T; error?: string }>();
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    call<T>(action, JSON.parse(body))
      .then((value) => {
        if (live) put({ key, identity, value });
      })
      .catch((e) => {
        if (live) put({ key, identity, error: message(e) });
      });
    return () => {
      live = false;
    };
  }, [key, identity, action, body, enabled]);
  const item = stored?.key === key && enabled ? stored : undefined;
  // Display-only while this same request refreshes for a new quote version.
  const refreshingValue = !item && enabled && stored?.identity === identity ? stored.value : undefined;
  return { value: item?.value, refreshingValue, error: item?.error, reload: () => refresh((x) => x + 1) };
}
export function Loading({ error, reload }: { error?: string; reload: () => void }) {
  return error ? (
    <p role="alert">
      {error}{" "}
      <Button variant="text" onClick={reload}>
        重试
      </Button>
    </p>
  ) : (
    <p role="status">正在读取…</p>
  );
}
export function Grid({
  label,
  heads,
  children,
  empty = "暂无记录",
  className = "",
}: {
  label: string;
  heads: ReactNode[];
  children: ReactNode;
  empty?: string;
  className?: string;
}) {
  return (
    <div className={"qc-fx-scroll " + className} tabIndex={0} role="region" aria-label={label}>
      <table aria-label={label}>
        <thead>
          <tr>
            {heads.map((h, i) => (
              <th key={i} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Children.toArray(children).length > 0 ? (
            children
          ) : (
            <tr>
              <td colSpan={heads.length} className="fx5-empty">
                {empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="fx5-facts">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}
export function status(p: OrderProposal) {
  return p.locked
    ? "长期锁价"
    : p.date.pending
      ? "核实交期"
      : p.needsBasis
        ? "历史待核"
        : p.kept
          ? "本次保价"
          : p.skipped
            ? "本次未选"
            : p.pending
              ? "价格待复核"
              : p.reason === "当前采用价适用"
                ? "已采用"
                : p.reason || "可调价";
}
export function OrderLines({ order: p }: { order: OrderProposal }) {
  return (
    <Grid
      label={p.number + " 逐色成交"}
      heads={[
        "颜色 / 方案",
        "件数",
        "已含汇率",
        "已含确认价",
        "当前成交",
        "新汇率",
        "新确认价",
        "建议成交",
        "成交价变化",
      ]}
    >
      {p.lines.map((l) => (
        <tr key={l.colorId ?? "uniform"}>
          <td>
            {l.colorName ?? "整单"}
            <small>{l.name}</small>
          </td>
          <td>{l.quantity || "—"}</td>
          <td>{rate(l.rate)}</td>
          <td>
            {money(l.basis)}
            {l.legacyEvent && <small>旧事件接续</small>}
          </td>
          <td>{money(l.before)}</td>
          <td>{rate(l.target?.rate)}</td>
          <td>{money(l.target?.confirmed)}</td>
          <td>{l.target ? money(l.after) : "保持"}</td>
          <td>{money(l.difference)}</td>
        </tr>
      ))}
    </Grid>
  );
}
