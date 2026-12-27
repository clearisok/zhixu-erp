import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, TriangleAlert } from "lucide-react";
import {
  byFactory,
  warnings,
  type Contract,
  type Report,
} from "../../server/cost/model";
import {
  compareCosts,
  costStatus,
  delta,
  factoryName,
  groupWarnings,
  warningGroup,
  eligible,
  qualifies,
  validRate,
  type Costing,
} from "../../server/cost/summary";
import { format, type Panel } from "./details";

type Field = keyof Costing["amount"] | "usage" | "price" | "difference";
const display = (n: number | null, places = 4) =>
  n === null
    ? "待核"
    : n.toLocaleString("zh-CN", {
        minimumFractionDigits: places,
        maximumFractionDigits: places,
      });
type Column = { name: string; field: Field; tab: Panel; boundary?: boolean };
const cols: Column[] = [
  { name: "综合成本", field: "total", tab: "成本构成", boundary: true },
  { name: "已知成本", field: "known", tab: "成本构成" },
  { name: "成本差额", field: "difference", tab: "成本构成" },
  { name: "面料成本", field: "fabric", tab: "自购面料", boundary: true },
  { name: "面料单耗", field: "usage", tab: "单耗" },
  { name: "面料均价", field: "price", tab: "单耗" },
  { name: "自购辅料", field: "trim", tab: "自购辅料", boundary: true },
  { name: "客供辅料", field: "customer", tab: "客供辅料" },
  { name: "美元工价", field: "usd", tab: "工价", boundary: true },
  { name: "人民币工价", field: "labor", tab: "工价" },
  { name: "分配运费", field: "freight", tab: "运费" },
];
function value(x: Costing, k: Field, unit: boolean, rate: string) {
  if (k === "usage")
    return x.usage ? display(x.usage.perPiece) + " " + x.usage.unit : "待核";
  if (k === "price")
    return x.usage?.price != null
      ? display(x.usage.price) + " /" + x.usage.unit
      : "待核";
  if (k === "difference") return "—";
  const a = unit ? x.unit : x.amount;
  if ((k === "total" || k === "labor") && !validRate(rate)) return "待填汇率";
  if (k === "fabric" && x.fabricStatus) return x.fabricStatus;
  if (k === "freight" && a[k] === null) return "待补";
  if (k === "total" && a.usd === null) return "工价待核";
  return display(a[k], unit || k === "freight" || k === "usd" ? 4 : 2);
}

