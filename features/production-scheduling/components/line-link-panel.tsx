"use client";

import { period, shortDate } from "../planning-options";
import type { links } from "../line-link";
import type { LinkChoice } from "../line-types";
import "./line-link.css";

export type Policy = "keep" | "shift" | "smart";
type Preview = ReturnType<typeof links>;
export function choiceFor(view: Preview | null, policy: Policy): LinkChoice | undefined {
  if (!view || policy === "keep") return;
  const selected = policy === "smart" ? view.best : view.normal;
  if (!selected.effects.length || selected.clash || (policy === "shift" && view.err)) return;
  return { policy, signature: selected.signature };
}

export function LinkPanel({
  view,
  policy,
  choose,
  busy,
  standalone = false,
}: {
  view: Preview;
  policy: Policy;
  choose: (p: Policy) => void;
  busy: boolean;
  standalone?: boolean;
}) {
  const pick = policy === "smart" ? view.best : view.normal;
  const rows = [...pick.effects].sort(
    (a, b) => Number(b.late > b.was) - Number(a.late > a.was) || Number(b.mat.tone === "bad") - Number(a.mat.tone === "bad"),
  );
  const problem = policy === "shift" && view.err;
  const hold = policy === "keep";
  const blocked = pick.blocked + pick.unsure;
  const title = hold ? (view.keep.clash ? "原排期有冲突" : "保留原排期") : policy === "smart" ? pick.label : "按原序";
  return (
    <section className="ll-preview" aria-label="后续排期影响">
      <div className="ll-bar">
        <strong>后续排期</strong>
        <div role="group" aria-label="衔接方式">
          {!standalone && (
            <button type="button" disabled={busy} aria-pressed={hold} onClick={() => choose("keep")}>
              只记反馈
            </button>
          )}
          <button type="button" disabled={busy} aria-pressed={policy === "shift"} onClick={() => choose("shift")}>
            按原序
          </button>
          <button type="button" disabled={busy} aria-pressed={policy === "smart"} onClick={() => choose("smart")}>
            智能优化
          </button>
        </div>
      </div>
      <div className="ll-info" role="status">
        <strong data-bad={hold && view.keep.clash}>{title}</strong>
        {hold && rows.length > 0 && <span>若按原序</span>}
        {!!rows.length && (
          <>
            <span>{rows.length} 段改期</span>
            <span data-bad={!!(pick.added || pick.worse)}>
              新增晚交 {pick.added}
              {pick.worse ? " · 加重 " + pick.worse : ""}
              {pick.days ? " · " + (pick.days > 0 ? "+" : "") + pick.days + " 天" : ""}
            </span>
            {pick.saved > 0 && <span>消除晚交 {pick.saved}</span>}
          </>
        )}
        {!rows.length && !problem && (
          <span>{pick.clash ? "冲突尚未解决" : policy === "smart" ? "暂无更优调整" : "无需调整后单"}</span>
        )}
      </div>
      {problem && (
        <div role="alert" className="ll-note">
          {problem}
        </div>
      )}
      {policy === "smart" && view.tested > 1 && (
        <div className="ll-note">
          比较 {view.tested} 个方案 · 原序新增晚交 {view.normal.added} 段
          {view.normal.days > 0 ? " / " + view.normal.days + " 天" : ""} · 本组队尾 {shortDate(pick.tail)}
        </div>
      )}
      {!!rows.length && (
        <>
          <div className="ll-list" tabIndex={0} aria-label="改期订单明细">
            {rows.map(({ old, line, row, late, was, due, mat }) => (
              <div className="ll-item" key={line.id}>
                <b title={row.d}>
                  {line.group !== old.group ? old.group + "→" + line.group + "组 " : ""}
                  {row.d}
                </b>
                <span>
                  {period(old.start, old.end)} → {period(line.start, line.end)}
                </span>
                <span data-bad={!!late}>
                  {!due ? "离厂待核" : late ? "晚 " + late + " 天" : was ? "恢复按期" : shortDate(due) + " 离厂"}
                </span>
                <span data-bad={mat.tone === "bad"}>{mat.label}</span>
              </div>
            ))}
          </div>
          {!hold && (
            <div className="ll-note">
              后单进入草稿{blocked ? " · " + blocked + " 段待核料，仅预留产能" : ""}
              {pick.missing ? " · " + pick.missing + " 段缺离厂日" : ""}
            </div>
          )}
        </>
      )}
    </section>
  );
}
