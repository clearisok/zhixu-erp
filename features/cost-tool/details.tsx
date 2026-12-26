import {
  compareCosts,
  demandUsage,
  eligible,
  basisLabel,
  factoryName,
  validRate,
  type Costing,
} from "../../server/cost/summary";
import { MICRO } from "../../server/cost/detail";
import { useState, type ReactNode } from "react";
import { Drawer } from "../../components/foundation/drawer";
import { StatusTag } from "../../components/foundation/status-tag";
import {
  basis,
  categories,
  perPiece,
  short,
  summarize,
  warnings,
  type Category,
  type Contract,
  type Measure,
} from "../../server/cost/model";

export const format = (n: number) => n.toLocaleString("zh-CN");
export const money = (cents: number) =>
  (cents / 100).toLocaleString("zh-CN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
export const date = (value: string) =>
  new Date(value)
    .toLocaleString("sv-SE", { timeZone: "Asia/Shanghai" })
    .slice(0, 19);
export const columns: Measure[] = [
  "自购面料",
  "自购辅料",
  "自购合计",
  "客供辅料",
  "含客供合计",
];
export function amount(
  s: ReturnType<typeof summarize>,
  m: Measure,
  unit: boolean,
) {
  const n = s.amounts[m];
  return n === null ? "待核" : money(unit ? perPiece(n, s.quantity) : n);
}
const tabs = [...categories, "成衣出运", "待核"] as const;
export type Panel = (typeof tabs)[number] | (typeof extraTabs)[number];
export type MakeDecision = (
  contractId: string,
  confirmed: boolean,
  reason: string,
) => void;

function Shipment({
  c,
  decide,
  busy,
}: {
  c: Contract;
  decide?: MakeDecision;
  busy: boolean;
}) {
  const [reason, setReason] = useState("");
  const d = c.decision;
  return (
    <>
      <div className="cost-line">
        <b>成衣出运登记明细表</b>
        <span>已登记 {format(c.shipped)} 件</span>
      </div>
      {c.shipments.length ? (
        <div className="cost-scroll">
          <table className="cost-grid cost-ship">
            <thead>
              <tr>
                {["登记单号", "登记日期", "出运日期", "颜色", "实出件数"].map(
                  (x) => (
                    <th key={x}>{x}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {c.shipments.map((s) => (
                <tr key={s.ref}>
                  <td>{s.number}</td>
                  <td>{s.registered || "—"}</td>
                  <td>
                    {s.date || <span className="cost-caution">缺日期</span>}
                  </td>
                  <td>{s.color || "—"}</td>
                  <td>{format(s.quantity)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="cost-empty">
          暂无出运登记，按订单 {format(c.ordered)} 件核算
        </p>
      )}
      {d && (
        <p className="cost-note">
          {d.confirmed ? "已确认短装完结" : "已撤回短装完结"} · {date(d.at)}
          <br />
          {d.reason}
        </p>
      )}
      {!c.detail && short(c) && (
        <form
          className="cost-review"
          onSubmit={(e) => {
            e.preventDefault();
            decide?.(c.id, !d?.confirmed, reason);
          }}
        >
          <b>
            {d?.confirmed ? "撤回后按订单核算" : "确认短装完结后按实出核算"} ·{" "}
            {format(basis(c).quantity)} →{" "}
            {format(d?.confirmed ? c.ordered : c.shipped)} 件
          </b>
          {decide ? (
            <>
              <label>
                本机确认依据
                <textarea
                  value={reason}
                  rows={2}
                  maxLength={200}
                  required
                  placeholder="填写依据，仅保存在本机"
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              <button
                className="qc-button qc-button-primary"
                disabled={busy || !reason.trim()}
              >
                {d?.confirmed ? "撤回短装完结" : "确认短装完结"}
              </button>
            </>
          ) : (
            <p>历史版本只读，请打开此款最新记录。</p>
          )}
        </form>
      )}
    </>
  );
}

function Purchases({ c, category }: { c: Contract; category: Category }) {
  const items = c.purchases.filter((p) => p.category === category);
  const gaps =
    category === "自购面料" ? c.exceptions.filter((w) => w.fabric) : [];
  const s = summarize([c]),
    missing = c.missing.filter((x) => x === category).length;
  return (
    <>
      <div className="cost-line">
        <b>{items.length} 条采购明细</b>
        <span>
          {items.length
            ? amount(s, category, false) +
              " 元 · " +
              (c.detail
                ? fixed((s.amounts[category] || 0) / 100 / c.ordered)
                : amount(s, category, true)) +
              " 元/件"
            : "暂无已知金额"}
        </span>
      </div>
      {gaps.map((w) => (
        <div key={w.fabric!.ref} className="cost-issue">
          <b>{w.fabric!.status}</b>
          <span>{w.detail}</span>
        </div>
      ))}
      {missing > gaps.length && (
        <p className="cost-caution">
          另有 {missing - gaps.length} 条需求未匹配采购明细，金额待核
        </p>
      )}
      {items.length > 0 && (
        <div className="cost-scroll">
          <table className="cost-grid cost-purchases">
            <thead>
              <tr>
                {[
                  "采购单号 / 日期",
                  "供应商",
                  "物料 / 颜色及规格",
                  "数量",
                  "单位",
                  "单价 (元)",
                  "金额 (元)",
                ].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.ref}>
                  <td>
                    {p.number}
                    <small>{p.date}</small>
                  </td>
                  <td>{p.supplier || "—"}</td>
                  <td>
                    {p.name}
                    <small>
                      {[p.color, p.spec].filter(Boolean).join(" · ")}
                    </small>
                  </td>
                  <td>{format(Number(p.quantity))}</td>
                  <td>{p.unit || "待核"}</td>
                  <td>
                    {Number(p.price).toLocaleString("zh-CN", {
                      maximumFractionDigits: 12,
                    })}
                  </td>
                  <td>
                    {money(p.cents)}
                    {p.difference !== 0 && (
                      <small className="cost-caution">
                        差额 {money(p.difference)}
                      </small>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

const extraTabs = ["成本构成", "单耗", "工价", "运费"] as const;
const fixed = (n: number | null, digits = 4) =>
  n === null
    ? "待核"
    : n.toLocaleString("zh-CN", {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      });
function Grid({ heads, rows }: { heads: string[]; rows: ReactNode[][] }) {
  return (
    <div className="cost-scroll cost-drill" tabIndex={0}>
      <table className="cost-grid">
        <thead>
          <tr>
            {heads.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function Breakdown({ c, rate }: { c: Contract; rate: string }) {
  const { purchase, issue } = compareCosts([c], rate);
  const parts: [string, keyof Costing["amount"]][] = [
    ["面料成本", "fabric"],
    ["自购辅料", "trim"],
    ["客供辅料", "customer"],
    ["美元工价", "usd"],
    ["人民币工价", "labor"],
    ["分配运费", "freight"],
    ["其中部门承担", "department"],
    ["已知成本小计", "known"],
    ["综合成本暂计", "total"],
    ["含客供参考", "reference"],
  ];
  const pair = (a: Costing | null, k: keyof Costing["amount"]) => {
    if (!a) return ["—", "—"];
    if (a.amount[k] === null) {
      if (k === "fabric" && a.fabricStatus) return [a.fabricStatus, "—"];
      const missing =
        k === "freight" || k === "department"
          ? "待补"
          : !validRate(rate) && ["labor", "total", "reference"].includes(k)
            ? "待填汇率"
            : "待核";
      return [missing, missing];
    }
    return [
      fixed(a.amount[k], ["freight", "department", "usd"].includes(k) ? 4 : 2),
      fixed(a.unit[k]),
    ];
  };
  return (
    <>
      <div className="cost-line">
        <b>综合成本（人民币）</b>
        <span>
          汇率 {validRate(rate) ? rate + " 元/美元" : "待填"} · {basisLabel(c)}
        </span>
      </div>
      <Grid
        heads={["项目", "采购金额", "采购 / 件", "出库金额", "出库 / 件"]}
        rows={parts.map(([name, k]) => [
          name,
          ...pair(purchase, k),
          ...pair(issue, k),
        ])}
      />
      <p className="cost-note">
        已知成本仅计入可核算的自购材料、工价和已填运费。部门承担已含在运费中，客供辅料单列。
      </p>
    </>
  );
}
function Extra({
  tab,
  c,
  rate,
}: {
  tab: (typeof extraTabs)[number];
  c: Contract;
  rate: string;
}) {
  const d = c.detail!;
  if (tab === "成本构成") return <Breakdown c={c} rate={rate} />;
  if (tab === "运费") {
    const p = compareCosts([c], rate).purchase;
    return (
      <>
        <div className="cost-line">
          <b>出运明细费用分配 · {d.fees.length} 行</b>
          <span>
            {p.amount.freight === null
              ? "运费待补"
              : "已填 " +
                fixed(p.amount.freight) +
                " 元 · 其中有承担部门 " +
                fixed(p.amount.department) +
                " 元"}
          </span>
        </div>
        {d.fees.length > 0 && (
          <Grid
            heads={[
              "出运单号",
              "费用单号",
              "分配行号",
              "物料",
              "有承担部门",
              "分配金额（元）",
            ]}
            rows={d.fees.map((x) => [
              x.shipment || "—",
              x.number || "缺单",
              x.ref,
              x.kind,
              x.department ? "是" : "—",
              x.micros === null ? "待补" : fixed(x.micros / MICRO, 6),
            ])}
          />
        )}
        <p className="cost-note">
          原表未标币种，暂按人民币核算。采用全部已填金额，缺单零值或空白金额未估填。
        </p>
      </>
    );
  }
  if (tab === "工价")
    return (
      <>
        <div className="cost-line">
          <b>外协加工明细表</b>
          <span>
            每件{" "}
            {d.usdMicros === null
              ? "待核"
              : fixed(d.usdMicros / MICRO, 4) + " 美元"}
          </span>
        </div>
        {d.work.length > 0 && (
          <Grid
            heads={[
              "外协合同",
              "外协单位",
              "原工厂款号",
              "颜色",
              "加工件数",
              "美元 / 件",
              "外协状态",
            ]}
            rows={d.work.map((w) => [
              w.number,
              w.supplierShortName || "—",
              w.sourceFactory,
              w.color || "—",
              format(w.quantity),
              fixed(Number(w.price)),
              w.status,
            ])}
          />
        )}
        <p className="cost-note">
          同一销售合同取一致的生效工价，按订单或实出件数计算，重复加工数量未累加。应付结算另核。
        </p>
        {c.exceptions
          .filter((x) => x.label.startsWith("外协") || x.label.includes("工价"))
          .map((x, i) => (
            <p className="cost-caution" key={i}>
              {x.detail}
            </p>
          ))}
      </>
    );
  const consumption = (x: Costing["usage"]) =>
    x ? fixed(x.perPiece, 6) + " " + x.unit : "—";
  const { purchase, issue } = compareCosts([c], rate);
  const fabric = (name: string, x: Costing) => [
    name,
    format(x.quantity),
    x.usage ? format(x.usage.quantity) + " " + x.usage.unit : "待核",
    consumption(x.usage),
    x.usage?.price != null
      ? fixed(x.usage.price) + " 元/" + x.usage.unit
      : "待核",
    x.amount.fabric === null
      ? (x.fabricStatus ?? "待核")
      : fixed(x.amount.fabric, 2),
  ];
  return (
    <>
      <div className="cost-line">
        <b>面料用量与均价</b>
      </div>
      <Grid
        heads={[
          "口径",
          "件数",
          "面料用量",
          "面料单耗",
          "面料均价",
          "面料成本（元）",
        ]}
        rows={[
          fabric("采购 / 订单", purchase),
          ...(issue ? [fabric("出库 / 实出", issue)] : []),
        ]}
      />
      <div className="cost-line">
        <b>按物料计算单耗</b>
        <span>
          海外采购提醒 {d.demands.filter((r) => r.reminder).length} 条
        </span>
      </div>
      <Grid
        heads={[
          "物料 / 颜色",
          "供料",
          "BOM 单耗",
          "BOM 总耗",
          "BOM 单位",
          "采购 / 件",
          "出库 / 件",
        ]}
        rows={d.demands.map((x) => {
          const a = demandUsage(c, x);
          return [
            <span key="name">
              {x.name}
              <small>{x.color}</small>
            </span>,
            <span key="type">
              {x.kind}
              {x.fabricStatus && (
                <small className="cost-caution">{x.fabricStatus}</small>
              )}
              {x.reminder && (
                <small className="cost-caution">海外采购提醒</small>
              )}
            </span>,
            x.bom || "—",
            x.gross || "—",
            x.unit || "待核",
            consumption(a.purchase),
            consumption(a.issue),
          ];
        })}
      />
    </>
  );
}
function Outbound({ c, category }: { c: Contract; category: Category }) {
  const lines = c.detail!.issues.filter((x) => x.category === category);
  const sum = lines.reduce((n, x) => n + x.cents, 0);
  return (
    <>
      <div className="cost-line">
        <b>{lines.length} 条出库明细（含多余仓）</b>
        <span>
          {lines.length ? money(sum) + " 元" : "暂无记录"}
          {eligible(c) && lines.length
            ? " · " + fixed(sum / 100 / c.shipped) + " 元/件"
            : !eligible(c)
              ? " · 暂不核算出库成本"
              : ""}
        </span>
      </div>
      {lines.length > 0 && (
        <Grid
          heads={[
            "出库单号",
            "领料",
            "物料 / 颜色",
            "含多余仓数量",
            "其中多余仓",
            "单位",
            "金额（元）",
          ]}
          rows={lines.map((x) => [
            x.number,
            x.domestic ? "国内" : "出运",
            <span key="name">
              {x.name}
              <small>{x.color}</small>
            </span>,
            x.quantity,
            x.surplus,
            x.unit || "待核",
            money(x.cents),
          ])}
        />
      )}
    </>
  );
}

export function Details({
  rate,
  contracts,
  initial,
  onClose,
  decide,
  busy,
  error,
}: {
  rate: string;
  contracts: Contract[];
  initial: Panel;
  onClose: () => void;
  decide?: MakeDecision;
  busy: boolean;
  error: string;
}) {
  const [tab, setTab] = useState<Panel>(initial);
  const s = summarize(contracts);
  const dual = !!contracts[0].detail;
  const result = dual ? compareCosts(contracts, rate) : null;
  function count(t: Panel) {
    if (t === "成本构成") return "";
    if (t === "单耗")
      return contracts.reduce((n, c) => n + c.detail!.demands.length, 0);
    if (t === "工价")
      return contracts.reduce((n, c) => n + c.detail!.work.length, 0);
    if (t === "运费")
      return contracts.reduce((n, c) => n + c.detail!.fees.length, 0);
    return contracts.reduce(
      (n, c) =>
        n +
        (t === "成衣出运"
          ? c.shipments.length
          : t === "待核"
            ? warnings(c).length
            : c.purchases.filter((p) => p.category === t).length),
      0,
    );
  }
  return (
    <Drawer
      open
      title={contracts[0].factory}
      description={dual ? "工厂名称 · " + factoryName(contracts) : undefined}
      eyebrow="工厂款号"
      className="wn-drawer cost-drawer"
      onClose={onClose}
    >
      <div className="cost-detail-totals">
        {result ? (
          <>
            <div>
              <span>采购成本 (元/件)</span>
              <strong>{fixed(result.purchase.unit.total)}</strong>
            </div>
            <div>
              <span>出库成本 (元/件)</span>
              <strong>
                {result.issue ? fixed(result.issue.unit.total) : "—"}
              </strong>
            </div>
            <div>
              <span>采购客供 (元/件)</span>
              <strong>{fixed(result.purchase.unit.customer)}</strong>
            </div>
            <div>
              <span>出库客供 (元/件)</span>
              <strong>
                {result.issue ? fixed(result.issue.unit.customer) : "—"}
              </strong>
            </div>
          </>
        ) : (
          columns.map((m) => (
            <div key={m}>
              <span>{m} (元)</span>
              <strong>{amount(s, m, false)}</strong>
            </div>
          ))
        )}
      </div>
      <div className="cost-tabs" role="group" aria-label="明细分类">
        {(dual ? [...extraTabs, ...tabs] : [...tabs]).map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
            {t} <span>{count(t)}</span>
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="cost-error">
          {error}
        </p>
      )}
      {contracts.map((c) => (
        <section className="cost-section" key={c.id}>
          <header>
            <b>{c.number}</b>
            <StatusTag tone={c.status === "生效" ? "success" : "neutral"}>
              {c.status}
            </StatusTag>
            <span>订单 {format(c.ordered)} 件</span>
            <span>实出 {format(c.shipped)} 件</span>
            <b>
              {dual
                ? basisLabel(c)
                : "核算 " +
                  format(basis(c).quantity) +
                  " 件 · " +
                  basis(c).label}
            </b>
          </header>
          {tab === "成本构成" ||
          tab === "单耗" ||
          tab === "运费" ||
          tab === "工价" ? (
            <Extra tab={tab} c={c} rate={rate} />
          ) : tab === "成衣出运" ? (
            <Shipment c={c} decide={decide} busy={busy} />
          ) : tab === "待核" ? (
            <>
              {warnings(c).length === 0 ? (
                <p className="cost-empty">本合同没有待核项</p>
              ) : (
                warnings(c).map((w, i) => (
                  <div key={i} className="cost-issue">
                    <b>{w.fabric?.status ?? w.label}</b>
                    <span>
                      {w.fabric && "自购面料 · "}
                      {w.detail}
                    </span>
                    {w.label === "未出完" && (
                      <button
                        className="qc-button qc-button-text"
                        onClick={() => setTab("成衣出运")}
                      >
                        查看出运
                      </button>
                    )}
                  </div>
                ))
              )}
            </>
          ) : (
            <>
              {dual && <Outbound c={c} category={tab} />}
              <Purchases c={c} category={tab} />
            </>
          )}
        </section>
      ))}
    </Drawer>
  );
}
