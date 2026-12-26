import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import type { StartGroup, StartPage, StartRow, StartWindow } from "../../server/cargo/start-contract";
import { effectiveNeed } from "../../server/cargo/follow-coverage";
import { iname, offset, spec } from "../../server/cargo/tracking-values";
import { fmt } from "./material-settings";
import type { MaterialScope } from "./order-group-selection";
import { StartLinks } from "./start-links";
import "./start-follow.css";

const day = (date: string) => date ? date.slice(5).replace("-", "/") : "—";

export function StartCounts({
  data, range, riskOnly, toggle,
}: {
  data: StartPage;
  range: StartWindow;
  riskOnly: boolean;
  toggle: () => void;
}) {
  const period = range === "week" ? day(data.day) + " – " + day(offset(data.day, 6)) + " · " : "";
  const filtered = !data.stale && range !== "none";
  return (
    <>
      <div className="mt-start-counts">
        <small role="status">{period}{data.total} 组{filtered && riskOnly && "需跟进"}</small>
        {filtered && (
          <button className="wn-link" aria-label="只看风险" aria-pressed={riskOnly} onClick={toggle}>
            {riskOnly ? "显示全部 " + data.allTotal + " 组" : "只看风险"}
          </button>
        )}
      </div>
      {!data.groups.length && (
        <div className="wg-pending" role="status">
          {data.pending
            ? "部分物料未就绪，暂不能判断"
            : filtered && riskOnly && data.allTotal
              ? "当前范围没有开工风险"
              : "当前范围没有匹配的物料"}
        </div>
      )}
    </>
  );
}

export function StartTitle({ group: g }: { group: StartGroup }) {
  return (
    <>
      <span>
        <strong>{day(g.start)}</strong>
        <small>{g.start ? "开工" : "待排单"}</small>
      </span>
      <span className="mt-start-style">
        <strong>{g.style || "—"}</strong>
        <small>{g.contract}</small>
      </span>
      <span className="mt-start-name">
        {[g.name, g.color].filter(Boolean).join(" · ")}
        {g.count > 1 && <small>另有 {g.count - 1} 项</small>}
        {g.deadline && <small>需到 {day(g.deadline)}</small>}
      </span>
      <span className="mt-start-status" data-label={g.label}>
        <b>{g.label}</b>
        <small>
          {g.dispatch ? (g.dispatch.tooLate ? "快递仍晚" : g.dispatch.mode)
            : g.covered ? "登记 " + day(g.covered)
            : g.expected ? "预计 " + day(g.expected)
            : g.chase ? "自购待催" : ""}
        </small>
      </span>
    </>
  );
}

export function StartDetail({
  row, scope, data, refresh, drill, children,
}: {
  row: StartRow;
  scope: MaterialScope;
  data: StartPage;
  refresh: () => void;
  drill: (target: HTMLButtonElement) => void;
  children?: ReactNode;
}) {
  const { material: r, facts: f } = row;
  const amount = (value: number | null) =>
    fmt(value) + (value !== null && r.unit ? " " + r.unit : "");
  return (
    <div className="mt-follow-row mt-start-row">
      <div className="mt-start-line">
        <span>{[iname(r), spec(r), r.supplier].filter(Boolean).join(" · ")}</span>
        <b className="mt-start-status" data-label={row.label}>{row.label}</b>
      </div>
      <div className="mt-start-amounts">
        <span><small>需求</small><b>{amount(effectiveNeed(r))}</b></span>
        <span><small>已记到厂</small><b>{amount(f.arrived)}</b></span>
        <span><small>到厂缺口</small><b>{amount(f.arrivalGap)}</b></span>
        {row.dispatch ? (
          <span><small>未出运需求</small><b>{amount(row.dispatch.quantity)}</b></span>
        ) : <span>
          <small>{f.covered ? "登记覆盖" : "预计覆盖"}</small>
          <b>{data.stale ? "待核" : day(f.covered || f.expected)}</b>
        </span>}
      </div>
      {f.reason && <div className="wg-line">待核：{f.reason}</div>}
      <StartLinks row={row} scope={scope} data={data} stale={data.stale} refresh={refresh}>
        <button className="wn-link" data-field="到厂明细" onClick={(e) => drill(e.currentTarget)}>
          到厂明细 <ChevronRight size={14} />
        </button>
        {children}
      </StartLinks>
    </div>
  );
}
