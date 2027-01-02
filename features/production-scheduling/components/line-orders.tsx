"use client";
import { useState, useMemo, useEffect, useRef } from "react";
import { ChevronRight, Flag, Search, X } from "lucide-react";
import { amount, shortDate } from "../planning-options";
import { materialCheck } from "../planning-stock";
import { dueDay } from "../planning-ranking";
import { pauseLabels, booking, pendingPause } from "../line-plan";
import { returnRisk } from "../line-link";
import { defaultPlace, nextChoices } from "../line-next";
import type { Seed, Plan } from "../line-types";
import { CustomerFilter, customerCode, normalizeOrderText, orderSearch } from "./planning-picker";

function Suggest({ row, plan, rows }: { row: Seed; plan: Plan; rows: Seed[] }) {
  const el = useRef<HTMLSpanElement>(null);
  const [hint, hintSet] = useState("");
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    let job: ReturnType<typeof setTimeout> | undefined;
    const watcher = new IntersectionObserver((entries) => {
      if (!entries[0].isIntersecting) return;
      watcher.disconnect();
      job = setTimeout(() => {
        const r = rows.find((t) => t.j === -row.j);
        if (!r) return;
        try {
          const b = booking(plan, rows, defaultPlace(plan, r, plan.groups.find((g) => !g.disabled)?.groupNo ?? 0), true);
          const top = b.ranking.all[0];
          hintSet(
            !top
              ? "需核对"
              : top.material.tone === "bad"
                ? "暂缓"
                : top.material.tone === "muted"
                  ? "试算 " + top.no + " 组"
                  : top.late
                    ? "预计晚 " + top.late + " 天"
                    : "推荐 " + top.no + " 组",
          );
        } catch {
          hintSet("需核对");
        }
      }, 0);
    });
    watcher.observe(node);
    return () => {
      watcher.disconnect();
      clearTimeout(job);
    };
  }, [row, plan, rows]);
  return (
    <span ref={el} className="lb-hint">
      {hint}
      <ChevronRight />
    </span>
  );
}

