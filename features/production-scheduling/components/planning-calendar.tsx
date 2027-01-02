"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";
import { ArrowDownToLine, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, GripVertical, LockKeyhole } from "lucide-react";
import { distance, shift } from "../../next-desk/readiness";
import { todayCN, units } from "../../next-desk/model";
import { dueDay, type RankRow } from "../planning-ranking";
import { materialCheck, validDate } from "../planning-stock";
import "./planning-calendar.css";

type Props = {
  rows: RankRow[];
  baseDate?: string;
  active?: number;
  trial?: number;
  open: (j: number) => void;
  move: (from: number, before: number | null) => void;
  insert: (before: number | null) => void;
};

const md = (day: string) => day.slice(5).replace("-", "/");
const nameOf = (r: RankRow) => r.d || r.contract || r.refs?.[0]?.so || r.c || "未填款号";
const range = (r: RankRow) => (r.start === r.end ? md(r.start) : md(r.start) + " – " + md(r.end));

function WindowBar({ start, row }: { start: string; row: RankRow }) {
  if (!validDate(row.start) || !validDate(row.end) || row.start > row.end) return <span className="lc-off">日期待核</span>;
  const from = distance(start, row.start);
  const to = distance(start, row.end);
  if (from >= 14 || to < 0)
    return (
      <span className="lc-off">
        {to < 0 ? "← " : ""}
        {range(row)}
        {from >= 14 ? " →" : ""}
      </span>
    );
  const left = Math.max(from, 0);
  const right = Math.min(to, 13) + 1;
  const short = right - left < 4;
  const beside = left >= 6;
  return (
    <>
      <span className="lc-bar" style={{ gridColumn: left + 1 + " / " + (right + 1) }}>
        {!short && range(row)}
      </span>
      {short && (
        <span
          className="lc-short"
          style={{
            gridColumn: beside ? "1 / " + (left + 1) : right + 1 + " / 15",
            textAlign: beside ? "right" : "left",
          }}
        >
          {range(row)}
        </span>
      )}
    </>
  );
}

export function PlanningCalendar(props: Props) {
  const { active, trial, baseDate } = props;
  const rows = props.rows.map((r) => (!r.gid && r.j !== trial ? { ...r, start: "", end: "" } : r));
  const base = baseDate && validDate(baseDate) ? baseDate : todayCN();
  const focus = rows.find((r) => r.j === trial) || rows.find((r) => r.j === active);
  // A changed proposal should reveal its new position even if the user had paged away.
  const key = [base, rows[0]?.gid, trial, active, focus?.start, focus?.seq].join(":");
  return <CalendarView key={key} {...props} rows={rows} focus={focus} base={base} />;
}

