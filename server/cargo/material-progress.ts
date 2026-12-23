// Pure per-demand calculation. Callers decide comparability, the source
// business day and whether a missing ledger entry can mean "none recorded".
export function materialProgress(d: {
  valid: boolean;
  supply: string | null | undefined;
  need: number | null;
  purchase: number | null;
  inbound: number | null;
  sent: number;
}) {
  const { valid, supply, need, purchase, inbound, sent } = d;
  const stocked =
    valid && need !== null && inbound !== null && inbound + 1e-8 >= need;
  const dispatched = valid && need !== null && sent + 1e-8 >= need;
  const gap = (target: number | null) =>
    valid && target !== null && inbound !== null
      ? Number(Math.max(0, target - inbound).toFixed(8))
      : null;
  const rate =
    valid && purchase !== null && purchase > 0 && inbound !== null
      ? (100 * inbound) / purchase
      : null;
  // Do not compare the rounded display percentage against the cutoff.
  const chase =
    valid &&
    supply === "自购" &&
    inbound !== null &&
    purchase !== null &&
    purchase > 0 &&
    inbound + Number.EPSILON * purchase < purchase * 0.99 &&
    !stocked &&
    !dispatched;
  return {
    sent: Number(sent.toFixed(8)),
    stocked,
    dispatched,
    demandGap: gap(need),
    purchaseGap: gap(purchase),
    rate,
    chase,
  };
}
