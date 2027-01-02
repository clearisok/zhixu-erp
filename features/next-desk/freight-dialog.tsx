"use client";

import { useState } from "react";
import { Modal } from "@/components/foundation/modal";
import type {
  GpsShipmentSummary,
  GpsShipment,
} from "../../server/cargo/gps-view";
import type { FreightOption } from "../../server/cargo/freight-events";
import { json } from "./data";
import { GpsPending, GpsTable, useGps } from "./gps-client";
import { amount, shipmentTitle, lineTitle } from "./gps-model";
import { useShipmentItems } from "./shipment-items";
import "./freight.css";

type Selected = {
  batch: GpsShipmentSummary;
  option: FreightOption;
  contracts: string[];
};
export type FreightDraft = {
  tickets: Selected[];
  capturedAt: string;
  transitRevision?: string;
  portOnly: boolean;
};
type Line = GpsShipment["lines"][number];

function valid(s: string, row: Line) {
  return (
    !!row.receiving?.available &&
    /^(?:\d+|\d*\.\d{1,8})$/.test(s) &&
    Number(s) > 0 &&
    Number(s) <= row.receiving.remaining
  );
}

export function FreightDialog({
  draft,
  expired,
  close,
  refresh,
  saved,
  reviewExpress,
}: {
  draft: FreightDraft;
  expired: boolean;
  close: () => void;
  refresh: () => void;
  saved: (notice: string, atFactory: boolean) => void;
  reviewExpress?: () => void;
}) {
  const { tickets, capturedAt, transitRevision, portOnly } = draft;
  const { batch, option, contracts } = tickets[0];
  const current = useGps()?.data;
  const [port, choosePort] = useState(portOnly || option.canPort);
  const [day, setDay] = useState(option.today);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [saving, lock] = useState(false);
  const [error, fail] = useState("");
  const items = useShipmentItems(
    batch,
    capturedAt,
    undefined,
    transitRevision,
    port,
  );
  const changed =
    expired ||
    current?.capturedAt !== capturedAt ||
    (!!transitRevision && current.calendar?.revision !== transitRevision) ||
    tickets.some(
      ({ batch: b, option: o }) =>
        !o.signature || current.freight?.[b.id]?.signature !== o.signature,
    ) ||
    (!port &&
      (items.changed ||
        (!!items.data && items.data.freightVersion !== option.version)));
  const ready = items.lines ?? [];
  const available = ready.filter((l) => l.receiving?.available);
  const selected = available.filter((l) => picked[l.batch.id] !== undefined);
  const held = selected.filter((l) => l.receiving?.issue).length;
  const invalidAmount = selected.some((l) => !valid(picked[l.batch.id], l));
  const earliest = (
    !port && selected.length
      ? [option.port || "", ...selected.map((l) => l.receiving!.departed)]
      : tickets.map((t) => t.option.port || t.option.earliest)
  )
    .sort()
    .at(-1)!;
  const invalidDate = !day || day < earliest || day > option.today;
  const disabled = !!(
    changed ||
    error ||
    saving ||
    invalidDate ||
    (!port && (!selected.length || invalidAmount))
  );
  const whole =
    selected.length === available.length &&
    selected.every(
      (l) => Number(picked[l.batch.id]) === l.receiving?.remaining,
    );
  const remaining = available.filter(
    (l) =>
      !valid(picked[l.batch.id], l) ||
      Number(picked[l.batch.id]) !== l.receiving?.remaining,
  ).length;
  const total = tickets.reduce((n, t) => n + t.batch.lines, 0);
  const removed = tickets.reduce((n, t) => n + (t.batch.removedCount || 0), 0);
  const incomplete = ready.filter(
    (l) => l.receiving && !l.receiving.available && l.receiving.remaining > 0,
  ).length;

  function selectLine(id: string, value?: string) {
    const next = { ...picked };
    if (value === undefined) delete next[id];
    else next[id] = value;
    setPicked(next);
  }
  async function save() {
    if (disabled) return;
    lock(true);
    try {
      // Preserve the original whole-ticket receipt when all current lines were
      // explicitly selected. Its terms and existing audit history stay intact.
      const legacy = current?.arrivals?.[batch.id];
      const entire =
        !port &&
        !option.last &&
        !option.port &&
        !held &&
        whole &&
        selected.length === batch.lines &&
        legacy &&
        "signature" in legacy
          ? legacy.signature
          : undefined;
      const result: { held?: number } = await json(
        entire ? "cargo/arrivals" : "cargo/freight-events",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Zhixu-Request": "1",
          },
          signal: AbortSignal.timeout(20000),
          body: JSON.stringify(
            entire
              ? { group: batch.id, signature: entire, arrived: day }
              : {
                  kind: port ? "port" : "factory",
                  day,
                  tickets: tickets.map(({ batch: b, option: o }) => ({
                    group: b.id,
                    signature: o.signature,
                  })),
                  ...(!port
                    ? {
                        lines: selected.map((l) => ({
                          line: l.batch.id,
                          amount: Number(picked[l.batch.id]),
                        })),
                      }
                    : {}),
                },
          ),
        },
      );
      saved(
        (port
          ? tickets.length + " 票已登记到港"
          : shipmentTitle(batch) + " 已登记到厂 " + selected.length + " 行") +
          " · " +
          day +
          (result.held ? " · " + result.held + " 行到厂数量待核" : ""),
        !port,
      );
      close();
      refresh();
    } catch (e) {
      fail(
        (e as { status?: number }).status && e instanceof Error
          ? e.message
          : "未能核实结果，请关闭后刷新批次，核对后再登记",
      );
      lock(false);
    }
  }
  return (
    <Modal
      open
      title={
        portOnly ? "同船登记到港" : option.canPort ? "登记到货" : "确认到厂"
      }
      className="wg-shipment-modal wg-freight-modal"
      onClose={close}
      closeDisabled={saving}
      footer={
        <>
          <button
            className="wn-btn"
            disabled={saving}
            onClick={() => {
              close();
              if (error || changed) refresh();
            }}
          >
            {error || changed ? "关闭并刷新" : "取消"}
          </button>
          <button className="wn-btn solid" disabled={disabled} onClick={save}>
            {saving
              ? "登记中…"
              : port
                ? "确认到港"
                : whole && selected.length && !incomplete && !option.last
                  ? "确认整批到厂"
                  : "确认本次到厂"}
          </button>
        </>
      }
    >
      {!portOnly && (
        <div className="wg-freight-lead">
          <strong>{shipmentTitle(batch)}</strong>
          <span>
            {contracts.length} 份合同 · {batch.lines} 行分配
          </span>
          {option.port && <span>{option.port} 已到港</span>}
        </div>
      )}
      {!portOnly && option.canPort && (
        <div className="wg-decision-options" role="group" aria-label="到货节点">
          {[true, false].map((p) => (
            <button
              key={String(p)}
              className="wn-btn wg-arrival-toggle"
              aria-pressed={port === p}
              disabled={saving || !!error}
              onClick={() => choosePort(p)}
            >
              {p ? "已到港" : "已到厂"}
            </button>
          ))}
        </div>
      )}
      <label className="wg-arrival-date">
        {port ? "实际到港日期" : "实际到厂日期"}
        <input
          className="qc-control"
          type="date"
          value={day}
          min={earliest}
          max={option.today}
          required
          disabled={saving || !!error}
          onChange={(e) => setDay(e.target.value)}
        />
      </label>
      {(error || changed || invalidDate) && (
        <p role="alert">
          {error ||
            (changed
              ? "批次已变化，请刷新后重新选择"
              : "请选择" +
                (option.port ? "到港日" : "最晚出库日") +
                " " +
                earliest +
                " 至 " +
                option.today +
                " 之间的日期")}
        </p>
      )}
      {port ? (
        <>
          <GpsTable
            label="本次到港范围"
            columns={["发票或原单", "合同", "分配行"]}
            rows={tickets.map((t) => ({
              id: t.batch.id,
              cells: [
                shipmentTitle(t.batch),
                t.contracts.join("、"),
                t.batch.lines,
              ],
            }))}
          />
          <p>
            {tickets.length > 1
              ? "确认这 " + tickets.length + " 张发票在同一条船上。"
              : ""}
            共 {total} 行，仅记录到港，实收数量不变。
          </p>
        </>
      ) : !items.lines ? (
        !changed && <GpsPending {...items} />
      ) : (
        <>
          <div className="wg-freight-lead">
            <label>
              <input
                type="checkbox"
                disabled={saving || !available.length}
                checked={
                  !!available.length && selected.length === available.length
                }
                onChange={(e) =>
                  setPicked(
                    e.target.checked
                      ? Object.fromEntries(
                          available.map((l) => [
                            l.batch.id,
                            String(l.receiving!.remaining),
                          ]),
                        )
                      : {},
                  )
                }
              />{" "}
              全选可收明细
            </label>
            <span aria-live="polite">
              已选 {selected.length} 行 · 剩余 {remaining} 行待收
              {held ? " · " + held + " 行到厂数量待核" : ""}
            </span>
          </div>
          <div
            className="wg-scroll wg-freight-lines"
            role="region"
            tabIndex={0}
            aria-label="本次到厂明细"
          >
            {ready.map((l) => {
              const b = l.batch,
                r = l.receiving;
              const checked = picked[b.id] !== undefined;
              const name = l.contract + " " + lineTitle(l);
              const unit = b.shipmentUnit || l.unit || "单位待核";
              return (
                <div key={b.id} className="wg-freight-line">
                  <label>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!r?.available || saving}
                      onChange={(e) =>
                        selectLine(
                          b.id,
                          e.target.checked ? String(r!.remaining) : undefined,
                        )
                      }
                      aria-label={"选择 " + name}
                    />
                    <span>
                      <strong>{lineTitle(l)}</strong>
                      <small>
                        {l.style} · {l.contract} ·{" "}
                        {b.dispatch || b.issue || "原单待核"}
                      </small>
                      {!!b.freightParts?.length && (
                        <small>
                          {b.freightParts
                            .map(
                              (p) =>
                                p.day +
                                " 到厂 " +
                                amount(p.amount) +
                                " " +
                                unit,
                            )
                            .join("、")}
                        </small>
                      )}
                      {r?.issue && (
                        <small className="wg-freight-warning">
                          {r.available || b.freightHeld
                            ? "到厂数量待核 · "
                            : ""}
                          {r.issue}
                        </small>
                      )}
                    </span>
                  </label>
                  <div className="wg-freight-amount">
                    <span>
                      {r?.available
                        ? "可收 " + amount(r.remaining) + " " + unit
                        : r?.remaining === 0
                          ? "已登记"
                          : "未出库，本次不含"}
                    </span>
                    {checked && (
                      <input
                        className="qc-control"
                        aria-label={"本次到厂数量 " + name}
                        type="text"
                        inputMode="decimal"
                        aria-invalid={!valid(picked[b.id], l)}
                        disabled={saving}
                        value={picked[b.id]}
                        onChange={(e) =>
                          selectLine(b.id, e.target.value.trim())
                        }
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {invalidAmount && (
            <p role="alert">
              本次数量须大于零且不超过该行可收数量，最多 8 位小数。
            </p>
          )}
          {!!incomplete && (
            <p>{incomplete} 行未出库或缺少出库日期，本次不含。</p>
          )}
          {!!held && (
            <p>{held} 行只记录物流，暂不计入物料实收，补证后也不会自动计入。</p>
          )}
        </>
      )}
      {!!removed && (
        <p>已移出的 {removed} 行不计入本次登记，登记后不可恢复到本票。</p>
      )}
      {batch.unresolved && (
        <p>
          原单待匹配。登记后不能再归并或独立成批。
          {reviewExpress && (
            <button
              className="wn-link"
              disabled={saving || changed || !!error}
              onClick={reviewExpress}
            >
              先核实独立快递
            </button>
          )}
        </p>
      )}
      <p>
        {port ? "到港日期" : "本次到厂日期和数量"}
        保存后不可修改，登记范围不能再调整。
      </p>
    </Modal>
  );
}
