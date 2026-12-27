import { useEffect, useMemo, useState, useRef, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  Download,
  Search,
  ListFilter,
  Columns3,
  ChartNoAxesGantt,
  Layers,
  Truck,
  CalendarDays,
  ShieldAlert,
  Table2,
  GitCompareArrows,
  Undo2,
} from "lucide-react";
import "../app/globals.css";
import "../app/quote-center/quote-center.css";
import "../app/order-center/order-center.css";
import "../app/production-scheduling/production-scheduling.css";
import "../app/next-desk.css";
import "../app/foundation.css";
import { NextHeader } from "../components/foundation/app-shell";
import { Button } from "../components/foundation/button";
import type { Portfolio } from "./local-catalog";
import { localMode, sourceHeaders } from "./local-mode";
import { DemoShell } from "./demo-shell";
import { navigate, useSearchParams } from "./demo-runtime";
import "./style.css";
import { refreshTransport, transportBreakdown } from "./compare.ts";
import { sample } from "./sample.ts";
import { createPlanner } from "./incremental.ts";
import { type Result } from "./engine.ts";
import { type Input, plus, policies } from "./model.ts";
import {
  Orders,
  Shipping,
  Timeline,
  Allocation,
  Risks,
  Detail,
  type Focus,
  fmt,
} from "./views.tsx";
import { OrderWorkbench } from "./order-workbench";
import { Scenario } from "./scenario.tsx";
const tabs = [
  "生产总览",
  "每日时间轴",
  "分色排单",
  "缺料风险",
  "出运建议",
  "物料分配",
  "方案对比",
];
const icons = [
  Table2,
  ChartNoAxesGantt,
  CalendarDays,
  ShieldAlert,
  Truck,
  Layers,
  GitCompareArrows,
];
export type Saved = { id: number; name: string; input: Input; result: Result };
const clean = {
  q: "",
  risk: "",
  group: "",
  material: "",
  mode: "",
  from: "",
  to: "",
  cause: "",
  brand: "",
  color: "",
  supplier: "",
  owner: "",
  customer: "",
};

