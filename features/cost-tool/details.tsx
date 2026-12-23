import { useState } from "react";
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
export type Panel = (typeof tabs)[number];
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
      {short(c) && (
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
              amount(s, category, true) +
              " 元/件"
            : "暂无已知金额"}
        </span>
      </div>
      {missing > 0 && (
        <p className="cost-caution">
          另有 {missing} 条需求未匹配采购明细，金额待核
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

export function Details({
  contracts,
  initial,
  onClose,
  decide,
  busy,
  error,
}: {
  contracts: Contract[];
  initial: Panel;
  onClose: () => void;
  decide?: MakeDecision;
  busy: boolean;
  error: string;
}) {
  const [tab, setTab] = useState<Panel>(initial);
  const s = summarize(contracts);
  function count(t: Panel) {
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
      eyebrow="工厂款号"
      className="wn-drawer cost-drawer"
      onClose={onClose}
    >
      <div className="cost-detail-totals">
        {columns.map((m) => (
          <div key={m}>
            <span>{m} (元)</span>
            <strong>{amount(s, m, false)}</strong>
          </div>
        ))}
      </div>
      <div className="cost-tabs" role="group" aria-label="明细分类">
        {tabs.map((t) => (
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
              核算 {format(basis(c).quantity)} 件 · {basis(c).label}
            </b>
          </header>
          {tab === "成衣出运" ? (
            <Shipment c={c} decide={decide} busy={busy} />
          ) : tab === "待核" ? (
            <>
              {warnings(c).length === 0 ? (
                <p className="cost-empty">本合同没有待核项</p>
              ) : (
                warnings(c).map((w, i) => (
                  <div key={i} className="cost-issue">
                    <b>{w.label}</b>
                    <span>{w.detail}</span>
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
            <Purchases c={c} category={tab} />
          )}
        </section>
      ))}
    </Drawer>
  );
}
