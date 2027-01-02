"use client";

import { Modal } from "@/components/foundation/modal";
import type {
  GpsShipment,
  GpsShipmentSummary,
} from "../../server/cargo/gps-view";
import { GpsPending, GpsTable, useGps, useGpsQuery } from "./gps-client";
import { Facts } from "./gps-details";
import { amount, shipmentTitle } from "./gps-model";
import { ShipmentStart } from "./start-links";

export function useShipmentItems(
  batch: GpsShipmentSummary,
  capturedAt?: string,
  orderId?: string,
  transitRevision?: string,
  paused = false,
) {
  const params = new URLSearchParams({ group: batch.id });
  if (orderId) params.set("orderId", orderId);
  if (transitRevision) params.set("transitRevision", transitRevision);
  const overview = useGps()?.data;
  const changed = !!transitRevision && transitRevision !== overview?.calendar?.revision;
  const request = useGpsQuery<GpsShipment>(changed || paused ? null : "/shipment?" + params);
  const detail = request.data;
  if (changed || !detail) return { ...request, lines: undefined, changed };

  // Never let the list and its detail silently span different syncs or contracts.
  const actual = new Set(detail.lines.map((line) => line.orderId));
  const matches =
    detail.capturedAt === capturedAt &&
    detail.shipment.id === batch.id &&
    detail.lines.length === batch.lines &&
    actual.size === batch.orderIds.length &&
    batch.orderIds.every((id) => actual.has(id)) &&
    detail.lines.every((line) => line.batch.group === batch.id);
  return {
    ...request,
    lines: matches ? detail.lines : undefined,
    changed: !matches,
  };
}

export function ShipmentItemsDialog({
  batch,
  capturedAt,
  orderId,
  transitRevision,
  close,
}: {
  batch: GpsShipmentSummary;
  capturedAt: string;
  orderId?: string;
  transitRevision?: string;
  close: () => void;
}) {
  const items = useShipmentItems(batch, capturedAt, orderId, transitRevision);
  if (items.changed) return (
    <Modal open title="关联物料" className="wg-shipment-modal" onClose={close}>
      <ShipmentItems items={items} />
    </Modal>
  );
  return (
    <Modal open title="关联物料" className="wg-shipment-modal" onClose={close}>
      <Facts
        rows={[
          [batch.expressByDay || batch.independentWaybill ? "快递批次" : "发票号", shipmentTitle(batch)],
          [
            "查看范围",
            orderId
              ? items.lines?.[0]?.contract
              : batch.orderIds.length + " 份合同",
          ],
          ["分配行数", batch.lines],
        ]}
      />
      {!!items.lines?.length && !items.changed && (
        <div className="wn mt-c1-shipment">
          <ShipmentStart
            group={batch.id}
            orderId={orderId || ""}
            capturedAt={capturedAt}
            refresh={items.retry}
          />
        </div>
      )}
      <ShipmentItems items={items} />
    </Modal>
  );
}

export function ShipmentItems({
  items,
  changed,
}: {
  items: ReturnType<typeof useShipmentItems>;
  changed?: boolean;
}) {
  if (changed || items.changed)
    return <p role="alert">批次已变化，请关闭后刷新并重新核对。</p>;
  if (!items.lines) return <GpsPending {...items} />;
  return <ShipmentItemTable lines={items.lines} />;
}

export function ShipmentItemTable({ lines }: { lines: GpsShipment["lines"] }) {
  return (
    <GpsTable
      label="本批物料明细"
      columns={["款号", "品名", "颜色", "数量"]}
      rows={lines.map((line) => ({
        id: line.batch.id,
        cells: [
          line.style || "—",
          line.name || "—",
          line.color || "—",
          <div key="qty">
            {amount(line.batch.qty)} {(line.batch.shipmentUnit ?? line.unit) || "单位待核"}
            {line.batch.freightParts?.map((p,i)=><small key={i}>{p.day} 到厂 {amount(p.amount)} {line.batch.shipmentUnit||line.unit}</small>)}
            {line.batch.freightHeld && <small>到厂数量待核 · {line.receiving?.issue||"原单归属变化"}</small>}
            {line.batch.unitWarning && <small>{line.batch.unitWarning}</small>}
          </div>,
        ],
      }))}
    />
  );
}
