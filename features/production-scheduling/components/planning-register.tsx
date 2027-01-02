"use client";
import { factoryDate } from "../line-board-display";
import { useMemo, useState } from "react";
import { Button, SearchField } from "@/components/foundation";
import { reviewCapacity } from "../line-risk";
import { supply } from "../line-supply";
import { orderStock } from "../line-plan";
import { type Line, type Plan, type Seed } from "../line-types";
import { dueDay, type RankRow } from "../planning-ranking";
import { atSlot } from "../line-readiness";
import { materialCheck, stockQty, validDate } from "../planning-stock";
import { CustomerFilter, customerCode, normalizeOrderText, orderContract, orderSearch, pendingByDue } from "./planning-picker";
import "./planning-register.css";

type Row = RankRow & { oid: string };
type Props = {
  view: "orders" | "warnings" | "materials";
  rows: Row[];
  plan: Plan;
  seeds: Seed[];
  start: (j: number) => void;
  open: (j: number) => void;
  locate: (j: number) => void;
  details: (oid: string) => void;
};

const names = { orders: "未排订单", warnings: "计划异常", materials: "动态齐套" };
const fmt = (value: number) => value.toLocaleString("zh-CN");
const md = (s?: string) => (s && validDate(s) ? s.slice(5).replace("-", "/") : "—");
const range = (a?: string, b?: string) => {
  if (!a || !b) return "—";
  if (a === b) return md(a);
  const format = a.slice(0, 4) !== b.slice(0, 4) ? (s: string) => s.slice(2).replaceAll("-", "/") : md;
  return format(a) + " – " + format(b);
};

// Build pairs before applying the table filters so searching one side keeps its counterpart.
function intersections(rows: Row[]) {
  const queues = new Map<string, Row[]>();
  for (const r of rows) {
    if (!r.gid || !r.start || !r.end) continue;
    const queue = queues.get(r.gid) ?? [];
    queue.push(r);
    queues.set(r.gid, queue);
  }
  return (r: Row) => {
    if (!r.gid || !r.start || !r.end) return [];
    return (queues.get(r.gid) ?? [])
      .filter((other) => other.j !== r.j && other.start < r.end && other.end > r.start)
      .sort((a, b) => a.start.localeCompare(b.start) || a.seq - b.seq);
  };
}

// r.j identifies a segment (or a negative pending order), not necessarily the order.
function supplyStatus(r: Row, seed: Seed, plan: Plan, slot: Line | undefined, shared: boolean) {
  const summary = supply(plan, {
    ...seed,
    j: slot ? seed.j : -seed.j,
    p: r.p,
    // A pending balance shares the same stock as the active segment.
    q: shared ? seed.q : r.q,
  });
  const split = shared || summary.flags.includes("分段用量待核");
  const stock = split ? { qty: "", next: "" } : orderStock(plan, seed);
  const check = summary.gate
    ? atSlot(summary.gate, r.gid ? r.start : summary.date || factoryDate())
    : materialCheck(r.q, r.p, r.gid ? r.start : "", stock);
  const qty = summary.gate ? summary.gate.e.now : stockQty(stock.qty);
  const short = (!summary.gate || summary.gate.kind === "gap") && qty !== null && qty < check.need;
  const invalid = qty === null && !!stock.qty.trim();
  const date =
    summary.date ||
    (summary.gate?.kind === "ready" || summary.status === "整单足量" || summary.status === "日期可接" ? factoryDate() : "");
  const early = !!summary.date && slot?.state === "planned" && slot.start < summary.date;
  const note =
    summary.note ||
    [r.firstCut, r.auxiliary, r.fabric].find((s) => s && /等|欠|未到|缺/.test(s)) ||
    r.fabric ||
    r.auxiliary ||
    r.firstCut;
  const labels = new Set<string>([summary.status, ...summary.flags]);
  if (summary.status === "部分到料") labels.delete("仅部分到料");
  const uncertain =
    summary.gate?.kind === "review" ||
    (!summary.confirmed &&
      summary.status !== "整单足量" &&
      summary.flags.some((f) => f === "欠料待核" || f === "采购待下单" || f === "仅部分到料"));
  const firstRisk = short || early || uncertain;
  if (split) labels.add("分段用量待核");
  if (qty === null) labels.add(invalid ? "数量无效" : "现料待核");
  if (short) labels.add("首批不足");
  if (early) labels.add("早于建议料期");
  if (check.tone === "bad") labels.add(check.label);
  const flags = [...labels].filter(
    (name) => name !== summary.status && !["日期约数", "参考日期已过", "分批到料"].includes(name),
  );
  if (firstRisk) labels.add("首批风险");
  const grade =
    invalid || short || early || check.tone === "bad"
      ? "bad"
      : split || uncertain
        ? "caution"
        : summary.confirmed || check.tone === "good" || summary.status === "整单足量"
          ? "good"
          : "muted";
  return {
    ...check,
    qty,
    short,
    split,
    early,
    summary,
    date,
    next: stock.next,
    nextQty: stock.nextQty,
    flags,
    grade,
    note,
    labels: [...labels],
  };
}

