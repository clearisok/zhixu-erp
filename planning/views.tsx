import { useState, Fragment, type ReactNode } from "react";
import { Drawer } from "../components/foundation/drawer";
import { StatusTag } from "../components/foundation/status-tag";
import { ChevronDown, ChevronRight } from "lucide-react";
import { type Input, plus } from "./model.ts";
import { type Day, type Result, type Flow, by } from "./engine.ts";
import { freightSummary } from "./local-freight.ts";
import type { Advice } from "./shipping.ts";
export const fmt = (v?: number | null) =>
  v == null ? "待核" : v.toLocaleString("zh-CN", { maximumFractionDigits: 6 });
export const short = (s?: string | null) =>
  s ? s.slice(5).replace("-", "/") : "—";
export type Focus = {
  order?: string;
  material?: string;
  day?: Day;
  advice?: Advice;
  reason?: string;
};
export type Scope = {
  p: Input;
  r: Result;
  open: (f: Focus) => void;
  ids: Set<string>;
  from: string;
  to: string;
  mode: string;
  cause: string;
  q?: string;
  supplier?: string;
  material: string;
};
export const tag = (text: string) => (
  <StatusTag
    tone={
      text === "紧急"
        ? "danger"
        : text === "预警"
          ? "warning"
          : text === "正常" || text === "已完成"
            ? "success"
            : "neutral"
    }
  >
    {text}
  </StatusTag>
);
export function Grid({
  labels,
  children,
  extra = "",
}: {
  labels: string[];
  children: ReactNode;
  extra?: string;
}) {
  return (
    <div className={"scroll " + extra}>
      <table
        style={
          extra.includes("decision-grid")
            ? Object.fromEntries(
                labels.map((text, i) => [
                  "--heading-" + (i + 1),
                  JSON.stringify(text),
                ]),
              )
            : undefined
        }
      >
        <thead>
          <tr>
            {labels.map((x, i) => (
              <th key={i}>{x}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
const dayText = (d: string) => "日一二三四五六"[new Date(d).getUTCDay()];
const inRange = (d: string, c: Scope) =>
  (!c.from || d >= c.from) && (!c.to || d <= c.to);
export function Orders(c: Scope & { hidden: string[] }) {
  const { p, r, open, ids } = c;
  const cols = [
    "工厂款号 / 合同",
    "颜色 · 尺码",
    "组别",
    "交期",
    "订单量",
    "上线日",
    "计划",
    "可执行 / 计划",
    "可包装",
    "首次缺料",
    "限制物料",
    "风险",
  ];
  const orders = new Map(p.orders.map((o) => [o.id, o]));
  const names = new Map(p.materials.map((m) => [m.id, m.name]));
  return (
    <Grid labels={cols.filter((x) => !c.hidden.includes(x))} extra="overview">
      {r.summary
        .filter((s) => ids.has(s.order))
        .map((s) => {
          const o = orders.get(s.order)!,
            show = () => open({ order: o.id });
          const rate =
            s.executed === null || !s.plan
              ? null
              : Math.round((s.executed / s.plan) * 100);
          const cells = [
            <button className="link" onClick={show} key="style">
              {o.style}
              <small>
                {o.contract} · {o.brand}
              </small>
              <span className="mobileRisk">{tag(s.risk)}</span>
            </button>,
            [o.color, o.size].filter(Boolean).join(" · "),
            s.groups.join("、"),
            short(o.due),
            fmt(o.qty),
            short(s.start),
            fmt(s.plan),
            <div className="meter" key="bar">
              <span>
                {fmt(s.executed)}{" "}
                <small>{rate === null ? "" : rate + "%"}</small>
              </span>
              <progress value={rate ?? 0} max={100} aria-label="可执行比例" />
            </div>,
            fmt(s.packed),
            <span className={s.first ? "alert" : ""} key="gap">
              {short(s.first)}
            </span>,
            /^(LOCAL|NEXT)-/.test(p.version) ? (
              <span key="limit" className="local-limit">
                {s.limit.length ? (
                  <>
                    {names.get(s.limit[0])}
                    {s.limit.length > 1 && (
                      <small>等 {s.limit.length} 项</small>
                    )}
                  </>
                ) : s.incomplete ? (
                  "待核"
                ) : (
                  "—"
                )}
              </span>
            ) : (
              s.limit.map((m) => names.get(m)).join("、") ||
              (s.incomplete ? "待核" : "—")
            ),
            tag(s.risk),
          ];
          return (
            <tr key={o.id} onClick={show}>
              {cells.map(
                (x, i) => !c.hidden.includes(cols[i]) && <td key={i}>{x}</td>,
              )}
            </tr>
          );
        })}
    </Grid>
  );
}
export function Timeline(c: Scope) {
  const { p, r, open, ids } = c;
  const [fold, setFold] = useState<string[]>([]);
  const [level, setLevel] = useState("按颜色");
  const [start, setStart] = useState(c.from || p.today);
  const [measure, setMeasure] = useState<keyof Flow>("demand");
  const days = Array.from({ length: 30 }, (_, i) => plus(start || p.today, i));
  const rows = by(
    r.rows.filter((d) => ids.has(d.order)),
    (d) => d.segment,
  );
  const groups = by(
    p.segments.filter((s) => rows.has(s.id)),
    (s) => {
      const o = p.orders.find((o) => o.id === s.order)!;
      return level === "按颜色" ? o.color : o.contract;
    },
  );
  return (
    <>
      <div className="tools sub">
        <select
          aria-label="时间轴分组"
          value={level}
          onChange={(e) => setLevel(e.target.value)}
        >
          <option>按颜色</option>
          <option>按订单</option>
        </select>
        <select
          aria-label="时间轴指标"
          value={measure}
          onChange={(e) => setMeasure(e.target.value as keyof Flow)}
        >
          {Object.entries({
            demand: "当日需求",
            arrived: "池到货（同池不累加）",
            consumed: "执行耗用",
            after: "可用余量",
            shortage: "执行缺口",
            cumulativeGap: "累计计划缺口",
          }).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <button onClick={() => setFold(fold.length ? [] : [...rows.keys()])}>
          {fold.length ? "展开全部" : "收起物料"}
        </button>
        <button onClick={() => setStart(plus(start || p.today, -7))}>
          前 7 天
        </button>
        <input
          type="date"
          aria-label="首日"
          value={start}
          onChange={(e) => setStart(e.target.value)}
        />
        <button onClick={() => setStart(plus(start || p.today, 7))}>
          后 7 天
        </button>
      </div>
      <div className="scroll gantt">
        <table>
          <thead>
            <tr>
              <th>款号 · 组别 / 物料</th>
              {days.map((d) => (
                <th key={d} className={d === p.today ? "today" : ""}>
                  {short(d)}
                  <small>
                    {d === p.today
                      ? "今日"
                      : (p.groups.every((g) => g.off.includes(d))
                          ? "假 · "
                          : "") +
                        "周" +
                        dayText(d)}
                  </small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...groups].map(([label, items]) => (
              <Fragment key={label}>
                <tr className="group">
                  <td>
                    {label} · {items.length} 段
                  </td>
                  <td colSpan={days.length} />
                </tr>
                {items.map((s) => {
                  const series = new Map(
                    rows.get(s.id)!.map((d) => [d.date, d]),
                  );
                  const o = p.orders.find((o) => o.id === s.order)!,
                    g = p.groups.find((g) => g.id === s.group)!;
                  const closed = fold.includes(s.id);
                  return (
                    <Fragment key={s.id}>
                      <tr>
                        <td>
                          <button
                            className="link"
                            aria-expanded={!closed}
                            onClick={() =>
                              setFold(
                                closed
                                  ? fold.filter((f) => f !== s.id)
                                  : [...fold, s.id],
                              )
                            }
                          >
                            {closed ? <ChevronRight /> : <ChevronDown />}
                            {o.style} · {s.group}
                            <small>
                              {[o.color, o.size].filter(Boolean).join(" · ")}
                              　计划 / 累计
                            </small>
                          </button>
                        </td>
                        {days.map((date) => {
                          const d = series.get(date);
                          const off =
                            g.off.includes(date) ||
                            (!g.week.includes(new Date(date).getUTCDay()) &&
                              !g.on.includes(date));
                          return (
                            <td
                              key={date}
                              className={
                                !d
                                  ? off
                                    ? "off"
                                    : ""
                                  : d.executed === null
                                    ? "off"
                                    : d.executed < d.qty
                                      ? "hot"
                                      : "good"
                              }
                            >
                              {d ? (
                                <button
                                  onClick={() => open({ order: o.id, day: d })}
                                >
                                  {fmt(d.qty)}
                                  <small>{fmt(d.planned)}</small>
                                </button>
                              ) : off ? (
                                "休"
                              ) : (
                                ""
                              )}
                            </td>
                          );
                        })}
                      </tr>
                      {!closed &&
                        p.usage
                          .filter((u) => u.order === o.id)
                          .map((u) => {
                            const m = p.materials.find(
                              (m) => m.id === u.material,
                            )!;
                            return (
                              <tr className="detail" key={m.id}>
                                <td>
                                  <button
                                    onClick={() =>
                                      open({ order: o.id, material: m.id })
                                    }
                                  >
                                    {m.name} · {m.unit}
                                  </button>
                                </td>
                                {days.map((date) => {
                                  const d = series.get(date),
                                    f = d?.flows.find(
                                      (f) => f.material === m.id,
                                    );
                                  const v =
                                    measure === "arrived"
                                      ? (
                                          r.stocks[m.id].grossArrivals ??
                                          r.stocks[m.id].arrivals
                                        )
                                          .filter((a) => a.date === date)
                                          .reduce((n, a) => n + a.qty, 0)
                                      : f?.[measure];
                                  return (
                                    <td
                                      key={date}
                                      className={
                                        f?.shortage
                                          ? "hot"
                                          : f && f.before === null
                                            ? "off"
                                            : ""
                                      }
                                    >
                                      {f || v ? (
                                        <button
                                          onClick={() =>
                                            open({
                                              order: o.id,
                                              day: d,
                                              material: m.id,
                                            })
                                          }
                                        >
                                          {fmt(v as number)}
                                        </button>
                                      ) : null}
                                    </td>
                                  );
                                })}
                              </tr>
                            );
                          })}
                    </Fragment>
                  );
                })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
export function Allocation(c: Scope) {
  const { p, r, ids, open } = c;
  return (
    <Grid
      labels={[
        "物料 / 单位",
        "生产日",
        "合同 · 颜色",
        "组别",
        "最晚到厂",
        "可分配",
        "他单已占",
        "需求",
        "本次耗用",
        "余量",
        "缺口",
        "受影响件数",
      ]}
    >
      {r.rows
        .filter((d) => ids.has(d.order) && inRange(d.date, c))
        .flatMap((d) =>
          d.flows
            .filter((f) => !c.material || c.material === f.material)
            .map((f) => {
              const m = p.materials.find((m) => m.id === f.material)!,
                o = p.orders.find((o) => o.id === d.order)!;
              const show = () => open({ order: o.id, material: m.id, day: d });
              return (
                <tr key={d.segment + d.date + m.id} onClick={show}>
                  <td>
                    <button className="link" onClick={show}>
                      {m.name} · {m.unit}
                    </button>
                  </td>
                  <td>{d.date}</td>
                  <td>
                    {o.contract} · {o.color}
                  </td>
                  <td>{d.group}</td>
                  <td>{f.deadline}</td>
                  {[
                    f.before,
                    f.other,
                    f.demand,
                    f.consumed,
                    f.after,
                    f.shortage,
                    f.affected,
                  ].map((v, i) => (
                    <td key={i} className={i >= 5 && v ? "alert" : ""}>
                      {fmt(v)}
                    </td>
                  ))}
                </tr>
              );
            }),
        )}
    </Grid>
  );
}
export function Shipping(c: Scope) {
  const { p, r, ids, open } = c;
  const local = /^(LOCAL|NEXT)-/.test(p.version);
  const [status, choose] = useState("");
  const materials = new Map(p.materials.map((m) => [m.id, m])),
    orders = new Map(p.orders.map((o) => [o.id, o]));
  const entries = local ? freightSummary(r.advice) : r.advice;
  const [showApplied, setApplied] = useState<boolean>();
  // Read only lots accepted by stock. Replaying the current recommendations
  // here would silently replace the route in a historical comparison.
  const arrivals =
    local && p.basis === "simulation"
      ? new Map(p.events.filter((e) => e.fromDomestic).map((e) => [e.id, e]))
      : undefined;
  const pools = new Set(
    p.usage.filter((u) => ids.has(u.order)).map((u) => u.material),
  );
  const applied = arrivals?.size
    ? p.materials
        .flatMap((m) => {
          if (
            !pools.has(m.id) ||
            (c.material && c.material !== m.id) ||
            (c.supplier && c.supplier !== m.supplier)
          )
            return [];
          return (r.stocks[m.id]?.transfers ?? []).flatMap((t) => {
            const event = arrivals.get(t.id);
            return event &&
              inRange(event.date, c) &&
              (!c.mode || c.mode === t.mode)
              ? [{ m, event, qty: t.qty }]
              : [];
          });
        })
        .sort((a, b) => a.event.date.localeCompare(b.event.date))
    : [];
  const batches = by(
    entries.filter((a) => a.status === "建议"),
    (a) => a.material,
  );
  const shown = entries.filter((a) => {
    const m = materials.get(a.material)!,
      o = orders.get(a.order);
    if (
      a.order
        ? !ids.has(a.order)
        : !p.usage.some((u) => u.material === m.id && ids.has(u.order))
    )
      return false;
    if (
      (c.mode && c.mode !== a.mode) ||
      (c.material && c.material !== m.id) ||
      (c.supplier && c.supplier !== m.supplier) ||
      !inRange(a.latest || a.date, c)
    )
      return false;
    const keys = [
      m.name,
      m.spec,
      m.color,
      m.supplier,
      m.id,
      ...(o ? Object.values(o) : []),
      ...(r.summary.find((s) => s.order === a.order)?.groups ?? []),
    ]
      .join(" ")
      .toLowerCase();
    return (
      !local ||
      !c.q ||
      c.q
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .every((k) => keys.includes(k))
    );
  });
  if (local)
    shown.sort(
      (a, b) =>
        Number(b.status === "建议") - Number(a.status === "建议") ||
        (batches.get(b.material)?.length ?? 0) -
          (batches.get(a.material)?.length ?? 0),
    );
  const projected =
    applied.length > 0 &&
    (showApplied ?? !shown.some((a) => a.status === "建议"));
  const switcher = applied.length > 0 && (
    <button aria-pressed={projected} onClick={() => setApplied(!projected)}>
      {projected
        ? "查看剩余建议 " + shown.length
        : "查看已模拟 " + applied.length}
    </button>
  );
  if (projected)
    return (
      <>
        <div className="tools local-actions">
          <b>已模拟 {applied.length} 批</b>
          {switcher}
        </div>
        <Grid
          extra="shipment-grid"
          labels={[
            "物料 / 物料池",
            "颜色",
            "本批量",
            "方式",
            "模拟到厂",
            "供应商",
          ]}
        >
          {applied.map(({ m, event, qty }) => (
            <tr key={event.id}>
              <td>
                <button
                  className="link"
                  onClick={() => open({ material: m.id })}
                >
                  {m.name}
                  <small>{m.id}</small>
                </button>
              </td>
              <td>{m.color || "—"}</td>
              <td>
                <b>
                  {fmt(qty)} {m.unit}
                </b>
              </td>
              <td>{event.mode || "待核"}</td>
              <td>
                {event.date}
                {event.pinned && <small>手动调整</small>}
              </td>
              <td>{m.supplier || "—"}</td>
            </tr>
          ))}
        </Grid>
      </>
    );
  return (
    <>
      {local && (
        <div className="tools local-actions">
          {switcher}
          {["", "建议", "待补", "待核", "预约"].map((label) => {
            const n = shown.filter((a) => !label || a.status === label).length;
            return n || status === label ? (
              <button
                key={label}
                aria-pressed={status === label}
                onClick={() => choose(label)}
              >
                {label || "全部"} {n}
              </button>
            ) : null;
          })}
          <span>同料同日同方式合批 · 按最早需用日倒排</span>
        </div>
      )}
      <Grid
        extra={local ? "shipment-grid" : ""}
        labels={[
          "物料 / 单位",
          local ? "款号 / 合同" : "合同",
          "状态",
          "国内可发",
          "本批量",
          "方式",
          ...(local ? ["拟发日"] : []),
          "最晚入库",
          "最晚出运",
          "预计到厂",
          "最晚到厂",
          "建议理由",
        ]}
      >
        {shown
          .filter((a) => !status || a.status === status)
          .map((a, i) => {
            const m = materials.get(a.material)!,
              o = orders.get(a.order),
              series = batches.get(m.id) ?? [],
              seq = [...new Set(series.map((v) => v.batch))],
              show = () => open({ order: a.order, material: m.id, advice: a });
            return (
              <tr key={i} onClick={show}>
                <td>
                  <button className="link" onClick={show}>
                    {m.name} · {m.unit}
                    <small>
                      {local
                        ? [m.color, m.spec, m.supplier]
                            .filter(Boolean)
                            .join(" · ")
                        : m.supplier}
                    </small>
                  </button>
                </td>
                <td>
                  {local && o ? (
                    <>
                      {o.style}
                      <small>
                        {o.contract} · {o.color}
                      </small>
                      {r.summary.find((s) => s.order === o.id)?.incomplete && (
                        <small className="amber">整单待核</small>
                      )}
                    </>
                  ) : (
                    o?.contract || "未分配"
                  )}
                </td>
                <td>
                  {a.status}
                  {local && a.status === "建议" && (
                    <small>
                      第 {seq.indexOf(a.batch) + 1} / {seq.length} 批
                    </small>
                  )}
                </td>
                <td>{fmt(a.available)}</td>
                <td>
                  <b>{fmt(a.qty)}</b>
                </td>
                <td>{a.mode || "—"}</td>
                {local && <td>{short(a.depart)}</td>}
                <td>{short(a.inbound)}</td>
                <td className={a.latest && a.latest <= p.today ? "alert" : ""}>
                  {a.latest || "—"}
                </td>
                <td>{short(a.eta)}</td>
                <td>{short(a.date)}</td>
                <td className={a.late ? "alert" : ""}>{a.reason}</td>
              </tr>
            );
          })}
      </Grid>
    </>
  );
}
export function risks(
  p: Input,
  r: Result,
): Array<Focus & { date?: string; reason: string }> {
  const issues = r.rows.flatMap((day) =>
    day.flows
      .filter((f) => f.shortage)
      .map((f) => ({
        date: f.deadline,
        order: day.order,
        material: f.material,
        day,
        reason:
          (day.executed === 0 ? "可能停工" : "物料缺口") +
          " · " +
          fmt(f.shortage) +
          p.materials.find((m) => m.id === f.material)!.unit,
      })),
  );
  return [
    ...issues,
    ...r.warnings,
    ...r.summary
      .filter((s) => s.late)
      .map((s) => ({
        date: s.finish,
        order: s.order,
        reason: "排单超过合同交期",
      })),
    ...r.advice
      .filter(
        (a) => a.status === "建议" && a.latest && a.latest <= plus(p.today, 7),
      )
      .map((a) => ({
        date: a.latest!,
        order: a.order,
        material: a.material,
        reason: a.latest! <= p.today ? "国内已入库 · 立即处理" : "本周安排出运",
        advice: a,
      })),
  ].sort((a, b) => (a.date || "").localeCompare(b.date || ""));
}
export function Risks(c: Scope) {
  const { p, r, open, ids } = c;
  return (
    <Grid
      labels={[
        "风险原因",
        "日期",
        "工厂款号",
        "颜色",
        "组别",
        "物料",
        "供应商",
        "处理建议",
      ]}
    >
      {risks(p, r)
        .filter(
          (x) =>
            (x.order
              ? ids.has(x.order)
              : !x.material ||
                p.usage.some(
                  (u) => u.material === x.material && ids.has(u.order),
                )) &&
            (!c.cause || x.reason.includes(c.cause)) &&
            (!c.material || c.material === x.material) &&
            inRange(x.date || p.today, c),
        )
        .map((x, i) => {
          const m = p.materials.find((m) => m.id === x.material),
            o = p.orders.find(
              (o) =>
                o.id ===
                (x.order || p.usage.find((u) => u.material === m?.id)?.order),
            ),
            show = () => open({ ...x, order: o?.id });
          return (
            <tr key={i} onClick={show}>
              <td>
                <button className="link" onClick={show}>
                  {x.reason}
                </button>
              </td>
              <td className={(x.date || "") <= p.today ? "alert" : ""}>
                {x.date || "待核"}
              </td>
              <td>{o?.style}</td>
              <td>{o?.color}</td>
              <td>
                {x.day?.group ||
                  r.summary.find((s) => s.order === o?.id)?.groups.join("、")}
              </td>
              <td>{m?.name}</td>
              <td>{m?.supplier}</td>
              <td>
                {/预约/.test(x.reason)
                  ? "核对原预约"
                  : /出运|入库/.test(x.reason)
                    ? "联系物流"
                    : /停工|时间不足|交期/.test(x.reason)
                      ? "试调生产顺序"
                      : /缺口|供应商/.test(x.reason)
                        ? "催料或调拨"
                        : "核实原始凭证"}
              </td>
            </tr>
          );
        })}
    </Grid>
  );
}
export const kinds = {
  opening: "工厂期初",
  domestic: "国内入库",
  reserve: "已提预约",
  dispatch: "出库",
  ship: "实际出运",
  receive: "实际接收",
  issue: "领用",
  consume: "消耗",
  lock: "锁定",
  plan: "模拟到货",
  extra: "多余仓",
};
export function Detail({
  p,
  r,
  f,
  close,
  jump,
}: {
  p: Input;
  r: Result;
  f: Focus;
  close: () => void;
  jump?: (
    id: string,
    destination: "schedule" | "tracking" | "shipping",
  ) => void;
}) {
  const o = p.orders.find((o) => o.id === f.order),
    sum = r.summary.find((s) => s.order === f.order),
    a = f.advice;
  const rows = r.rows.filter((d) => d.order === o?.id);
  const [selected, set] = useState(
    f.day ??
      (a &&
        rows.find((d) =>
          d.flows.some(
            (l) => l.material === a.material && l.deadline === a.date,
          ),
        )) ??
      rows.find((d) => d.date === sum?.first) ??
      rows[0],
  );
  const d = selected;
  const local = /^(LOCAL|NEXT)-/.test(p.version);
  const siblings =
    a && local
      ? r.advice.filter((v) => v.status === "建议" && v.material === a.material)
      : [];
  const rank = (id: string) =>
    d?.flows.some((v) => v.material === id && v.shortage)
      ? 1
      : r.stocks[id]?.opening === null
        ? 2
        : 3;
  const [match, change] = useState("");
  const show = (label: string, value: ReactNode) => (
    <div key={label}>
      <small>{label}</small>
      <strong>{value ?? "待核"}</strong>
    </div>
  );
  return (
    <Drawer
      open
      title={
        o ? [o.style, o.color, o.size].filter(Boolean).join(" · ") : "物料依据"
      }
      eyebrow={o?.contract || "本机试算"}
      onClose={close}
      className="wn-drawer detailDrawer"
      footer={
        jump && o ? (
          <>
            <button
              type="button"
              className="wn-btn"
              onClick={() => jump(o.id, "tracking")}
            >
              物料追踪
            </button>
            {!a && (
              <button
                type="button"
                className="wn-btn"
                onClick={() => jump(o.id, "shipping")}
              >
                本单出运建议
              </button>
            )}
            <button
              type="button"
              className="wn-btn"
              onClick={() => jump(o.id, "schedule")}
            >
              调整排单
            </button>
          </>
        ) : undefined
      }
    >
      {f.reason && <p className="alert">{f.reason}</p>}
      {o && (
        <div className="facts">
          {local
            ? show("品牌", o.brand || "—")
            : show(
                "客户 / 业务员",
                [o.customer, o.owner].filter(Boolean).join(" · ") || "—",
              )}
          {show(
            local ? "内部号" : "内部号 / PO",
            [o.internal, o.po].filter(Boolean).join(" · ") || "—",
          )}
          {show("合同交期", o.due)}
          {show("末道工序日", sum?.finish)}
          {show("最晚补料", sum?.replenish ?? "—")}
          {show("首个受影响生产日", sum?.first ?? "—")}
          {show(
            "可出运 / 计划",
            sum?.ship == null || !sum.plan
              ? "待核"
              : fmt((100 * sum.ship) / sum.plan) + "%",
          )}
          {show(
            local ? "订单 / 假设已完成" : "订单 / 已完成",
            fmt(o.qty) + " / " + fmt(o.done),
          )}
          {show("连续齐套生产日", sum?.continuous)}
          {show("首停 / 恢复", short(sum?.stop) + " / " + short(sum?.recovery))}
        </div>
      )}
      {a && (
        <>
          <h3>
            {a.status} · {a.mode} {fmt(a.qty)}{" "}
            {p.materials.find((m) => m.id === a.material)?.unit}
          </h3>
          <p>{a.reason}</p>
          {siblings.length > 1 && (
            <>
              <h3>
                {p.materials.find((m) => m.id === a.material)?.name} · 逐日分配
              </h3>
              <Grid
                labels={[
                  "批号",
                  "需用日",
                  "分配量",
                  "方式",
                  "拟发日",
                  "预计到厂",
                ]}
                extra="local-batches"
              >
                {siblings.map((v, i) => (
                  <tr key={i} aria-current={v.batch === a.batch}>
                    <td>{v.batch}</td>
                    <td>{short(v.date)}</td>
                    <td>{fmt(v.qty)}</td>
                    <td>{v.mode}</td>
                    <td>{short(v.depart)}</td>
                    <td>{short(v.eta)}</td>
                  </tr>
                ))}
              </Grid>
            </>
          )}
          <div className="facts">
            {show("最晚采购", a.purchase)}
            {show("最晚供应商交货", a.supplier)}
            {show("最晚入库", a.inbound)}
            {show("订舱截止", a.bookBy)}
            {show("最晚出运", a.latest)}
            {show("拟发 / 预计到厂", short(a.depart) + " / " + short(a.eta))}
            {show("最晚到厂", a.date)}
            {show("工序使用日", a.use)}
            {show("批次 / 预约", a.batch || "—")}
            {show("模拟运费", a.cost ?? "未知")}
          </div>
        </>
      )}
      {d && (
        <>
          <h3>每日生产</h3>
          <div className="days">
            {rows.map((x) => (
              <button
                key={x.date + x.segment}
                aria-pressed={x === d}
                onClick={() => set(x)}
              >
                {short(x.date)} · {x.group}
              </button>
            ))}
          </div>
          <div className="facts">
            {show("计划 / 产能", fmt(d.qty) + " / " + fmt(d.capacity))}
            {show(
              "待做含积压 / 物料支持",
              fmt(d.target) + " / " + fmt(d.supported),
            )}
            {show(
              "车缝物料齐套率",
              d.supported == null || !d.target
                ? "待核"
                : Math.round((1000 * d.supported) / d.target) / 10 + "%",
            )}
            {show("可执行 / 累计", fmt(d.executed) + " / " + fmt(d.cumulative))}
            {show("可裁剪 / 上线", fmt(d.cut) + " / " + fmt(d.launch))}
            {show("可包装", fmt(d.packed))}
            {show("可出运", fmt(d.ship))}
          </div>
        </>
      )}
      {local && !f.material && (
        <div className="tools local-find">
          <input
            type="search"
            placeholder="查找物料、规格或供应商"
            aria-label="查找订单物料"
            value={match}
            onChange={(e) => change(e.target.value)}
          />
          <span>缺料与待核项优先</span>
        </div>
      )}
      {p.materials
        .filter((m) =>
          f.material
            ? m.id === f.material
            : p.usage.some((u) => u.order === o?.id && u.material === m.id),
        )
        .filter(
          (m) =>
            !match ||
            [m.name, m.color, m.spec, m.supplier, m.id]
              .join(" ")
              .toLowerCase()
              .includes(match.trim().toLowerCase()),
        )
        .sort((x, y) => (local ? rank(x.id) - rank(y.id) : 0))
        .map((m) => {
          const stock = r.stocks[m.id],
            u = p.usage.find((u) => u.order === o?.id && u.material === m.id),
            flow = d?.flows.find((l) => l.material === m.id);
          return (
            <section key={m.id}>
              <h3>
                {[m.name, m.color, m.spec, m.unit || "单位待核"]
                  .filter(Boolean)
                  .join(" · ")}
              </h3>
              <p>
                {m.supplier} · {m.way} · {u?.process || u?.stage} · {u?.source}
              </p>
              <div className="facts">
                {show(
                  local ? "快照分配 / 试算需求" : "原始 / 确认需求",
                  fmt(u?.original) + " / " + fmt(u?.confirmed),
                )}
                {show("适用件数", fmt(u?.applicable))}
                {show(
                  local ? "假设工厂可用" : "工厂期初可用",
                  fmt(stock.opening),
                )}
                {show("实际在途", fmt(stock.facts?.transit))}
                {show("已提预约", fmt(stock.facts?.reserved))}
                {show("安全库存", fmt(stock.facts?.safety))}
                {show("国内可发", fmt(stock.domestic))}
                {show("他单已占", fmt(flow?.other))}
                {show("最晚到厂", flow?.deadline)}
              </div>
              {flow && (
                <div className="math">
                  {flow.inferred && (
                    <p>
                      参考单耗 = ({local ? "试算需求" : "确认量"} − 固定量) ÷
                      适用量，分摊可能有误差
                    </p>
                  )}
                  <p>
                    计划 {fmt(d.qty)} 件 × 单耗 {fmt(flow.rate)}
                    ，计入批量及固定量后需 {fmt(flow.demand)} {m.unit}
                  </p>
                  <p>
                    可分配 {fmt(flow.before)} − 执行耗用 {fmt(flow.consumed)} =
                    余 {fmt(flow.after)} {m.unit}
                  </p>
                  <p>
                    当前缺口 {fmt(flow.shortage)} {m.unit}，影响{" "}
                    {fmt(flow.affected)} 件 · 累计计划缺口{" "}
                    {fmt(flow.cumulativeGap)} {m.unit}
                  </p>
                </div>
              )}
              <Grid
                labels={["来源流水", "日期", "类型", "数量", "方式 / 预计到厂"]}
              >
                {p.events
                  .filter((e) => e.material === m.id)
                  .map((e) => (
                    <tr key={e.id}>
                      <td>
                        {e.invoice || e.id}
                        {e.invoice && <small>{e.id}</small>}
                      </td>
                      <td>
                        {e.evidence === "undated"
                          ? "历史无日期"
                          : e.evidence === "assumed"
                            ? "—"
                            : e.evidence === "aggregate"
                              ? "快照合计"
                              : e.evidence
                                ? e.date
                                : short(e.date)}
                      </td>
                      <td>
                        {e.evidence === "assumed"
                          ? "假设期初"
                          : e.evidence === "undated"
                            ? "已记到厂"
                            : e.kind === "dispatch" &&
                                e.evidence === "aggregate"
                              ? "未关联出库"
                              : kinds[e.kind]}
                      </td>
                      <td>
                        {fmt(e.qty)} {e.unit}
                      </td>
                      <td>
                        {e.mode} {short(e.eta)}
                      </td>
                    </tr>
                  ))}
              </Grid>
              {[
                ...new Set(
                  r.warnings
                    .filter((w) => w.material === m.id)
                    .map((w) => w.reason),
                ),
              ].map((reason, i) => (
                <p key={i} className="alert">
                  {reason}
                </p>
              ))}
            </section>
          );
        })}
      <p>
        {p.version.startsWith("NEXT-")
          ? "Next 试排"
          : local
            ? "本机副本试算"
            : "合成数据"}{" "}
        {p.version} · {p.updated}
      </p>
      <p>
        规则 {r.revision} · {p.policy} ·{" "}
        {new Date(r.time).toLocaleString("zh-CN")}
      </p>
    </Drawer>
  );
}
