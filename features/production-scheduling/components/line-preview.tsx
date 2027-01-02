"use client";
import { factoryDate } from "../line-board-display";
import { useState } from "react";
import { Button, Modal } from "@/components/foundation";
import { ChevronDown, PackageOpen, SlidersHorizontal } from "lucide-react";
import { timeWindows, shortDate as md, period, amount } from "../planning-options";
import { dueDay, type Slot } from "../planning-ranking";
import { atSlot } from "../line-readiness";
import { materialCheck } from "../planning-stock";
import { supply } from "../line-supply";
import { applyEdit, booking, pendingQty, pendingPause, type Place } from "../line-plan";
import type { Line, Plan, Seed } from "../line-types";

import { WindowPicker } from "./planning-picker";

import "./line-impact.css";

export type Choice = Place & { strategy: "auto" | "group" | "manual" };
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
function compareEffects(p: Plan, updated: Plan, rows: Seed[], main: Line) {
  const old = new Map(p.slots.map((line) => [line.id, line]));
  const orders = new Map(rows.map((row) => [row.j, row]));
  return updated.slots.flatMap((line) => {
    const was = old.get(line.id);
    if (!was || line.id === main.id || (line.start === was.start && line.end === was.end)) return [];
    const r = orders.get(line.id)!;
    const due = dueDay(r);
    const before = due ? Math.max(0, days(due, was.end)) : null;
    const after = due ? Math.max(0, days(due, line.end)) : null;
    const added = before === null || after === null ? 0 : Math.max(0, after - before);
    const shift = days(was.end, line.end);
    const risk = added ? 2 : !due || line.end === due ? 1 : 0;
    return [{ line, was, name: r.d, customer: r.c, due, before, after, added, shift, risk }];
  });
}
type Impact = ReturnType<typeof compareEffects>[number];
type Position = Pick<
  Slot,
  "no" | "before" | "start" | "end" | "changed" | "added" | "worse" | "margin" | "unknown" | "batchRisk" | "stockRisk"
> & { lateDays?: number };
const noHarm = (s: Position) => !s.added && !s.worse && !s.unknown && !s.stockRisk && !s.batchRisk;
function comparePositions(
  ranking: Slot[],
  preferred: Slot | undefined,
  rawFirst: Slot | undefined,
  windows: ReturnType<typeof timeWindows>,
  group: number,
  day: string,
  adjusting: boolean,
) {
  // Existing slots move within the group selected by the planner. Only new
  // orders have a global ranking. Both use the same dates as the time picker.
  const available: Position[] = adjusting
    ? windows.map((w) => ({
        no: group,
        before: w.before,
        start: w.start,
        end: w.end,
        changed: w.moved,
        added: w.added,
        worse: w.worse,
        margin: day ? days(w.end, day) : null,
        unknown: 0,
        batchRisk: 0,
        stockRisk: 0,
      }))
    : ranking;
  const onTime = available.filter((s) => s.margin !== null && s.margin >= 0);
  const compare = (a: Position, b: Position) =>
    a.added - b.added || a.worse - b.worse || a.changed - b.changed || a.end.localeCompare(b.end);
  const priority = rawFirst ?? [...available].sort((a, b) => a.end.localeCompare(b.end) || compare(a, b))[0];
  // If both rankings already agree, also let the manager keep every later date intact.
  const untouched = available.find((s) => !s.changed);
  const protect =
    preferred && preferred !== rawFirst && noHarm(preferred)
      ? preferred
      : (untouched ?? onTime.find(noHarm) ?? available.find(noHarm) ?? preferred ?? [...available].sort(compare)[0]);
  const scope = adjusting ? "本组" : "各组";
  let reason = "";
  if (!available.length) reason = scope + "暂无可选时段";
  else if (!day) reason = "本单缺离厂日，无法判断能否按期";
  else if (!onTime.length) reason = scope + "均赶不上离厂日，最少晚 " + Math.min(...available.map((s) => -s.margin!)) + " 天";
  else if (!onTime.some(noHarm))
    reason = onTime.every((s) => s.added || s.worse)
      ? scope + "没有既保本单按期、又不增加后单晚交的时段"
      : "可按期的位置均需核实后单风险";
  return { protect, priority, reason };
}