function CalendarView({ rows, trial, open, move, insert, focus, base }: Props & { focus?: RankRow; base: string }) {
  const current = focus || rows.find((r) => r.end >= base) || rows[0];
  const [selected, select] = useState(current?.j);
  const [start, setStart] = useState(() =>
    shift(
      current && validDate(current.start) && (focus || current.start > base || current.end < base) ? current.start : base,
      -2,
    ),
  );
  const [source, drag] = useState<number>();
  const [over, hover] = useState<number | null>();
  const scroller = useRef<HTMLDivElement>(null);
  const chosen = rows.find((r) => r.j === selected) || current;
  const days = Array.from({ length: 14 }, (_, i) => shift(start, i));
  const trying = trial !== undefined;
  // Inserting anywhere before the last frozen assignment would also shift it.
  const frozen = rows.reduce(
    (last, r, i) => (r.locked || (!r.explicitState && r.j !== trial && r.gid && r.start && r.start <= base) ? i : last),
    -1,
  );
  const trialIndex = rows.findIndex((r) => r.j === trial);
  const movable = (i: number) => i > frozen && (!trying || rows[i].j === trial);
  const accepts = (i: number, from: number) => i > frozen && (from < 0 || (from > frozen && i !== from && i !== from + 1));

  function reveal(j?: number) {
    const box = scroller.current;
    const item = box?.querySelector<HTMLElement>('[data-lc-row="' + j + '"]');
    if (!box || !item) return;
    const header = box.firstElementChild?.clientHeight || 0;
    if (item.offsetTop < box.scrollTop + header || item.offsetTop + item.offsetHeight > box.scrollTop + box.clientHeight) {
      box.scrollTop = Math.max(0, item.offsetTop - Math.max(header, (box.clientHeight - item.offsetHeight) / 2));
    }
    box.scrollLeft = 0;
  }
  const focusId = current?.j;
  useEffect(() => {
    if (focusId !== undefined) reveal(focusId);
  }, [focusId]);

  function locate(row: RankRow) {
    if (validDate(row.start)) setStart(shift(row.start, -2));
    select(row.j);
    reveal(row.j);
  }
  function clear() {
    drag(undefined);
    hover(undefined);
  }
  function dropTarget(i: number) {
    const before = rows[i]?.j ?? null;
    const from = rows.findIndex((r) => r.j === source);
    const allow = from >= 0 && movable(from) && accepts(i, from);
    return {
      "data-over": allow && over === before,
      onDragOver(e: DragEvent) {
        if (!allow) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        hover(before);
      },
      onDragLeave(e: DragEvent) {
        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) hover(undefined);
      },
      onDrop(e: DragEvent) {
        e.preventDefault();
        clear();
        if (!allow || source === undefined) return;
        if (trying) insert(before);
        else move(source, before);
      },
    };
  }
  const canAppend = trying && accepts(rows.length, trialIndex);
  return (
    <section className="planning-cal" aria-label="两周排单日历">
      <div className="lc-tools">
        <b aria-live="polite">
          {start} — {days[13]}
        </b>
        <div>
          <button type="button" aria-label="上两周" onClick={() => setStart(shift(start, -14))}>
            <ChevronLeft />
          </button>
          <button type="button" title={base} onClick={() => setStart(base)}>
            起算日
          </button>
          <button type="button" disabled={!chosen} onClick={() => chosen && locate(chosen)}>
            定位所选
          </button>
          <button type="button" aria-label="下两周" onClick={() => setStart(shift(start, 14))}>
            <ChevronRight />
          </button>
        </div>
      </div>
      <div className="lc-scroll" ref={scroller}>
        <div className="lc-line lc-head">
          <span>款号 / 排量 / 颜色</span>
          <div className="lc-days">
            {days.map((day) => {
              const weekday = new Date(day).getUTCDay();
              return (
                <span key={day} title={day} data-sunday={weekday === 0} data-now={day === base}>
                  {"日一二三四五六"[weekday]}
                  <b>{day.slice(8)}</b>
                </span>
              );
            })}
          </div>
          <span>物料</span>
          <span>{trying ? "插入位置" : "调序"}</span>
        </div>
        {rows.map((row, i) => {
          const own = row.j === trial;
          const title = nameOf(row);
          const variant = row.color || row.colorRef || row.contract || row.refs?.[0]?.so || row.c;
          const quantity = units(row.q) + " 件";
          const name = [title, quantity, row.color, row.colorRef !== row.color && row.colorRef, row.c, row.contract]
            .filter(Boolean)
            .join(" · ");
          const period = validDate(row.start) && validDate(row.end) ? row.start + " — " + row.end : "日期待核";
          const label = [title, quantity, variant, period].filter(Boolean).join(" · ");
          const due = dueDay(row);
          const check = materialCheck(row.q, row.p, row.start, row.stock);
          const notice = [row.fabric, row.auxiliary, row.firstCut].filter(Boolean).join(" · ");
          const info = [name, period, due && (row.batches?.length && row.batches.length > 1 ? "末批 " : "离厂 ") + due]
            .filter(Boolean)
            .join(" · ");
          const canDrag = movable(i);
          const handle = {
            draggable: canDrag,
            onDragStart(e: DragEvent) {
              if (!canDrag) {
                e.preventDefault();
                return;
              }
              e.dataTransfer.setData("text/plain", label);
              e.dataTransfer.effectAllowed = "move";
              drag(row.j);
            },
            onDragEnd: clear,
          };
          return (
            <div
              key={row.j}
              className="lc-line lc-row"
              data-lc-row={row.j}
              data-picked={chosen?.j === row.j}
              data-trial={own}
              data-locked={i <= frozen}
              data-source={row.j === source}
              {...dropTarget(i)}
            >
              <div className="lc-id">
                <span
                  className="lc-grip"
                  {...handle}
                  title={i <= frozen ? "锁定区域" : canDrag ? "拖到目标款前或队尾" : undefined}
                >
                  {i <= frozen ? <LockKeyhole aria-label="锁定" /> : canDrag && <GripVertical />}
                </span>
                <button
                  type="button"
                  title={info}
                  aria-label={"查看 " + label + " 的物料与订单"}
                  onClick={() => {
                    select(row.j);
                    open(row.j);
                  }}
                >
                  <b>{title}</b>
                  <small>
                    <span>{quantity}</span>
                    {variant && <span>{variant}</span>}
                  </small>
                </button>
              </div>
              <button
                type="button"
                className="lc-days lc-track"
                {...handle}
                title={info}
                aria-label={"定位 " + info}
                aria-pressed={chosen?.j === row.j}
                onClick={() => locate(row)}
              >
                {days.map((day, j) => (
                  <i
                    key={day}
                    style={{ gridColumn: j + 1 }}
                    data-sunday={new Date(day).getUTCDay() === 0}
                    data-now={day === base}
                  />
                ))}
                <WindowBar start={start} row={row} />
              </button>
              <button
                type="button"
                className="lc-stock"
                data-tone={check.tone}
                aria-label={label + " · " + check.label + "，查看物料"}
                title={notice || check.label}
                onClick={() => {
                  select(row.j);
                  open(row.j);
                }}
              >
                <span>{check.label}</span>
                {check.deadline && <small>{md(check.deadline)} 开工前</small>}
              </button>
              <div className="lc-act">
                {i <= frozen ? (
                  <span>锁定</span>
                ) : own ? (
                  <b>试排</b>
                ) : trying ? (
                  <button
                    type="button"
                    disabled={!accepts(i, trialIndex)}
                    aria-label={"插在 " + label + " 前"}
                    onClick={() => insert(row.j)}
                  >
                    插在前面
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={i <= frozen + 1}
                      aria-label={"上移 " + label}
                      onClick={() => move(row.j, rows[i - 1].j)}
                    >
                      <ChevronUp />
                    </button>
                    <button
                      type="button"
                      disabled={i === rows.length - 1}
                      aria-label={"下移 " + label}
                      onClick={() => move(row.j, rows[i + 2]?.j ?? null)}
                    >
                      <ChevronDown />
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
        {!rows.length && <p className="lc-empty">本组暂无排单</p>}
        {(trying || source !== undefined) && (
          <div className="lc-tail" {...dropTarget(rows.length)}>
            <button type="button" disabled={!canAppend} onClick={() => insert(null)}>
              <ArrowDownToLine />
              {trying ? (canAppend ? "插入队尾" : "已在队尾") : "拖至队尾"}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