const defaultMaterials = [
  "首批风险",
  "首批不足",
  "早于建议料期",
  "续料偏晚",
  "续料不足",
  "分段用量待核",
  "现料待核",
  "交接日已确认",
];
const defaultWarnings = ["晚交", "当天离厂", "工期不足", "顺延风险", "复核后晚交增加", "排期重叠", "无离厂日"];

function project(view: Props["view"], rows: Row[], plan: Plan, seeds: Seed[]) {
  const orders = new Map(seeds.map((r) => [r.j, r]));
  const slots = new Map(plan.slots.map((s) => [s.id, s]));
  const pieces = new Map<string, number>();
  for (const r of rows) pieces.set(r.oid, (pieces.get(r.oid) || 0) + 1);
  const overlaps = view === "warnings" ? intersections(rows) : null;
  const review = view === "warnings" ? reviewCapacity(plan, plan, seeds) : null;
  const source = view === "orders" ? pendingByDue(rows) : view === "warnings" ? rows.filter((r) => r.gid) : rows;
  return source
    .map((r) => {
      const slot = slots.get(r.j);
      const seed = orders.get(slot?.order ?? -r.j)!;
      const no = slot?.group;
      const due = dueDay(seed);
      const assessment = review?.byId.get(r.j);
      const days = assessment?.currentLate ?? 0;
      const peers = overlaps?.(r) ?? [];
      const stock = supplyStatus(r, seed, plan, slot, (pieces.get(r.oid) ?? 0) > 1);
      const warnings: string[] = [];
      if (days > 0) warnings.push("晚交");
      if (assessment?.tight) warnings.push("当天离厂");
      if (peers.length) warnings.push("排期重叠");
      if (!due) warnings.push("无离厂日");
      if (assessment?.short) warnings.push("工期不足");
      if (assessment?.shifted) warnings.push("顺延风险");
      if (assessment && assessment.projectedLate > days) warnings.push("复核后晚交增加");
      if (stock.early) warnings.push("早于建议料期");
      if (stock.short) warnings.push("首批不足");
      if (stock.label === "续料偏晚") warnings.push("续料偏晚");
      if (stock.labels.includes("续料不足")) warnings.push("续料不足");
      const upstream = assessment?.upstream && orders.get(assessment.upstream.order)?.d;
      const filters = view === "materials" ? stock.labels : warnings;
      const search =
        orderSearch(r) +
        "|" +
        normalizeOrderText(
          [
            ...filters,
            upstream,
            ...peers.map((peer) => peer.d),
            r.fabric,
            r.auxiliary,
            r.firstCut,
            stock.note,
            stock.summary.source,
            stock.date,
            md(stock.date),
            stock.next,
          ]
            .filter(Boolean)
            .join(" | "),
        );
      return { r, no, due, days, peers, stock, warnings, filters, search, assessment, upstream, batches: seed.batches };
    })
    .filter((item) => view !== "warnings" || item.warnings.length > 0);
}
type Entry = ReturnType<typeof project>[number];

