"use client";
import { useEffect, useState } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";
import {
  productionPlanClient as api,
  type PlanOrderRead,
  type PlanGroupRow,
  type PlanQueueRead,
} from "@/features/production-scheduling/server/production-plan-client";
import { useServerSession } from "@/features/server-auth";
import { readiness, shift, distance } from "./readiness";
import { Badge, RiskRows } from "./boards";
import { Heading, Tools, Find, type Context } from "./flow-tools";
import { units, type Order, type Workbook } from "./model";
import { spacePath } from "./flow-model";
function usePlan(id: string) {
  const [plan, set] = useState<PlanOrderRead | null>();
  useEffect(() => {
    let on = true;
    api
      .order(id, () => on)
      .then((r) => {
        if (on) set(r);
      })
      .catch(() => {
        if (on) set(null);
      });
    return () => {
      on = false;
    };
  }, [id]);
  return plan;
}
export function OrderPlan({
  o,
  book,
  now,
  go,
}: {
  o: Order;
  book: Workbook;
  now: string;
  go: (u: string) => void;
}) {
  const plan = usePlan(o.id);
  const { hasPermission: can } = useServerSession();
  if (!plan) return <p>{plan === null ? "排单读取失败" : "正在核对计划…"}</p>;
  const a = plan.assignments
    .filter((r) => r.status === "planned")
    .sort((a, b) => a.plannedStartDate.localeCompare(b.plannedStartDate));
  const start = a[0]?.plannedStartDate;
  const end = a
    .map((r) => r.plannedEndDate)
    .sort()
    .at(-1);
  const risk = readiness(book, o.id, start || null, now);
  return (
    <>
      <div className="v5-facts">
        {[
          ["已计划", plan.summary.plannedQuantity],
          ["待安排", plan.summary.remainingQuantity],
          ["已完成", plan.summary.completedQuantity],
        ].map(([k, v]) => (
          <div key={k}>
            <small>{k} / 件</small>
            <b>{units(v)}</b>
          </div>
        ))}
      </div>
      <p>
        {start && end ? start + " → " + end : "暂无在排窗口"}{" "}
        {end && o.contractDeliveryDate && end > o.contractDeliveryDate && (
          <Badge tone="yellow">
            晚于交期 {distance(o.contractDeliveryDate, end)} 天
          </Badge>
        )}
      </p>
      {can("style_progress.read") && (
        <>
          <h3>首段上线 · 整单备料</h3>
          <RiskRows result={risk} />
        </>
      )}
      <button
        className="wn-btn"
        onClick={() => go(spacePath("make", o.id, "", "manual"))}
      >
        打开本站排单 <ArrowUpRight />
      </button>
    </>
  );
}
export function Capacity(c: Context) {
  const [data, set] = useState<{
    groups: PlanGroupRow[];
    queues: PlanQueueRead[];
  } | null>();
  const [anchor, move] = useState(""),
    [search, find] = useState("");
  const [id, pick] = useState("");
  const { current, now, go, items, book, read } = c;
  useEffect(() => {
    let on = true;
    async function load() {
      const groups: PlanGroupRow[] = [];
      do {
        const page = await api.groups(
          { search: "", status: "relevant", offset: groups.length, limit: 20 },
          () => on,
        );
        groups.push(...page.items);
        if (!page.hasMore || !page.items.length) break;
      } while (on);
      const queues = await Promise.all(
        groups.map((g) => api.queue(g.id, () => on)),
      );
      if (on) set({ groups, queues });
    }
    load().catch(() => {
      if (on) set(null);
    });
    return () => {
      on = false;
    };
  }, []);
  const orders = new Map(items.map((f) => [f.order.id, f.order]));
  const rows = (data?.queues || [])
    .flatMap((q) =>
      q.assignments.map((a) => ({ a, q, o: orders.get(a.orderId) })),
    )
    .filter(
      ({ a, q, o }) =>
        (!current || a.orderId === current.order.id) &&
        [o?.styleNo, o?.salesContractNo, q.group.name, o?.orderNo]
          .join(" ")
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
    );
  const selected = rows.find((r) => r.a.id === id) || rows[0];
  const start = anchor || selected?.a.plannedStartDate || now;
  const days = Array.from({ length: 14 }, (_, i) => shift(start, i));
  const order = current?.order || selected?.o;
  const [sim, pickOrder] = useState("");
  const target = current?.order || orders.get(sim) || order || items[0]?.order;
  return (
    <>
      <Heading title="产能与交期">
        <button className="wn-btn" onClick={() => go("/production-scheduling")}>
          执行与报工 <ArrowUpRight />
        </button>
        {selected && (
          <button
            className="wn-btn solid"
            onClick={() =>
              go("/production-scheduling?group=" + selected.q.groupId)
            }
          >
            调整队列 <ArrowUpRight />
          </button>
        )}
      </Heading>
      <article className="v5-panel">
        <Tools>
          <Find value={search} set={find} placeholder="生产组、款号、合同" />
          <div className="v5-tabs">
            <button aria-label="上两周" onClick={() => move(shift(start, -14))}>
              <ChevronLeft />
            </button>
            <b>
              {start} — {days[13].slice(5)}
            </b>
            <button aria-label="下两周" onClick={() => move(shift(start, 14))}>
              <ChevronRight />
            </button>
            <button onClick={() => move(now)}>今天</button>
            <button onClick={() => move("")}>定位</button>
          </div>
        </Tools>
        {!data ? (
          <p>
            {data === null ? "无法读取生产队列，请刷新" : "正在读取生产日历…"}
          </p>
        ) : (
          <div className="v5-scroll">
            <div className="v5-gantt">
              <div>
                <b>生产组 / 款号</b>
                {days.map((d) => (
                  <small key={d}>
                    {"日一二三四五六"[new Date(d).getUTCDay()]}
                    <br />
                    {d.slice(8)}
                  </small>
                ))}
                <b>交期与备料</b>
              </div>
              {rows.map(({ a, q, o }) => {
                const risk = read
                  ? readiness(book, a.orderId, a.plannedStartDate, now)
                  : null;
                const late =
                  o?.contractDeliveryDate &&
                  a.plannedEndDate > o.contractDeliveryDate;
                const from = distance(start, a.plannedStartDate),
                  to = distance(start, a.plannedEndDate);
                return (
                  <button
                    key={a.id}
                    aria-pressed={a === selected?.a}
                    onClick={() => {
                      pick(a.id);
                      pickOrder(a.orderId);
                      if (from >= 14 || to < 0) move(a.plannedStartDate);
                    }}
                  >
                    <span>
                      <b>{o?.styleNo || q.ordersById[a.orderId]?.orderNo}</b>
                      <small>
                        {q.group.name} · {units(a.plannedQuantity)} 件
                      </small>
                    </span>
                    {days.map((d, i) => (
                      <i
                        key={d}
                        data-today={d === now}
                        style={{ gridColumn: i + 2 }}
                      />
                    ))}
                    <span className="v5-risk">
                      <Badge
                        tone={
                          late || (risk && risk.rank < 3) ? "yellow" : "green"
                        }
                      >
                        {late ? "晚于交期" : risk?.label || "核对交期"}
                      </Badge>
                    </span>
                    {from < 14 && to >= 0 ? (
                      <b
                        className="v5-band"
                        data-late={!!late}
                        style={{
                          gridColumn:
                            Math.max(0, from) +
                            2 +
                            "/" +
                            (Math.min(13, to) + 3),
                        }}
                      >
                        {a.requiredWorkdays} 天
                      </b>
                    ) : (
                      <small>
                        {from >= 14 ? "后续 →" : "← 早期"} {a.plannedStartDate}
                      </small>
                    )}
                  </button>
                );
              })}
              {!rows.length && (
                <div className="v5-none">当前范围无在排的内部生产组计划</div>
              )}
            </div>
          </div>
        )}
        <small>
          横条为计划起止窗口，天数按工作日历计算。外发及实际进度在执行与报工中核对。
        </small>
      </article>
      <div className="v5-split">
        <article className="v5-panel">
          {selected ? (
            <>
              <Tools>
                <h2>
                  {selected.o?.styleNo} · {selected.q.group.name}
                </h2>
                <button
                  className="wn-link"
                  onClick={() => c.goStage("orders", selected.a.orderId)}
                >
                  履约详情 ↗
                </button>
              </Tools>
              <p>
                {selected.a.plannedStartDate} → {selected.a.plannedEndDate}
                　合同交期 {selected.o?.contractDeliveryDate || "待核实"}
              </p>
              {read && (
                <>
                  <RiskRows
                    result={readiness(
                      book,
                      selected.a.orderId,
                      selected.a.plannedStartDate,
                      now,
                    )}
                  />
                  <button
                    className="wn-link"
                    onClick={() =>
                      go(spacePath("ship", selected.a.orderId, "", "manual"))
                    }
                  >
                    核对本站物流 ↗
                  </button>
                </>
              )}
            </>
          ) : (
            <p>尚无选中排单</p>
          )}
        </article>
        <article className="v5-panel">
          <Tools>
            <h2>新增排单试算</h2>
            {!current && (
              <select
                aria-label="选择试排订单"
                value={target?.id || ""}
                onChange={(e) => pickOrder(e.target.value)}
              >
                {items.map(({ order: o }) => (
                  <option key={o.id} value={o.id}>
                    {o.styleNo} · {o.orderNo}
                  </option>
                ))}
              </select>
            )}
          </Tools>
          {target && data && (
            <Sim
              key={target.id}
              {...{ go, now }}
              o={target}
              groups={data.groups.filter((g) => g.canCreate)}
            />
          )}
        </article>
      </div>
    </>
  );
}
function Sim({
  o,
  groups,
  now,
  go,
}: {
  o: Order;
  groups: PlanGroupRow[];
  now: string;
  go: Context["go"];
}) {
  const plan = usePlan(o.id);
  const [group, set] = useState(groups[0]?.id || ""),
    [start, date] = useState(now),
    [daily, output] = useState("");
  const { hasPermission: can } = useServerSession();
  if (!plan)
    return <p>{plan === null ? "排单依据不可用" : "正在读取可排量…"}</p>;
  const qty = plan.summary.remainingQuantity;
  if (
    !plan.canCreate ||
    !can("schedule.create") ||
    !qty ||
    +qty <= 0 ||
    !groups.length
  )
    return (
      <p>当前可排 {units(qty)} 件。仅可为有剩余数量且允许排单的订单试排。</p>
    );
  const days = +daily > 0 ? Math.ceil(+qty / +daily) : null;
  return (
    <div className="v5-sim">
      <label>
        生产组
        <select value={group} onChange={(e) => set(e.target.value)}>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        平均日产（件）
        <input
          type="number"
          min="1"
          value={daily}
          onChange={(e) => output(e.target.value)}
        />
      </label>
      <label>
        计划开始日
        <input
          type="date"
          value={start}
          onChange={(e) => date(e.target.value)}
        />
      </label>
      <p>
        剩余 {units(qty)} 件 ·{" "}
        {days ? "约需 " + days + " 个工作日" : "待填日产"}
      </p>
      <button
        className="wn-btn solid"
        disabled={!days || !start || !group}
        onClick={() =>
          go(
            "/production-scheduling?" +
              new URLSearchParams({ group, order: o.id, daily, start }),
          )
        }
      >
        带入排单并核对日历
      </button>
    </div>
  );
}
