"use client";

import { useEffect, useState } from "react";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { Drawer, Modal } from "@/components/foundation";
import type { GpsOverview } from "../../server/cargo/gps-view";
import type { TransitTimes } from "../../server/cargo/transit-times";
import { GpsPending, useGps, useGpsQuery } from "./gps-client";
import { GpsDrawer } from "./gps-details";
import { mode, shipmentTitle } from "./gps-model";
import { addDay } from "./transit-model";
import "./transit-calendar.css";

type Count = (date: string) => number;
type Pick = (key: string) => void;
const short = (date: string) => date.slice(5).replace("-", "/");
const tabs = [
  ["late", "逾期"],
  ["today", "今天"],
  ["next", "未来 7 天"],
  ["unknown", "无预计"],
];

export function useTransitExpiry(calendar: GpsOverview["calendar"]) {
  const [expired, mark] = useState<typeof calendar>();
  useEffect(() => {
    if (!calendar?.freshFor) return;
    const timer = setTimeout(() => mark(calendar), calendar.freshFor);
    return () => clearTimeout(timer);
  }, [calendar]);
  return !!calendar && (!calendar.freshFor || calendar === expired);
}

function Month({
  day,
  selected,
  count,
  choose,
  close,
}: {
  day: string;
  selected: string;
  count: Count;
  choose: Pick;
  close: () => void;
}) {
  const [month, move] = useState(selected.slice(0, 7) + "-01");
  const first = (new Date(month).getUTCDay() + 6) % 7;
  const next = addDay(month, 31).slice(0, 7) + "-01";
  const last = Number(addDay(next, -1).slice(-2));
  const select = (date: string) => {
    choose(date === day ? "today" : date);
    close();
  };
  return (
    <Modal
      open
      title="按预计到厂日查看"
      onClose={close}
      className="wn-drawer wg-calendar-modal"
      footer={
        <>
          <small role="status">本月待到厂 {count(month.slice(0, 7))} 批</small>
          <button className="wn-btn" onClick={() => select(day)}>
            回到今天
          </button>
        </>
      }
    >
      <div className="wn wg-month">
        <div className="wg-month-title">
          <button
            className="wn-btn"
            aria-label="上个月"
            onClick={() => move(addDay(month, -1).slice(0, 7) + "-01")}
          >
            <ChevronLeft />
          </button>
          <strong aria-live="polite">
            {month.slice(0, 4)} 年 {Number(month.slice(5, 7))} 月
          </strong>
          <button className="wn-btn" aria-label="下个月" onClick={() => move(next)}>
            <ChevronRight />
          </button>
        </div>
        <div className="wg-month-days">
          {Array.from("一二三四五六日", (letter) => (
            <small key={letter}>{letter}</small>
          ))}
          {Array.from({ length: first }, (_, i) => (
            <span key={i} />
          ))}
          {Array.from({ length: last }, (_, i) => {
            const date = addDay(month, i);
            const n = count(date);
            return (
              <button
                key={date}
                aria-current={date === day ? "date" : undefined}
                aria-label={date + " 待到厂 " + n + " 批"}
                aria-pressed={date === selected}
                className={n ? "wg-due" : ""}
                onClick={() => select(date)}
              >
                {i + 1}
                <small className={date < day ? "wg-overdue" : ""}>{n ? n + "批" : ""}</small>
              </button>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}

const duration = (v: number | null) => (v === null ? "—" : v + " 天");

function History({
  revision,
  rows,
  close,
  go,
}: {
  revision: string;
  rows: GpsOverview["shipments"];
  close: () => void;
  go: Pick;
}) {
  const [selected, select] = useState("");
  const [sample, open] = useState("");
  const ctx = useGps();
  const req = useGpsQuery<TransitTimes>("/transit-times?transitRevision=" + revision);
  const data = req.data;
  const index = new Map(rows.map((s) => [s.id, s]));
  const changed =
    data &&
    (data.revision !== revision || data.methods.some((m) => m.recent.some((r) => !index.has(r.id))));
  return (
    <>
      <Drawer open title="运输时效" className="wn-drawer wg-drawer" onClose={close}>
        <div className="wn wg-detail wg-transit-history">
          {changed ? (
            <GpsPending error="出运批次已变更，请刷新" retry={() => ctx?.refresh()} />
          ) : !data ? (
            <GpsPending {...req} />
          ) : (
            <>
              <div className="wg-month-title">
                <strong>已核实整票 · 中位数</strong>
                <small>截至 {data.day}</small>
              </div>
              <div className="wg-duration">
                <span>运输方式</span>
                <span>参考时效</span>
                <span>近 10 批</span>
                <span>全期</span>
              </div>
              {data.methods.map((m) => {
                const active = selected === m.mode;
                const name = m.mode === "Land quickly" ? "快陆" : mode(m.mode);
                return (
                  <div key={m.mode}>
                    <button
                      className="wg-duration"
                      aria-expanded={active}
                      onClick={() => select(active ? "" : m.mode)}
                    >
                      <span>
                        {name}
                        {m.mode === "Air" && <small>仅历史</small>}
                      </span>
                      <span>{m.reference} 天</span>
                      <span>
                        <b>{duration(m.recentMedian)}</b>
                        <small>{m.recent.length} 批</small>
                      </span>
                      <span>
                        {duration(m.median)}
                        <small>{m.count} 批</small>
                      </span>
                      {active ? <ChevronUp /> : <ChevronDown />}
                    </button>
                    {active && (
                      <div className="wg-transit-samples">
                        {m.recent.length ? (
                          m.recent.map((r) => (
                            <button key={r.id} onClick={() => open(r.id)}>
                              <span>{shipmentTitle(index.get(r.id)!)}</span>
                              <span>
                                {short(r.departed)} → {short(r.arrived)}
                              </span>
                              <b>{r.days} 天</b>
                              <ChevronRight />
                            </button>
                          ))
                        ) : (
                          <small>暂无合格样本</small>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              <small>
                统计全部可见批次，不受搜索和日期筛选影响。只计同日、同方式出库并有实际到厂记录的整票，排除按预计日补录和待复核批次。
              </small>
            </>
          )}
        </div>
      </Drawer>
      {sample && !changed && data && (
        <GpsDrawer
          value={{ type: "shipment", id: sample, orderId: "", transitRevision: revision, sample: true }}
          go={go}
          close={() => open("")}
        />
      )}
    </>
  );
}

export function TransitFilters({
  day,
  selected,
  choose,
  count,
  rows,
  calendar,
  stale,
  go,
}: {
  day: string;
  selected: string;
  choose: Pick;
  count: Count;
  rows: GpsOverview["shipments"];
  calendar: NonNullable<GpsOverview["calendar"]>;
  stale: boolean;
  go: Pick;
}) {
  const [modal, show] = useState<"month" | "history">();
  const custom = selected.includes("-");
  const ctx = useGps();
  const close = () => show(undefined);
  return (
    <>
      {stale && (
        <div className="wg-warning" role="status">
          快照已过期，按 {day} 查看。刷新前暂停登记和时效查询。
          <button className="wn-link" onClick={() => ctx?.refresh()}>
            刷新快照
          </button>
        </div>
      )}
      <div className="wg-metrics wg-arrival-tabs" role="group" aria-label="按预计到厂日筛选">
        {tabs.map(([k, label]) => (
          <button key={k} aria-pressed={selected === k} onClick={() => choose(k)}>
            {label}
            <b>{count(k)}</b>
          </button>
        ))}
        <button
          className="wg-pick-day"
          aria-pressed={custom}
          aria-haspopup="dialog"
          onClick={() => show("month")}
        >
          <CalendarDays />
          {custom ? selected : "选日期"}
          <ChevronDown />
        </button>
        {calendar.history && (
          <button
            className="wg-show-times"
            aria-haspopup="dialog"
            disabled={stale}
            onClick={() => show("history")}
          >
            运输时效
            <ChevronRight />
          </button>
        )}
      </div>
      {selected === "next" && (
        <div className="wg-week">
          {Array.from({ length: 7 }, (_, i) => {
            const date = addDay(day, i + 1);
            return (
              <button
                key={date}
                aria-label={date + " 待到厂 " + count(date) + " 批"}
                onClick={() => choose(date)}
              >
                {short(date)}
                <b>{count(date)} 批</b>
              </button>
            );
          })}
        </div>
      )}
      {modal === "month" && (
        <Month {...{ day, count, choose, close }} selected={custom ? selected : day} />
      )}
      {modal === "history" && calendar.history && !stale && (
        <History key={calendar.revision} revision={calendar.revision} {...{ rows, close, go }} />
      )}
    </>
  );
}
