"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { useServerSession } from "@/features/server-auth";
import type { PlanOrderRead } from "../production-scheduling/server/production-plan-client";
import type { StartPage, StartRow } from "../../server/cargo/start-contract";
import { effectiveNeed } from "../../server/cargo/follow-coverage";
import { iname, type Material } from "../../server/cargo/tracking-values";
import { GpsPager, GpsPending, useGps, useGpsQuery } from "./gps-client";
import { mode, shipmentTitle } from "./gps-model";
import { fmt } from "./material-settings";
import { json } from "./data";
import { scopeParams, type MaterialScope } from "./order-group-selection";
import "./start-links.css";

type Target =
  | { kind: "batch"; shipmentGroup: string }
  | { kind: "plan" | "material"; focusOrder: string; demandKey: string };
type Open = (target: Target) => void;
type Entry = { target: Target; page: number; focus: number; top: number; revision?: string };
type Origin = { scope: MaterialScope; capturedAt: string; refresh: () => void };
const titles = { batch: "出运批次", plan: "正式排单", material: "到厂明细" };
const short = (v: string) => v ? v.slice(5).replace("-", "/") : "—";
const days = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) / 86400000;

function focus(kind: "plan" | "material", r: Material): Target {
  return { kind, focusOrder: r.order, demandKey: r.demand!.key };
}

function pathFor(scope: MaterialScope, target: Target, page: number) {
  const p = new URLSearchParams({ view: "tracking-v4", follow: "start" });
  scopeParams(p, scope);
  if (target.kind === "batch") {
    p.set("shipmentGroup", target.shipmentGroup);
    p.set("page", String(page));
  } else {
    p.set("focusOrder", target.focusOrder);
    p.set("demandKey", target.demandKey);
  }
  return "/materials?" + p;
}

function ScheduleLink({ row, open }: { row: StartRow; open: Open }) {
  if (!row.assignments.length || !row.material.demand) return null;
  return <button type="button" className="wn-link" onClick={() => open(focus("plan", row.material))}>
    查看排单 <ChevronRight size={14} aria-hidden />
  </button>;
}

function Dates({ row, showCoverage = true }: { row: StartRow; showCoverage?: boolean }) {
  const { start, facts: f, dispatch } = row;
  const late = f.expected && f.deadline && f.expected > f.deadline;
  const after = late && f.expected > start;
  return (
    <div className="mt-c1-line wg-line">
      {f.deadline && <span>备料截止 {short(f.deadline)}</span>}
      {start && <span>计划开工 {short(start)}</span>}
      {showCoverage && !dispatch && <span>{f.covered ? "登记覆盖 " + short(f.covered) : "预计覆盖 " + short(f.expected)}</span>}
      {late && <span className="mt-start-status" data-label={row.label}>
        晚于{after ? "开工" : "截止"} {days(f.expected, after ? start : f.deadline)} 天
      </span>}
      {dispatch && <>
        {showCoverage && <span>未出运需求 {fmt(dispatch.quantity)} {row.material.unit}</span>}
        {dispatch.transitRisk && <span className="mt-start-status" data-label={dispatch.transitRisk}>
          在途批次{dispatch.transitRisk}
        </span>}
        <div className="mt-dispatch">
          <strong>{dispatch.mode}{dispatch.urgency !== row.label && " · " + dispatch.urgency}</strong>
          {!dispatch.tooLate && <span>最迟 {short(dispatch.limit)} 出运</span>}
          <span>今天发预计 {short(dispatch.eta)} 到厂</span>
          {dispatch.tooLate && <span className="mt-start-status" data-label={dispatch.urgency}>
            晚于备料截止 {days(dispatch.eta, f.deadline)} 天
          </span>}
        </div>
      </>}
    </div>
  );
}