export function previewBooking(p: Plan, rows: Seed[], input: Choice) {
  try {
    const { strategy, ...intent } = input;
    const {
      directory,
      ranking,
      intent: request,
      r,
      stock,
      floor,
      src,
      releaseDate,
      preferred,
      rawFirst,
    } = booking(p, rows, intent, true);
    const chosen =
      strategy === "auto"
        ? (preferred ?? ranking.all[0])
        : strategy === "group"
          ? ranking.all.find((x) => x.no === input.group)
          : null;
    const edit: Place = { ...intent, group: chosen?.no ?? input.group, before: chosen ? chosen.before : input.before };
    const updated = applyEdit(p, rows, edit);
    const main = updated.slots.find((t) => t.id === request.j)!;
    const current = ranking.all.find((x) => x.no === edit.group && x.before === edit.before);
    const windows = timeWindows(directory, {
      ...request,
      gid: p.groups.find((t) => t.groupNo === edit.group)!.home,
      before: edit.before,
    });
    const slot = windows.find((t) => t.before === edit.before);
    if (!slot || !main || slot.start !== main.start || slot.end !== main.end)
      throw new Error("试排位置已变化，请重新选择时段。");
    const impacts = compareEffects(p, updated, directory, main);
    const effects = impacts.map((item) => item.line);
    const day = dueDay(directory.find((z) => z.j === main.id)!);
    const options = comparePositions(ranking.all, preferred, rawFirst, windows, edit.group, day, !!src);
    const advice = supply(p, { ...r, j: src ? r.j : -r.j, p: edit.daily, q: edit.q });
    const concurrent = p.slots.some(
      (s) => s.order === r.j && s.id !== edit.id && (s.state === "planned" || s.state === "online"),
    );
    const decision = advice.gate ? atSlot(advice.gate, main.start) : null;
    const check = decision ?? materialCheck(edit.q, edit.daily, main.start, stock);
    const short = !concurrent && check.tone === "bad";
    const shortageNote =
      !decision && !short && !advice.confirmed && check.tone !== "good"
        ? advice.flags.find((flag) => flag === "欠料待核" || flag === "采购待下单")
        : "";
    const materialDate = floor > edit.earliest ? floor : advice.date;
    const early = !!materialDate && main.start < materialDate;
    const added = impacts.filter((item) => item.added && !item.before).length;
    const worse = impacts.filter((item) => item.added && item.before).length;
    const lateDays = impacts.reduce((n, item) => n + item.added, 0);
    const unknown = impacts.filter((item) => !item.due).length;
    const reasons: string[] = [];
    if (day && day < main.end) reasons.push("本单预计晚 " + days(day, main.end) + " 天");
    if (added || worse)
      reasons.push(
        [added ? "新增晚交 " + added + " 段" : "", worse ? "原晚交加重 " + worse + " 段" : ""].filter(Boolean).join("，") +
          "，合计增加 " +
          lateDays +
          " 天",
      );
    if (unknown) reasons.push(unknown + " 段后单缺少离厂日，改期风险待核");
    if (current?.batchRisk) reasons.push(current.batchRisk + " 段后单的分批离厂风险上升");
    if (current?.stockRisk) reasons.push(current.stockRisk + " 段后单需核实物料");
    if (early)
      reasons.push(
        md(main.start) +
          " 上线，早于 " +
          md(materialDate) +
          (advice.confirmed && advice.date === materialDate ? " 已确认料期" : " 建议料期"),
      );
    if (decision && decision.tone !== "good") reasons.push(decision.detail + "。仅预留产能，开工前需复核。");
    else if (short) reasons.push(check.label + "，请先核实能否开工");
    if (shortageNote) reasons.push("物料备注提示" + shortageNote + "，请核实能否开工");
    return {
      data: {
        updated,
        main,
        edit,
        windows,
        slot,
        current,
        ranking,
        directory,
        r,
        stock,
        floor,
        src,
        releaseDate,
        effects,
        impacts,
        options,
        day,
        advice,
        decision,
        check,
        shortageNote,
        materialDate,
        early,
        added,
        worse,
        lateDays,
        unknown,
        concurrent,
        reasons,
      },
      error: "",
    };
  } catch (e) {
    return { error: (e as Error).message, data: null };
  }
}
export type Trial = NonNullable<ReturnType<typeof previewBooking>["data"]>;
export function selectSlot(s: Pick<Slot, "no" | "before">): Partial<Choice> {
  return { strategy: "manual", group: s.no, before: s.before };
}

