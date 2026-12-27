import { Compare } from "./editor.tsx";
import { type Scope, Grid, fmt, short } from "./views.tsx";
import type { Saved } from "./workbench.tsx";
import type { Input } from "./model.ts";
export type Editor = Scope & {
  edit: (change: (p: Input) => void) => void;
  history: Saved[];
  older?: () => Promise<void>;
  load: (p: Input) => void;
  baseline: Input;
  comparing: boolean;
  save: (name: string) => Promise<void>;
  pending: boolean;
};
export function Scenario(c: Editor) {
  if (c.comparing) return <Compare {...c} />;
  const { p, r, edit, ids } = c;
  return (
    <Grid
      labels={[
        "款号 / 颜色",
        "队列",
        "组别",
        "最早上线",
        "剩余段量",
        "计划首日",
        "预计末日",
        "可执行",
        "调整",
      ]}
    >
      {p.segments.map((s, i) => {
        const o = p.orders.find((o) => o.id === s.order)!,
          days = r.rows.filter((d) => d.segment === s.id);
        if (!ids.has(o.id)) return null;
        const j = p.segments.findLastIndex(
          (other, k) => k < i && other.group === s.group && !other.locked,
        );
        return (
          <tr key={s.id}>
            <td>
              <button className="link" onClick={() => c.open({ order: o.id })}>
                {o.style} · {o.color}
                <small>
                  {[o.contract, o.size, o.body].filter(Boolean).join(" · ")}
                </small>
              </button>
            </td>
            <td>
              {s.locked
                ? "锁定"
                : p.segments.slice(0, i + 1).filter((t) => t.group === s.group)
                    .length}
            </td>
            <td>
              <select
                aria-label={o.id + "组别"}
                disabled={s.locked}
                value={s.group}
                onChange={(e) =>
                  edit((x) => (x.segments[i].group = e.target.value))
                }
              >
                {p.groups.map((g) => (
                  <option key={g.id}>{g.id}</option>
                ))}
              </select>
            </td>
            <td>
              <input
                aria-label={o.id + "上线"}
                type="date"
                disabled={s.locked}
                value={s.start}
                onChange={(e) => {
                  if (e.target.value)
                    edit((x) => (x.segments[i].start = e.target.value));
                }}
              />
            </td>
            <td>{fmt(s.qty)}</td>
            <td>{short(days[0]?.date)}</td>
            <td>{short(days.at(-1)?.date)}</td>
            <td>
              {days.length && days.every((d) => d.executed !== null)
                ? fmt(days.reduce((n, d) => n + d.executed!, 0))
                : "待核"}
            </td>
            <td>
              <div className="tools">
                <button
                  disabled={s.locked || j < 0}
                  onClick={() =>
                    edit((x) => {
                      [x.segments[i], x.segments[j]] = [
                        x.segments[j],
                        x.segments[i],
                      ];
                    })
                  }
                >
                  提前一段
                </button>
                <button
                  onClick={() =>
                    edit((x) => {
                      if (!s.locked && days.length)
                        x.segments[i].start = days[0].date;
                      x.segments[i].locked = !s.locked;
                    })
                  }
                >
                  {s.locked ? "解锁" : "锁定"}
                </button>
              </div>
            </td>
          </tr>
        );
      })}
    </Grid>
  );
}
