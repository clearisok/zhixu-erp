// Local-only actions placed alongside the original Next views. The identifiers
// come directly from the selected queue and event, never from DOM inspection.
import { useMemo, useLayoutEffect, type ComponentProps } from "react";
import { Events as MaterialEvents } from "../features/next-desk/material-events";
import { Timeline as QueueTimeline } from "../features/next-desk/timeline";
import { trialArrival } from "./demo-arrival";
import { suggest } from "./compare";
import { ServerUserMenu as UserMenu } from "../components/foundation/server-user-menu";
import { Button } from "../components/foundation/button";
import { navigate, useDemo } from "./demo-runtime";
export {
  Option,
  eventFor,
  materialId,
} from "../features/next-desk/material-events";
export { PreviewReadiness } from "../features/next-desk/timeline";
export function ServerUserMenu(props: ComponentProps<typeof UserMenu>) {
  return <UserMenu {...props} canLogout={false} />;
}

const fmt = (n: number) => n.toLocaleString("zh-CN");
export function Timeline(props: ComponentProps<typeof QueueTimeline>) {
  const { p, r, apply, selectGroup } = useDemo();
  const id = props.queue.groupId;
  useLayoutEffect(() => {
    selectGroup(id);
  }, [selectGroup, id]);
  const rows = r.rows.filter((d) => d.group === id);
  const first = rows.find((d) =>
    d.flows.some((f) => f.shortage != null && f.shortage > 0),
  );
  const blocked = first?.flows.find(
    (f) => f.shortage != null && f.shortage > 0,
  );
  const material = p.materials.find((m) => m.id === blocked?.material);
  const planned = props.queue.assignments.reduce(
    (n, a) => n + Number(a.plannedQuantity),
    0,
  );
  const amount =
    rows.length && rows.every((d) => d.executed != null)
      ? fmt(rows.reduce((n, d) => n + d.executed!, 0))
      : "待核";
  const best = useMemo(() => suggest(p, r), [p, r]);
  const proposed = best?.input.segments.filter((s) => s.group === id);
  const changed =
    proposed?.findIndex(
      (s, i) => s.id !== p.segments.filter((t) => t.group === id)[i]?.id,
    ) ?? -1;
  const color = p.orders.find(
    (o) => o.id === proposed?.[changed]?.order,
  )?.color;
  return (
    <>
      {props.queue.assignments.length > 0 && (
        <div className="demo-context">
          <div className="demo-summary" aria-live="polite">
            <b>动态齐套</b> 可执行{" "}
            <strong>
              {amount} / {fmt(planned)} 件
            </strong>
            {material && blocked && (
              <span>
                {first?.date.slice(5).replace("-", "/")} · {material.name}缺{" "}
                {fmt(blocked.shortage!)} {material.unit}
              </span>
            )}
            <small className="demo-basis">
              {p.version.startsWith("LOCAL-")
                ? "全量试排 · 假设已到厂未领用 · "
                : "分色按"}
              {p.version.startsWith("LOCAL-")
                ? {
                    confirmed: "仅已到厂",
                    expected: "含有效在途",
                    simulation: "含模拟到货",
                  }[p.basis]
                : p.basis === "confirmed"
                  ? "确认库存"
                  : p.basis === "expected"
                    ? "工厂库存与有效在途"
                    : "工厂库存、在途与模拟到货"}
              试算 · 整单备料按出运记录核对
            </small>
          </div>
          {props.queue.assignments.map((row) => (
            <Button
              key={row.id}
              variant="secondary"
              size="compact"
              onClick={() =>
                navigate(
                  "/production-scheduling?" +
                    new URLSearchParams({ view: "6", segment: row.id }),
                )
              }
            >
              试排 {props.queue.ordersById[row.orderId]?.styleNo} ·{" "}
              {row.colorNameSnapshot || "整单"}
            </Button>
          ))}
          {best && color && (
            <Button size="compact" onClick={() => apply(best.input)}>
              试用{color}先做 · 多出运 {fmt(best.gain)} 件
            </Button>
          )}
        </div>
      )}
      <QueueTimeline {...props} />
    </>
  );
}
export function Events(props: ComponentProps<typeof MaterialEvents>) {
  const { p, r, apply } = useDemo();
  const m = props.r;
  const segments = p.segments.filter(
    (s) =>
      p.orders.some(
        (o) =>
          o.id === s.order && o.contract === m.contract && o.style === m.style,
      ) && p.usage.some((u) => u.order === s.order && u.material === m.id),
  );
  const rows = r.rows.filter((d) => segments.some((s) => s.id === d.segment));
  const amount =
    rows.length && rows.every((d) => d.executed !== null)
      ? fmt(rows.reduce((n, d) => n + d.executed!, 0))
      : "待核";
  const planned = segments.reduce((n, s) => n + s.qty, 0);
  const material = p.materials.find((t) => t.id === m.id);
  const gap = rows
    .flatMap((d) => d.flows)
    .filter((f) => f.material === m.id && f.shortage != null && f.shortage > 0)
    .sort((a, b) => a.deadline.localeCompare(b.deadline))[0];
  const simulated =
    p.basis === "simulation"
      ? p.events
          .filter(
            (e) =>
              e.material === m.id && e.kind === "plan" && e.date >= p.today,
          )
          .reduce((n, e) => n + (e.qty ?? 0), 0)
      : 0;
  const trial = gap && material ? trialArrival(p, material, gap) : null;
  return (
    <>
      {segments.length > 0 && material && (
        <div className="demo-context">
          <div className="demo-summary" aria-live="polite">
            <b>动态齐套</b> 可执行{" "}
            <strong>
              {amount} / {fmt(planned)} 件
            </strong>
            {gap && (
              <span>
                {gap.deadline.slice(5).replace("-", "/")} 缺{" "}
                {fmt(gap.shortage!)} {material.unit}
              </span>
            )}
            {simulated > 0 && (
              <b>
                模拟到货 {fmt(simulated)} {material.unit}
              </b>
            )}
          </div>
          {trial && (
            <Button size="compact" onClick={() => apply(trial)}>
              模拟补到 {fmt(gap.shortage!)} {material.unit}
            </Button>
          )}
          {segments.map((s) => (
            <button
              key={s.id}
              className="wn-btn"
              onClick={() =>
                navigate(
                  "/production-scheduling?" +
                    new URLSearchParams({
                      view: "6",
                      segment: s.id,
                      material: m.id,
                      section: "2",
                    }),
                )
              }
            >
              模拟到货 · {p.orders.find((o) => o.id === s.order)?.color} ·{" "}
              {s.group}
            </button>
          ))}
        </div>
      )}
      <MaterialEvents {...props} />
    </>
  );
}