function Lots({ row, open, stale, actions }: { row: StartRow; open: Open; stale: boolean; actions?: ReactNode }) {
  const pending = new Set(row.lots.filter(l => !l.logged && !l.reason && l.group).map(l => l.group));
  const sameDay = row.facts.expected && row.lots.filter(l =>
    l.date === row.facts.expected && !l.reason).length > 1;
  return (
    <>
      {row.lots.map((l, i) => (
        <div key={i} className="mt-c1-lot">
          {l.group ? <button type="button" className="wn-link"
            onClick={() => open({ kind: "batch", shipmentGroup: l.group })}>
            {l.label} <ChevronRight size={14} aria-hidden />
          </button> : <span>{l.label}</span>}
          <span>{l.reason || (l.logged ? "已记 " : "预计 ") + short(l.date)}</span>
          <span>{fmt(l.n)} {l.unit || "单位待核"}</span>
          <span>{l.cumulative === null ? (stale ? "上次记录" : "未计入") : "累计 " + fmt(l.cumulative) + " " + l.unit}</span>
        </div>
      ))}
      {sameDay && <small>同日多票按当天合计判断覆盖。</small>}
      {!stale && <Dates row={row} showCoverage={!actions} />}
      <div className="mt-c1-line mt-c1-actions">
        {!stale && pending.size === 1 && <button type="button" className="wn-link"
          onClick={() => open({ kind: "batch", shipmentGroup: [...pending][0] })}>查看批次 <ChevronRight size={14} aria-hidden /></button>}
        {!stale && <ScheduleLink row={row} open={open} />}
        {actions}
      </div>
    </>
  );
}

function Schedule({ row, refresh }: { row: StartRow; refresh: () => void }) {
  const [result, set] = useState<PlanOrderRead | "failed">();
  const orderId = row.material.order;
  useEffect(() => {
    let current = true;
    void import("../production-scheduling/server/production-plan-client")
      .then(({ productionPlanClient }) => productionPlanClient.order(orderId, () => current))
      .then(read => { if (current) set(read); })
      .catch(() => { if (current) set("failed"); });
    return () => { current = false; };
  }, [orderId]);
  if (!result) return <GpsPending retry={refresh} />;
  if (result === "failed") return <GpsPending error="正式排单暂不可读，请核对权限或重试" retry={refresh} />;
  const byId = new Map(result.assignments.map(a => [a.id, a]));
  const matches = row.assignments.flatMap(hint => {
    const a = byId.get(hint.id);
    if (!a || a.orderId !== orderId || a.status !== "planned" ||
        a.plannedStartDate !== hint.start || a.plannedStartDate !== row.start ||
        a.colorNameSnapshot !== hint.color || !(Number(a.plannedQuantity) > 0)) return [];
    const resource = result.resources[a.resourceSnapshotHash];
    if (!resource) return [];
    return [{ a, name: resource.executionType === "internal" ? resource.group.name : resource.factory.name }];
  });
  if (result.order.planVersion !== row.planVersion || result.order.id !== orderId ||
      !matches.length || matches.length !== row.assignments.length)
    return <Changed refresh={refresh} />;
  return (
    <>
      <Dates row={row} />
      <small>最早适用排单 · {matches.length} 段{matches.length > 1 && " · 同一物料需求只核对一次"}</small>
      {matches.map(({a, name}) => (
        <div className="mt-c1-item" key={a.id}>
          <div className="mt-c1-line"><strong>{name}</strong><span>{a.plannedQuantity} 件</span></div>
          <small>{a.plannedStartDate} – {a.plannedEndDate}　{a.colorNameSnapshot || "整单"}</small>
        </div>
      ))}
    </>
  );
}

