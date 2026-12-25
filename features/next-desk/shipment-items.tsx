"use client";

import type { GpsShipment, GpsShipmentSummary } from "../../server/cargo/gps-view";
import { GpsPending, GpsTable, useGpsQuery } from "./gps-client";
import { amount } from "./gps-model";

export function useShipmentItems(batch: GpsShipmentSummary, capturedAt?: string) {
  const request = useGpsQuery<GpsShipment>("/shipment?group=" + batch.id);
  const detail = request.data;
  if (!detail) return { ...request, lines: undefined, changed: false };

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
  return (
    <GpsTable
      label="本批物料明细"
      columns={["款号", "品名", "颜色", "数量"]}
      rows={items.lines.map((line) => ({
        id: line.batch.id,
        cells: [
          line.style || "—",
          line.name || "—",
          line.color || "—",
          amount(line.batch.qty) + " " + (line.unit || "单位待核"),
        ],
      }))}
    />
  );
}
