"use client";

import { useEffect, useRef, useState } from "react";
import { Modal } from "@/components/foundation/modal";
import type { GpsShipmentSummary } from "../../server/cargo/gps-view";
import type { DecisionReview } from "../../server/cargo/shipment-decisions";
import { json } from "./data";
import { GpsPending, GpsTable, useGps, useGpsQuery } from "./gps-client";
import { Facts } from "./gps-details";
import { amount, lineTitle, shipmentTitle, stamp } from "./gps-model";
import "./shipment-review.css";

export type ReviewDraft = {
  batch: GpsShipmentSummary;
  capturedAt: string;
  transitRevision?: string;
  decisionVersion?: string;
};
type Target = NonNullable<DecisionReview["decision"]>["targets"][number];
type Selection = { line: string; action: "remove" | "restore"; signature: string }
  | { line: string | null; action: "decide"; signature: string; choice: string; label: string };
const labels = { remove: "移出本票", restore: "恢复到本票" };

export function ShipmentReviewDialog({
  draft: { batch, capturedAt, transitRevision, decisionVersion },
  expired,
  close,
  refresh,
}: {
  draft: ReviewDraft;
  expired: boolean;
  close: () => void;
  refresh: (message?: string) => void;
}) {
  const overview = useGps()?.data;
  // Always request the entire ticket, including when opened from one contract.
  const request = useGpsQuery<DecisionReview>(
    "/shipment-review?" + new URLSearchParams({ group: batch.id, ...(decisionVersion ? {decide:"1"} : {}) }),
  );
  const { data } = request;
  const [selection, select] = useState<Selection>();
  const decision = data?.decision;
  const isOpinion = selection?.action === "decide";
  const express = isOpinion && selection.choice === "express";
  const [waybill, setWaybill] = useState("");
  const [waybillError, setWaybillError] = useState("");
  const number = waybill.normalize("NFKC").trim().toUpperCase();
  const invalid = express && !/^[A-Z0-9][A-Z0-9._/-]{0,63}$/.test(number);
  const [saving, setSaving] = useState(false);
  const [error, fail] = useState("");
  const back = useRef<HTMLButtonElement>(null);
  const current = overview?.shipments.find((s) => s.id === batch.id);
  const selected = selection && data?.lines.find((line) => line.id === selection.line);
  const canEdit = !!overview?.arrivals && !!data?.signature;
  const changed =
    expired || overview?.capturedAt !== capturedAt || !current ||
    (!!transitRevision && overview.calendar?.revision !== transitRevision) ||
    current.lines !== batch.lines || current.confirmed !== batch.confirmed ||
    current.checkCount !== batch.checkCount || current.removedCount !== batch.removedCount ||
    (!!data && (data.group !== batch.id || data.capturedAt !== capturedAt || data.total !== batch.lines)) ||
    (decisionVersion !== overview?.decisions?.[batch.id]?.version) ||
    (!!data && decisionVersion !== decision?.version) ||
    (!!selection && (isOpinion
      ? !overview?.arrivals || selection.signature !== decision?.token
      : !canEdit || selection.signature !== data?.signature || selection.action !== selected?.action));
  const title = batch.checkCount ? "处理待核对" : overview?.decisions?.[batch.id]?.label ??
    (batch.removedCount ? "已移出" : "处理记录");
  const actionLabel = !selection ? "" : isOpinion ? (express ? "独立成批" : selection.label) : labels[selection.action];
  const confirming = !!selection && !changed && !error;
  const disabled = changed || saving || !!error || (express && !!waybillError);
  useEffect(() => {
    if (selection) back.current?.focus();
  }, [selection]);

  function choices(target?:Target, describedBy?:string) {
    if (!target || selection) return null;
    const token=decision?.token;
    return <div className="wg-decision-options">
      {token && overview?.arrivals && target.choices.map(({value,label}) =>
        <button type="button" className={value==="express"?"wn-btn solid":"wn-btn"}
          key={value} aria-describedby={describedBy} disabled={target.selected===value}
          onClick={()=>select({action:"decide",line:target.line,choice:value,label,signature:token})}>
          {target.selected===value ? "已选 · "+label : label}
        </button>)}
      {!!target.history.length && <details>
        <summary>核对记录（{target.history.length}）</summary>
        {target.history.map((h,i)=><small key={i}>{stamp(h.at)} · {h.label}{!h.current && "（旧依据）"}</small>)}
      </details>}
    </div>;
  }

  async function save() {
    if (disabled || !selection || invalid) return;
    if (!isOpinion && (!canEdit || !selected)) return;
    setSaving(true);
    try {
      const result = await json(isOpinion ? "cargo/shipment-decisions" : "cargo/shipment-actions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Zhixu-Request": "1" },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify(isOpinion ? {
          group:batch.id, line:selection.line, choice:selection.choice,
          signature:selection.signature, ...(express ? {waybill:number} : {}),
        } : { group: batch.id, ...selection }),
      });
      if (result.group !== batch.id || result.line !== selection.line || (isOpinion ? result.choice !== selection.choice : result.action !== selection.action))
        throw Error();
      close();
      refresh(express ? "独立快递 · " + number + " 已成批，尚未登记到厂" :
        shipmentTitle(batch) + " · " + (selected ? lineTitle(selected) + " · " : "") +
        (isOpinion ? "已保存 · " + actionLabel : "已" + actionLabel));
    } catch (e) {
      if (express && e instanceof Error && "status" in e && e.status === 409) {
        setWaybillError(e.message);
        refresh();
        return;
      }
      fail(e instanceof Error && "status" in e
        ? e.message : "未能核实处理结果，请关闭后核对本票记录。");
      refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      title={selection ? (isOpinion && !express ? "核对结论" : "确认" + actionLabel) : title}
      className="wg-shipment-modal wg-review-modal"
      onClose={close}
      closeDisabled={saving}
      footer={
        <>
          <button className="wn-btn" ref={back} disabled={saving}
            onClick={() => confirming ? select(undefined) : close()}>
            {confirming ? "返回" : "关闭"}
          </button>
          {confirming && (
            <button className="wn-btn solid" disabled={disabled || invalid} onClick={save}>
              {saving ? "处理中…" : isOpinion && !express ? "保存结论" : "确认" + actionLabel}
            </button>
          )}
        </>
      }
    >
      {changed || error ? (
        <p role="alert">{error || "批次或权限已变更，请关闭后刷新并重新核对。"}</p>
      ) : !data ? <GpsPending {...request} /> : (
        <>
          <Facts rows={[
            [batch.unassignedIssue ? "出库单" : batch.expressByDay || batch.independentWaybill ? "快递批次" : batch.invoices.length ? "发票号" : "出运批次",
              batch.unassignedIssue || shipmentTitle(batch)],
            ["整票有效范围", batch.orderIds.length + " 份合同 · " + data.total + " 行"],
            selection && !isOpinion
              ? ["处理后", data.total + (selection.action === "remove" ? -1 : 1) + " 行"]
              : ["已移出", (batch.removedCount ?? 0) + " 行"],
          ]} />
          {decision && !selection && <div className="wg-decision-scope">
            <p>{decision.reason}</p>
            {decision.previousDate && <p>原登记日期 {decision.previousDate}</p>}
            {decision.originals.map(line => <p key={line}>{line}</p>)}
            {batch.arrivalSource === "eta" && <p>按预计日补录 {batch.arrivals[0]}</p>}
            {batch.originals?.length && batch.unresolved === "ambiguous" ? <p>原发票号 {batch.originals.join(" / ")}</p> : null}
            {decision.restriction && <p role="status">{decision.restriction}</p>}
            {choices(decision.targets.find(t=>!t.line))}
          </div>}
          {express && <label className="wg-decision-waybill">
            快递运单号
            <input className="qc-control" autoComplete="off" maxLength={64}
              required value={waybill} disabled={saving} placeholder="填写已核实的运单号"
              aria-invalid={!!waybillError || (!!waybill && invalid)}
              onChange={e=>{setWaybill(e.target.value); setWaybillError("");}} />
            {waybillError && <small role="alert">{waybillError}</small>}
            {invalid && waybill && <small role="alert">请以字母或数字开头，可含点、横线、下划线或斜杠</small>}
          </label>}
          <GpsTable
            label="整票物料核对"
            columns={["合同 / 款号", "物料 / 单号", "分配 / 实际出库", "核对 / 操作"]}
            rows={(selected ? [selected] : data.lines).map((line) => ({
              id: line.id,
              cells: [
                <div key="contract" id={"wg-review-contract-" + line.id}>
                  {line.contract}
                  <small>{line.style || "款号待核"}</small>
                </div>,
                <div key="material" id={"wg-review-item-" + line.id}>
                  {lineTitle(line)}
                  {line.dispatch && <small>出运单 {line.dispatch}</small>}
                  {line.issue && <small>出库单 {line.issue}</small>}
                </div>,
                <div key="quantity">
                  {amount(line.qty)} {line.unit || "单位待核"}
                  {line.ledgerQty !== undefined && line.ledgerQty !== line.qty && <small>出运单 {amount(line.ledgerQty)}</small>}
                  <small>出库 {amount(line.out)} {line.out !== null && (line.outUnit || "单位待核")}</small>
                  {line.unitWarning && <small>{line.unitWarning}</small>}
                  {line.unit && line.outUnit && line.unit !== line.outUnit && <small>单位不同，未换算</small>}
                </div>,
                <div key="action">
                  {line.removed ? <strong>{line.reason}</strong> : <div>{line.reason}</div>}
                  {line.explanation && <small>{line.explanation}</small>}
                  {choices(decision?.targets.find(t=>t.line===line.id),"wg-review-contract-"+line.id+" wg-review-item-"+line.id)}
                  {!selection && canEdit && line.action && (
                    <button className="wn-btn"
                      aria-describedby={"wg-review-contract-" + line.id + " wg-review-item-" + line.id}
                      onClick={() => select({
                        line: line.id, action: line.action!, signature: data.signature!,
                      })}>
                      {labels[line.action]}
                    </button>
                  )}
                  {!!line.history.length && (
                    <details>
                      <summary>处理记录</summary>
                      {line.history.map((record, i) => (
                        <small key={i}>
                          <time dateTime={record.at}>{stamp(record.at)}</time>{" "}
                          <span>{labels[record.action]}</span>
                        </small>
                      ))}
                    </details>
                  )}
                </div>,
              ],
            }))}
          />
          {isOpinion ? (
            express ? <p>请核实这 {data.total} 行物料都属于该运单。成批后运单号不能重复使用，到厂日期需另行确认。</p>
              : <p>将{selection.line ? "该行" : "整组"}标为「{selection.label}」。仅保存核对结论，原有差异与到厂记录保留。</p>
          ) : selection ? (
            <p>仅调整本票的在途和到厂登记范围，不改动艾诺科单据、库存、物料需求或其他票。</p>
          ) : decision?.restriction ? null : !overview?.arrivals ? (
            <p>当前仅可查看，无处理权限。</p>
          ) : data.readonlyReason ? (
            <p>{data.readonlyReason}</p>
          ) : data.lines.some(line => line.action === "remove") ? (
            <p>未移出的物料保留在本票。出库情况未变时，可在登记到厂前恢复。</p>
          ) : !decision && !!batch.checkCount && (
            <p>当前没有可移出的未出库行，请先核对艾诺科出库明细。</p>
          )}
        </>
      )}
    </Modal>
  );
}
