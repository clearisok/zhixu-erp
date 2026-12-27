import { useState, type ReactNode } from "react";
import { CheckCircle2, ChevronRight } from "lucide-react";
import { StatusTag } from "../components/foundation/status-tag";
import { navigate } from "./routing";
import type { Day } from "./engine";
import { type Material } from "./model";
import type { Editor } from "./scenario";
import { Grid, Timeline, fmt } from "./views";
import { ratioEvidence, type Item } from "./order-decision";
export const md = (day?: string | null) =>
  day ? Number(day.slice(5, 7)) + "月" + Number(day.slice(8, 10)) + "日" : "—";
export const label = (m: Material) =>
  [m.color, m.name].filter(Boolean).join("");
export const qty = (n: number | null | undefined, m: Material) =>
  n == null ? "待核" : fmt(n) + " " + (m.unit || "单位待核");
const week = (day: string) =>
  "周" + "日一二三四五六"[new Date(day).getUTCDay()];
type Actions = {
  go: (tab: number) => void;
  adjust: (section: number, material?: string, day?: Day) => void;
};
export type Panel = Editor & Actions;
export function Section({
  title,
  meta,
  children,
}: {
  title: string;
  meta?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="decision-section">
      <div className="section-line">
        <h3>{title}</h3>
        {meta}
        {children && <div className="tools">{children}</div>}
      </div>
    </section>
  );
}
export function ScheduleStrip({ c }: { c: Panel }) {
  const { p, r } = c;
  const maximum = Math.max(
    1,
    ...r.rows.map((d) => Math.max(d.qty, d.ship ?? 0)),
  );
  const group = p.groups.find((g) => g.id === r.summary[0].groups[0]);
  return (
    <>
      <Section
        title="每日排单"
        meta={
          <span>
            {r.summary[0].groups.length === 1 && group
              ? group.id + " · 日产能 " + fmt(group.capacity) + " 件"
              : r.summary[0].groups.join("、")}
          </span>
        }
      >
        <span className="legend">
          <i />
          预计完成 / 计划
          <i />
          缺口
        </span>
        <button className="text-action" onClick={() => c.go(1)}>
          查看排单
          <ChevronRight />
        </button>
      </Section>
      <div className="order-strip">
        {r.rows.map((d, i) => {
          const gap = d.ship == null ? null : Math.max(0, d.qty - d.ship);
          return (
            <button
              key={i}
              aria-label={
                d.date +
                " " +
                d.group +
                " 预计完成 " +
                fmt(d.ship) +
                " 件，计划 " +
                fmt(d.qty) +
                " 件，查看依据"
              }
              className={gap ? "has-gap" : ""}
              onClick={() => c.open({ day: d, order: d.order })}
            >
              <span>
                {md(d.date)} <small>{week(d.date)}</small>
              </span>
              <b>
                {fmt(d.ship)} <small>/ {fmt(d.qty)}</small>
              </b>
              <span className="day-track">
                <i style={{ width: (100 * (d.ship ?? 0)) / maximum + "%" }} />
                <i style={{ width: (100 * (gap ?? 0)) / maximum + "%" }} />
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}
export function Daily({ c }: { c: Panel }) {
  return (
    <>
      <Section title="每日生产计划" meta={<span>点击日期可核对当日用料</span>}>
        <button onClick={() => c.go(2)}>分色排单</button>
      </Section>
      <Grid
        extra="decision-grid"
        labels={[
          "日期 / 生产组",
          "计划",
          "可裁剪",
          "可车缝",
          "可包装",
          "可出运",
          "当日缺口",
          "操作",
        ]}
      >
        {c.r.rows.map((d, i) => (
          <tr key={i}>
            <td>
              <button
                className="link"
                onClick={() => c.open({ order: d.order, day: d })}
              >
                {d.date} · {week(d.date)} <small>{d.group}</small>
              </button>
            </td>
            <td>{fmt(d.qty)}</td>
            <td>{fmt(d.cut)}</td>
            <td>{fmt(d.executed)}</td>
            <td>{fmt(d.packed)}</td>
            <td>
              <b>{fmt(d.ship)}</b>
            </td>
            <td className={(d.ship ?? d.qty) < d.qty ? "alert" : ""}>
              {d.ship == null ? "待核" : fmt(Math.max(0, d.qty - d.ship))}
            </td>
            <td>
              <button
                className="text-action"
                onClick={() => c.adjust(0, undefined, d)}
              >
                调整当日
              </button>
            </td>
          </tr>
        ))}
      </Grid>
      <details className="check-group">
        <summary>每日时间轴 · 查看各物料的耗用、余量和缺口</summary>
        <Timeline {...c} />
      </details>
    </>
  );
}
export function Materials({
  c,
  items,
  all = false,
}: {
  c: Panel;
  items: Item[];
  all?: boolean;
}) {
  const [find, search] = useState("");
  const order = c.p.orders[0].sourceOrderId ?? c.p.orders[0].id;
  const shown = items.filter(({ m, first, unknown }) =>
    all
      ? [m.color, m.name, m.spec, m.supplier, m.id]
          .join(" ")
          .toLowerCase()
          .includes(find.trim().toLowerCase())
      : first || unknown,
  );
  const proof =
    !all &&
    shown.length &&
    shown.flatMap((x) => {
      const stats = ratioEvidence(c.p, x);
      return stats ? [{ ...stats, m: x.m }] : [];
    });
  if (!all && !shown.length)
    return (
      <div className="all-covered tools">
        <CheckCircle2 />
        已满足计划用料 · 共 {items.length} 项
        <button className="text-action" onClick={() => c.go(3)}>
          查看物料
          <ChevronRight />
        </button>
      </div>
    );
  return (
    <>
      <Section
        title={all ? "物料齐套" : "缺料明细"}
        meta={
          <span>
            {shown.length} 项
            {!all && shown.some((i) => i.affected)
              ? " · 同一件成衣的缺口不重复相加"
              : ""}
          </span>
        }
      >
        {all ? (
          <>
            <input
              aria-label="查找物料"
              type="search"
              value={find}
              onChange={(e) => search(e.target.value)}
              placeholder="物料、规格或供应商"
            />
            <button onClick={() => c.go(5)}>物料分配</button>
            <button
              onClick={() =>
                navigate("/materials?order=" + encodeURIComponent(order))
              }
            >
              物料追踪
            </button>
          </>
        ) : (
          <button className="text-action" onClick={() => c.go(3)}>
            全部 {items.length} 项<ChevronRight />
          </button>
        )}
      </Section>
      <Grid
        extra="decision-grid material-grid"
        labels={[
          "物料 / 规格",
          "试算需求",
          "已到厂",
          ...(all ? ["在途", "模拟到厂"] : []),
          "缺口",
          all ? "最晚到厂¹" : "最晚到厂",
          all ? "状态" : "单料支持",
          ...(all ? ["操作"] : []),
        ]}
      >
        {shown.map(
          ({ m, stock, first, affected, deadline, demand, gap, unknown }) => {
            const detail = () =>
              c.open({ order, material: m.id, day: first?.day });
            const projected =
              c.p.basis === "simulation"
                ? stock.arrivals
                    .filter((a) =>
                      c.p.events.some(
                        (e) => e.kind === "plan" && a.id === e.id,
                      ),
                    )
                    .reduce((n, a) => n + a.qty, 0)
                : 0;
            return (
              <tr key={m.id}>
                <td>
                  <button className="link" onClick={detail}>
                    {label(m)}
                    <small>
                      {[m.spec, m.supplier].filter(Boolean).join(" · ")}
                    </small>
                  </button>
                </td>
                <td>{qty(demand, m)}</td>
                <td>{qty(stock.facts?.received, m)}</td>
                {all && (
                  <>
                    <td>
                      {stock.facts?.transit ? qty(stock.facts.transit, m) : "—"}
                    </td>
                    <td>{projected ? qty(projected, m) : "—"}</td>
                  </>
                )}
                <td className={first ? "alert" : ""}>
                  <b>
                    {unknown
                      ? "待核"
                      : gap
                        ? qty(gap, m)
                        : first
                          ? "需核时点"
                          : "—"}
                  </b>
                </td>
                <td>{deadline || "—"}</td>
                {all ? (
                  <>
                    <td>
                      <StatusTag
                        tone={
                          unknown
                            ? "neutral"
                            : first
                              ? "danger"
                              : stock.facts?.transit && !projected
                                ? "warning"
                                : "success"
                        }
                      >
                        {unknown
                          ? "待核"
                          : first
                            ? "缺料"
                            : projected
                              ? "模拟齐套"
                              : stock.facts?.transit
                                ? "含在途"
                                : "齐套"}
                      </StatusTag>
                    </td>
                    <td>
                      <button
                        className="text-action"
                        onClick={() => c.adjust(2, m.id)}
                      >
                        模拟到货
                      </button>
                    </td>
                  </>
                ) : (
                  <td>
                    {affected != null && affected > 0
                      ? fmt(c.r.summary[0].plan - affected) + " 件"
                      : "—"}
                  </td>
                )}
              </tr>
            );
          },
        )}
      </Grid>
      {!!proof && proof.length > 0 && (
        <details className="check-group ratio-evidence">
          <summary>为什么只能完成 {fmt(c.r.summary[0].ship)} 件？</summary>
          {proof.map((x) => (
            <div key={x.m.id}>
              {label(x.m)}按到厂量折算，{fmt(x.available)} ÷ {fmt(x.demand)} ×{" "}
              {fmt(x.pieces)}，向下取整为 <b>{fmt(x.supported)} 件</b>。
            </div>
          ))}
          <div>
            每件成衣需要同时满足各项用料。单耗来自合同用量，实际领耗需核实。
          </div>
        </details>
      )}
      {all && (
        <p className="order-note">
          ¹
          缺料项显示首个缺口的最晚到厂日，其余显示首次用料的到厂期限。已到厂按尚未领用试算。
        </p>
      )}
    </>
  );
}