const warningLabels: Record<string, string> = {
  工价: "工价待核",
  运费: "运费待补",
  面辅料: "面辅料金额待核",
  外协数量: "外协数量差异",
  其他: "其他待核",
};
type OpenDetail = (cs: Contract[], tab: Panel) => void;
type ReviewScope = "生效且实出" | "全部生效" | "全部工厂";
function ReviewGroups({
  id,
  scope,
  reset,
  contracts,
  open,
}: {
  id: string;
  scope?: ReviewScope;
  reset: () => void;
  contracts: Contract[];
  open: OpenDetail;
}) {
  const [selected, select] = useState("");
  const expanded = !!(selected || scope);
  const groups = Object.entries(groupWarnings(contracts)).filter(
    ([, count]) => count,
  );
  return (
    <>
      <div className="cost-alert cost-alert-groups">
        {groups.length > 0 && (
          <div
            className="cost-categories"
            role="group"
            aria-label={(scope || "整款") + "待核事项"}
          >
            <TriangleAlert aria-hidden="true" />
            {scope && (
              <button type="button" onClick={reset}>
                <b>{scope}</b> · 收起
              </button>
            )}
            {groups.map(([key, count]) => (
              <button
                type="button"
                key={key}
                aria-expanded={selected === key}
                aria-controls={id}
                onClick={() => select(selected === key ? "" : key)}
              >
                {warningLabels[key]} <b>{count}</b>
                <ChevronDown aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
        <span>
          {contracts.some((c) => c.missing.includes("自购面料")) &&
            "自购面料缺项，综合成本暂计。"}
          运费暂按人民币，含部门承担，缺额未估填。客供辅料单列。
        </span>
      </div>
      <div
        className="cost-alert-list"
        hidden={!expanded}
        id={id}
        role="region"
        aria-label={warningLabels[selected] || (scope || "整款") + "待核事项"}
      >
        {expanded &&
          contracts.flatMap((c) =>
            warnings(c)
              .filter((w) => !selected || warningGroup(w.label) === selected)
              .map((w, i) => (
                <button
                  key={c.id + ":" + i}
                  type="button"
                  onClick={() => open([c], "待核")}
                >
                  <b>{c.factory}</b>
                  <span>{c.number}</span>
                  <span>
                    {w.label} · {w.detail}
                  </span>
                  <ChevronRight aria-hidden="true" />
                </button>
              )),
          )}
      </div>
    </>
  );
}

function difference(
  comparable: Costing | null,
  issue: Costing | null,
  unit: boolean,
) {
  const mode = unit ? "unit" : "amount";
  const change = delta(comparable?.[mode].total, issue?.[mode].total);
  if (!change) return "—";
  const signed = (n: number, digits: number) =>
    n.toLocaleString("zh-CN", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
      signDisplay: "exceptZero",
    });
  return (
    <div className="cost-pair cost-diff">
      <span>{signed(change.difference, unit ? 4 : 2)}</span>
      <small>
        {change.rate === null ? "—" : signed(change.rate * 100, 2) + "%"}
      </small>
    </div>
  );
}
export function DualCompare({
  report,
  rate,
  open,
  deskUnit,
  focusContractId,
}: {
  focusContractId?: string;
  deskUnit?: boolean;
  report: Report;
  rate: string;
  open: OpenDetail;
}) {
  const target = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    target.current?.scrollIntoView({ block: "center", inline: "nearest" });
  }, [focusContractId, report.syncedAt]);
  const [expanded, setExpanded] = useState(true);
  const reviewId = useId();
  const [review, setReview] = useState<ReviewScope>();
  const reviewRows: Record<ReviewScope, Contract[]> = {
    生效且实出: report.contracts.filter(eligible),
    全部生效: report.contracts.filter(qualifies),
    全部工厂: report.contracts,
  };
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
    comparable: Costing | null = null,
  ) {
    const name = cs?.[0].factory || report.style;
    const status = cs
      ? costStatus(cs)
      : o
        ? "已出清"
        : main
          ? "全部状态"
          : p === result.active
            ? "已生效"
            : "全部状态";
    const selected = cs?.some((c) => c.id === focusContractId);
    const factory = cs ? factoryName(cs) : "—";
    const pending =
      cs && !o
        ? cs.some((c) => c.status === "生效")
          ? "无出运"
          : "未生效"
        : "";
    const basis = comparable
      ? "生效且实出"
      : p === result.active
        ? "全部生效"
        : "全部工厂";
    const count = (cs ?? reviewRows[basis]).reduce(
      (n, c) => n + warnings(c).length,
      0,
    );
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
        data-selected={selected || undefined}
        className={main ? "cost-master" : cs ? "cost-factory" : "cost-subtotal"}
      >
        <th scope="row">
          {label}
          {cs && (
            <small className="cost-compact-info">
              {factory} · {status}
            </small>
          )}
        </th>
        <td className="cost-factory-name">
          {cs && factory !== "待核" ? (
            <button className="cost-name-detail" aria-label={name + " 工厂名称 " + factory}
              onClick={() => open(cs, "成本构成")}>
              <span>{factory}</span>
            </button>
          ) : factory}
        </td>
        <td className="cost-factory-state">{status}</td>
        <td className="cost-kind">
          {link(
            "成衣出运",
            stack((x) => (x === p ? "采购" : "出库"), "出库"),
            "成衣出运",
          )}
        </td>
        <td className="cost-quantity">
          {stack(
            (x) => format(x.quantity),
            <small>
              {cs ? format(cs.reduce((n, c) => n + c.shipped, 0)) : "—"}
            </small>,
          )}
        </td>
        {cols.map(({ name: heading, field, tab, boundary }) =>
          field === "difference" ? (
            <td key={field} className="cost-delta">
              {difference(comparable, o, unit)}
            </td>
          ) : (
            <td
              className={field === "total" ? "cost-focus" : ""}
              data-boundary={boundary}
              key={field}
            >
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
          ),
        )}
        <td data-boundary="true">
          {count ? (
            <button
              className="cost-warnings"
              aria-label={[name, cs ? "" : basis, "待核", count, "项"]
                .filter(Boolean)
                .join(" ")}
              aria-controls={cs ? undefined : reviewId}
              aria-expanded={cs ? undefined : review === basis}
              onClick={() =>
                cs
                  ? open(cs, "待核")
                  : setReview(review === basis ? undefined : basis)
              }
            >
              <TriangleAlert />
              {count}
            </button>
          ) : (
            0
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
      <ReviewGroups
        key={report.id + ":" + (review ?? "")}
        id={reviewId}
        scope={review}
        reset={() => setReview(undefined)}
        contracts={reviewRows[review ?? "全部工厂"]}
        open={open}
      />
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
              <th scope="col" className="cost-factory-name">
                工厂名称
              </th>
              <th scope="col" className="cost-factory-state">
                核算状态
              </th>
              <th scope="col" className="cost-kind">
                口径
              </th>
              <th scope="col" className="cost-quantity">
                件数<small>订单 / 实出</small>
              </th>
              {cols.map((col) => (
                <th
                  scope="col"
                  key={col.field}
                  data-boundary={col.boundary}
                  className={col.field === "total" ? "cost-focus" : ""}
                >
                  {col.name}
                  <small>
                    {col.field === "difference"
                      ? "出库 − 采购"
                      : col.field === "usage"
                        ? "每件"
                        : col.field === "price"
                          ? "元 / 单位"
                          : col.field === "usd"
                            ? unit
                              ? "美元/件"
                              : "美元"
                            : each}
                  </small>
                </th>
              ))}
              <th scope="col" data-boundary="true">
                待核
              </th>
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
              result.comparable,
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
                    ref={
                      cs.some((c) => c.id === focusContractId)
                        ? target
                        : undefined
                    }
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
                  false,
                  a.comparable,
                );
              })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
