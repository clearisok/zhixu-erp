import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, TriangleAlert } from "lucide-react";
import {
  byFactory,
  warnings,
  type Contract,
  type Report,
} from "../../server/cost/model";
import {
  compareCosts,
  eligible,
  validRate,
  type Costing,
} from "../../server/cost/summary";
import { format, type Panel } from "./details";

type Field = keyof Costing["amount"];
const display = (n: number | null, places = 4) =>
  n === null
    ? "待核"
    : n.toLocaleString("zh-CN", {
        minimumFractionDigits: places,
        maximumFractionDigits: places,
      });
type Column = { name: string; field: Field; tab: Panel };
const cols: Column[] = [
  { name: "综合成本", field: "total", tab: "成本构成" },
  { name: "自购面料", field: "fabric", tab: "自购面料" },
  { name: "自购辅料", field: "trim", tab: "自购辅料" },
  { name: "分配运费", field: "freight", tab: "运费" },
  { name: "其中部门", field: "department", tab: "运费" },
  { name: "工价", field: "usd", tab: "工价" },
  { name: "工价折算", field: "labor", tab: "工价" },
  { name: "客供辅料", field: "customer", tab: "客供辅料" },
];
function value(x: Costing, k: Field, unit: boolean, rate: string) {
  const a = unit ? x.unit : x.amount;
  if ((k === "total" || k === "labor") && !validRate(rate)) return "待填汇率";
  if ((k === "freight" || k === "department") && a[k] === null) return "待补";
  if (k === "total" && a.usd === null) return "工价待核";
  if (k === "usd") return display(a[k], unit ? 6 : 2);
  return display(a[k], unit || k === "freight" || k === "department" ? 4 : 2);
}
export function DualCompare({
  report,
  rate,
  open,
  deskUnit,
}: {
  deskUnit?: boolean;
  report: Report;
  rate: string;
  open: (cs: Contract[], tab: Panel) => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const [localUnit, setUnit] = useState(true);
  const unit = deskUnit ?? localUnit;
  const [scope, setScope] = useState<"all" | "comparable" | "purchase">("all");
  const groups = byFactory(report.contracts);
  const result = compareCosts(report.contracts, rate);
  const comparable = result.comparable?.factories ?? 0;
  const visible = groups.filter(
    (cs) => scope === "all" || cs.some(eligible) === (scope === "comparable"),
  );
  const scopes = [
    ["all", "全部工厂", groups.length],
    ["comparable", "可对比", comparable],
    ["purchase", "仅采购", groups.length - comparable],
  ] as const;
  const each = unit ? "元/件" : "元";
  const master = result.comparable || result.purchase;
  function row(
    label: ReactNode,
    p: Costing,
    o: Costing | null,
    cs?: Contract[],
    main = false,
  ) {
    const name = cs?.[0].factory || report.style;
    const pending =
      cs && !o
        ? cs.some((c) => c.status === "生效")
          ? "无出运"
          : "未生效"
        : "";
    const count = cs?.reduce((n, c) => n + warnings(c).length, 0);
    const stack = (
      read: (x: Costing) => ReactNode,
      missing: ReactNode = "—",
    ) => (
      <div className="cost-pair">
        <span>{read(p)}</span>
        {(o || cs) && <span>{o ? read(o) : missing}</span>}
      </div>
    );
    const link = (tab: Panel, content: ReactNode, what: string) =>
      cs ? (
        <button
          className="cost-value"
          aria-label={name + " " + what}
          onClick={() => open(cs, tab)}
        >
          {content}
        </button>
      ) : (
        content
      );
    return (
      <tr
        key={cs?.[0].id}
        className={main ? "cost-master" : cs ? "cost-factory" : "cost-subtotal"}
      >
        <th scope="row">{label}</th>
        <td>
          {link(
            "成衣出运",
            stack((x) => (x === p ? "采购" : "出库"), "出库"),
            "成衣出运",
          )}
        </td>
        <td>{stack((x) => format(x.quantity), <small>{pending}</small>)}</td>
        {cols.map(({ name: heading, field, tab }) => (
          <td className={field === "total" ? "cost-focus" : ""} key={field}>
            {link(
              tab,
              stack((x) => value(x, field, unit, rate)),
              heading +
                " 采购 " +
                value(p, field, unit, rate) +
                " 出库 " +
                (o ? value(o, field, unit, rate) : pending),
            )}
          </td>
        ))}
        <td>
          {link(
            "单耗",
            stack((x) =>
              x.usage ? display(x.usage.perPiece) + " " + x.usage.unit : "待核",
            ),
            "面料单耗",
          )}
        </td>
        <td>
          {cs && count ? (
            <button
              className="cost-warnings"
              aria-label={name + " 待核 " + count + " 项"}
              onClick={() => open(cs, "待核")}
            >
              <TriangleAlert />
              {count}
            </button>
          ) : (
            "—"
          )}
        </td>
      </tr>
    );
  }
  return (
    <section className="cost-sheet cost-dual">
      <header className="cost-head">
        <div>
          <h2>双口径核算</h2>
          <span>
            {deskUnit === undefined && groups.length + " 个工厂款 · "}
            {scope === "all"
              ? report.contracts.length + " 份合同"
              : "仅筛选明细，汇总与导出不变"}
          </span>
        </div>
        {deskUnit !== undefined ? (
          <div
            className="cost-scopes"
            role="group"
            aria-label="筛选工厂明细，不改变业务款汇总"
          >
            {scopes.map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                aria-pressed={scope === key}
                disabled={!count}
                onClick={() => {
                  setScope(key);
                  setExpanded(true);
                }}
              >
                {label}
                <span>{count}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="cost-switch" role="group" aria-label="金额口径">
            <button aria-pressed={unit} onClick={() => setUnit(true)}>
              单件成本 (元/件)
            </button>
            <button aria-pressed={!unit} onClick={() => setUnit(false)}>
              总金额 (元)
            </button>
          </div>
        )}
      </header>
      <div className="cost-alert">
        <TriangleAlert />
        <span>
          运费暂按人民币，含部门承担
          {result.purchase.pending > 0 ? "，缺单或缺金额未估填" : ""}
          。客供辅料单列，综合成本仅含已知金额。
        </span>
      </div>
      <div
        key={scope}
        className="cost-scroll cost-scroll-main"
        tabIndex={0}
        role="region"
        aria-label="工厂款成本对比"
      >
        <table className="cost-grid cost-compare">
          <thead>
            <tr>
              <th scope="col">业务 / 工厂款号</th>
              <th scope="col">口径</th>
              <th scope="col">件数</th>
              {cols.map((col) => (
                <th scope="col" key={col.field}>
                  {col.name}
                  <small>
                    {col.field === "usd" ? (unit ? "美元/件" : "美元") : each}
                  </small>
                </th>
              ))}
              <th scope="col">
                面料单耗<small>每件</small>
              </th>
              <th scope="col">待核</th>
            </tr>
          </thead>
          <tbody>
            {row(
              <button
                aria-expanded={expanded}
                aria-label={
                  (expanded ? "收起" : "展开") + report.style + " 的工厂款号"
                }
                onClick={() => setExpanded(!expanded)}
              >
                {expanded ? <ChevronDown /> : <ChevronRight />}
                <span>
                  {report.style}
                  <small>
                    {result.comparable
                      ? deskUnit === undefined
                        ? "生效且有实出"
                        : "生效且实出"
                      : "全部采购"}{" "}
                    · {master.factories} 款
                  </small>
                </span>
              </button>,
              master,
              result.issue,
              undefined,
              true,
            )}
            {result.active &&
              result.active.contracts !== master.contracts &&
              result.active.contracts !== report.contracts.length &&
              row(
                "全部生效 · " + result.active.factories + " 款",
                result.active,
                null,
              )}
            {master.contracts !== report.contracts.length &&
              row("全部工厂 · " + groups.length + " 款", result.purchase, null)}
          </tbody>
          <tbody>
            {expanded &&
              visible.map((cs) => {
                const factory = cs[0].factory;
                const [name] = factory.split(/[（(]/);
                const a = compareCosts(cs, rate);
                return row(
                  <button
                    onClick={() => open(cs, "成本构成")}
                    aria-label={"查看 " + factory}
                  >
                    <span>
                      {name}
                      <small>{factory.slice(name.length)}</small>
                    </span>
                    <ChevronRight />
                  </button>,
                  a.purchase,
                  a.issue,
                  cs,
                );
              })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
