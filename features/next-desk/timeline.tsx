"use client";
import { moveQueue } from "./flow-model";
import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/foundation";
import type { PlanQueueRead } from "@/features/production-scheduling/server/production-plan-client";
import { RiskRows, useCargo, Badge } from "./boards";
import { readiness, shift, distance } from "./readiness";
import { units, todayCN } from "./model";

export function Timeline({
  queue,
  open,
  go,
  blocked,
  canMove,
  move,
}: {
  queue: PlanQueueRead;
  open: (id: string) => void;
  go: (url: string) => void;
  blocked: boolean;
  canMove: (id: string) => boolean;
  move: (ids: string[]) => void;
}) {
  const [source, drag] = useState(-1);
  const { data, info } = useCargo(),
    today = todayCN();
  const [anchor, set] = useState(""),
    [selected, pick] = useState("");
  const focus =
    queue.assignments.find((a) => a.id === selected) ?? queue.assignments[0];
  if (!focus) return null;
  const first = shift(queue.assignments[0].plannedStartDate, -2);
  const start = anchor || first;
  const days = Array.from({ length: 14 }, (_, i) => shift(start, i));
  const label = (id: string) =>
    queue.ordersById[id]?.styleNo ||
    queue.ordersById[id]?.factoryStyleNo ||
    queue.ordersById[id]?.orderNo ||
    "待核对";
  const signal = (id: string, date: string) =>
    data ? readiness(data, id, date, today) : null;
  const result = signal(focus.orderId, focus.plannedStartDate);
  return (
    <section className="wb-pane wb-line">
      <div className="wb-row">
        <b>
          排单日历　{start} — {days.at(-1)}
        </b>
        <div className="wb-tools">
          <Button
            variant="secondary"
            aria-label="上两周"
            onClick={() => set(shift(start, -14))}
          >
            <ChevronLeft size={16} />
          </Button>
          <Button variant="secondary" onClick={() => set(today)}>
            今天
          </Button>
          <Button
            variant="secondary"
            onClick={() => set(shift(focus.plannedStartDate, -2))}
          >
            定位所选
          </Button>
          <Button
            variant="secondary"
            aria-label="下两周"
            onClick={() => set(shift(start, 14))}
          >
            <ChevronRight size={16} />
          </Button>
        </div>
      </div>
      {queue.assignments.some((a) => canMove(a.id)) && (
        <small>
          拖动带 ⠿
          的排单调整顺序，或使用下方移位按钮。固定或已有执行记录的排单不能跨越。
        </small>
      )}
      <div className="wb-scroll">
        <div className="wb-calendar">
          <div className="wb-week">
            <b>款号 / 计划数量</b>
            {days.map((day) => (
              <span key={day} data-now={day === today}>
                {"日一二三四五六"[new Date(day).getUTCDay()]}
                <b>{day.slice(8)}</b>
              </span>
            ))}
            <b>整单备料</b>
          </div>
          {queue.assignments.map((a, i) => {
            const from = distance(start, a.plannedStartDate),
              to = distance(start, a.plannedEndDate),
              risk =
                a === focus ? result : signal(a.orderId, a.plannedStartDate);
            return (
              <button
                type="button"
                key={a.id}
                className="wb-week"
                draggable={!blocked && canMove(a.id)}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", a.id);
                  drag(i);
                }}
                onDragEnd={() => drag(-1)}
                onDragOver={(e) => {
                  if (source >= 0 && canMove(a.id)) e.preventDefault();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const ids = moveQueue(
                    queue.assignments.map((x) => x.id),
                    source,
                    i,
                    queue.assignments.map((x) => !canMove(x.id)),
                  );
                  if (ids && !blocked) move(ids);
                  drag(-1);
                }}
                data-drop={source >= 0 && source !== i && canMove(a.id)}
                aria-pressed={focus === a}
                onClick={() => {
                  pick(a.id);
                  if (from >= 14 || to < 0) set(shift(a.plannedStartDate, -2));
                }}
              >
                <span>
                  {canMove(a.id) ? "⠿ " : ""}
                  {i + 1}. {label(a.orderId)}
                  <small>
                    {units(a.plannedQuantity)} 件 ·{" "}
                    {a.colorNameSnapshot || "整单"}
                  </small>
                </span>
                {days.map((day, j) => (
                  <i
                    style={{ gridColumn: j + 2 }}
                    key={day}
                    data-now={day === today}
                  />
                ))}
                <span>
                  {risk ? (
                    <Badge tone={risk.rank < 3 ? "yellow" : "green"}>
                      {risk.label}
                    </Badge>
                  ) : (
                    info
                  )}
                </span>
                {from < 14 && to >= 0 ? (
                  <strong
                    style={{
                      gridColumn:
                        Math.max(0, from) + 2 + " / " + (Math.min(13, to) + 3),
                    }}
                  >
                    {a.plannedStartDate.slice(5)} — {a.plannedEndDate.slice(5)}
                  </strong>
                ) : (
                  <small style={{ gridColumn: "2/16" }}>
                    {from >= 14 ? "后续排单 →" : "← 较早排单"}{" "}
                    {a.plannedStartDate}
                  </small>
                )}
              </button>
            );
          })}
        </div>
      </div>
      <div className="wb-inspector">
        <div className="wb-row">
          <b>
            {label(focus.orderId)} · {queue.ordersById[focus.orderId]?.orderNo}
          </b>
          <span>
            {focus.plannedStartDate} 上线 · {focus.requiredWorkdays} 个工作日
          </span>
          <div className="wb-tools">
            {data && (
              <Button
                disabled={blocked}
                variant="secondary"
                onClick={() =>
                  go("/transit?order=" + encodeURIComponent(focus.orderId))
                }
              >
                核对出运
              </Button>
            )}
            <Button disabled={blocked} onClick={() => open(focus.orderId)}>
              订单排单
            </Button>
          </div>
        </div>
        {result && (
          <>
            <div className="wb-row">
              <b>备料检查 · {result.issues} 项需跟进</b>
              <span>整单覆盖日　{result.eta || "待核实"}</span>
            </div>
            <RiskRows result={result} />
          </>
        )}
      </div>
    </section>
  );
}

// Always use the server's proposed dates, including shifted neighbours.
export function PreviewReadiness({
  changes,
}: {
  changes: {
    after: {
      id: string | null;
      orderId: string;
      plannedStartDate: string;
      status: string;
    };
  }[];
}) {
  const { data, info } = useCargo();
  const proposed = changes.filter((c) => c.after.status === "planned");
  if (!proposed.length) return null;
  if (!data) return <p role="status">{info}</p>;
  const today = todayCN();
  return (
    <section className="wb-preview">
      <b>变更后备料检查</b>
      {changes.map(({ after }, index) => {
        if (after.status !== "planned") return null;
        const result = readiness(
          data,
          after.orderId,
          after.plannedStartDate,
          today,
        );
        return (
          <details key={after.id ?? index}>
            <summary>
              第 {index + 1} 行 · {after.plannedStartDate} 上线{" "}
              <Badge tone={result.rank < 3 ? "yellow" : "green"}>
                {result.label}
              </Badge>
            </summary>
            <RiskRows result={result} />
          </details>
        );
      })}
    </section>
  );
}
