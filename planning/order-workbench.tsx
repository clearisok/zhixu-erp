import { useMemo, useState, useRef, type ReactNode } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  GitCompareArrows,
  Layers,
  Table2,
  Truck,
  Undo2,
} from "lucide-react";
import { Drawer } from "../components/foundation/drawer";
import { Button } from "../components/foundation/button";
import { navigate, useSearchParams } from "./routing";
import { calculate, type Result } from "./engine";
import {
  ScheduleStrip,
  Daily,
  Materials,
  Section,
  md,
  qty,
  label,
  type Panel,
} from "./order-panels";
import { Checks } from "./order-checks";
import { Shipments } from "./order-shipping";
import { Compare } from "./editor";
import { Scenario, type Editor } from "./scenario";
import { Allocation, Detail, Risks, fmt, type Focus } from "./views";
import {
  completion,
  orderMaterials,
  previewDispatch,
  savedReadiness,
  type Item,
  type Choices,
} from "./order-decision";
import { marginText, Outcome } from "./order-comparison";
import "./order-workbench.css";

const tabs = [
  [0, "生产总览", Table2],
  [1, "动态排单", CalendarDays],
  [3, "物料齐套", Layers],
  [4, "出运决策", Truck],
  [6, "方案对比", GitCompareArrows],
] as const;
function Conclusion({
  c,
  items,
  before,
}: {
  c: Panel;
  items: Item[];
  before: Result;
}) {
  const { p, r } = c,
    s = r.summary[0];
  const t = completion(s, p.orders[0].due);
  const gap = items.filter((x) => x.first);
  const first = r.rows.find(
    (d) => d.date === s.first && d.flows.some((f) => f.shortage),
  );
  const cleared = t.margin != null && t.margin >= 0;
  const gain =
    s.ship != null &&
    before.summary[0].ship != null &&
    before.summary[0].plan === s.plan
      ? s.ship - before.summary[0].ship
      : 0;
  return (
    <div
      className={"decision-conclusion tools" + (cleared ? " covered" : "")}
      role="status"
    >
      {cleared ? <CheckCircle2 /> : <AlertTriangle />}
      <div>
        <strong>
          {t.missing == null ? (
            t.label
          ) : first && t.missing ? (
            <>
              {md(first.date)}计划 {fmt(first.qty)} 件，可做 {fmt(first.ship)}{" "}
              件
              {first.qty > Number(first.ship)
                ? "，缺 " + fmt(first.qty - Number(first.ship)) + " 件"
                : ""}
            </>
          ) : t.finish ? (
            <>
              {md(t.finish)}预计完成 {fmt(s.ship)} 件，{marginText(t.margin)}
              {gain > 0 ? "，比原排单多 " + fmt(gain) + " 件" : ""}
            </>
          ) : (
            "当前排单未全部齐套"
          )}
        </strong>
        <div>
          {t.missing == null ? (
            "请核对排单覆盖、用量及库存依据。"
          ) : !t.missing ? (
            p.basis === "simulation" ? (
              "已计入模拟到货，实际发运和签收仍需核实。"
            ) : (
              "预计完工按末道工序计算。"
            )
          ) : (
            <>
              {gap
                .slice(0, 2)
                .map(
                  (x) =>
                    label(x.m) + (x.gap ? "缺 " + qty(x.gap, x.m) : "需核对"),
                )
                .join("，")}
              {gap.length > 2 ? "等 " + gap.length + " 项" : ""}
              {s.replenish
                ? (gap.every((x) => x.deadline === s.replenish)
                    ? "。最晚 "
                    : "。首项最晚 ") +
                  md(s.replenish) +
                  " 到厂。"
                : ""}
            </>
          )}
        </div>
      </div>
      <button
        className="qc-button-primary"
        onClick={() => c.go(t.missing == null ? 3 : t.missing ? 4 : 6)}
      >
        {t.missing == null
          ? "核对物料"
          : t.missing
            ? "查看补运方案"
            : "查看方案对比"}
        <ArrowRight />
      </button>
    </div>
  );
}
type Props = Editor & {
  tab: number;
  go: (i: number) => void;
  controls: ReactNode;
  undo?: () => void;
  error: string;
};
export function OrderWorkbench(c: Props) {
  const { p, r, history, tab, baseline } = c;
  const query = useSearchParams();
  const scroll = useRef<HTMLDivElement>(null);
  const go = (id: number) => {
    c.go(id);
    scroll.current?.scrollTo(0, 0);
  };
  const [choices, setChoices] = useState<Choices>({});
  const [inspecting, inspect] = useState<Focus>();
  const items = useMemo(() => orderMaterials(p, r), [p, r]);
  const before = useMemo(() => calculate(baseline), [baseline]);
  const proposal = useMemo(
    () => previewDispatch(p, r, savedReadiness(p, history), choices),
    [p, r, history, choices],
  );
  const o = p.orders[0],
    s = r.summary[0],
    t = completion(s, o.due);
  const dirty = p !== baseline;
  const open = query.has("section") || (tab === 6 && query.has("segment"));
  const close = () => navigate("/production-scheduling?view=" + tab, true);
  const panel: Panel = {
    ...c,
    go,
    adjust: (section, m, day) => {
      const params = new URLSearchParams({
        view: String(tab),
        section: String(section),
      });
      if (m) params.set("material", m);
      if (day) {
        params.set("segment", day.segment);
        params.set("day", day.date);
      }
      navigate("/production-scheduling?" + params);
    },
    load: (input) => {
      if (input === baseline || history.some((x) => x.input === input))
        setChoices({});
      c.load(input);
      scroll.current?.scrollTo(0, 0);
    },
  };
  const transitCount = items.filter(({ stock }) =>
    stock.arrivals.some((a) =>
      p.events.some((e) => e.kind === "ship" && e.id === a.id),
    ),
  ).length;
  const current = history.find((x) => x.input === p);
  const metric = (label: string, value: ReactNode, color = "") => (
    <div>
      <span>{label}</span>
      <strong className={color}>{value}</strong>
    </div>
  );
  const shipping = (
    <Shipments
      c={panel}
      before={before}
      full={tab === 4}
      proposal={proposal}
      items={items}
      inspect={inspect}
      change={(id, include, ready) =>
        setChoices((prev) => ({ ...prev, [id]: { include, ready } }))
      }
    />
  );
  return (
    <div className="plan-body order-workbench" ref={scroll}>
      <div className="order-heading">
        <button className="order-id" onClick={() => c.open({ order: o.id })}>
          {o.style}
        </button>
        <Outcome label={t.label} />
        <span>
          {[o.brand, o.color, o.contract].filter(Boolean).join("　·　")}
        </span>
        <div className="order-controls">
          {!!transitCount && (
            <span className="transit-count">
              <Truck />
              计入 {transitCount} 项在途物料
            </span>
          )}
          {c.controls}
        </div>
      </div>
      <div className="order-metrics" aria-live="polite">
        {metric(
          "订单数量",
          <>
            {fmt(o.qty)} <small>件</small>
          </>,
        )}
        {metric(
          "预计完成",
          s.incomplete ? (
            "待核"
          ) : (
            <>
              {fmt(s.ship)} <small>件</small>
            </>
          ),
        )}
        {metric(
          "缺料影响",
          t.missing == null ? (
            "待核"
          ) : (
            <>
              {fmt(t.missing)} <small>件</small>
            </>
          ),
          t.missing ? "alert" : "",
        )}
        {metric(
          "齐套率",
          t.ratio != null ? (
            <>
              {t.ratio}%{" "}
              <progress value={t.ratio} max={100} aria-label="齐套率" />
            </>
          ) : (
            "待核"
          ),
        )}
        {metric("预计完工", t.finish ?? (t.missing ? "未齐套" : t.label))}
        {metric("合同交期", o.due)}
      </div>
      {dirty && (
        <div className="tools draft">
          <b>{current?.name || "当前试算"}</b>
          {baseline.orders[0].qty !== o.qty && (
            <span>原单 {fmt(baseline.orders[0].qty)} 件</span>
          )}
          <button disabled={!c.undo} onClick={c.undo}>
            <Undo2 />
            撤销
          </button>
          <button
            onClick={() => {
              setChoices({});
              panel.load(baseline);
            }}
          >
            恢复原方案
          </button>
        </div>
      )}
      {c.error && (
        <div role="alert" className="alert">
          {c.error}
        </div>
      )}
      <div className="sheet decision-sheet">
        <nav aria-label="齐套视图">
          {tabs.map(([id, name, Icon]) => (
            <button
              key={id}
              aria-current={
                (tab === 2 ? 1 : tab === 5 ? 3 : tab) === id
                  ? "page"
                  : undefined
              }
              onClick={() => go(id)}
            >
              <Icon />
              <span>{name}</span>
              {id === 3 && items.some((x) => x.first) && (
                <span aria-hidden="true" className="issue-count">
                  {items.filter((x) => x.first).length}
                </span>
              )}
            </button>
          ))}
        </nav>
        <div key={tab} className="decision-content">
          {tab === 0 ? (
            <>
              <Conclusion c={panel} items={items} before={before} />
              <ScheduleStrip c={panel} />
              <Materials c={panel} items={items} />
              {shipping}
            </>
          ) : tab === 1 ? (
            <Daily c={panel} />
          ) : tab === 2 ? (
            <>
              <Section title="分色排单">
                <button onClick={() => go(1)}>返回每日计划</button>
              </Section>
              <Scenario {...panel} />
            </>
          ) : tab === 3 ? (
            <>
              <Materials c={panel} items={items} all />
              <details className="check-group">
                <summary>缺料风险 · 逐日核对</summary>
                <Risks {...panel} />
              </details>
            </>
          ) : tab === 4 ? (
            shipping
          ) : tab === 5 ? (
            <>
              <Section title="物料分配">
                <button onClick={() => go(3)}>返回物料齐套</button>
              </Section>
              <Allocation {...panel} />
            </>
          ) : (
            <>
              <Section
                title="方案对比"
                meta={<span>点击方案名称查看缺料与运输明细</span>}
              >
                <button onClick={() => go(0)}>
                  查看当前排单
                  <ArrowRight />
                </button>
              </Section>
              <Compare {...panel} display="plans" />
            </>
          )}
          {(tab === 0 || tab === 3 || tab === 4) && (
            <Checks c={panel} items={items} />
          )}
        </div>
      </div>
      <div className="order-source">
        {p.version.startsWith("NEXT-") ? "Next 试排" : "本机副本"} · {p.today} ·
        假定全单未完工、到厂未领用。用量按合同需求反推，试算不生成出运指令。
      </div>
      {open && (
        <Drawer
          open
          title="调整排单"
          eyebrow={o.style + " · " + o.color}
          className="wn-drawer order-editor"
          onClose={close}
          footer={
            <>
              <span>
                预计完成 <b>{s.incomplete ? "待核" : fmt(s.ship) + " 件"}</b> ·{" "}
                {t.finish ||
                  (t.missing ? "仍缺 " + fmt(t.missing) + " 件" : t.label)}
              </span>
              <Button variant="secondary" disabled={!c.undo} onClick={c.undo}>
                撤销
              </Button>
              <Button onClick={close}>查看试算结果</Button>
            </>
          }
        >
          <div className="plan">
            <Compare
              {...panel}
              display="parameters"
              open={(f) => {
                close();
                c.open(f);
              }}
            />
          </div>
        </Drawer>
      )}
      {inspecting && (
        <Detail
          p={proposal.source}
          r={proposal.candidate}
          f={inspecting}
          close={() => inspect(undefined)}
        />
      )}
    </div>
  );
}