function Warnings({ item }: { item: Entry }) {
  const { days, peers, due, assessment, stock, upstream } = item;
  const projected = assessment?.projected;
  return (
    <>
      {days > 0 && <span className="lr-issue">晚交 {days} 天</span>}
      {assessment?.tight && <span className="lr-caution">下线当天离厂</span>}
      {peers.map((peer) => (
        <span className="lr-caution lr-peer" key={peer.j}>
          与 {peer.d || "款号待核"} 重叠
          <span className="lr-sub">
            {fmt(peer.q)} 件 · {range(peer.start, peer.end)}
          </span>
        </span>
      ))}
      {!due && <span className="lr-caution">无离厂日</span>}
      {assessment?.shifted && projected && (
        <span className="lr-caution">
          {assessment.short && "工期不足 · "}顺延风险
          <span className="lr-sub">
            {upstream && "受 " + upstream + " 影响 · "}按日产 {fmt(projected.daily)} 复核，预计{" "}
            {range(projected.start, projected.end)}
          </span>
          {assessment.projectedLate > days && (
            <span className="lr-issue">
              复核后晚 {assessment.projectedLate} 天（+{assessment.projectedLate - days} 天）
            </span>
          )}
        </span>
      )}
      {stock.early && <span className="lr-issue">早于建议料期 {md(stock.date)}</span>}
      {stock.short && <span className="lr-issue">首批不足 · 差 {fmt(stock.need - stock.qty!)} 件</span>}
      {stock.labels.includes("续料不足") && <span className="lr-issue">续料不足</span>}
      {stock.label === "续料偏晚" && <span className="lr-issue">续料偏晚 · 最迟 {md(stock.deadline)}</span>}
    </>
  );
}

function SupplyStatus({ stock, separateQuantity = false }: { stock: Entry["stock"]; separateQuantity?: boolean }) {
  const { qty, need, note, summary, flags } = stock;
  const remarks = flags.filter((f) => f !== "首批不足" && !((stock.split || separateQuantity) && f === "现料待核"));
  return (
    <td className="lr-supply">
      <span className={"lr-grade lr-" + stock.grade}>{summary.status}</span>
      {stock.short && qty !== null && (
        <span className="lr-issue">
          {summary.status !== "首批不足" && "首批不足 · "}差 {fmt(need - qty)} 件
        </span>
      )}
      {remarks.length > 0 && <span className={"lr-sub" + (stock.early ? " lr-issue" : "")}>{remarks.join(" · ")}</span>}
      {note && (
        <span className="lr-sub lr-note" title={note}>
          {note}
        </span>
      )}
    </td>
  );
}

function Materials({ item }: { item: Entry }) {
  const { r, stock } = item;
  const date = r.gid ? r.start : "";
  return (
    <>
      <td title={date}>
        {md(date)}
        <span className="lr-sub">
          {r.estimated ? "估算 " : ""}
          {r.p ? fmt(r.p) : "—"}
        </span>
      </td>
      <td className="lr-qty">{stock.need ? fmt(stock.need) : "—"}</td>
      <td className="lr-qty">{stock.split ? "待分配" : stock.qty === null ? "待核" : fmt(stock.qty)}</td>
      <td title={[stock.date, stock.next, stock.deadline].filter(Boolean).join(" / ")}>
        <span className={stock.early ? "lr-issue" : ""}>{stock.date ? md(stock.date) : "待核实"}</span>
        {!stock.next && stock.summary.reference && stock.labels.includes("参考日期已过") && (
          <span className="lr-sub">备注 {md(stock.summary.reference)} 已过</span>
        )}
        {!stock.next &&
          stock.summary.reference &&
          stock.date &&
          !stock.summary.confirmed &&
          (stock.date !== stock.summary.reference ||
            stock.labels.includes("分批到料") ||
            stock.labels.includes("日期约数")) && (
            <span className="lr-sub">
              {stock.labels.includes("分批到料") ? "末批" : "备注"} {md(stock.summary.reference)}
              {stock.labels.includes("日期约数") && " 左右"}
            </span>
          )}
        {stock.next && (
          <span className="lr-sub">
            续料 {md(stock.next)}
            {stock.nextQty ? " · " + fmt(+stock.nextQty) + " 件" : " · 数量待核"}
          </span>
        )}
        {stock.deadline && <span className="lr-sub">最迟 {md(stock.deadline)}</span>}
      </td>
      <SupplyStatus stock={stock} separateQuantity />
    </>
  );
}

