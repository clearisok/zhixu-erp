import { Fragment, useState } from "react";
import { Modal } from "@/components/foundation";
import { nextDeskEnabled } from "../authority/quote-authority";
import { comparisonRows, type Comparison, type ComparisonMaterial } from "../model/quote-comparison";

const num = (v: number, precision = 12) => v.toLocaleString("zh-CN", { maximumFractionDigits: precision });
function Material({ line, fabric, position }: { line: ComparisonMaterial; fabric: boolean; position?: number }) {
  return (
    <div className="qc-cmp-material">
      <div>
        <strong>{position == null ? line.name || "未命名材料" : `第 ${position} 项`}</strong>
        <b>{line.amount == null ? "—" : "¥" + line.amount.toFixed(2)}</b>
      </div>
      {position == null && line.detail && <small>{line.detail}</small>}
      <dl>
        {[
          [fabric ? "单耗（含损）" : "用量", line.usage == null ? "—" : num(line.usage) + " " + line.unit],
          [
            "单价",
            line.price == null
              ? "—"
              : "¥" +
                line.price.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 12 }) +
                (line.unit ? "/" + line.unit : ""),
          ],
          ["损耗", line.loss == null ? "—" : num(line.loss) + "%"],
        ].map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
function AlignedMaterials({ columns, field }: { columns: Comparison[]; field: "fabrics" | "trims" }) {
  return comparisonRows(columns, field).map((row, n) => {
    const first = row.values().next().value!;
    const cells = [];
    let cursor = 0;
    // Collapse contiguous gaps so many unrelated styles stay cheap to render.
    for (const [index, line] of row) {
      if (index > cursor) cells.push(<td key={"gap" + index} colSpan={index - cursor}><small>—</small></td>);
      cells.push(<td key={index}><Material line={line} position={columns[index][field]!.indexOf(line) + 1} fabric={field === "fabrics"} /></td>);
      cursor = index + 1;
    }
    if (cursor < columns.length) cells.push(<td key="end" colSpan={columns.length - cursor}><small>—</small></td>);
    return <tr key={n} className="qc-cmp-line">
      <th scope="row">{first.name || "未命名材料"}<small>{first.detail || first.unit}</small></th>
      {cells}
    </tr>;
  });
}

export function QuoteComparison({ columns, onClose }: { columns: Comparison[]; onClose: () => void }) {
  const [hidden, setHidden] = useState({ fabrics: false, trims: false });
  const plans = columns.some(c => c.costReview !== undefined);
  const sections = [
    ["fabrics", "面料", 0],
    ["trims", "辅料", 1],
  ] as const;
  return (
    <Modal open className="qc-comparison" title="款式报价对比" onClose={onClose}>
      <div className="qc-cmp-scroll" tabIndex={0} role="region" aria-label="横向浏览各款价格方案">
        <table className={nextDeskEnabled() ? "wn-compare-matrix" : undefined} style={{ minWidth: nextDeskEnabled() ? 160 + columns.length * 276 : 128 + columns.length * 300 }}>
          <thead>
            <tr>
              <th scope="col">
                每件金额<small>{columns.length} 个方案</small>
              </th>
              {columns.map((c, i) => (
                <th key={i} scope="col">
                  <div>
                    <b>{c.title}</b>
                    <span>{c.subtitle}</span>
                  </div>
                  <small>
                    {[c.brand, c.styleName, c.quantity == null ? "数量未填" : num(Number(c.quantity)) + " 件"]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(
              [
                ["报价", 4],
                ["确认价", 5],
                [plans ? "成本价" : "估算成本", 3],
                [plans ? "报价工价" : "工价", 2],
              ] as const
            ).map(([label, k]) => (
              <tr key={k} className={"qc-cmp-value row-" + k}>
                <th scope="row">{label}</th>
                {columns.map((c, i) => (
                  <td key={i}>{c.cells[k] ?? "—"}{k === 3 && c.costReview && <small>{c.costReview}</small>}</td>
                ))}
              </tr>
            ))}
            {plans && <tr className="qc-cmp-value">
              <th scope="row">单件差额</th>
              {columns.map((c, i) => <td key={i}>{c.unitGap == null ? "—" :
                (c.unitGap > 0 ? "+" : c.unitGap < 0 ? "−" : "") + "¥" + Math.abs(c.unitGap).toFixed(2)}</td>)}
            </tr>}
            {sections.map(([key, label, k]) => (
              <Fragment key={key}>
                <tr className="qc-cmp-total">
                  <th scope="row">
                    <button
                      type="button"
                      aria-expanded={!hidden[key]}
                      aria-label={label + "明细"}
                      onClick={() => setHidden({ ...hidden, [key]: !hidden[key] })}
                    >
                      {plans ? "报价" + label : label} <span aria-hidden>{hidden[key] ? "＋" : "−"}</span>
                    </button>
                  </th>
                  {columns.map((c, i) => (
                    <td key={i}>
                      <div>
                        <small>{c[key] ? c[key].length + " 项" : "加工报价"}</small>
                        <b>{c.cells[k] ?? "—"}</b>
                      </div>
                    </td>
                  ))}
                </tr>
                {!hidden[key] && (nextDeskEnabled() ? <AlignedMaterials columns={columns} field={key} /> :
                  Array.from({ length: Math.max(...columns.map((c) => c[key]?.length ?? 0)) }, (_, n) => (
                    <tr key={n} className="qc-cmp-line">
                      <th scope="row">
                        {label} {n + 1}
                      </th>
                      {columns.map((c, i) => {
                        const line = c[key]?.[n];
                        return (
                          <td key={i}>
                            {line ? <Material line={line} fabric={key === "fabrics"} /> : <small>—</small>}
                          </td>
                        );
                      })}
                    </tr>
                  )))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}
