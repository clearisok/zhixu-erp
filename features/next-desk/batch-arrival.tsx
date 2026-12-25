"use client";

import { useState } from "react";
import { Modal } from "@/components/foundation/modal";
import type { GpsShipmentSummary } from "../../server/cargo/gps-view";
import { json } from "./data";
import { Facts } from "./gps-details";
import { shipmentTitle } from "./gps-model";

export type ArrivalDraft = {
  batch: GpsShipmentSummary;
  contracts: string[];
  signature: string;
  today: string;
};

export function BatchArrival({
  draft,
  close,
  refresh,
}: {
  draft: ArrivalDraft;
  close: () => void;
  refresh: () => void;
}) {
  const { batch, contracts, signature, today } = draft;
  const [arrived, setDate] = useState(today);
  const [saving, setSaving] = useState(false);
  const [error, fail] = useState("");
  const invalid = !arrived || arrived < batch.day! || arrived > today;
  async function save() {
    if (saving || invalid || error) return;
    setSaving(true);
    try {
      await json("cargo/arrivals", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Zhixu-Request": "1" },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({ group: batch.id, signature, arrived }),
      });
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
      onClose={close}
      closeDisabled={saving}
      footer={
        <>
          <button className="wn-btn" disabled={saving} onClick={close}>
            {error ? "关闭" : "取消"}
          </button>
          <button
            className="wn-btn solid"
            disabled={saving || invalid || !!error}
            onClick={save}
          >
            {saving ? "登记中…" : "确认整批到厂"}
          </button>
        </>
      }
    >
      <Facts
        rows={[
          [batch.expressByDay ? "快递批次" : "发票号", shipmentTitle(batch)],
          [
            "整批范围",
            contracts.length + " 份合同 · " + batch.lines + " 行分配",
          ],
          ["最晚出库日", batch.day],
        ]}
      />
      <label className="wg-row">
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
      <p>以下合同在本批次的全部分配行将一并登记，保存后不可重复登记或修改。</p>
      <div className="wg-row">
        {contracts.map((c) => (
          <span key={c}>{c}</span>
        ))}
      </div>
    </Modal>
  );
}