function Batch({ data, open, turn }: { data: StartPage; open: Open; turn: (page: number) => void }) {
  const s = data.shipment!, detail = data.detail!;
  return (
    <>
      <div className="mt-c1-line"><strong>{shipmentTitle(s)}</strong><span>{mode(s.mode)} · {s.phase}</span></div>
      <div className="mt-c1-line wg-line">
        <span>出库 {s.day || "待核"}</span><span>预计到厂 {s.eta[0] || "待核"}</span>
        <span>当前范围 · {detail.total} 项</span>
      </div>
      {detail.rows.map(row => {
        const r = row.material;
        const amounts = row.lots.filter(l => l.group === s.id)
          .map(l => fmt(l.n) + " " + (l.unit || "单位待核"));
        return (
          <div className="mt-c1-item" key={r.order + ":" + r.id}>
            <div className="mt-c1-line"><strong>{r.style} · {iname(r)}</strong><span>本票 {amounts.join(" / ")}</span></div>
            <small>{r.contract}</small>
            {!data.stale && <Dates row={row} />}
            <div className="mt-c1-line">
              {r.demand && <button type="button" className="wn-link" onClick={() => open(focus("material", r))}>查看物料 <ChevronRight size={14} aria-hidden /></button>}
              <strong className="mt-start-status" data-label={row.label}>{row.label}</strong>
              {!data.stale && <ScheduleLink row={row} open={open} />}
            </div>
          </div>
        );
      })}
      <GpsPager total={detail.total} start={detail.page * detail.size} size={detail.size}
        set={offset => turn(offset / detail.size)} label="关联物料翻页" />
    </>
  );
}

function Changed({ refresh }: { refresh: () => void }) {
  return <p role="alert">来源或排单已变化，请重新核对。 <button type="button" className="wn-btn" onClick={refresh}>刷新</button></p>;
}

// Keep one detail surface. Remember only stable locators and presentation state;
// a return always reads the previous ticket/material again under the same scope.
function Trail({ scope, capturedAt, refresh, revision, children }: Origin & {
  revision?: string;
  children: (open: Open) => ReactNode;
}) {
  const [stack, set] = useState<Entry[]>([]);
  const [checking, check] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const saved = useRef<Entry | null>(null);
  const top = stack.at(-1);
  const path = top && pathFor(scope, top.target, top.page);
  const req = useGpsQuery<StartPage>(path || null);
  const data = req.data;
  const target = top?.target;
  const row = data?.detail?.rows[0];
  const invalid = data && (data.changed || data.capturedAt !== capturedAt || !data.detail ||
    (revision && revision !== data.scopeRevision) ||
    (top?.revision && top.revision !== data.scopeRevision) ||
    (target?.kind === "batch" ? data.shipment?.id !== target.shipmentGroup :
      !row || data.detail.total !== 1 || row.material.order !== target?.focusOrder ||
      row.material.demand?.key !== target?.demandKey));
  // A shipment opened outside Follow-up has no prior C1 revision. Pin its
  // first response for subsequent pages, focus refreshes and return visits.
  if (top && !top.revision && data?.scopeRevision && !invalid) {
    set([...stack.slice(0, -1), { ...top, revision: data.scopeRevision }]);
  }
  const open: Open = next => {
    if (checking) return;
    const node = root.current!;
    const focus = Array.from(node.querySelectorAll("button")).findIndex(b => b === document.activeElement);
    const topOffset = node.closest(".qc-drawer-body, .qc-modal-body, .ops-workspace")?.scrollTop ?? window.scrollY;
    // A material and its schedule share a URL but require independent checks.
    if (pathFor(scope, next, 0) === path) req.retry();
    set(list => [...list, { target: next, focus, top: topOffset, page: 0,
      revision: data?.scopeRevision ?? revision }]);
  };
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function back() {
    if (!top || checking) return;
    if (invalid || req.error || (!data && stack.length === 1)) { reset(); return; }
    if (stack.length === 1 && data && path) {
      const controller = new AbortController();
      pending.current = controller;
      check(true);
      const verified: StartPage | null = await json("cargo/gps" + path + "&revision=" + data.revision,
        { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]) }).catch(() => null);
      if (controller.signal.aborted) return;
      check(false);
      if (!verified || verified.changed || verified.scopeRevision !== data.scopeRevision) {
        reset();
        return;
      }
    }
    saved.current = top;
    const previous = stack.at(-2);
    if (previous && pathFor(scope, previous.target, previous.page) === path) req.retry();
    set(list => list.slice(0, -1));
  }
  useEffect(() => {
    if (!top) return;
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      back();
    }
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  });
  const loaded = !!data || !!req.error;
  useEffect(() => {
    if (top && !loaded) return;
    const node = root.current;
    if (!node) return;
    const restore = saved.current;
    saved.current = null;
    if (!restore && !top) return;
    const buttons = node.querySelectorAll("button");
    const button = buttons[restore?.focus ?? 0] ?? buttons[0];
    button?.focus({ preventScroll: true });
    if (restore) {
      const container = node.closest(".qc-drawer-body, .qc-modal-body, .ops-workspace");
      if (container) container.scrollTop = restore.top;
      else window.scrollTo(0, restore.top);
    } else button?.scrollIntoView({ block: "nearest" });
  }, [top, loaded]);
  function reset() { set([]); check(false); refresh(); }
  return (
    <div className="mt-c1-links" ref={root}>
      {!top ? <Actions open={open}>{children}</Actions> : (
        <section className="mt-c1-detail" aria-label={titles[top.target.kind]}>
          <div className="mt-c1-line">
            <button type="button" className="wn-link" disabled={checking} onClick={back}><ArrowLeft size={14} aria-hidden /> 返回</button>
            <strong>{titles[top.target.kind]}</strong>
          </div>
          {!data ? <GpsPending {...req} /> : invalid ? <Changed refresh={reset} /> :
            top.target.kind === "batch" ? <Batch data={data} open={open} turn={page =>
              set(list => [...list.slice(0,-1), { ...top, page }])} /> :
            row && <>
              <div className="mt-c1-line">
                <strong>{row.material.style} · {iname(row.material)}</strong>
                <span>{row.label}</span>
              </div>
              <small>{row.material.contract}</small>
              {top.target.kind === "plan" ? <Schedule row={row} refresh={reset} /> : <>
                <div className="mt-c1-line">
                  <span>需求 {fmt(effectiveNeed(row.material))} {row.material.unit}</span>
                  <span>已记到厂 {fmt(row.facts.arrived)} {row.material.unit}</span>
                  <span>到厂缺口 {fmt(row.facts.arrivalGap)} {row.material.unit}</span>
                </div>
                <Lots row={row} open={open} stale={data.stale} />
              </>}
            </>}
        </section>
      )}
    </div>
  );
}