export async function post(path: string, body: unknown) {
  const response = await fetch("/api/" + path, {
    method: "POST",
    headers: {
      ...sourceHeaders(),
      "Content-Type": "application/json",
      "x-planning": "1",
    },
    body: JSON.stringify(body),
  });
  if (!response.ok)
    throw Error((await response.json()).error || "本地请求失败");
  return response;
}
function App({ base, portfolio }: { base: Input; portfolio?: Portfolio }) {
  const query = useSearchParams();
  const tab = Math.min(
    6,
    Math.max(0, Number.parseInt(query.get("view") || "0", 10) || 0),
  );
  const [past, setPast] = useState<Input[]>([]),
    [p, set] = useState(base),
    [focus, show] = useState<Focus>(),
    [history, save] = useState<Saved[]>([]),
    [error, fail] = useState(""),
    [pending, busy] = useState(false);
  const trialGroup = p.segments.find(
    (s) => s.id === query.get("segment"),
  )?.group;
  const [older, setOlder] = useState(false);
  const [filters, filter] = useState(clean),
    [expand, more] = useState(false),
    [chooser, choose] = useState(false),
    [hidden, hide] = useState<string[]>([]);
  const pane = useRef<HTMLDivElement>(null),
    positions = useRef(new Map<number, number[]>());
  const [recalculate] = useState(() => createPlanner());
  const r = useMemo(() => recalculate(p), [p, recalculate]);
  useEffect(() => {
    let active = true;
    fetch("/api/history", { headers: sourceHeaders() })
      .then((res) => {
        if (!res.ok) throw Error("无法加载本地方案");
        return res.json();
      })
      .then(async (data: Saved[]) => {
        if (!active) return;
        setOlder(data.length === 8);
        const requested =
          localMode && new URLSearchParams(location.search).get("scenario");
        if (requested && /^[1-9]\d{0,13}$/.test(requested)) {
          const id = Number(requested);
          let choice = data.find((h) => h.id === id);
          if (!choice) {
            const page = await fetch("/api/history?before=" + (id + 1), {
              headers: sourceHeaders(),
            });
            if (page.ok)
              choice = ((await page.json()) as Saved[]).find(
                (h) => h.id === id,
              );
          }
          const plan = choice?.input;
          if (!active) return;
          if (plan) set((current) => (current === base ? plan : current));
          else fail("当前选单中找不到指定方案");
        }
        if (active)
          save((h) => [
            ...h.filter((i) => !data.some((x: Saved) => i.id === x.id)),
            ...data,
          ]);
      })
      .catch((e) => fail(e.message));
    return () => {
      active = false;
    };
  }, [base]);
  async function moreHistory() {
    busy(true);
    try {
      const page = await fetch("/api/history?before=" + history.at(-1)?.id, {
        headers: sourceHeaders(),
      });
      if (!page.ok) throw Error("历史方案暂不可用");
      const data: Saved[] = await page.json();
      save((h) => [...h, ...data]);
      setOlder(data.length === 8);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      busy(false);
    }
  }
  function update(input: Input) {
    setPast((list) => [...list.slice(-29), p]);
    set(input);
    fail("");
  }
  function edit(change: (copy: Input) => void) {
    const next = structuredClone(p);
    change(next);
    update(refreshTransport(p, next));
  }
  function go(next: number) {
    const el = pane.current?.querySelector(".scroll");
    if (el) positions.current.set(tab, [el.scrollLeft, el.scrollTop]);
    navigate("/production-scheduling?view=" + next);
    choose(false);
    requestAnimationFrame(() => {
      const [x, y] = positions.current.get(next) ?? [0, 0];
      pane.current?.querySelector(".scroll")?.scrollTo(x, y);
    });
  }
  async function request(name?: string) {
    busy(true);
    fail("");
    try {
      if (name) {
        const entry = await (await post("save", { name, input: p })).json();
        save((h) => [entry, ...h]);
      } else {
        const res = await post("export", {
          input: p,
          ids: history.slice(0, 8).map((h) => h.id),
        });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(await res.blob());
        a.download = "织序-生产物料-" + p.today + ".xlsx";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      }
    } catch (e) {
      fail((e as Error).message);
    } finally {
      busy(false);
    }
  }
  const {
    q,
    risk,
    group,
    material,
    mode,
    from,
    to,
    cause,
    brand,
    owner,
    color,
    customer,
    supplier,
  } = filters;
  const pools = new Map(p.materials.map((m) => [m.id, m]));
  const usage = new Map<string, string[]>();
  for (const u of p.usage) {
    if (!usage.has(u.order)) usage.set(u.order, []);
    usage.get(u.order)!.push(u.material);
  }
  const ids = new Set(
    p.orders
      .filter((o, i) => {
        const s = r.summary[i],
          ms = (usage.get(o.id) ?? []).map((k) => pools.get(k)!);
        return (
          (!risk || risk === s.risk) &&
          (!group || s.groups.includes(group)) &&
          (!material || ms.some((m) => m.id === material)) &&
          (!brand || o.brand === brand) &&
          (!color || o.color === color) &&
          (!owner || o.owner === owner) &&
          (!customer || o.customer === customer) &&
          (!supplier || ms.some((m) => m.supplier === supplier)) &&
          (!mode ||
            r.advice.some((a) => a.order === o.id && a.mode === mode) ||
            ms.some((m) =>
              r.stocks[m.id]?.transfers?.some((t) => t.mode === mode),
            )) &&
          (!cause ||
            tab === 3 ||
            r.warnings.some(
              (w) =>
                (w.order === o.id || ms.some((m) => m.id === w.material)) &&
                w.reason.includes(cause),
            )) &&
          (tab >= 3 ||
            ((!from || (s.end && s.end >= from)) &&
              (!to || (s.start && s.start <= to)))) &&
          q
            .trim()
            .toLowerCase()
            .split(/\s+/)
            .every((t) =>
              [
                ...Object.values(o),
                ...ms.flatMap((m) => [
                  m.name,
                  m.spec,
                  m.color,
                  m.supplier,
                  m.id,
                ]),
                ...s.groups,
              ]
                .join(" ")
                .toLowerCase()
                .includes(t),
            )
        );
      })
      .map((o) => o.id),
  );
  const scope = {
    p,
    r,
    open: show,
    ids,
    from,
    to,
    mode,
    cause,
    material,
    q,
    supplier,
  };
  const select = (
    key: keyof typeof clean,
    label: string,
    values: (string | undefined)[],
    labels?: string[],
  ) => (
    <select
      aria-label={label}
      value={filters[key]}
      onChange={(e) => filter({ ...filters, [key]: e.target.value })}
    >
      <option value="">{label}</option>
      {[...new Set(values.filter(Boolean))].map((v, i) => (
        <option key={v} value={v}>
          {labels?.[i] ?? v}
        </option>
      ))}
    </select>
  );
  const today = r.rows.filter((d) => d.date === p.today),
    known = today.every((d) => d.executed !== null);
  const summary = (label: string, value: ReactNode, style = "") => (
    <span>
      {label} <b className={style}>{value}</b>
    </span>
  );
  const single = portfolio && base.orders.length === 1;
  const undo = past.length
    ? () => {
        set(past.at(-1)!);
        setPast(past.slice(0, -1));
        fail("");
      }
    : undefined;
  const controls = (
    <div className="tools">
      <select
        aria-label="库存口径"
        value={p.basis}
        onChange={(e) =>
          edit((x) => (x.basis = e.target.value as Input["basis"]))
        }
      >
        <option value="confirmed">
          {portfolio ? "仅已记到厂" : "仅确认库存"}
        </option>
        <option value="expected">含有效在途</option>
        <option value="simulation">含模拟到货</option>
      </select>
      <select
        aria-label="分配策略"
        value={p.policy}
        onChange={(e) =>
          edit((x) => (x.policy = e.target.value as Input["policy"]))
        }
      >
        {policies.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </div>
  );
  const scenario = {
    ...scope,
    edit,
    history,
    older: older ? moreHistory : undefined,
    load: update,
    baseline: base,
    comparing: tab === 6,
    save: request,
    pending,
  };
  return (
    <DemoShell
      p={p}
      r={r}
      update={update}
      baseline={base}
      portfolio={portfolio}
    >
      <NextHeader slot="views">
        <div className="wn-tabs" role="group" aria-label="排单与物料">
          <button
            onClick={() =>
              navigate(
                "/production-scheduling" +
                  (trialGroup
                    ? "?group=" + encodeURIComponent(trialGroup)
                    : ""),
              )
            }
          >
            生产组
          </button>
          <button onClick={() => navigate("/materials")}>物料追踪</button>
          <button aria-pressed={true} onClick={() => go(0)}>
            动态齐套
          </button>
        </div>
      </NextHeader>
      <NextHeader>
        <Button
          variant="secondary"
          disabled={pending}
          onClick={() => request()}
        >
          <Download size={15} />
          导出 Excel
        </Button>
        {single ? (
          <Button
            onClick={() =>
              navigate("/production-scheduling?view=" + tab + "&section=0")
            }
          >
            调整排单
          </Button>
        ) : (
          tab !== 6 && (
            <Button onClick={() => go(6)}>
              <GitCompareArrows size={15} />
              情景模拟
            </Button>
          )
        )}
      </NextHeader>
      <div className="plan">
        {single ? (
          <OrderWorkbench
            {...scenario}
            controls={controls}
            tab={tab}
            go={go}
            undo={undo}
            error={error}
          />
        ) : (
          <div className="plan-body">
            <div className="heading">
              <strong>{p.groups[0]?.site}</strong>
              <span>{p.today}</span>
              {portfolio && (
                <span className="local-basis">
                  {portfolio.split ? "按色量试分用料" : "整单试排"} ·
                  假定全量未完工、到厂未领用
                </span>
              )}
              {controls}
            </div>
            {p !== base && (
              <div className="tools draft">
                <b>模拟修改</b>
                <button disabled={!past.length} onClick={undo}>
                  <Undo2 />
                  撤销
                </button>
                <button onClick={() => update(base)}>恢复原方案</button>
              </div>
            )}
            {error && (
              <div className="alert" role="alert">
                {error}
              </div>
            )}
            {portfolio ? (
              <div className="stats">
                {summary(
                  "试排量",
                  fmt(r.summary.reduce((n, s) => n + s.plan, 0)) + " 件",
                )}
                {summary(
                  "可执行（不含待核）",
                  r.summary.some((s) => !s.incomplete)
                    ? fmt(
                        r.summary.reduce(
                          (n, s) => n + (s.incomplete ? 0 : (s.executed ?? 0)),
                          0,
                        ),
                      ) + " 件"
                    : "待核",
                )}
                {summary(
                  "缺料",
                  r.summary.filter((s) => !s.incomplete && s.first).length +
                    " 行",
                  "alert",
                )}
                {summary(
                  "待核",
                  r.summary.filter((s) => s.incomplete).length + " 行",
                  "amber",
                )}
                {p.basis === "simulation" &&
                p.events.some((e) => e.fromDomestic)
                  ? summary(
                      r.advice.some((a) => a.status === "建议")
                        ? "模拟及建议发运"
                        : "模拟发运",
                      transportBreakdown(p, r).batches + " 批",
                    )
                  : summary(
                      "建议出运",
                      new Set(
                        r.advice
                          .filter((a) => a.status === "建议")
                          .map((a) => a.batch),
                      ).size + " 批",
                    )}
              </div>
            ) : (
              <div className="stats">
                {summary(
                  "今日计划",
                  fmt(today.reduce((n, d) => n + d.qty, 0)) + " 件",
                )}
                {summary(
                  "可执行",
                  known
                    ? fmt(today.reduce((n, d) => n + d.executed!, 0)) + " 件"
                    : "待核",
                )}
                {summary(
                  "今日停工风险",
                  r.summary.filter((s) => s.stop === p.today).length + " 行",
                  "alert",
                )}
                {summary(
                  "7 日内缺料",
                  r.summary.filter(
                    (s) => s.replenish && s.replenish <= plus(p.today, 6),
                  ).length + " 行",
                  "amber",
                )}
                {summary(
                  "待核",
                  r.summary.filter((s) => s.risk === "待核").length + " 行",
                )}
              </div>
            )}
            <div className="sheet" ref={pane}>
              <nav aria-label="齐套视图">
                {tabs.map((t, i) => {
                  const Icon = icons[i];
                  return (
                    <button
                      key={t}
                      aria-current={i === tab ? "page" : undefined}
                      onClick={() => go(i)}
                    >
                      <Icon />
                      {t}
                    </button>
                  );
                })}
              </nav>
              {tab !== 6 && (
                <>
                  <div className="tools filters">
                    <label className="query">
                      <Search />
                      <input
                        type="search"
                        placeholder="款号、合同、物料、供应商"
                        aria-label="快速查找"
                        value={q}
                        onChange={(e) =>
                          filter({ ...filters, q: e.target.value })
                        }
                      />
                    </label>
                    {select("risk", "全部风险", [
                      "紧急",
                      "预警",
                      "待核",
                      "正常",
                    ])}
                    {select(
                      "group",
                      "全部组别",
                      p.groups.map((g) => g.id),
                    )}
                    <button
                      aria-expanded={expand}
                      onClick={() => more(!expand)}
                    >
                      <ListFilter />
                      筛选
                    </button>
                    {Object.values(filters).some(Boolean) && (
                      <button onClick={() => filter(clean)}>清空筛选</button>
                    )}
                    {tab === 3 &&
                      [0, 1, 3, 7].map((n) => (
                        <button
                          key={n}
                          onClick={() =>
                            filter({
                              ...filters,
                              from: n === 1 ? plus(p.today, 1) : "",
                              to: plus(p.today, n > 1 ? n - 1 : n),
                            })
                          }
                        >
                          {n === 0 ? "今天" : n === 1 ? "明天" : n + " 天内"}
                        </button>
                      ))}
                    {tab === 0 && (
                      <button
                        className="columns"
                        aria-expanded={chooser}
                        onClick={() => choose(!chooser)}
                      >
                        <Columns3 />
                        显示列
                      </button>
                    )}
                  </div>
                  {expand && (
                    <div className="tools sub">
                      {select(
                        "brand",
                        "品牌",
                        p.orders.map((o) => o.brand),
                      )}
                      {select(
                        "customer",
                        "客户",
                        p.orders.map((o) => o.customer),
                      )}
                      {select(
                        "owner",
                        "业务员",
                        p.orders.map((o) => o.owner),
                      )}
                      {select(
                        "color",
                        "颜色",
                        p.orders.map((o) => o.color),
                      )}
                      {select(
                        "supplier",
                        "供应商",
                        p.materials.map((m) => m.supplier),
                      )}
                      {select(
                        "material",
                        "物料",
                        p.materials.map((m) => m.id),
                        p.materials.map((m) =>
                          portfolio
                            ? [m.name, m.color, m.spec, m.id]
                                .filter(Boolean)
                                .join(" · ")
                            : m.name,
                        ),
                      )}
                      {select(
                        "mode",
                        "运输方式",
                        p.shipping.modes.map((m) => m.name),
                      )}
                      <input
                        placeholder="风险原因"
                        aria-label="风险原因"
                        value={cause}
                        onChange={(e) =>
                          filter({ ...filters, cause: e.target.value })
                        }
                      />
                      <input
                        aria-label="开始日期"
                        type="date"
                        value={from}
                        onChange={(e) =>
                          filter({ ...filters, from: e.target.value })
                        }
                      />
                      至
                      <input
                        aria-label="结束日期"
                        type="date"
                        value={to}
                        onChange={(e) =>
                          filter({ ...filters, to: e.target.value })
                        }
                      />
                    </div>
                  )}
                  {chooser && (
                    <div className="tools sub">
                      {[
                        "颜色 · 尺码",
                        "组别",
                        "交期",
                        "订单量",
                        "上线日",
                        "计划",
                        "可包装",
                        "首次缺料",
                        "限制物料",
                      ].map((x) => (
                        <label key={x}>
                          <input
                            type="checkbox"
                            checked={!hidden.includes(x)}
                            onChange={() =>
                              hide(
                                hidden.includes(x)
                                  ? hidden.filter((h) => h !== x)
                                  : [...hidden, x],
                              )
                            }
                          />
                          {x}
                        </label>
                      ))}
                    </div>
                  )}
                </>
              )}
              {!ids.size && tab !== 6 ? (
                <p className="empty">没有符合条件的订单</p>
              ) : tab === 0 ? (
                <Orders {...scope} hidden={hidden} />
              ) : tab === 1 ? (
                <Timeline {...scope} />
              ) : tab === 3 ? (
                <Risks {...scope} />
              ) : tab === 4 ? (
                <Shipping {...scope} />
              ) : tab === 5 ? (
                <Allocation {...scope} />
              ) : (
                <Scenario {...scenario} />
              )}
              {tab !== 6 && (
                <footer>
                  {ids.size}{" "}
                  {portfolio && !portfolio.split ? "份合同" : "条订单色码"}　·　
                  {portfolio ? "副本试算 " + p.today : p.version}
                  <span>
                    计算于 {new Date(r.time).toLocaleTimeString("zh-CN")}　·　
                    {r.revision}
                  </span>
                </footer>
              )}
            </div>
          </div>
        )}
        {focus && (
          <Detail
            {...scope}
            f={focus}
            close={() => show(undefined)}
            jump={
              portfolio
                ? (id, destination) => {
                    show(undefined);
                    const row = p.orders.find((o) => o.id === id)!;
                    if (destination === "tracking") {
                      const head = p.orders.find(
                        (o) => o.contract === row.contract,
                      )!;
                      navigate(
                        "/materials?order=" + encodeURIComponent(head.id),
                      );
                    } else if (destination === "shipping") {
                      if (!single) filter({ ...clean, q: row.contract });
                      go(4);
                    } else {
                      const slot = p.segments.find((s) => s.order === id);
                      navigate(
                        "/production-scheduling?view=" +
                          (single ? tab : 6) +
                          "&section=0&segment=" +
                          encodeURIComponent(slot?.id ?? ""),
                      );
                    }
                  }
                : undefined
            }
          />
        )}
      </div>
    </DemoShell>
  );
}
const root = createRoot(document.getElementById("root")!);
if (!localMode) root.render(<App base={sample()} />);
else {
  root.render(
    <div role="status" className="local-error">
      正在读取本机订单副本…
    </div>,
  );
  fetch("/api/local", { headers: sourceHeaders() })
    .then(async (res) => {
      if (!res.ok) throw Error((await res.json()).error || "无法加载副本");
      const portfolio: Portfolio = await res.json();
      root.render(<App base={portfolio.input} portfolio={portfolio} />);
    })
    .catch((e) =>
      root.render(
        <main className="local-error" role="alert">
          <h2>未能打开本机副本试排</h2>
          <p>{e.message}</p>
          <a href="/production-scheduling?view=0">返回推荐组合</a>
        </main>,
      ),
    );
}
