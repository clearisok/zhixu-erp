import type { ClosingPreview } from "../server/closing-projection";
import type { ExactClosingAmount } from "../../../server/closing/contract";

// The server supplies exact tax-adjusted rational amounts. Subtract before
// rounding so opposite half-cent errors cannot change a displayed difference.
export function outputDelta(a: ExactClosingAmount, b: ExactClosingAmount) {
  const signed = BigInt(b.numerator) * BigInt(a.denominator) - BigInt(a.numerator) * BigInt(b.denominator);
  const denominator = BigInt(a.denominator) * BigInt(b.denominator);
  const abs = signed < BigInt(0) ? -signed : signed;
  const rounded = (abs * BigInt(2000000) + denominator) / (BigInt(2) * denominator);
  const digits = rounded.toString().padStart(7, "0");
  return (
    (signed < BigInt(0) && rounded ? "−" : rounded ? "+" : "") +
    digits.slice(0, -6) +
    ("." + digits.slice(-6)).replace(/\.?0+$/, "")
  );
}
export function MonthSaleReview({ preview }: { preview: ClosingPreview }) {
  const changes = preview.monthSync?.items.flatMap((item) => {
    const old = item.before,
      next = item.after;
    if (item.kind !== "update" || item.channel !== "sales" || !old || !next) return [];
    const a = old.outputs.garmentSale,
      b = next.outputs.garmentSale;
    if (!a?.amount || !b?.amount || a.visibility !== "allowed" || b.visibility !== "allowed") return [];
    return [
      <tr key={item.lineId}>
        <td>{next.order.orderNo}</td>
        <td>{next.colorName || "整单"}</td>
        <td>{next.quantity}</td>
        <td>
          V{old.commercial.version} → V{next.commercial.version}
        </td>
        <td>{a.price}</td>
        <td>{b.price}</td>
        <td>
          {outputDelta(a.amount, b.amount)}
          {a.price === b.price && old.commercial.id !== next.commercial.id ? " · 依据变更" : ""}
        </td>
      </tr>,
    ];
  });
  return (
    <>
      {preview.warnings.includes("closing_pending_sale_review") && (
        <p role="alert">本月有订单的适用价待复核，当前仍按已采用的成交价计算。确认月份前请在报价中心采用或保价。</p>
      )}
      {!!changes?.length && (
        <div className="sc-table-scroll sc-sale-deltas">
          <table aria-label="成衣销售产值核对">
            <thead>
              <tr>
                <th>订单</th>
                <th>颜色</th>
                <th>本月件数</th>
                <th>成交版本</th>
                <th>已取单价</th>
                <th>新单价</th>
                <th>产值差额（元）</th>
              </tr>
            </thead>
            <tbody>{changes}</tbody>
          </table>
        </div>
      )}
    </>
  );
}
