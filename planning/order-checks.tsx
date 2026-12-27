import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { GpsPager } from "../features/next-desk/gps-client";
import { usageRate } from "./engine";
import type { Material } from "./model";
import { incomingBatches, orderChecks, type Item } from "./order-decision";
import { label, md, qty, type Panel } from "./order-panels";
import { Grid } from "./views";

type Check = ReturnType<typeof orderChecks>[number];
type Line = { m?: Material; fallback?: string; values: string[] };
const pageSize = 8;

function checkLines(c: Panel, items: Item[], group: Check) {
  const materials = new Map(items.map((x) => [x.m.id, x]));
  const columns =
    {
      dispatch: ["未关联出库量", "记录日期"],
      supply: ["待补数量", "最晚到厂"],
      rate: ["参考单耗"],
    }[group.kind] ?? (group.lines.some((w) => w.date) ? ["相关日期"] : []);
  const lines = group.lines.map((w): Line => {
    const item = materials.get(w.material ?? "");
    const m = item?.m;
    const date = w.date || "—";
    if (m && group.kind === "dispatch")
      return { m, values: [qty(item.stock.facts?.dispatched, m), date] };
    if (m && group.kind === "supply") {
      // A shortage is dated. Never repeat the entire order deficit on each day.
      const needs = c.r.advice.filter(
        (a) =>
          a.status === "待补" &&
          a.reason === w.reason &&
          a.material === m.id &&
          a.date === w.date &&
          a.order === w.order,
      );
      return {
        m,
        values: [qty(needs.length === 1 ? needs[0].qty : null, m), date],
      };
    }
    if (m && group.kind === "rate") {
      const u = c.p.usage.find(
        (x) => x.material === m.id && x.order === w.order,
      );
      const rate = u && usageRate(u).rate;
      return { m, values: [rate ? qty(rate, m) + "/件" : "待核"] };
    }
    return {
      m,
      fallback: w.group || w.material || "订单",
      values: columns.map((col) =>
        col.includes("日期") || col === "最晚到厂" ? date : "待核",
      ),
    };
  });
  return { columns, lines };
}

function CheckTable({
  c,
  lines,
  columns,
  reason,
  children,
}: {
  c: Panel;
  lines: Line[];
  columns: string[];
  reason?: string;
  children?: ReactNode;
}) {
  const [page, setPage] = useState({ reason, start: 0 });
  const start =
    page.reason === reason && page.start < lines.length ? page.start : 0;
  const table = useRef<HTMLDivElement>(null);
  // Opening the final row at the bottom of the workbench should reveal its
  // contents without adding a second vertical scrollbar.
  useLayoutEffect(() => {
    table.current
      ?.closest(".check-section")
      ?.scrollIntoView({ block: "nearest" });
  }, [reason, start]);
  const hasSpec = lines.some(({ m }) => m?.spec);
  return (
    <div className="check-content" ref={table}>
      {(children || lines.length > pageSize) && (
        <div className="check-toolbar">
          {children}
          <GpsPager
            label="物料明细翻页"
            total={lines.length}
            start={start}
            size={pageSize}
            set={(start) => setPage({ reason, start })}
          />
        </div>
      )}
      <Grid
        extra="check-grid"
        labels={[hasSpec ? "物料 / 规格" : "物料", ...columns]}
      >
        {lines
          .slice(start, start + pageSize)
          .map(({ m, fallback, values }, i) => {
            const name = m ? label(m) : fallback;
            const detail = () =>
              c.open({ order: c.p.orders[0].id, material: m?.id, reason });
            return (
              <tr key={i} onClick={detail}>
                <td>
                  <button
                    className="link"
                    aria-label={`查看${name} ${m?.spec ?? ""}依据`}
                  >
                    {name}
                    <ChevronRight aria-hidden="true" />
                    {m?.spec && <small>{m.spec}</small>}
                  </button>
                </td>
                {values.map((v, j) => (
                  <td key={j}>{v}</td>
                ))}
              </tr>
            );
          })}
      </Grid>
    </div>
  );
}

function CheckSection({
  open,
  toggle,
  title,
  count,
  summary,
  children,
}: {
  open: boolean;
  toggle: () => void;
  title: string;
  count: string;
  summary: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="check-section">
      <button
        className="check-summary"
        aria-expanded={open}
        aria-controls={id}
        onClick={toggle}
      >
        <strong>{title}</strong>
        <span>{count}</span>
        <span className="check-preview">{summary}</span>
        <span className="check-action">
          {open ? "收起" : "查看明细"} <ChevronDown aria-hidden="true" />
        </span>
      </button>
      <div id={id} hidden={!open}>
        {open && children}
      </div>
    </div>
  );
}

export function Checks({ c, items }: { c: Panel; items: Item[] }) {
  const groups = orderChecks(c.r);
  const batches = incomingBatches(c.p, c.r);
  const [active, setActive] = useState("");
  const [reason, setReason] = useState("");
  const group = groups.find((g) => g.reason === reason) ?? groups[0];
  if (!groups.length && !batches.length) return null;
  const simple = groups.length <= 3 && groups.every((g) => g.kind !== "other");
  const disclosure = (key: string) => ({
    open: active === key,
    toggle: () => setActive(active === key ? "" : key),
  });
  return (
    <div className="order-checks">
      {group && (
        <CheckSection
          {...disclosure("checks")}
          title="数据核查"
          count={groups.length + " 类提醒"}
          summary={
            active === "checks" || !simple
              ? group.hint
              : groups.map((g) => (
                  <span key={g.reason}>
                    {g.title} <b>{g.lines.length}</b> 条
                  </span>
                ))
          }
        >
          {active === "checks" && (
            <CheckTable
              c={c}
              {...checkLines(c, items, group)}
              reason={group.reason}
            >
              {groups.length > 1 &&
                (simple ? (
                  <div className="wn-tabs" role="group" aria-label="核查类别">
                    {groups.map((g) => (
                      <button
                        key={g.reason}
                        aria-pressed={group === g}
                        onClick={() => setReason(g.reason)}
                      >
                        {g.title} {g.lines.length}
                      </button>
                    ))}
                  </div>
                ) : (
                  <select
                    aria-label="核查类别"
                    value={group.reason}
                    onChange={(e) => setReason(e.target.value)}
                  >
                    {groups.map((g) => (
                      <option key={g.reason} value={g.reason}>
                        {g.title} · {g.lines.length} 条
                      </option>
                    ))}
                  </select>
                ))}
            </CheckTable>
          )}
        </CheckSection>
      )}
      {batches.map(({ key, event, rows, deadline }) => (
        <CheckSection
          key={key}
          {...disclosure(key)}
          title="在途待签收"
          count={rows.length + " 项物料"}
          summary={
            <>
              <span>
                {event.mode} {event.invoice}
              </span>
              <span>
                预计到厂 <b>{md(event.eta)}</b>
              </span>
              {deadline && (
                <span>
                  首项到厂期限 <b>{md(deadline)}</b>
                </span>
              )}
            </>
          }
        >
          <CheckTable
            c={c}
            columns={["在途数量", "最晚到厂"]}
            lines={rows.map(({ m, qty: n, deadline }) => ({
              m,
              values: [qty(n, m), deadline || "—"],
            }))}
          />
        </CheckSection>
      ))}
    </div>
  );
}