function Actions({ children, open }: { children: (open: Open) => ReactNode; open: Open }) {
  return children(open);
}

export function StartLinks({ row, scope, data, stale, refresh, children }: {
  row: StartRow; data: StartPage; stale: boolean; scope: MaterialScope; refresh: () => void;
  children: ReactNode;
}) {
  return <Trail scope={scope} capturedAt={data.capturedAt} revision={data.scopeRevision} refresh={refresh}>
    {open => <Lots row={row} open={open} stale={stale} actions={children} />}
  </Trail>;
}

export function ShipmentStart({ group, orderId, capturedAt, refresh }: {
  group: string; orderId: string; capturedAt: string; refresh: () => void;
}) {
  const ctx = useGps();
  const { hasPermission } = useServerSession();
  if (!ctx?.edition.direct || !ctx.edition.tracking || !ctx.edition.materialSync ||
      !hasPermission("schedule.view") || !hasPermission("style_progress.read") || !hasPermission("order.view")) return null;
  return <Trail key={orderId + group} scope={{orderId}} capturedAt={capturedAt} refresh={refresh}>
    {open => <button type="button" className="wn-link" onClick={() => open({kind:"batch", shipmentGroup:group})}>
      关联物料与开工 <ChevronRight size={14} aria-hidden />
    </button>}
  </Trail>;
}

export function EventStart({ material: r, scope, capturedAt, refresh, revision }: Origin & {material: Material; revision?: string}) {
  const { hasPermission } = useServerSession();
  if (!hasPermission("schedule.view") || !r.demand) return null;
  return <Trail scope={scope} capturedAt={capturedAt} refresh={refresh} revision={revision}>
    {open => <button type="button" className="wn-link" onClick={() => open(focus("material", r))}>
      查看批次与开工 <ChevronRight size={14} aria-hidden />
    </button>}
  </Trail>;
}
