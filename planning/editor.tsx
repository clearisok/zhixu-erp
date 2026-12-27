import { useState, useMemo, type ReactNode } from "react";
import { useSearchParams } from "./routing";
import { Grid, fmt, short, kinds } from "./views.tsx";
import { plus, stages, type Input, type Segment } from "./model.ts";
import { withTransport, transportBreakdown } from "./compare.ts";
import { strategies } from "./shipping.ts";
import { type Editor } from "./scenario.tsx";
import { calculate } from "./engine.ts";
import { suggest, evaluate } from "./compare.ts";
import { lead } from "../server/cargo/tracking-values.ts";

import { OrderDate } from "./order-date";
import { OrderComparison } from "./order-comparison";
const options = (choices: readonly string[]) =>
  choices.map((v) => <option key={v}>{v}</option>);
export function Compare(c: Editor & { display?: "plans" | "parameters" }) {
  const drawer = c.display === "parameters";

  const { p, r, edit, load, baseline, history } = c;
  const query = useSearchParams();
  const [advanced, setAdvanced] = useState(drawer && query.has("day"));
  const DateControl = drawer ? OrderDate : "input";
  const [name, setName] = useState(""),
    [section, setSection] = useState(() =>
      Math.min(
        3,
        Math.max(0, Number.parseInt(query.get("section") || "0", 10) || 0),
      ),
    ),
    [line, select] = useState(query.get("segment") || ""),
    [item, choose] = useState(query.get("material") || ""),
    [when, date] = useState(
      drawer
        ? query.get("day") || r.summary[0]?.first || p.segments[0].start
        : p.today,
    );
  const projected = p.events.some((e) => e.fromDomestic);
  const splitView =
    /^(NEXT|LOCAL)-/.test(p.version) && !c.display && p.orders.length > 1;
  const [allMetrics, showAll] = useState(false);
  const saved = history.find((h) => h.input === p);
  const original = useMemo(() => calculate(baseline), [baseline]);
  const best = useMemo(
    () => (drawer ? undefined : suggest(p, r)),
    [p, r, drawer],
  );
  const i = Math.max(
      0,
      p.segments.findIndex((s) => s.id === line),
    ),
    s = p.segments[i];
  const o = p.orders.find((o) => o.id === s.order)!,
    g = p.groups.find((g) => g.id === s.group)!;
  const recipes = p.usage.filter((u) => u.order === o.id);
  const u = recipes.find((u) => u.material === item) ?? recipes[0],
    m = p.materials.find((m) => m.id === u.material)!;
  const si = p.orders.indexOf(o),
    gi = p.groups.indexOf(g),
    ui = p.usage.indexOf(u),
    mi = p.materials.indexOf(m);
  const days = r.rows.filter((d) => d.segment === s.id);
  const field = (label: string, node: ReactNode) => (
    <label key={label}>
      <span>{label}</span>
      {node}
    </label>
  );
  const number = (
    label: string,
    value: number | undefined | null,
    apply: (x: Input, n: number) => void,
    min = 0,
    max = 1000000,
    step = 1,
  ) =>
    field(
      label,
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        onFocus={(e) => e.currentTarget.select()}
        value={value ?? ""}
        placeholder="未设置"
        onChange={(e) => {
          const n = e.target.valueAsNumber;
          if (e.target.validity.valid && Number.isFinite(n))
            edit((x) => apply(x, n));
        }}
      />,
    );
  const calendar = (
    label: string,
    value: string | undefined,
    apply: (x: Input, v: string) => void,
  ) =>
    field(
      label,
      <DateControl
        type="date"
        value={value ?? ""}
        onChange={(e) => edit((x) => apply(x, e.target.value))}
      />,
    );
  function change(fn: (seg: Segment) => void) {
    edit((x) => fn(x.segments[i]));
  }

  const made = days.reduce((n, d) => n + (d.executed ?? 0), 0);
  const selected = r.summary.find((a) => a.order === o.id)!;
  const shipments = p.events.filter((e) => e.material === m.id);
  const candidates = [
    { input: p, result: r, name: "当前试算" },
    { input: baseline, result: original, name: "原排单" },
    ...(best ? [{ ...best, name: "换色建议" }] : []),
    ...history,
  ];
  const compareFreight = splitView && !allMetrics;
  const choices = compareFreight
    ? [
        ...(p !== baseline && !saved
          ? [{ input: p, result: r, name: "当前试算" }]
          : []),
        ...history,
        { input: baseline, result: original, name: "原排单" },
        ...(best ? [{ ...best, name: "换色建议" }] : []),
      ]
    : candidates;
  const routes = compareFreight
    ? choices.map(({ input, result }) => transportBreakdown(input, result))
    : [];
  const modes = [
    ...new Set(routes.flatMap(({ totals }) => [...totals.keys()])),
  ].sort((a, b) => {
    const priority = (s: string) => (s === "陆运" ? 0 : s === "海运" ? 1 : 2);
    return priority(a) - priority(b);
  });
  return (
    <div
      className={
        drawer ? "sim param-editor" : c.display ? "sim comparison-view" : "sim"
      }
    >
      {!drawer && (
        <>
          <div className="tools manage">
            <label>
              方案名称{" "}
              <input
                placeholder={c.display ? "输入方案名称" : "例如 白色先做"}
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <button
              className="qc-button-primary"
              disabled={!name.trim() || c.pending}
              onClick={() => c.save(name.trim())}
            >
              {p.version.startsWith("NEXT-") ? "加入本页对比" : "保存本地方案"}
            </button>
            <span>
              {c.display ? "已保存" : "已载入"} {history.length} 份
            </span>
            {c.older && (
              <button disabled={c.pending} onClick={c.older}>
                更早方案
              </button>
            )}
            {history.length > 8 && <small>导出包含最近 8 份</small>}
            {splitView && (
              <button onClick={() => showAll(!allMetrics)}>
                {allMetrics ? "发运对比" : "全部指标"}
              </button>
            )}
            {(!c.display ||
              ((projected || r.advice.some((a) => a.status === "建议")) &&
                p.basis !== "confirmed")) && (
              <button
                disabled={
                  (!projected && !r.advice.some((a) => a.status === "建议")) ||
                  (c.display === "plans" && p.basis === "confirmed")
                }
                onClick={() => load(withTransport(p))}
              >
                {projected ? "刷新模拟发运" : "按建议模拟到货"}
              </button>
            )}
          </div>
          {best && (
            <div className="proposal tools">
              <strong>换色建议</strong>
              <span>{best.reason}</span>
              <button onClick={() => load(best.input)}>试用换色顺序</button>
            </div>
          )}
          {c.display === "plans" ? (
            <OrderComparison
              choices={candidates}
              load={(input) => {
                setName("");
                load(input);
              }}
            />
          ) : compareFreight ? (
            <Grid
              labels={[
                "模拟方案",
                "可出运件数",
                "齐套完工",
                "交期风险",
                "物料批次",
                ...modes,
                "操作",
              ]}
              extra="freight-comparison"
            >
              {choices.map(({ name, input, result }, index) => {
                const v = evaluate(input, result);
                const active = input === p;
                const route = routes[index];
                return (
                  <tr key={index} aria-current={active ? "true" : undefined}>
                    <td>
                      <b>{name}</b>
                    </td>
                    <td>{fmt(v.complete)}</td>
                    <td>{v.affected || v.unknown ? "—" : short(v.end)}</td>
                    <td>
                      {v.unknown
                        ? "待核"
                        : v.atRisk
                          ? v.atRisk + " 行风险"
                          : "按期"}
                    </td>
                    <td>{route.batches || "—"}</td>
                    {modes.map((mode) => (
                      <td key={mode}>
                        {[...(route.totals.get(mode) ?? [])]
                          .map(([unit, n]) => fmt(n) + " " + unit)
                          .join(" / ") || "—"}
                      </td>
                    ))}
                    <td>
                      {active ? (
                        <b>当前</b>
                      ) : (
                        <button onClick={() => load(input)}>载入</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </Grid>
          ) : (
            <Grid
              labels={[
                "模拟方案",
                "首次缺料",
                "最大缺口 / 单位",
                "可出运件数",
                "受影响件数",
                "停工组日",
                "加急量",
                "模拟运费",
                "已齐套末日",
                "交期风险行",
                "待核行",
                "操作",
              ]}
            >
              {candidates.map(({ name, input, result }, index) => {
                const v = evaluate(input, result);
                return (
                  <tr key={index}>
                    <td>
                      <b>{name}</b>
                      <small>
                        {input.policy} · {input.shipping.strategy}
                      </small>
                    </td>
                    <td>{short(v.first)}</td>
                    <td>{v.peak}</td>
                    <td>{fmt(v.complete)}</td>
                    <td>{fmt(v.affected)}</td>
                    <td>{v.stopped}</td>
                    <td>{v.urgent}</td>
                    <td>{v.cost === null ? "未知" : fmt(v.cost)}</td>
                    <td>{short(v.end)}</td>
                    <td>{v.atRisk}</td>
                    <td>{v.unknown}</td>
                    <td>
                      <div className="tools">
                        {index ? (
                          <button onClick={() => load(input)}>载入</button>
                        ) : (
                          "当前"
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </Grid>
          )}
        </>
      )}
      {c.display !== "plans" && (
        <>
          <div className="tools context">
            <select
              value={s.id}
              aria-label="排单段"
              onChange={(e) => {
                select(e.target.value);
                choose("");
              }}
            >
              {p.segments.map((t) => {
                const a = p.orders.find((q) => q.id === t.order)!;
                return (
                  <option key={t.id} value={t.id}>
                    {a.style} · {a.color} {a.size} / {t.group}
                  </option>
                );
              })}
            </select>
            {(!drawer || section === 1 || section === 2) && (
              <select
                value={m.id}
                aria-label="模拟物料"
                onChange={(e) => choose(e.target.value)}
              >
                {recipes.map((v) => (
                  <option key={v.material} value={v.material}>
                    {p.materials
                      .filter((b) => b.id === v.material)
                      .map((b) =>
                        [b.name, b.color, b.spec, b.id]
                          .filter(Boolean)
                          .join(" · "),
                      )}
                  </option>
                ))}
              </select>
            )}
            <span>
              本段计划 <b>{fmt(s.qty)}</b>　可执行{" "}
              <b>
                {days.length && days.every((d) => d.executed !== null)
                  ? fmt(made)
                  : "待核"}
              </b>
              　首缺 <b>{selected.first || "—"}</b>
            </span>
            <button
              onClick={() =>
                c.open({
                  order: o.id,
                  material:
                    drawer && (section === 0 || section === 3)
                      ? undefined
                      : m.id,
                })
              }
            >
              查看依据
            </button>
          </div>
          <div className="tools sub">
            {["排单参数", "物料与工序", "库存与到货", "运输策略"].map(
              (label, k) => (
                <button
                  key={k}
                  aria-expanded={section === k}
                  onClick={() => setSection(k)}
                >
                  {label}
                </button>
              ),
            )}
          </div>
          {section === 0 && (
            <fieldset disabled={s.locked} className="inputs">
              {s.locked && <p>排单已锁定</p>}
              {calendar("最早上线", s.start, (x, v) => {
                if (v) x.segments[i].start = v;
              })}
              {field(
                "生产组",
                <select
                  value={s.group}
                  onChange={(e) => change((t) => (t.group = e.target.value))}
                >
                  {options(p.groups.map((h) => h.id))}
                </select>,
              )}
              {number(
                "组日产能 · 件",
                g.capacity,
                (x, n) => (x.groups[gi].capacity = n),
                1,
              )}
              {drawer &&
                number(
                  "本段数量 · 件",
                  s.qty,
                  (x, n) => (x.segments[i].qty = n),
                )}
              {drawer && (
                <div className="tools span">
                  <button
                    aria-expanded={advanced}
                    onClick={() => setAdvanced(!advanced)}
                  >
                    {advanced ? "收起高级设置" : "高级排单设置"}
                  </button>
                </div>
              )}
              {(!drawer || advanced) && (
                <>
                  {number("订单剩余 · 件", o.qty - o.done, (x, n) => {
                    const diff = n - (o.qty - o.done);
                    x.orders[si].qty = n + o.done;
                    x.segments[i].qty = Math.max(0, s.qty + diff);
                  })}
                  {!drawer &&
                    number(
                      "本段数量 · 件",
                      s.qty,
                      (x, n) => (x.segments[i].qty = n),
                    )}
                  {number(
                    "订单优先级",
                    o.priority,
                    (x, n) => (x.orders[si].priority = n),
                  )}
                  {field(
                    "分配方式",
                    <select
                      value={s.mode}
                      onChange={(e) =>
                        change((t) => {
                          t.mode = e.target.value as Segment["mode"];
                          if (t.mode === "ramp")
                            t.ramp ??= [600, 900, 1200, 1500];
                          if (t.mode === "average")
                            t.days ??= Math.max(1, days.length);
                          if (t.mode === "custom")
                            t.rate ??= g.capacity ?? undefined;
                        })
                      }
                    >
                      {Object.entries({
                        capacity: "按组产能",
                        average: "平均分配",
                        history: "历史参考",
                        ramp: "爬坡",
                        custom: "自定义",
                      }).map(([v, label]) => (
                        <option value={v} key={v}>
                          {label}
                        </option>
                      ))}
                    </select>,
                  )}
                  {s.mode === "average"
                    ? number(
                        "工作日数",
                        s.days,
                        (x, n) => (x.segments[i].days = n),
                        1,
                        365,
                      )
                    : s.mode === "ramp"
                      ? s.ramp?.map((n, k) =>
                          number(
                            "第 " +
                              (k + 1) +
                              " 天" +
                              (k === s.ramp!.length - 1 ? "起" : ""),
                            n,
                            (x, v) => (x.segments[i].ramp![k] = v),
                            1,
                          ),
                        )
                      : number(
                          s.mode === "history" ? "参考日产量" : "后续日产量",
                          s.rate ??
                            (s.mode === "capacity" ? g.capacity : undefined),
                          (x, n) => {
                            x.segments[i].rate = n;
                            if (s.mode !== "history")
                              x.segments[i].mode = "custom";
                          },
                          1,
                        )}
                  {number(
                    "首日计划 · 件",
                    days[0]?.qty,
                    (x, n) => {
                      const t = x.segments[i];
                      t.daily = { ...s.daily, [days[0]?.date || s.start]: n };
                    },
                    1,
                  )}
                  {field(
                    "指定日期",
                    <DateControl
                      type="date"
                      value={when}
                      onChange={(e) => {
                        if (e.target.value) date(e.target.value);
                      }}
                    />,
                  )}
                  {number(
                    "指定日期产量",
                    s.daily?.[when],
                    (x, n) => (x.segments[i].daily = { ...s.daily, [when]: n }),
                  )}
                  <div className="tools">
                    <button
                      onClick={() =>
                        change((t) => {
                          t.pause = t.pause?.includes(when)
                            ? t.pause.filter((v) => v !== when)
                            : [...(t.pause ?? []), when];
                        })
                      }
                    >
                      {s.pause?.includes(when) ? "恢复生产" : "当日停工"}
                    </button>
                    <button
                      onClick={() =>
                        change((t) => {
                          if (t.daily) delete t.daily[when];
                        })
                      }
                    >
                      取消指定
                    </button>
                  </div>
                  <div className="tools span">
                    <button
                      disabled={i === 0}
                      onClick={() =>
                        edit((x) => {
                          x.segments.unshift(...x.segments.splice(i, 1));
                        })
                      }
                    >
                      插到组首
                    </button>
                    <button
                      disabled={
                        s.qty < 2 ||
                        p.segments.length >= 100 ||
                        !p.groups.some((h) => h.id !== s.group)
                      }
                      onClick={() =>
                        edit((x) => {
                          const other =
                            p.groups.find(
                              (h) => !p.segments.some((t) => t.group === h.id),
                            ) ?? p.groups.find((h) => h.id !== s.group)!;
                          const qty = Math.floor(s.qty / 2);
                          x.segments[i].qty -= qty;
                          x.segments.push({
                            id: "分段" + p.segments.length,
                            order: o.id,
                            group: other.id,
                            qty,
                            start: s.start,
                            mode: "capacity",
                          });
                        })
                      }
                    >
                      拆半至另一组
                    </button>
                    <button
                      disabled={p.segments.some(
                        (t) => t.order === s.order && t.locked,
                      )}
                      onClick={() =>
                        edit((x) => {
                          x.orders[si].qty = o.done;
                          for (const t of x.segments)
                            if (t.order === s.order) t.qty = 0;
                        })
                      }
                    >
                      模拟取消余量
                    </button>
                  </div>
                </>
              )}
            </fieldset>
          )}
          {section === 1 && (
            <fieldset className="inputs">
              {field(
                "约束阶段",
                <select
                  value={u.stage}
                  onChange={(e) =>
                    edit(
                      (x) =>
                        (x.usage[ui].stage = e.target.value as typeof u.stage),
                    )
                  }
                >
                  {options(stages)}
                </select>,
              )}
              {field(
                "使用工序",
                <select
                  value={u.process ?? u.stage}
                  onChange={(e) =>
                    edit((x) => (x.usage[ui].process = e.target.value))
                  }
                >
                  {options([
                    "面料检验",
                    "松布",
                    "缩水测试",
                    "裁剪准备",
                    "裁剪",
                    "分包",
                    "印花",
                    "绣花",
                    "粘衬",
                    "上线",
                    "车缝",
                    "洗水",
                    "整烫",
                    "后道",
                    "检验",
                    "包装",
                    "出运",
                  ])}
                </select>,
              )}
              {number(
                "使用偏移 · 天",
                u.offset ?? 0,
                (x, n) => (x.usage[ui].offset = n),
                -365,
                365,
              )}
              {number(
                "备料 · 天",
                u.prep ?? lead(m.name),
                (x, n) => (x.usage[ui].prep = n),
                0,
                365,
              )}
              {number(
                "检验 · 天",
                u.inspect ?? 0,
                (x, n) => (x.usage[ui].inspect = n),
                0,
                365,
              )}
              {number(
                "缓冲 · 天",
                u.buffer ?? 0,
                (x, n) => (x.usage[ui].buffer = n),
                0,
                365,
              )}
              {number(
                "含损单耗 · " + m.unit,
                u.gross,
                (x, n) => {
                  x.usage[ui].gross = n;
                  delete x.usage[ui].net;
                  delete x.usage[ui].loss;
                },
                0,
                1000,
                0.000001,
              )}
              {number(
                "净单耗 · " + m.unit,
                u.net,
                (x, n) => {
                  x.usage[ui].net = n;
                  delete x.usage[ui].gross;
                },
                0,
                1000,
                0.000001,
              )}
              {number(
                "损耗率 %（需净单耗）",
                u.loss ?? 0,
                (x, n) => (x.usage[ui].loss = n),
                0,
                100,
                0.01,
              )}
              {number(
                "额外固定量",
                u.fixed ?? 0,
                (x, n) => (x.usage[ui].fixed = n),
                0,
                100000,
                m.quantum ?? 0.01,
              )}
              {number(
                "最小批量 · 件",
                u.minimum ?? 1,
                (x, n) => (x.usage[ui].minimum = n),
                1,
                36600,
              )}
              {field(
                "整批到齐",
                <input
                  type="checkbox"
                  checked={!!u.whole}
                  onChange={(e) =>
                    edit((x) => (x.usage[ui].whole = e.target.checked))
                  }
                />,
              )}
              <div className="span">
                {u.gross != null
                  ? "当前采用含损单耗，忽略额外损耗率。"
                  : u.net != null
                    ? "当前采用净单耗及损耗率。"
                    : "当前单耗由需求量和适用件数反推。"}
                　{m.spec} · {m.supplier}
              </div>
            </fieldset>
          )}
          {section === 2 && (
            <fieldset className="inputs">
              {number(
                "安全库存 · " + m.unit,
                m.safety ?? 0,
                (x, n) => (x.materials[mi].safety = n),
                0,
                100000,
                m.quantum ?? 0.01,
              )}
              {calendar(
                "供应商交货日",
                m.supplierDate,
                (x, v) => (x.materials[mi].supplierDate = v || undefined),
              )}
              {calendar(
                "国内最早可发日",
                m.ready,
                (x, v) => (x.materials[mi].ready = v || undefined),
              )}
              {m.supplements?.map((lot, j) => (
                <div key={j} className="tools span">
                  {number(
                    "模拟补料 · " + m.unit,
                    lot.qty,
                    (x, n) => {
                      if (n === 0) x.materials[mi].supplements!.splice(j, 1);
                      else if (n != null)
                        x.materials[mi].supplements![j].qty = n;
                    },
                    0,
                    1000000,
                    m.quantum ?? 0.01,
                  )}
                  {calendar("补料最早可发日", lot.ready, (x, v) => {
                    if (v) x.materials[mi].supplements![j].ready = v;
                  })}
                  <button
                    onClick={() =>
                      edit((x) => x.materials[mi].supplements!.splice(j, 1))
                    }
                  >
                    移除补料
                  </button>
                </div>
              ))}
              {shipments.map((e) => {
                const k = p.events.indexOf(e);
                return (
                  <div key={e.id} className="tools span">
                    {number(
                      (e.evidence === "assumed"
                        ? "假设期初"
                        : e.evidence === "undated"
                          ? "历史到厂（无日期）"
                          : kinds[e.kind]) +
                        " · " +
                        (e.unit || "单位待核"),
                      e.qty,
                      (x, n) => (x.events[k].qty = n),
                      0,
                      1000000,
                      m.quantum ?? 0.01,
                    )}
                    {["ship", "plan", "reserve"].includes(e.kind) && (
                      <>
                        {calendar(
                          e.kind === "plan" ? "模拟到厂" : "预计到厂",
                          e.kind === "plan" ? e.date : e.eta,
                          (x, v) => {
                            if (v)
                              x.events[k][e.kind === "plan" ? "date" : "eta"] =
                                v;
                          },
                        )}
                        {e.pinned && (
                          <button
                            onClick={() =>
                              edit((x) => {
                                delete x.events[k].pinned;
                              })
                            }
                          >
                            恢复自动发运
                          </button>
                        )}
                        {[1, 3, 5, 7].map((n) => (
                          <button
                            key={n}
                            onClick={() =>
                              edit((x) => {
                                const key = e.kind === "plan" ? "date" : "eta";
                                x.events[k][key] = plus(e[key] || p.today, n);
                              })
                            }
                          >
                            延 {n} 天
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                );
              })}
              <div className="tools span">
                <button
                  onClick={() =>
                    edit((x) => {
                      x.basis = "simulation";
                      x.events.push({
                        id: "SIM-" + p.events.length,
                        material: m.id,
                        kind: "plan",
                        qty: 0,
                        date: p.today,
                        unit: m.unit,
                      });
                    })
                  }
                >
                  添加模拟到货
                </button>
              </div>
            </fieldset>
          )}
          {section === 3 && (
            <fieldset className="inputs">
              {field(
                "发运策略",
                <select
                  value={p.shipping.strategy}
                  onChange={(e) =>
                    edit(
                      (x) =>
                        (x.shipping.strategy = e.target
                          .value as typeof x.shipping.strategy),
                    )
                  }
                >
                  {options(strategies)}
                </select>,
              )}
              {calendar(
                "最早出运",
                p.shipping.departure,
                (x, v) => (x.shipping.departure = v || undefined),
              )}
              {number(
                "订舱 · 天",
                p.shipping.bookingDays ?? 0,
                (x, n) => (x.shipping.bookingDays = n),
                0,
                365,
              )}
              {number(
                "通关 · 天",
                p.shipping.customsDays ?? 0,
                (x, n) => (x.shipping.customsDays = n),
                0,
                365,
              )}
              {number(
                "提货 · 天",
                p.shipping.pickupDays ?? 0,
                (x, n) => (x.shipping.pickupDays = n),
                0,
                365,
              )}
              {number(
                "运输延迟 · 天",
                p.shipping.extraDays ?? 0,
                (x, n) => (x.shipping.extraDays = n),
                0,
                365,
              )}
              {p.shipping.strategy === "自定义" && (
                <>
                  {field(
                    "指定方式",
                    <select
                      value={p.shipping.customMode ?? ""}
                      onChange={(e) =>
                        edit((x) => (x.shipping.customMode = e.target.value))
                      }
                    >
                      <option value="">请选择</option>
                      {options(p.shipping.modes.map((t) => t.name))}
                    </select>,
                  )}
                  {number(
                    "各池上限 · 原单位",
                    p.shipping.customQty,
                    (x, n) => (x.shipping.customQty = n),
                  )}
                </>
              )}
              {p.shipping.modes.map((t, k) => (
                <div key={t.name} className="tools">
                  {number(
                    t.name + " · 天",
                    t.days,
                    (x, n) => (x.shipping.modes[k].days = n),
                    1,
                    365,
                  )}
                  {number(
                    "模拟单价 / 原单位",
                    t.rate,
                    (x, n) => (x.shipping.modes[k].rate = n),
                    0,
                    999,
                    0.01,
                  )}
                </div>
              ))}
            </fieldset>
          )}
          {!drawer &&
            Array.from(
              new Set(
                r.warnings
                  .filter((w) => w.order === o.id || w.material === m.id)
                  .map((w) => [w.reason, w.date].filter(Boolean).join(" · ")),
              ),
            ).map((w, k) => (
              <p className="alert" key={k}>
                {w}
              </p>
            ))}
        </>
      )}
    </div>
  );
}
