"use client";

import { useEffect, useRef, useState } from "react";
import { Modal } from "@/components/foundation/modal";
import type { GpsShipmentSummary } from "../../server/cargo/gps-view";
import type { ShipmentReview } from "../../server/cargo/shipment-review";
import { json } from "./data";
import { GpsPending, GpsTable, useGps, useGpsQuery } from "./gps-client";
import { Facts } from "./gps-details";
import { amount, lineTitle, shipmentTitle, stamp } from "./gps-model";
import "./shipment-review.css";

export type ReviewDraft = {
  batch: GpsShipmentSummary;
  capturedAt: string;
  transitRevision?: string;
};
type Selection = { line: string; action: "remove" | "restore"; signature: string };
const labels = { remove: "移出本票", restore: "恢复到本票" };

export function ShipmentReviewDialog({
  draft: { batch, capturedAt, transitRevision },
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
  const request = useGpsQuery<ShipmentReview>(
    "/shipment-review?" + new URLSearchParams({ group: batch.id }),
  );
  const { data } = request;
  const [selection, select] = useState<Selection>();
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
    (!!selection && (!canEdit || selection.signature !== data?.signature || selection.action !== selected?.action));
  const title = batch.checkCount ? "处理待核对" : batch.removedCount ? "已移出" : "处理记录";
  const confirming = !!selection && !changed && !error;
  const disabled = changed || saving || !!error;
  useEffect(() => {
    if (selection) back.current?.focus();
  }, [selection]);

  async function save() {
    if (disabled || !selection || !canEdit || !selected) return;
    setSaving(true);
    try {
      const result = await json("cargo/shipment-actions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Zhixu-Request": "1" },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({ group: batch.id, ...selection }),
      });
      if (result.group !== batch.id || result.line !== selection.line || result.action !== selection.action)
        throw Error();
      close();
      refresh(shipmentTitle(batch) + " · " + lineTitle(selected) + " 已" + labels[selection.action]);
    } catch (e) {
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
      title={selection ? "确认" + labels[selection.action] : title}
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
            <button className="wn-btn solid" disabled={disabled} onClick={save}>
              {saving ? "处理中…" : "确认" + labels[selection.action]}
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
            [batch.unassignedIssue ? "出库单" : batch.expressByDay ? "快递批次" : "发票号",
              batch.unassignedIssue || shipmentTitle(batch)],
            ["整票有效范围", batch.orderIds.length + " 份合同 · " + data.total + " 行"],
            selection
              ? ["处理后", data.total + (selection.action === "remove" ? -1 : 1) + " 行"]
              : ["已移出", (batch.removedCount ?? 0) + " 行"],
          ]} />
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
                  <small>出库 {amount(line.out)} {line.out !== null && (line.outUnit || "单位待核")}</small>
                  {line.unit && line.outUnit && line.unit !== line.outUnit && <small>单位不同，未换算</small>}
                </div>,
                <div key="action">
                  {line.removed ? <strong>{line.reason}</strong> : <div>{line.reason}</div>}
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
          {selection ? (
            <p>仅调整本票的在途和到厂登记范围，不改动艾诺科单据、库存、物料需求或其他票。</p>
          ) : !overview?.arrivals ? (
            <p>当前仅可查看，无处理权限。</p>
          ) : data.readonlyReason ? (
            <p>{data.readonlyReason}</p>
          ) : data.lines.some(line => line.action === "remove") ? (
            <p>未移出的物料保留在本票。出库情况未变时，可在登记到厂前恢复。</p>
          ) : !!batch.checkCount && (
            <p>当前没有可移出的未出库行，请先核对艾诺科出库明细。</p>
          )}
        </>
      )}
    </Modal>
  );
}
