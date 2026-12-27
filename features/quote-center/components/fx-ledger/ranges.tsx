"use client";
import { Button } from "@/components/foundation";
import { extended, total, type FxRange } from "../../model/fx-ledger";
import { Facts, Grid, money, period, rate } from "./shared";

export function PriceRanges({
  data,
  revisionId,
  plans,
  onReview,
}: {
  data: FxRange;
  revisionId: string;
  plans: { id: string; name: string }[];
  onReview: () => void;
}) {
  const dt = data.date;
  const rows = data.options.filter((o) => o.revisionId === revisionId);
  const matches = rows.flatMap((o) =>
    o.all.map((p, i) => ({ p, next: o.all[i + 1], o, name: plans.find((v) => v.id === o.priceVersionId)?.name })),
  );
  return (
    <div className="qc-fx fx5">
      <Facts
        items={[
          ["合同成衣交期", dt.contract],
          ["艾诺科最新交期", dt.directory],
          ["本次计价交期", dt.day],
        ]}
      />
      {dt.pending && (
        <Button variant="secondary" onClick={onReview}>
          核实艾诺科交期
        </Button>
      )}
      {dt.warning && <p role="status">{dt.warning}</p>}
      {!!matches.length && (
        <Grid label="可选报价与交期" heads={["方案", "适用成衣交期", "汇率", "报出价", "客人确认价", "匹配结果"]}>
          {matches.map(({ o, p, next, name }) => (
            <tr key={p.id} data-selected={o.price?.id === p.id}>
              <td>{name}</td>
              <td>{period(p.startsOn, next?.startsOn)}</td>
              <td>{rate(p.rate)}</td>
              <td>{money(p.quoted)}</td>
              <td>{money(p.confirmed)}</td>
              <td>{o.reason ?? (o.price?.id === p.id ? "适用" : "交期不符")}</td>
            </tr>
          ))}
        </Grid>
      )}
    </div>
  );
}
export function PriceTotal({
  data,
  lines,
}: {
  data: FxRange;
  lines: { quantity: string | null; sale: { value?: { price: string | null } }; priceVersionId: string }[];
}) {
  if (!lines.every((l) => (l.quantity || (lines.length === 1 && data.quantity)) && l.sale.value?.price != null))
    return null;
  const amount = total(...lines.map((l) => extended(l.sale.value!.price!, l.quantity ?? data.quantity!)));
  return (
    <p>
      计价交期 {data.date.day || "—"}　{data.quantity} 件　整单成交 <b>¥{money(amount)}</b>
    </p>
  );
}