type Props = {
  rows: Seed[];
  plan: Plan;
  pending: Seed[];
  active?: number;
  revision: number;
  busy: boolean;
  release?: (id: number) => void;
  pick: (j: number) => void;
  urgent: (order: number) => void;
  drag: (key: number) => void;
  onAll: () => void;
};
export function PendingOrders({ rows, plan, pending, active, revision, busy, release, pick, urgent, drag, onAll }: Props) {
  const [query, setQuery] = useState(""),
    [kind, filter] = useState("all"),
    [customer, select] = useState("");
  const [sort, orderBy] = useState("priority");
  const picks = useMemo(() => nextChoices(plan, rows), [plan, rows]);
  const alerts = useMemo(
    () => new Map(picks.list.filter((t) => t.back?.pauseRule && !t.hold).map((t) => [t.r.j, returnRisk(plan, rows, t.back!)])),
    [plan, rows, picks],
  );
  const info = new Map(picks.list.map((x, i) => [x.r.j, { ...x, i }]));
  const [confirm, request] = useState(0);
  const latest = (j: number) => pendingPause(plan, -j);
  const flagged = (j: number) => plan.urgent.includes(-j);
  const status = (r: Seed) => materialCheck(r.q, r.p, "", r.stock);
  const matches = pending
    .filter(
      (r) =>
        (!query || orderSearch(r).includes(normalizeOrderText(query))) &&
        (!customer || customerCode(r) === customer) &&
        (kind === "all" ||
          (kind === "check" && info.get(-r.j)?.mat.gate?.kind === "review") ||
          (kind === "gap" && info.get(-r.j)?.mat.gate?.kind === "gap") ||
          (kind === "ready" && info.get(-r.j)?.mat.gate?.kind === "ready") ||
          (kind === "missing" && !dueDay(r)) ||
          (kind === "dated" && info.get(-r.j)?.mat.date) ||
          (kind === "urgent" && flagged(r.j)) ||
          (kind === "back" && latest(r.j)) ||
          (kind === "stock" && (!r.stock.qty || +r.stock.qty < status(r).need))),
    )
    .sort((a, b) =>
      sort === "priority"
        ? info.get(-a.j)!.i - info.get(-b.j)!.i
        : Number(flagged(b.j)) - Number(flagged(a.j)) ||
          Number(!!latest(b.j)) - Number(!!latest(a.j)) ||
          (dueDay(a) || "9999").localeCompare(dueDay(b) || "9999"),
    );
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [kind, customer, query, sort, plan]);
  return (
    <aside className="lb-panel lb-pool" aria-label="待排区">
      <header className="lb-caption">
        <h2>
          待排订单{" "}
          <span>
            {matches.length}
            {matches.length !== pending.length ? "/" + pending.length : ""}
          </span>
        </h2>
        <button className="lb-text" onClick={onAll}>
          全部明细
          <ChevronRight />
        </button>
      </header>
      {(pending.length > 1 || query || kind !== "all" || customer) && (
        <>
          <div className="lb-search">
            <Search />
            <input
              value={query}
              aria-label="搜索待排订单"
              placeholder="款号、客户、颜色或合同"
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button aria-label="清空搜索" onClick={() => setQuery("")}>
                <X />
              </button>
            )}
          </div>
          <div className="lb-filters">
            <select aria-label="待排筛选" value={kind} onChange={(e) => filter(e.target.value)}>
              <option value="all">全部待排</option>
              <option value="urgent">急单</option>
              <option value="back">暂停返排</option>
              <option value="ready">可衔接</option>
              <option value="check">物料待核</option>
              <option value="gap">供料缺口</option>
              <option value="dated">有物料日期</option>
              <option value="missing">缺离厂日</option>
            </select>
            <CustomerFilter orders={pending} value={customer} onChange={select} />
          </div>
        </>
      )}
      <div className="lb-cards" ref={list}>
        {matches.map((r, idx) => {
          const back = latest(r.j),
            flag = flagged(r.j),
            selected = active === -r.j;
          const src = rows.find((t) => t.j === -r.j)!;
          const split = plan.slots.some((s) => s.order === src.j && (s.state === "online" || s.state === "planned"));
          const task = info.get(src.j)!,
            first = picks.first.get(src.j),
            risk = alerts.get(src.j);
          const stock = split
            ? "分批待核"
            : r.stock.qty
              ? +r.stock.qty >= r.q
                ? "现料足量"
                : +r.stock.qty < status(r).need
                  ? "现料不足"
                  : "续料待核"
              : "物料待核";
          return (
            <div
              key={r.j}
              data-pending={-r.j}
              className="lb-card"
              data-current={selected}
              data-next={!idx && sort === "priority" && !query && kind === "all" && !customer}
            >
              <button
                type="button"
                className={"lb-flag" + (flag ? " flagged" : "")}
                disabled={busy}
                aria-pressed={flag}
                title={flag ? "取消加急" : "标为急单"}
                aria-label={(flag ? "取消加急 " : "标为急单 ") + r.d}
                onClick={() => urgent(-r.j)}
              >
                <Flag fill={flag ? "currentColor" : "none"} />
              </button>
              <button
                type="button"
                draggable={!busy && !task.hold}
                onDragStart={(e) => {
                  drag(r.j);
                  e.dataTransfer.setData("text/plain", String(r.j));
                }}
                onDragEnd={() => drag(0)}
                className="lb-select-order"
                aria-pressed={selected}
                onClick={() => pick(-r.j)}
                disabled={busy || !!task.hold}
                title={[
                  r.c,
                  r.d,
                  r.contract,
                  r.color,
                  back?.details,
                  task.mat.flags.join("、"),
                  first ? first.safe + " / " + first.options + " 个位置不增晚交且无已知断料" : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              >
                <span>
                  <strong>
                    {flag && <i>急</i>}
                    {r.d}
                  </strong>
                  <b>{amount(r.q)}</b>
                </span>
                <span>
                  <span>{[r.c, r.color].filter(Boolean).join(" · ")}</span>
                  <span>{dueDay(r) ? shortDate(dueDay(r)) + " 离厂" : "离厂待核"}</span>
                </span>
                {!selected && (
                  <span>
                    <span className={task.mat.gate?.kind === "gap" ? "fl-bad" : back || stock === "现料不足" ? "fl-shift" : ""}>
                      {back
                        ? (back.pauseRule ? pauseLabels[back.pauseRule.kind] : "返排") + " · 原 " + back.group + " 组"
                        : split
                          ? "部分待排 · " + stock
                          : task.mat.gate
                            ? task.mat.status +
                              (task.mat.gate.kind === "ready" && task.mat.date ? " " + shortDate(task.mat.date) : "")
                            : task.alert ||
                              (task.mat.date
                                ? (task.mat.confirmed ? "已确认 " : "预计 ") + shortDate(task.mat.date) + " 可接"
                                : stock)}
                    </span>
                    {task.hold ? (
                      <span className="fl-shift">{task.hold}</span>
                    ) : first?.top ? (
                      <span className="lb-hint">
                        {first.top.material.tone === "bad"
                          ? "暂缓"
                          : first.top.material.tone === "muted"
                            ? "试算 " + first.top.no + " 组"
                            : first.top.late
                              ? "预计晚 " + first.top.late + " 天"
                              : "推荐 " + first.top.no + " 组"}
                        <ChevronRight />
                      </span>
                    ) : (
                      <Suggest key={revision} row={r} plan={plan} rows={rows} />
                    )}
                  </span>
                )}
                {risk ? (
                  <span className={"lb-reason" + (risk.includes("晚") ? " fl-bad" : "")}>{risk}</span>
                ) : (
                  sort === "priority" &&
                  first &&
                  task.day && (
                    <span className="lb-reason">
                      <span>最迟 {shortDate(task.day)} 开工</span>
                      <span>{selected ? "试排中" : task.mat.gate?.kind === "ready" ? first.safe + " 个可选位置" : ""}</span>
                    </span>
                  )
                )}
              </button>
              {task.hold && back && release && (
                <div className="lb-release">
                  {confirm === back.id ? (
                    <>
                      <button type="button" className="lb-text" onClick={() => request(0)}>
                        取消
                      </button>
                      <button
                        type="button"
                        className="lb-text"
                        disabled={busy}
                        onClick={() => {
                          request(0);
                          release(back.id);
                        }}
                      >
                        确认放行余量
                      </button>
                    </>
                  ) : (
                    <button type="button" className="lb-text" disabled={busy} onClick={() => request(back.id)}>
                      {back.pauseRule?.kind === "quality"
                        ? "已复检合格"
                        : back.pauseRule?.kind === "supply"
                          ? "已核实到料"
                          : "急单已处理"}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {!matches.length && (
          <div className="lb-empty">
            {pending.length ? (
              <button
                className="lb-text"
                onClick={() => {
                  select("");
                  filter("all");
                  setQuery("");
                }}
              >
                无匹配订单，清空筛选
              </button>
            ) : (
              "当前订单已全部排入"
            )}
          </div>
        )}
      </div>
      {pending.length > 1 && (
        <div className="lb-bottom">
          <span>{matches.length > 1 ? "共 " + amount(matches.reduce((n, r) => n + r.q, 0)) : ""}</span>
          <select value={sort} onChange={(e) => orderBy(e.target.value)} aria-label="待排排序">
            <option value="priority">推荐顺序</option>
            <option value="due">离厂日优先</option>
          </select>
        </div>
      )}
    </aside>
  );
}
