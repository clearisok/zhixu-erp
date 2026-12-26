"use client";

import { useState } from "react";
import { Modal } from "@/components/foundation/modal";
import type { GpsShipmentSummary } from "../../server/cargo/gps-view";
import type { MergePreview } from "../../server/cargo/merge-routes";
import { json } from "./data";
import { Facts } from "./gps-details";
import { useGps } from "./gps-client";
import { arrivalLabel } from "./gps-model";
import { ShipmentItemTable } from "./shipment-items";

export type MergeDraft = { batch: GpsShipmentSummary; capturedAt: string };

export function ShipmentMerge({
  draft: { batch, capturedAt },
  close,
  refresh,
}: {
  draft: MergeDraft;
  close: () => void;
  refresh: (invoice?: string) => void;
}) {
  const overview = useGps()?.data;
  const [invoice, setInvoice] = useState("");
  const [preview, setPreview] = useState<MergePreview>();
  const [all, showAll] = useState(false);
  const [busy, setBusy] = useState<"preview" | "submit">();
  const [error, fail] = useState("");
  const current = overview?.shipments.find((s) => s.id === batch.id);
  const changed =
    !overview?.arrivals ||
    overview.capturedAt !== capturedAt ||
    current?.unresolved !== "pending" ||
    current.lines !== batch.lines;
  const blocked = !!busy || !invoice.trim() || changed;
  async function check(submit: boolean) {
    if (blocked || (submit && !preview)) return;
    setBusy(submit ? "submit" : "preview");
    fail("");
    showAll(false);
    if (!submit) setPreview(undefined);
    try {
      const result = await json(
        submit ? "cargo/shipment-merges" : "cargo/shipment-merges/preview",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Zhixu-Request": "1",
          },
          signal: AbortSignal.timeout(20000),
          body: JSON.stringify({
            group: batch.id,
            capturedAt,
            invoice: invoice.trim(),
            ...(submit ? { signature: preview!.signature } : {}),
          }),
        },
      );
      if (submit) {
        close();
        refresh(result.invoice);
      } else {
        const data: MergePreview = result;
        if (
          !data.signature ||
          data.source.capturedAt !== capturedAt ||
          data.source.shipment.id !== batch.id ||
          data.source.lines.length !== batch.lines ||
          data.source.lines.length + data.target.lines.length !== data.lines
        )
          throw Error();
        setPreview(data);
      }
    } catch (e) {
      setPreview(undefined);
      fail(
        e instanceof Error && "status" in e
          ? e.message
          : submit
            ? "未能核实归并结果，请关闭后核对批次"
            : "无法核对发票，请重试",
      );
      if (submit) refresh();
    } finally {
      setBusy(undefined);
    }
  }
  return (
    <Modal
      open
      title="归并发票"
      className="wg-shipment-modal wg-merge-modal"
      onClose={close}
      closeDisabled={busy === "submit"}
      footer={
        <>
          <button
            className="wn-btn"
            disabled={busy === "submit"}
            onClick={close}
          >
            取消
          </button>
          <button
            className="wn-btn solid"
            disabled={blocked || !preview}
            onClick={() => check(true)}
          >
            {busy === "submit"
              ? "归并中…"
              : preview
                ? "确认归入 " + preview.invoice
                : "确认归并"}
          </button>
        </>
      }
    >
      <Facts
        rows={[
          ["原单", batch.unassignedIssue],
          [
            "本次归入",
            batch.orderIds.length + " 份合同 · " + batch.lines + " 行",
          ],
          ["最晚出库日", batch.day],
        ]}
      />
      <form
        className="wg-merge-input"
        onSubmit={(e) => {
          e.preventDefault();
          void check(false);
        }}
      >
        <label htmlFor="wg-merge-invoice">发票号</label>
        <input
          id="wg-merge-invoice"
          className="qc-control"
          placeholder="已有主号或完整原号"
          autoComplete="off"
          maxLength={256}
          value={invoice}
          disabled={!!busy || changed}
          onChange={(e) => {
            setInvoice(e.target.value);
            setPreview(undefined);
            fail("");
            showAll(false);
          }}
        />
        <button className="wn-btn" disabled={blocked} type="submit">
          {busy === "preview" ? "核对中…" : "核对发票"}
        </button>
      </form>
      {(changed || error) && (
        <p role="alert">
          {changed ? "批次或权限已变更，请关闭后重新核对。" : error}
        </p>
      )}
      {!changed && preview && (
        <>
          <Facts
            rows={[
              ["归入发票", preview.invoice],
              ["预计到厂", preview.eta],
              [
                "实际到厂",
                preview.arrived
                  ? preview.arrived +
                    " · " +
                    arrivalLabel(preview.basis ?? undefined)
                  : "尚未到厂",
              ],
            ]}
          />
          <div className="wg-merge-scope">
            <span>
              归并后 {preview.contracts} 份合同 · {preview.lines} 行
            </span>
            <button
              type="button"
              className="wg-contract-toggle"
              aria-expanded={all}
              onClick={() => showAll(!all)}
            >
              {all ? "只看本次归入" : "查看整票明细"}
            </button>
          </div>
          <ShipmentItemTable
            key={String(all)}
            lines={
              all
                ? [...preview.source.lines, ...preview.target.lines]
                : preview.source.lines
            }
          />
          <p role="status">
            {preview.basis === "eta"
              ? "沿用预计日补录，不计入实际收货量"
              : preview.arrived
                ? "这 " +
                  batch.lines +
                  " 行将按 " +
                  preview.arrived +
                  " 计入到厂"
                : "尚未到厂，归并后随整票确认"}
            。归并后不能直接改票。
          </p>
        </>
      )}
    </Modal>
  );
}
