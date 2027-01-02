"use client";

import { useState } from "react";
import { Modal } from "@/components/foundation/modal";
import type { GpsShipmentSummary } from "../../server/cargo/gps-view";
import { json } from "./data";
import { useGps } from "./gps-client";
import { Facts } from "./gps-details";
import { shipmentTitle } from "./gps-model";
import { ShipmentItems, useShipmentItems } from "./shipment-items";

export type ArrivalDraft = {
  batch: GpsShipmentSummary;
  contracts: string[];
  signature: string;
  today: string;
  transitRevision?: string;
};

export function BatchArrival({
  draft,
  close,
  refresh,
  saved,
  expired,
}: {
  draft: ArrivalDraft;
  close: () => void;
  refresh: () => void;
  saved?: () => void;
  expired?: boolean;
}) {
  const { batch, contracts, signature, today } = draft;
  const overview = useGps()?.data;
  const option = overview?.arrivals?.[batch.id];
  // Even when opened from a single order, confirmation covers the full batch.
  const items = useShipmentItems(batch, overview?.capturedAt, undefined, draft.transitRevision);
  const changed =
    !!expired || (!!draft.transitRevision && draft.transitRevision !== overview?.calendar?.revision) ||
    !option || !("signature" in option) || option.signature !== signature ||
    !!items.data?.shipment.confirmed;
  const [expanded, expand] = useState(false);
  const [arrived, setDate] = useState(today);
  const [saving, setSaving] = useState(false);
  const [error, fail] = useState("");
  const invalid = !arrived || arrived < batch.day! || arrived > today;
  const disabled = saving || invalid || !!error || changed || !items.lines?.length;
  async function save() {
    if (disabled) return;
    setSaving(true);
    try {
      await json("cargo/arrivals", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Zhixu-Request": "1" },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({ group: batch.id, signature, arrived }),
      });
      saved?.();
      close();
    } catch (e) {
      fail(
        (e as { status?: number }).status && e instanceof Error
          ? e.message
          : "未能核实登记结果，请关闭后核对批次",
      );
    } finally {
      setSaving(false);
      refresh();
    }
  }

  return (
    <Modal
      open
      title="确认到厂"
      className="wg-shipment-modal"
      onClose={close}
      closeDisabled={saving}
      footer={
        <>
          <button className="wn-btn" disabled={saving} onClick={close}>
            {error ? "关闭" : "取消"}
          </button>
          <button
            className="wn-btn solid"
            disabled={disabled}
            onClick={save}
          >
            {saving ? "登记中…" : "确认整批到厂"}
          </button>
        </>
      }
    >
      <Facts
        rows={[
          [batch.expressByDay || batch.independentWaybill ? "快递批次" : "发票号", shipmentTitle(batch)],
          [
            "整批范围",
            <span key="scope">
              <button
                type="button"
                className="wg-contract-toggle"
                aria-expanded={expanded}
                onClick={() => expand(!expanded)}
              >
                {contracts.length} 份合同
              </button>
              {" · "}{batch.lines} 行分配
            </span>,
          ],
          ["最晚出库日", batch.day],
        ]}
      />
      {expanded && (
        <ul className="wg-batch-contracts" aria-label="整批合同号" tabIndex={0}>
          {contracts.map((c) => <li key={c}>{c}</li>)}
        </ul>
      )}
      <label className="wg-arrival-date">
        实际到厂日期
        <input
          className="qc-control"
          type="date"
          required
          value={arrived}
          min={batch.day!}
          max={today}
          disabled={saving || !!error}
          onChange={(e) => setDate(e.target.value)}
        />
      </label>
      {(invalid || error) && (
        <p role="alert">{error || "请选择最晚出库日至今天之间的日期"}</p>
      )}
      <ShipmentItems items={items} changed={changed} />
      {!!batch.unitWarnings && (
        <p>{batch.unitWarnings} 行单位不同，保留原数量和单位，未换算。</p>
      )}
      {!!batch.removedCount && (
        <p>已移出的 {batch.removedCount} 行不计入本次到厂，登记后不可恢复到本票。</p>
      )}
      <p>整批 {batch.lines} 行将一并登记，保存后不可重复登记或修改。</p>
    </Modal>
  );
}
