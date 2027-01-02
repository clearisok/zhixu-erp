"use client";

import type { ReactNode } from "react";
import "./planning-materials.css";

import {
  type Stock,
  materialCheck,
  validDate,
  whole,
  stockQty,
  nextStockQty,
  workday,
  demand,
  beforeArrival,
} from "../planning-stock";
export { materialCheck } from "../planning-stock";
type Batch = { date: string; qty: number };
type Ref = { con?: string; so?: string; qty?: number; style?: string; date?: string };
type PlanningRow = {
  c?: string;
  d?: string;
  q?: number;
  n?: string;
  start?: string;
  end?: string;
  color?: string;
  colorRef?: string;
  fabric?: string;
  auxiliary?: string;
  firstCut?: string;
  batches?: Batch[];
  refs?: Ref[];
  contract?: string;
};
type Props = {
  panel?: "supply" | "facts";
  row: PlanningRow;
  daily: number;
  start: string;
  stock: Stock;
  onStock: (s: Stock) => void;
};

const fmt = new Intl.NumberFormat("zh-CN");
const units = (n: number) => fmt.format(n) + " 件";
const md = (s: string) => s.slice(5).replace("-", "/");
function Line({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="lm-pair">
      <dt>{name}</dt>
      <dd>{children || "—"}</dd>
    </div>
  );
}

function Supply({ q, daily, start, stock, onStock }: Omit<Props, "row"> & { q: number }) {
  const { tone, label, need, deadline } = materialCheck(q, daily, start, stock);
  const ready = need > 0 && validDate(start);
  const qty = stockQty(stock.qty);
  const next = stock.next;
  const incoming = nextStockQty(stock);
  const nextValid = validDate(next);
  const invalidQty = !!stock.nextQty?.trim() && incoming === null;
  const short = qty !== null && incoming !== null && whole(q) ? Math.max(0, q - qty - incoming) : 0;
  const days = ready
    ? [0, 1, 2]
        .map((i) => ({
          date: workday(start, i),
          qty: demand(q, daily, i + 1) - demand(q, daily, i),
        }))
        .filter((x) => x.qty > 0)
    : [];
  const gap = qty !== null && deadline && validDate(next) ? Math.max(0, beforeArrival(q, daily, start, next) - qty) : 0;

  function explain() {
    if (qty === null && stock.qty.trim()) return "现料请填可生产的整数件数，缺料填 0。";
    if (invalidQty) return "请填写有效的下批日期和非负整数续料件数。";
    if (short && !ready) return "续料不足。两批合计还差 " + units(short) + "，排期后再核对到货时间。";
    if (!ready)
      return need ? "可先填写现料和下批可用日期，确定交接日后再计算续料时间。" : "填写排量和日产后可计算前三天所需数量。";
    if (qty === null) return "现料未填，暂不能判断能否连续生产。";
    if (qty >= q) return "现料能覆盖本段全部 " + units(q) + "，无需续料。";
    if (next && !validDate(next)) return "请检查下批可用日期。";
    const opening = qty < need ? "前三天现料差 " + units(need - qty) : "现料够做前三天";
    if (!next) return opening + "，下批日期待核。";
    if (incoming !== null) {
      const timing = gap ? md(deadline) + " 起缺料，到货前差 " + units(gap) : "日期可接";
      const coverage = short ? "续料不足，两批合计还差 " + units(short) : "两批预计可覆盖本段";
      return opening + "。" + timing + "。" + coverage + "。";
    }
    if (gap) return "到货前预计缺 " + units(gap) + "，从 " + md(deadline) + " 起供料不足。";
    if (qty < need) return opening + "。续料日期虽可接，仍需先核实首三天用量。";
    return opening + "。按填报日期能接上，仍需核实下批数量。";
  }

  return (
    <section className="lm-supply" aria-label="三天供料试算">
      <div className="lm-head">
        <h3>三天供料试算</h3>
        <strong className={"lm-grade lm-" + (short ? "bad" : tone)}>
          {short && !ready ? "续料不足" : need && !validDate(start) ? "待排期" : label}
        </strong>
      </div>
      <div className="lm-totals" aria-live="polite">
        <div>
          <span>前三个工作日需</span>
          <b>{need ? units(need) : "—"}</b>
        </div>
        <div>
          <span>下批最迟可用日</span>
          <b>{deadline || (!validDate(start) ? "待排期" : ready && qty !== null && qty >= q ? "无需续料" : "待核实")}</b>
        </div>
      </div>
      {days.length > 0 && (
        <ol className="lm-shifts">
          {days.map((d, i) => (
            <li key={d.date}>
              <span>
                {md(d.date)}
                {i === 0 && " 交接"}
              </span>
              <b>{fmt.format(d.qty)}</b>
            </li>
          ))}
        </ol>
      )}
      <div className="lm-fields">
        <label>
          现料可做（件）
          <input
            inputMode="numeric"
            type="text"
            aria-label="现料可做（件）"
            value={stock.qty}
            autoComplete="off"
            aria-invalid={!!stock.qty.trim() && qty === null}
            placeholder="未核实"
            onChange={(e) => onStock({ ...stock, qty: e.currentTarget.value })}
          />
        </label>
        <label>
          下批可用日期
          <input
            type="date"
            aria-label="下批可用日期"
            value={next}
            onChange={(e) =>
              onStock(e.currentTarget.value ? { ...stock, next: e.currentTarget.value } : { qty: stock.qty, next: "" })
            }
          />
        </label>
        <label>
          续料可做（件）
          <input
            type="text"
            inputMode="numeric"
            aria-label="续料可做（件）"
            maxLength={8}
            autoComplete="off"
            value={stock.nextQty ?? ""}
            placeholder={nextValid ? "选填" : "先选日期"}
            disabled={!nextValid}
            aria-invalid={invalidQty}
            onChange={(e) =>
              onStock(e.currentTarget.value ? { ...stock, nextQty: e.currentTarget.value } : { qty: stock.qty, next })
            }
          />
        </label>
      </div>
      <p role="status" className={"lm-msg lm-" + (short || invalidQty ? "bad" : tone)}>
        {explain()}
      </p>
      <div className="lm-trial">
        <button type="button" disabled={!stock.qty && !next} onClick={() => onStock({ qty: "", next: "" })}>
          清空
        </button>
      </div>
      <p className="lm-caption">
        填入现料会按整单齐套件数试算，替代快照参与推荐。续料须填数量，在缺料日开工前可用。周日休，交接日半产向上取整，之后
        {whole(daily) ? "日产 " + units(daily) : "按日产计算"}，不超过本段排量。
      </p>
    </section>
  );
}

