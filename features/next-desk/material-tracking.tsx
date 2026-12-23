"use client";
import type { ReactNode } from "react";
import { Badge } from "./boards";
import { GpsTable } from "./gps-client";
import { amount } from "./gps-model";

export function TrackingFilters<T extends string>({
  choices,
  active,
  select,
}: {
  choices: readonly (readonly [T, string, number])[];
  active: T;
  select: (key: T) => void;
}) {
  return (
    <div className="wg-metrics" role="group" aria-label="物料关注项">
      {choices.map(([key, label, n]) => (
        <button
          key={key}
          aria-pressed={active === key}
          onClick={() => select(key)}
        >
          {label} <b>{amount(n)}</b>
        </button>
      ))}
    </div>
  );
}

type TrackingRow = {
  id: string;
  group: { id: string; heading: ReactNode };
  name: string;
  info: string;
  open: () => void;
  need: ReactNode;
  purchase: ReactNode;
  inbound: ReactNode;
  gap: number | null;
  outbound: ReactNode;
  sent: ReactNode;
  arrival: ReactNode;
  status: string;
  note: ReactNode;
  tone: "indigo" | "yellow" | "green";
};

export function TrackingTable({
  label,
  rows,
}: {
  label: string;
  rows: TrackingRow[];
}) {
  return (
    <GpsTable
      label={label}
      columns={[
        "物料 / 供应商",
        "需求",
        "采购",
        "入库",
        "入库缺口",
        "出库",
        "已出运",
        "到厂记录",
        "跟进建议",
      ]}
      rows={rows.map((r) => ({
        id: r.id,
        group: r.group,
        cells: [
          <div key="item">
            <button className="wn-link" onClick={r.open}>
              {r.name}
            </button>
            <small>{r.info}</small>
          </div>,
          r.need,
          r.purchase,
          r.inbound,
          r.gap !== null && r.gap > 0 ? (
            <strong key="gap" className="wg-track-short">
              {amount(r.gap)}
            </strong>
          ) : (
            amount(r.gap)
          ),
          r.outbound,
          r.sent,
          r.arrival,
          <div key="status">
            <Badge tone={r.tone}>{r.status}</Badge>
            {r.note && <small>{r.note}</small>}
          </div>,
        ],
      }))}
    />
  );
}
