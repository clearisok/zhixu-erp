"use client";
import { useMemo, useState } from "react";
import { Button, Modal } from "@/components/foundation";
import { amount, period, shortDate as md } from "../planning-options";
import { dueDay } from "../planning-ranking";
import { late } from "../planning-engine";
import { type Workspace } from "../line-plan";
import { priorities } from "../line-next";
import { countChanges } from "../line-diff";
import { capacityPlan, riskStats } from "../line-risk";
import type { BatchSpec, Line, Seed } from "../line-types";
import type { BatchPreview } from "../line-batch";
import { normalizeOrderText, orderSearch } from "./planning-picker";
import "./line-batch.css";

type Props = {
  w: Workspace;
  basis: BatchSpec["basis"];
  busy: boolean;
  error: string;
  close: () => void;
  preview: (spec: BatchSpec) => Promise<BatchPreview>;
  apply: (spec: BatchSpec, digest: string) => void;
};
const names = { stable: "原组优先", capacity: "产能优先", buffer: "交期余量", continuity: "接款连续", steady: "临期回排" };
function label(row: Seed, s?: Line) {
  if (!s) return "未排入";
  const due = dueDay(row),
    days = late(row, s.end);
  return !due
    ? "缺离厂日"
    : days
      ? "晚 " + days + " 天"
      : due === s.end
        ? "当天离厂"
        : "余 " + Math.round((Date.parse(due) - Date.parse(s.end)) / 86400000) + " 天";
}
const timing = (s?: Line) => (s ? s.group + " 组 · " + period(s.start, s.end) : "—");
const matches = (r: Seed, q: string) => !q || orderSearch(r).includes(normalizeOrderText(q));
function metric(from: number, to: number) {
  return from === to ? String(to) : from + " → " + to;
}
function extraEvidence(text: string, shown: string[]) {
  const seen = new Set(shown.flatMap((s) => s.split(" · ")));
  return text
    .split(" · ")
    .filter((s) => !seen.has(s))
    .join(" · ");
}
export function LineBatch({ w, basis, busy, error, close, preview, apply }: Props) {
  const { rows, plan } = w;
  const base = plan;
  const jobs = useMemo(() => priorities(base, rows), [base, rows]);
  const [ids, select] = useState(() => new Set(jobs.map((t) => t.r.j)));
  const [mode, pickMode] = useState<NonNullable<BatchSpec["materialMode"]>>("ready");
  const [readyOnly, strict] = useState(false),
    [query, search] = useState(""),
    [filter, show] = useState("all");
  const [running, run] = useState(false),
    [fault, fail] = useState("");
  const [result, set] = useState<{ trial: BatchPreview; spec: BatchSpec }>();
  const trial = result?.trial;
  const selected = jobs.filter((t) => ids.has(t.r.j));
  const passing = selected.filter((t) => t.mat.gate?.kind === "ready").length;
  const gaps = selected.filter((t) => t.mat.gate?.kind === "gap").length;
  const review = selected.length - passing - gaps;
  const visible = jobs.filter(
    (t) =>
      matches(t.r, query) &&
      (filter === "all" ||
        (filter === "urgent" && t.urgent) ||
        (filter === "check" && t.mat.gate?.kind === "review") ||
        (filter === "gap" && t.mat.gate?.kind === "gap") ||
        (filter === "ready" && t.mat.gate?.kind === "ready") ||
        (filter === "due" && !t.due) ||
        (filter === "back" && t.back)),
  );
  const every = visible.length > 0 && visible.every((t) => ids.has(t.r.j));
  function choose(keys: number[], on: boolean) {
    const next = new Set(ids);
    for (const key of keys)
      if (on) next.add(key);
      else next.delete(key);
    select(next);
  }
  function clear() {
    search("");
    show("all");
    fail("");
  }
  async function generate() {
    if (running) return;
    const spec = { basis, ids: selected.map((t) => t.r.j), readyOnly: mode === "ready" && readyOnly, materialMode: mode };
    run(true);
    fail("");
    try {
      const trial = await preview(spec);
      clear();
      set({ trial, spec });
    } catch (e) {
      fail(e instanceof Error ? e.message : "请重新读取计划后再试");
    } finally {
      run(false);
    }
  }
  const count = trial?.list.filter((t) => t.id).length || 0;
  const changed = trial ? countChanges(plan, trial.plan) : 0;
  const busyNow = busy || running;
  return (
    <Modal
      open
      className="line-batch"
      title={trial ? "核对批量试排" : "批量智能试排"}
      onClose={close}
      closeDisabled={busyNow}
      footer={
        <>
          <span className="bt-total">
            {trial
              ? count + (mode === "forecast" ? " 单推演 · " : " 单排入 · ") + (ids.size - count) + " 单跳过"
              : "已选 " + ids.size + " 单 · " + amount(selected.reduce((n, t) => n + t.edit.q, 0))}
          </span>
          <Button variant="secondary" disabled={busyNow} onClick={close}>
            取消
          </Button>
          {result ? (
            <>
              <Button
                variant="secondary"
                disabled={busyNow}
                onClick={() => {
                  clear();
                  set(undefined);
                }}
              >
                调整范围
              </Button>
              {mode !== "forecast" && count > 0 && (
                <Button disabled={busyNow || !changed} onClick={() => apply(result.spec, result.trial.digest)}>
                  {!changed
                    ? "与当前计划相同"
                    : mode === "conditional"
                      ? "预留产能（" + count + "）"
                      : "放入草稿（" + count + "）"}
                </Button>
              )}
            </>
          ) : (
            <Button disabled={busyNow || !ids.size} onClick={generate}>
              {running ? "正在比较各组…" : "生成试排"}
            </Button>
          )}
        </>
      }
    >
      {(fault || error) && (
        <div className="bt-error" role="alert">
          {fault || error}
        </div>
      )}
      {!trial ? (
        <>
          <div className="bt-intro">
            {
              <>
                <b>选择待排订单</b>　先比较最迟开工、料期和插单影响。预览不会改动计划。
              </>
            }
          </div>
          <div className="bt-gate">
            <select
              aria-label="供料条件"
              disabled={busyNow}
              value={mode}
              onChange={(e) => pickMode(e.target.value as typeof mode)}
            >
              <option value="ready">仅排可衔接</option>
              <option value="conditional">包含待核占位</option>
              <option value="forecast">全量产能推演 · 只读</option>
            </select>
            <span>
              可衔接 <b>{passing}</b>
            </span>
            <span>
              物料待核 <b>{review}</b>
            </span>
            <span className="bt-warn">
              供料缺口 <b>{gaps}</b>
            </span>
          </div>
          <div className="bt-tools">
            <input
              type="search"
              placeholder="款号、客户、颜色或合同"
              aria-label="搜索批量订单"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <select aria-label="批量筛选" value={filter} onChange={(e) => show(e.target.value)}>
              <option value="all">全部 {jobs.length}</option>
              <option value="urgent">急单</option>
              <option value="back">暂停返排</option>
              <option value="check">物料待核</option>
              <option value="gap">供料缺口</option>
              <option value="ready">可衔接</option>
              <option value="due">缺离厂日</option>
            </select>
            {
              <>
                <button onClick={() => select(new Set(visible.map((t) => t.r.j)))} disabled={busyNow}>
                  只选筛选结果
                </button>
                {visible.length > 5 && (
                  <button disabled={busyNow} onClick={() => select(new Set(visible.slice(0, 5).map((t) => t.r.j)))}>
                    只选前 5 单
                  </button>
                )}
                {mode === "ready" && (
                  <label>
                    <input type="checkbox" checked={readyOnly} disabled={busyNow} onChange={(e) => strict(e.target.checked)} />
                    另限交期有余量、日产明确且后单不动
                  </label>
                )}
              </>
            }
          </div>
          {running && (
            <div role="status" className="bt-loading">
              正在逐单核对可用时段、后续交期和产能…
            </div>
          )}
          <div className="bt-list">
            <table>
              <thead>
                <tr>
                  {
                    <th>
                      <input
                        type="checkbox"
                        aria-label="全选筛选结果"
                        ref={(e) => {
                          if (e) e.indeterminate = !every && visible.some((t) => ids.has(t.r.j));
                        }}
                        disabled={busyNow || !visible.length}
                        checked={every}
                        onChange={(e) =>
                          choose(
                            visible.map((t) => t.r.j),
                            e.target.checked,
                          )
                        }
                      />
                    </th>
                  }
                  <th>款号 / 客户</th>
                  <th>排量 / 日产</th>
                  <th>离厂日</th>
                  <th>最迟开工</th>
                  <th>物料参考</th>
                </tr>
              </thead>
              <tbody>
                {visible.map(({ r, edit, day, due, mat, alert, back, urgent, limited }) => (
                  <tr key={r.j} data-active={ids.has(r.j)}>
                    {
                      <td>
                        <input
                          type="checkbox"
                          disabled={busyNow}
                          aria-label={"选择 " + r.d + " " + r.c + " " + (r.color || "")}
                          checked={ids.has(r.j)}
                          onChange={(e) => choose([r.j], e.target.checked)}
                        />
                      </td>
                    }
                    <td>
                      <b>
                        {urgent ? "急 · " : back ? "返排 · " : ""}
                        {r.d}
                      </b>
                      <small>{[r.c, r.color].filter(Boolean).join(" · ")}</small>
                    </td>
                    <td>
                      {amount(edit.q)}
                      <small>
                        {edit.daily} / 天{r.estimated ? " · 估" : ""}
                      </small>
                    </td>
                    <td>{due ? md(due) : "待核"}</td>
                    <td className={limited ? "bt-error" : ""}>{day ? md(day) : "—"}</td>
                    <td>
                      {mat.status}
                      {mat.date ? " · " + md(mat.date) : ""}
                      <small className={alert ? "bt-warn" : ""}>{alert || mat.gate?.explain}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!visible.length && <p>没有符合当前筛选的订单</p>}
          </div>
          <div className="bt-note">
            {mode === "forecast"
              ? "仅比较全部订单的产能和交期，不放入草稿。"
              : mode === "conditional"
                ? "待核单只预留产能，已有缺口的单留在待排区。"
                : "交接时备足前三个工作日的用量，后续批次须能接到下线。缺资料或有缺口的单会跳过。"}
          </div>
        </>
      ) : (
        <Result mode={mode} w={w} trial={trial} query={query} search={search} filter={filter} show={show} />
      )}
    </Modal>
  );
}

function Result({
  mode,
  w,
  trial,
  query,
  search,
  filter,
  show,
}: {
  mode: BatchSpec["materialMode"];
  w: Workspace;
  trial: BatchPreview;
  query: string;
  search: (v: string) => void;
  filter: string;
  show: (v: string) => void;
}) {
  const { rows, plan } = w;
  const before = riskStats(plan, rows),
    stress = riskStats(capacityPlan(plan), rows);
  const projected = capacityPlan(trial.plan);
  const directory = new Map(rows.map((r) => [r.j, r]));
  const old = new Map(plan.slots.map((s) => [s.id, s]));
  const inserted = new Set(trial.list.map((t) => t.id));
  const material = new Map(trial.materials.map((t) => [t.order, t]));
  const affected = trial.plan.slots.filter(
    (s) =>
      !inserted.has(s.id) &&
      old.has(s.id) &&
      (s.start !== old.get(s.id)!.start || s.end !== old.get(s.id)!.end || s.group !== old.get(s.id)!.group),
  );
  const items = [
    ...trial.list,
    ...affected.map((s) => ({ id: s.id, order: s.order, why: "原队列随插单调整", warning: "", backtrack: false })),
  ]
    .map((t) => {
      const r = directory.get(t.order)!,
        s = trial.plan.slots.find((x) => x.id === t.id),
        a = old.get(t.id),
        b = projected.slots.find((x) => x.id === t.id);
      const due = dueDay(r),
        delay = s ? late(r, s.end) : 0,
        worse = delay > (a ? late(r, a.end) : 0);
      const mat = material.get(t.order);
      const risk = !s || !due || t.warning || delay || s.end === due || (b && late(r, b.end) > delay);
      const moved = !!s && !!a && (a.group !== s.group || a.start !== s.start || a.end !== s.end);
      return {
        t,
        r,
        s,
        a,
        b,
        mat,
        due,
        worse,
        risk,
        moved,
        changed: !!s && !inserted.has(t.id),
        priority: worse ? 0 : mat?.kind === "gap" ? 1 : !s ? 2 : risk ? 3 : 4,
      };
    })
    .sort((a, b) => a.priority - b.priority || (a.due || "9999").localeCompare(b.due || "9999"));
  const shown = items.filter(
    (x) =>
      matches(x.r, query) &&
      (filter === "all" ||
        filter === x.mat?.kind ||
        (filter === "moved" && x.moved) ||
        (filter === "risk" && x.risk) ||
        (filter === "changed" && x.changed) ||
        (filter === "skip" && !x.s) ||
        (filter === "worse" && x.worse)),
  );
  return (
    <>
      <div className="bt-summary">
        <span>原计划 → {mode === "forecast" ? "全量推演" : "试排"}</span>
        <span>晚交（单）</span>
        <span>累计（天）</span>
        <span>当天离厂</span>
        <span>缺交期</span>
        <span>全厂排期</span>
        {(["late", "days", "tight", "unknown"] as const).map((k) => (
          <b key={k}>{metric(before[k], trial.stats[k])}</b>
        ))}
        <span>按日产复核</span>
        {(["late", "days", "tight", "unknown"] as const).map((k) => (
          <span key={k}>{metric(stress[k], trial.forecast[k])}</span>
        ))}
      </div>
      <div className="bt-gate">
        {(
          [
            ["ready", "可衔接"],
            ["review", "物料待核"],
            ["gap", "供料缺口"],
          ] as const
        ).map(([id, name]) => (
          <button key={id} aria-pressed={filter === id} onClick={() => show(filter === id ? "all" : id)}>
            {name} {trial.materials.filter((m) => m.kind === id).length}
          </button>
        ))}
        <span>
          {mode === "forecast" ? "只读 · 未核料仅估产能" : mode === "conditional" ? "待核单仅占位" : "只排可衔接订单"}
        </span>
      </div>
      {trial.trials.length > 1 && (
        <details className="bt-options">
          <summary>
            前 {trial.trials[0].order.length} 单换序比较 · {trial.trials.length} 种开局
          </summary>
          {trial.trials.map((item) => (
            <div key={item.index}>
              <span>{item.order.map((j) => directory.get(j)?.d).join(" → ")}</span>
              <b>
                全厂 {item.cost[0]} 单晚交 · {item.cost[1]} 天
              </b>
            </div>
          ))}
          <small>仅比较这几单加入原队列后的结果，整批结果见上方。</small>
        </details>
      )}
      <div className="bt-tools">
        <input
          type="search"
          placeholder="查找款号、客户、颜色"
          aria-label="搜索试排结果"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        {(
          [
            ["all", "全部", items.length],
            ["moved", "变动", items.filter((t) => t.moved).length],
            ["worse", "新增或加重晚交", items.filter((t) => t.worse).length],
            ["risk", "需核对", items.filter((t) => t.risk).length],
            ["changed", "受影响后单", affected.length],
            ["skip", "跳过", items.filter((t) => !t.s).length],
          ] as const
        )
          .filter(([id, , n]) => n || id === "all")
          .map(([id, name, n]) => (
            <button key={id} aria-pressed={filter === id} onClick={() => show(id)}>
              {name} {n}
            </button>
          ))}
      </div>
      <div className="bt-list">
        <table>
          <thead>
            <tr>
              <th>款号 / 排量</th>
              <th>原排期</th>
              <th>试排组别与时段</th>
              <th>离厂日</th>
              <th>结果 / 依据</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ r, t, s, a, b, mat, due, worse, changed }) => (
              <tr key={t.id + "-" + r.j}>
                <td>
                  <b>{r.d}</b>
                  <small>
                    {r.c} · {amount(s?.q || r.q)}
                  </small>
                </td>
                <td>
                  {timing(a)}
                  {changed && <small>原队列调整</small>}
                </td>
                <td>
                  <b>{s && a && s.start === a.start && s.end === a.end && s.group === a.group ? "不变" : timing(s)}</b>
                  {s && b && s.end < b.end && <small className="bt-warn">日产推算至 {md(b.end)}</small>}
                </td>
                <td>{due ? md(due) : "—"}</td>
                <td className={worse ? "bt-error" : s && s.end === due ? "bt-warn" : ""}>
                  {label(r, s)}
                  {mat && (
                    <small
                      data-material={mat.kind}
                      className={mat.kind === "gap" ? "bt-error" : mat.kind === "review" ? "bt-warn" : ""}
                    >
                      {filter !== mat.kind && mat.label !== mat.reason ? mat.label + " · " : ""}
                      {mat.reason}
                    </small>
                  )}
                  {t.warning && t.warning !== mat?.reason && t.warning !== mat?.label && (
                    <small className="bt-warn">{t.warning}</small>
                  )}
                  {(mat || t.why) && (
                    <details>
                      <summary>查看依据</summary>
                      {extraEvidence(t.why || mat?.detail || "", [mat?.label || "", mat?.reason || "", t.warning])}
                      {mat && (
                        <div>
                          <a href={"/production-scheduling?kit=" + r.j} target="_blank" rel="noreferrer">
                            查看到柬批次与分色用量 ↗
                          </a>
                        </div>
                      )}
                    </details>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!shown.length && <p>此项没有匹配记录</p>}
      </div>
      <div className="bt-note">
        {trial.list.every((t) => !t.id)
          ? "没有符合所选条件的订单。可补充齐套数量，或调整范围试算产能。"
          : "采用" + names[trial.policy] + "方案 · 比较 " + trial.alternatives.length + " 种策略。"}
        {mode === "forecast"
          ? "未计待核物料实际等待时间。"
          : mode === "conditional"
            ? "待核订单须在开工前复核。"
            : "已跳过物料未核或无法接续的订单。"}{" "}
      </div>
    </>
  );
}
