import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { Drawer } from "@/components/foundation";
import { columns } from "../../server/cargo/tracking-values";
import {
  quantityFields,
  type ColumnTotal,
  type TrackingTotals,
} from "../../server/cargo/tracking-totals";
import { fmt, gapTone } from "./material-settings";

type Key = (typeof quantityFields)[number];
const compactLabel = (key: Key) => key === 23 ? "实物入库" : key === 14 ? "含余出库" : columns[key];

function result(key: Key, a: ColumnTotal) {
  if (!a.known) return a.pending ? "待核" : "—";
  if (key === 22) return <span className={gapTone(a.sum)}>{fmt(a.sum)}</span>;
  if (key !== 11) return fmt(a.sum);
  return (
    <>
      {a.short > 0 && <span className="mt-deficit">欠 {fmt(a.short)}</span>}
      {a.short > 0 && a.over > 0 && " · "}
      {a.over > 0 && <span className="mt-met">余 {fmt(a.over)}</span>}
      {!a.short && !a.over && "0"}
    </>
  );
}

export function MaterialTotals({
  totals,
  style,
  fields,
}: {
  totals: TrackingTotals;
  style?: string;
  fields: readonly number[];
}) {
  const [open, show] = useState(false);
  const [unit, choose] = useState("");
  const { count, missingUnit, units } = totals;
  const current = units.find((u) => u.unit === unit) ?? units[0];
  if (!count) return null;
  const fastFields: Key[] = [7, 9, 10, 23, 11, 22, 14, 15, 16, 17, 18, 19, 13, 12];
  const keys = fastFields.filter((key) => fields.includes(key));
  const visible = keys.length ? keys : [7, 9, 10] as const;
  const subtotal = style !== undefined;
  const title = subtotal ? "本款小计" : "筛选合计";
  return (
    <div className={subtotal ? "mt-tally mt-subtotal" : "mt-tally mt-total"}>
      <button
        className="wn-link mt-tally-open"
        type="button"
        aria-haspopup="dialog"
        onClick={() => show(true)}
      >
        {title} · {count} 行
        <ChevronRight aria-hidden="true" size={14} />
      </button>
      {!subtotal && current && (
        <>
          {units.length > 1 ? (
            <select
              value={current.unit}
              aria-label="合计单位"
              onChange={(e) => choose(e.target.value)}
            >
              {units.map((u) => (
                <option key={u.unit} value={u.unit}>{u.unit} · {u.count} 行</option>
              ))}
            </select>
          ) : <strong>{current.unit}</strong>}
          <div className="mt-sums" aria-hidden="true">
            {visible.map((key) => {
              const a = current.amounts[key];
              return (
                <span key={key}>
                  {compactLabel(key)} <b>{result(key, a)}</b>
                  {a.pending > 0 && <small>{a.pending} 行待核</small>}
                </span>
              );
            })}
          </div>
        </>
      )}
      {!subtotal && missingUnit > 0 && <small>单位待核 {missingUnit} 行</small>}
      <Drawer
        open={open}
        onClose={() => show(false)}
        title={subtotal ? style + " · 本款小计" : "筛选合计"}
        className="wn-drawer"
        footer={<button className="wn-btn" onClick={() => show(false)}>返回物料</button>}
      >
        <div className="mt-total-detail">
          {missingUnit > 0 && <p>有 {missingUnit} 行缺少单位或单位冲突，未计入合计。</p>}
          {units.map((u) => (
            <section key={u.unit}>
              <h3>{u.unit} · {u.count} 行</h3>
              <dl>
                {quantityFields.map((key) => {
                  const a = u.amounts[key];
                  return (
                    <div key={key}>
                      <dt>{columns[key]}</dt>
                      <dd>
                        {result(key, a)}
                        {a.pending > 0 && <small>{a.pending} 行待核</small>}
                        {key === 22 && u.count > a.known + a.pending &&
                          <small>{u.count - a.known - a.pending} 行无采购单</small>}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </section>
          ))}
        </div>
      </Drawer>
    </div>
  );
}