// The confirmation is for one exact preview, never for the next choice or a refreshed plan.
export function submitPreview(
  t: Trial | null,
  approved: Trial | undefined,
  busy: boolean,
  confirm: (review: Trial | undefined) => void,
  apply: (edit: Place) => void,
) {
  if (!t || busy) return;
  if (t.reasons.length && approved !== t) {
    confirm(t);
    return;
  }
  confirm(undefined);
  apply(t.edit);
}
function dateShift(a: string, b: string) {
  const short = a.slice(0, 4) === b.slice(0, 4);
  return (short ? md(a) : a.slice(2).replaceAll("-", "/")) + " → " + (short ? md(b) : b.slice(2).replaceAll("-", "/"));
}
function ImpactList({ items }: { items: Impact[] }) {
  if (!items.length) return null;
  const risks = [...items].sort((a, b) => b.risk - a.risk || b.added - a.added);
  return (
    <ul className="li-impacts" aria-label="后单改期明细">
      {risks.map(({ line, was, name, customer, due, before, after, added, shift, risk }) => {
        const timing = (d: string) =>
          d === due ? "当天" : d < due ? "余 " + days(d, due) + " 天" : "晚 " + days(due, d) + " 天";
        return (
          <li key={line.id} data-risk={risk}>
            <span>
              <strong>{name}</strong> · {customer || "客户待核"}
            </span>
            <span>{shift ? "下线 " + dateShift(was.end, line.end) : "上线 " + dateShift(was.start, line.start)}</span>
            <span>
              {before === null || after === null ? "离厂日待核" : timing(was.end) + " → " + timing(line.end)}
              {added > 0 && <b>（+{added} 天）</b>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
type Props = {
  input: Choice;
  source: Seed;
  p: Plan;
  trial: Trial | null;
  err: string;
  busy: boolean;
  patch: (value: Partial<Choice>) => void;
  cancel: () => void;
  apply: (edit: Place) => void;
  materials: () => void;
};
export function LinePreview({ input: x, source: r, p, trial: t, err, busy, patch, cancel, apply, materials }: Props) {
  const [picker, show] = useState(false),
    [more, expand] = useState(false);
  const [approval, confirm] = useState<Trial>();
  const max = pendingQty(p, r, x.id);
  const end = t?.main.end,
    day = t?.day ?? dueDay(r),
    gap = day && end ? Math.round((Date.parse(day) - Date.parse(end)) / 86400000) : null;
  const previous = t?.slot.previous;
  const stock = t?.check;
  const concurrent = p.slots.some(
    (s) => s.order === x.order && s.id !== x.id && (s.state === "planned" || s.state === "online"),
  );
  const style = gap !== null && gap < 0 ? "fl-bad" : gap === 0 ? "fl-shift" : "";
  const paused = pendingPause(p, x.order);
  const issue = t?.added || t?.worse;
  return (
    <section className="lb-preview" aria-label="插单试排">
      <div className="lb-preview-head" data-impact={!!t?.effects.length}>
        <div>
          <b>{r.d}</b>
          <small>{r.c}</small>
        </div>
        <button className="lb-period" aria-label="选择插入位置" disabled={!t} onClick={() => show(true)}>
          <b>
            {t ? period(t.main.start, t.main.end) : "时段待核"} <ChevronDown />
          </b>
          <small>
            {t ? (t.edit.before === null ? "队尾" : previous ? "接 " + previous.d : "队首") + " · 换位置" : "请检查输入"}
          </small>
        </button>
        <div>
          <b>{day ? md(day) + " 离厂" : "离厂待核"}</b>
          <small className={style}>
            {gap === null ? "" : gap < 0 ? "晚 " + -gap + " 天" : gap ? "余 " + gap + " 天" : "当天离厂"}
          </small>
        </div>
        {!!t?.effects.length && (
          <div>
            <b>影响 {t.effects.length} 段后单</b>
            <small className={issue ? "fl-bad" : ""}>
              {issue
                ? [t?.added ? "新增晚交 " + t.added : "", t?.worse ? "加重 " + t.worse : ""].filter(Boolean).join(" · ")
                : t?.unknown
                  ? "离厂待核"
                  : t?.impacts.some((i) => i.due === i.line.end)
                    ? "下线当天离厂"
                    : "无新增晚交"}
            </small>
          </div>
        )}
      </div>
      <div className="lb-controls">
        <label>
          排量
          <input
            type="number"
            min={1}
            max={max}
            title={"最多可排 " + amount(max)}
            aria-label="本次排量"
            value={x.q || ""}
            onChange={(e) => patch({ q: Number(e.target.value) })}
          />
        </label>
        <label>
          {r.estimated && x.daily > 0 && x.daily === r.p ? "估算日产" : "日产"}
          <input
            type="number"
            min={1}
            max={100000}
            aria-label="预计日产"
            value={x.daily || ""}
            onChange={(e) => patch({ daily: Number(e.target.value) })}
          />
        </label>
        <button className="lb-extra" aria-expanded={more} onClick={() => expand(!more)}>
          <SlidersHorizontal />
          设置
        </button>
        <button
          className={"lb-extra " + (stock?.tone === "bad" || t?.shortageNote ? "fl-bad" : "")}
          onClick={materials}
          aria-label="查看试排物料"
        >
          <PackageOpen />
          {t?.shortageNote || (concurrent ? "分批待核" : stock?.label || "物料")}
        </button>
        <div className="lb-insert">
          <button className="lb-extra" onClick={cancel}>
            取消
          </button>
          <Button size="compact" disabled={!t || busy} onClick={() => submitPreview(t, undefined, busy, confirm, apply)}>
            {x.id
              ? "应用调整"
              : t?.decision && t.decision.tone !== "good"
                ? "预留 " + t.edit.group + " 组"
                : "排入 " + (t?.edit.group || x.group) + " 组"}
          </Button>
        </div>
      </div>

      {more && (
        <div className="lb-controls lb-basis">
          <label>
            最早上线
            <input
              type="date"
              min={factoryDate()}
              max="9999-12-31"
              value={x.earliest}
              onChange={(e) => patch({ earliest: e.target.value })}
            />
          </label>
          <label>
            <input type="checkbox" checked={x.capacity} onChange={(e) => patch({ capacity: e.target.checked })} />
            复核后单日产
          </label>
          <label>
            <input type="checkbox" checked={x.wait} onChange={(e) => patch({ wait: e.target.checked })} />
            等续料接上
          </label>
          {x.strategy !== "auto" && !x.id && (
            <button className="lb-text" onClick={() => patch({ strategy: "auto" })}>
              跟随推荐
            </button>
          )}
          <label className="lb-remark">
            分配明细
            <input
              maxLength={200}
              value={x.details}
              placeholder="颜色、尺码、PO 或批次"
              onChange={(e) => patch({ details: e.target.value })}
            />
          </label>
        </div>
      )}
      {t && <ImpactList items={t.impacts} />}
      {err && (
        <p role="alert" className="fl-bad">
          {err}
        </p>
      )}
      {t && x.q < max && (
        <p>
          剩余 {amount(max - x.q)} 留在待排区，可继续分组。
          {!more && (
            <button className="lb-text" onClick={() => expand(true)}>
              填写分配明细
            </button>
          )}
        </p>
      )}
      {paused && !x.id && (
        <p>
          原 {paused.group} 组 · {md(paused.actualEnd)} 暂停 · {paused.details || paused.reason}{" "}
          {t?.edit.group === paused.group ? " · 原组续做" : ""}
        </p>
      )}
      {t && !t.early && t.materialDate > x.earliest && t.advice.confirmed && t.advice.date === t.materialDate && (
        <div className="li-notice">已确认料期 {md(t.materialDate)}，已按较晚日期试排</div>
      )}
      {t && t.early && t.materialDate > x.earliest && (
        <div className="li-notice" data-risk={t.early}>
          早于{t.advice.confirmed && t.advice.date === t.materialDate ? "已确认" : "建议"}料期 {md(t.materialDate)}
          <button className="lb-text" type="button" disabled={busy} onClick={() => patch({ wait: true })}>
            等料后重算
          </button>
        </div>
      )}
      {t?.releaseDate && t.releaseDate > x.earliest && <p className="fl-shift">余量最早可于 {md(t.releaseDate)} 上线</p>}
      {!x.capacity && <p className="fl-shift">后单沿用原工期</p>}
      {t && approval === t && (
        <Modal
          open
          className="fl-modal li-confirm"
          title="确认这次排单的影响"
          closeDisabled={busy}
          onClose={() => confirm(undefined)}
          footer={
            <>
              <Button variant="secondary" disabled={busy} onClick={() => confirm(undefined)}>
                返回调整
              </Button>
              <Button disabled={busy} onClick={() => submitPreview(t, approval, busy, confirm, apply)}>
                {t.decision && t.decision.tone !== "good" ? "仅预留产能" : "确认并排入草稿"}
              </Button>
            </>
          }
        >
          <strong>
            {r.d} · {amount(t.main.q)}
          </strong>
          <div>
            {t.edit.group} 组 · {period(t.main.start, t.main.end)}
            {day && " · " + md(day) + " 离厂"}
          </div>
          <ul className="li-risks">
            {t.reasons.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <ImpactList items={t.impacts} />
        </Modal>
      )}
      {picker && t && (
        <WindowPicker
          group={t.edit.group}
          source={{ ...r, q: x.q, p: x.daily }}
          before={t.edit.before}
          windows={t.windows}
          recommended={t.ranking.all.find((v) => v.no === t.edit.group)?.before}
          close={() => show(false)}
          select={(before) => {
            patch({ group: t.edit.group, before, strategy: "manual" });
            show(false);
          }}
        />
      )}
    </section>
  );
}