export function PlanningMaterials({ row, daily, start, stock, onStock, panel }: Props) {
  const q = Number(row.q);
  const refs = row.refs || [];
  const batches = [...(row.batches || [])].sort((a, b) => a.date.localeCompare(b.date));
  const total = batches.reduce((n, b) => n + b.qty, 0);
  const hasStart = validDate(start);
  const end = row.start === start && row.end && validDate(row.end) && row.end >= start ? row.end : "";
  const due = batches[0]?.date || row.n;
  const hasNotes = Boolean(row.fabric || row.auxiliary || row.firstCut);
  if (panel === "supply")
    return (
      <div className="ps-planning-materials">
        <Supply q={q} daily={daily} start={start} stock={stock} onStock={onStock} />
      </div>
    );
  return (
    <div className="ps-planning-materials">
      <header className="lm-order">
        <div className="lm-head">
          <h3>{row.d || "未填款号"}</h3>
          <span>{whole(q) ? units(q) : "排量待补"}</span>
        </div>
        {row.c && <p>{row.c}</p>}
        <dl>
          <Line name="颜色">{row.color || "待核实"}</Line>
          {row.colorRef && row.colorRef !== row.color && <Line name="编号参考">{row.colorRef}</Line>}
          <Line name={hasStart && !end ? "交接日" : "生产排期"}>
            {hasStart ? (end && start !== end ? start + " → " + end : start) : "待安排"}
          </Line>
          <Line name={batches.length > 1 ? "首批离厂" : "离厂日期"}>{due || "待确认"}</Line>
        </dl>
      </header>
      <section className="lm-notes">
        <h3>物料与开裁</h3>
        {hasNotes ? (
          <dl>
            {row.fabric && <Line name="面料">{row.fabric}</Line>}
            {row.auxiliary && <Line name="辅料">{row.auxiliary}</Line>}
            {row.firstCut && <Line name="首床">{row.firstCut}</Line>}
          </dl>
        ) : (
          <p className="lm-caption">暂无物料或开裁备注。</p>
        )}
      </section>
      {!panel && <Supply q={q} daily={daily} start={start} stock={stock} onStock={onStock} />}
      {!!batches.length && (
        <details open className="lm-fold">
          <summary>
            分批离厂{" "}
            <small>
              {batches.length} 批 · {units(total)}
            </small>
          </summary>
          <table>
            <thead>
              <tr>
                <th>离厂日</th>
                <th>本批件数</th>
                <th>累计件数</th>
              </tr>
            </thead>
            <tbody>
              {batches.map((b, i) => (
                <tr key={b.date + i}>
                  <td>{b.date}</td>
                  <td>{fmt.format(b.qty)}</td>
                  <td>{fmt.format(batches.slice(0, i + 1).reduce((n, x) => n + x.qty, 0))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {whole(q) && total !== q && (
            <p className="lm-caption">
              已定离厂批次比本段排量{total < q ? "少" : "多"} {units(Math.abs(total - q))}，差额待核。
            </p>
          )}
        </details>
      )}
      <details className="lm-fold">
        <summary>
          订单与合同 <small>{refs.length ? refs.length + " 张" : row.contract || "未关联"}</small>
        </summary>
        {refs.length ? (
          refs.map((r, i) => (
            <div key={i} className="lm-ref">
              <b>{[r.con, r.so].filter(Boolean).join(" · ")}</b>
              {r.style && <p>{r.style}</p>}
              <p>
                订单数量 {r.qty == null ? "—" : units(r.qty)}　交期 {r.date || "待确认"}
              </p>
            </div>
          ))
        ) : (
          <p>{row.contract || "暂未关联销售合同。"}</p>
        )}
        {refs.length > 1 && <p className="lm-caption">多单合做，各单在本段的分配量待核实。</p>}
      </details>
    </div>
  );
}