export function PlanningRegister(props: Props) {
  return <RegisterTable key={props.view} {...props} />;
}

function RegisterTable({ view, rows, plan, seeds, start, open, locate, details }: Props) {
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("");
  const [filter, setFilter] = useState("");
  const items = useMemo(() => project(view, rows, plan, seeds), [view, rows, plan, seeds]);
  const pending = view === "orders",
    materials = view === "materials";
  const groups = Array.from(new Set(items.flatMap((i) => (i.no == null ? [] : [i.no])))).sort((a, b) => a - b);
  const filters = Array.from(
    new Set([...(materials ? defaultMaterials : defaultWarnings), ...items.flatMap((item) => item.filters)]),
  );
  const term = normalizeOrderText(query);
  const matching = items.filter(
    (item) =>
      (!group || (group === "pending" ? !item.r.gid : group === String(item.no))) && (!term || item.search.includes(term)),
  );
  const visible = matching.filter(
    (item) => !filter || (pending ? customerCode(item.r) === filter : item.filters.includes(filter)),
  );
  const total = visible.reduce((sum, item) => sum + item.r.q, 0);
  const narrowed = !!(filter || group || query);
  const reset = () => {
    setGroup("");
    setFilter("");
    setQuery("");
  };
  return (
    <section className="planning-register" aria-label={names[view]}>
      <div className="lr-tools">
        <SearchField
          value={query}
          onChange={setQuery}
          label={"搜索" + names[view]}
          placeholder={materials ? "款号、客户、物料备注或交接日" : "款号、客户、颜色、排量或合同"}
        />
        {pending ? (
          <CustomerFilter orders={items.map((i) => i.r)} value={filter} onChange={setFilter} />
        ) : (
          <select aria-label="生产组" value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="">全部组别</option>
            {materials && <option value="pending">未排订单</option>}
            {groups.map((no) => (
              <option key={no} value={no}>
                {no} 组
              </option>
            ))}
            {group && group !== "pending" && !groups.includes(Number(group)) && <option value={group}>{group} 组</option>}
          </select>
        )}
        {!pending && (
          <select aria-label={materials ? "供料状态" : "异常类型"} value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">{materials ? "全部供料状态" : "全部异常"}</option>
            {filters.map((f) => (
              <option key={f} value={f}>
                {f} · {matching.filter((i) => i.filters.includes(f)).length}
              </option>
            ))}
            {filter && !filters.includes(filter) && <option value={filter}>{filter} · 0</option>}
          </select>
        )}
        {narrowed && (
          <button type="button" onClick={reset}>
            清空筛选
          </button>
        )}
        <span className="lr-count" role="status">
          {narrowed ? "筛选后 " : ""}
          <b>{visible.length}</b> {pending ? "单" : materials ? "项" : "段"}　{fmt(total)} 件
        </span>
      </div>
      <div
        className="lr-grid"
        key={[view, filter, group, term].join("|")}
        tabIndex={0}
        aria-label={names[view] + "表格"}
        role="region"
      >
        <table aria-label={names[view]} className={pending ? "lr-waiting" : materials ? "lr-materials" : "lr-warnings"}>
          <thead>
            <tr>
              <th scope="col">{pending ? "客户" : "工厂款号 / 客户"}</th>
              <th scope="col">{pending ? "工厂款号 / 合同" : "生产组"}</th>
              <th scope="col">颜色</th>
              <th scope="col" className="lr-qty">
                排量{pending && <span className="lr-stacked"> / 日产</span>}
              </th>
              {pending ? (
                <>
                  <th scope="col" className="lr-qty">
                    日产
                  </th>
                  <th scope="col">物料</th>
                  <th scope="col" aria-sort="ascending">
                    离厂日 ↑
                  </th>
                </>
              ) : materials ? (
                <>
                  <th scope="col">交接日 / 日产</th>
                  <th scope="col" className="lr-qty">
                    前三天需
                  </th>
                  <th scope="col" className="lr-qty">
                    现料可做
                  </th>
                  <th scope="col">建议交接 / 续料</th>
                  <th scope="col">供料状态</th>
                </>
              ) : (
                <>
                  <th scope="col">生产日期</th>
                  <th scope="col">离厂日</th>
                  <th scope="col">异常原因</th>
                </>
              )}
              <th scope="col" className="lr-actions">
                操作
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map((item) => {
              const { r, no, due } = item;
              const contract = pending ? orderContract(r) : "";
              return (
                <tr key={r.j} data-id={r.j}>
                  {pending && <td title={r.c}>{r.c || "—"}</td>}
                  <td>
                    <b>{r.d || "款号待核"}</b>
                    {contract && (
                      <span className="lr-sub lr-contract" title={contract}>
                        {contract}
                      </span>
                    )}
                    {!pending && r.c && <span className="lr-sub">{r.c}</span>}
                  </td>
                  {!pending && <td>{!r.gid ? "未排" : no ? no + " 组" : "待核"}</td>}
                  <td>
                    <span className="lr-color" title={r.color || ""}>
                      {r.color || "—"}
                    </span>
                  </td>
                  <td className="lr-qty">
                    {fmt(r.q)}
                    {pending && (
                      <span className="lr-sub lr-stacked">
                        {r.estimated ? "估 " : ""}
                        {fmt(r.p)} / 天
                      </span>
                    )}
                  </td>
                  {materials ? (
                    <Materials item={item} />
                  ) : (
                    <>
                      {pending ? (
                        <>
                          <td className="lr-qty">
                            {r.estimated ? "估算 " : ""}
                            {r.p ? fmt(r.p) : "—"}
                          </td>
                          <SupplyStatus stock={item.stock} />
                        </>
                      ) : (
                        <td title={r.start + " – " + r.end}>{range(r.start, r.end)}</td>
                      )}
                      <td title={due}>
                        {md(due)}
                        {(item.batches?.length ?? 0) > 1 && <span className="lr-sub">末批</span>}
                      </td>
                      {!pending && (
                        <td>
                          <Warnings item={item} />
                        </td>
                      )}
                    </>
                  )}
                  <td className="lr-actions">
                    <div>
                      {pending ? (
                        <Button size="compact" disabled={r.locked} onClick={() => start(r.j)}>
                          推荐插单
                        </Button>
                      ) : r.gid ? (
                        <button type="button" onClick={() => locate(r.j)}>
                          定位
                        </button>
                      ) : (
                        <button type="button" disabled={r.locked} onClick={() => start(r.j)}>
                          试排
                        </button>
                      )}
                      <button type="button" onClick={() => open(r.j)}>
                        物料记录
                      </button>
                      <button type="button" onClick={() => details(r.oid)}>
                        进度
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {!visible.length && (
              <tr>
                <td colSpan={materials ? 10 : 8} className="lr-empty">
                  {narrowed ? "没有符合筛选条件的记录" : materials ? "暂无物料记录" : "暂无" + names[view]}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
