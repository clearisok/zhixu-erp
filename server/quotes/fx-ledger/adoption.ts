import type { PoolClient } from "pg";
import type { TrustedIdentity } from "../../auth/session.js";
import type { CommercialLine } from "../../sales-orders/color-commercial.js";
import { difference, eligiblePrice, sourceKey, total } from "../../../features/quote-center/model/fx-ledger.js";
import { productHash } from "../../sales-orders/product-snapshot.js";
import { loadBooks, type Books } from "./books.js";
import { assignment } from "./orders.js";
import { conflict, revisionAccess } from "./common.js";
import { deliveryBases, protectCommercialChange, pricedDay, type DateBasis } from "./delivery.js";

export type PriceSelection = { priceId?: string; assignments?: { colorId: string; priceId?: string }[] };
export async function selectPrices(
  c: PoolClient,
  a: TrustedIdentity,
  id: string,
  selection: PriceSelection,
  lines: CommercialLine[],
  verified?: { books: Books; basis: DateBasis },
) {
  const books = verified?.books ?? await loadBooks(c, [lines[0].source.quoteId]);
  const basis = verified?.basis ?? (await deliveryBases(c, [id])).get(id);
  await protectCommercialChange(
    c,
    id,
    basis,
    lines.some((l) => (books.book.get(sourceKey(l.source))?.length ?? 0) > 1),
  );
  const check = new Set<string>();
  for (const l of lines) {
    const key = sourceKey(l.source),
      entry = books.entries.get(key);
    if (!entry || entry.deleted || entry.conflict) conflict("原确认或成本变化，请重新核实报价");
    revisionAccess(a, !entry.current || entry.revision.readOnly);
    const prices = books.book.get(key) ?? [];
    const supplied = selection.assignments?.find((x) => x.colorId === l.colorId)?.priceId ?? selection.priceId;
    if (prices.length < 2) {
      if (supplied && supplied !== prices[0]?.id) conflict("价格与所选方案不匹配");
      continue;
    }
    const p = eligiblePrice(prices, pricedDay(basis));
    if (!p || p.id !== supplied) conflict("价格与成衣交期不匹配，请重新核对");
    check.add(p.id);
    l.source = { ...l.source, fx: assignment(p, basis!) };
    l.salePrice = p.confirmed;
    l.baseSalePrice = p.confirmed;
  }
  if (check.size) {
    if (
      !basis?.quantity ||
      Number(basis.quantity) <= 0 ||
      lines.some((l) => l.colorId && !l.quantity) ||
      (lines.some((l) => l.colorId) && difference(total(...lines.map((l) => l.quantity!)), basis.quantity) !== "0")
    )
      conflict("请先核实颜色及合同件数");
  }
  return productHash([
    basis?.date.fingerprint,
    basis?.financeHash,
    basis?.lastDecision,
    lines.map((l) => (books.book.get(sourceKey(l.source)) ?? []).map((p) => [p.id, p.seq])),
  ]);
}
