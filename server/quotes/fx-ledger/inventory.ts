import type { Pool, PoolClient } from "pg";
import { productHash } from "../../sales-orders/product-snapshot.js";
import { transaction } from "../repository.js";
import { loadBooks } from "./books.js";
import { orderHeads, readCandidates, propose } from "./orders.js";
import { difference, total } from "../../../features/quote-center/model/fx-ledger.js";

const domains = [
  "quote_center_quotes",
  "quote_center_revisions",
  "quote_center_cost_snapshots",
  "quote_fx_events",
  "confirmed_commercial_terms",
  "sales_order_commercial_versions",
  "sales_order_commercial_heads",
  "sales_order_commercial_lines",
  "sales_order_business_source_snapshots",
  "server_closing_month_plan_versions",
  "server_closing_allocation_versions",
  "server_closing_period_versions",
  "ainuoke_sales_order_contract_mirrors",
  "ainuoke_sales_order_color_mirrors",
] as const;
/** No row data leaves this digest. Works before and after the additive schema. */
export async function legacyDigest(c: PoolClient) {
  const result: Record<string, { count: number; hash: string }> = {};
  for (const table of domains) {
    const rows = (
      await c.query(`SELECT encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') AS h FROM ${table} t ORDER BY h`)
    ).rows;
    result[table] = { count: rows.length, hash: productHash(rows.map((x) => x.h)) };
  }
  return result;
}
export async function inventory(pool: Pool, details = false) {
  return transaction(pool, true, async (c) => {
    await c.query("SET LOCAL TIME ZONE 'UTC'");
    const digest = await legacyDigest(c);
    if (!(await c.query("SELECT to_regclass('quote_fx_prices') AS ledger")).rows[0].ledger) return { digest };
    const heads = await orderHeads(c, {});
    const counts = {
      A: 0,
      B: 0,
      C: 0,
      processing: 0,
      protected: 0,
      noSource: 0,
      datePending: 0,
      dateUnknown: 0,
      unpriced: 0,
      orders: heads.length,
      lines: 0,
    };
    const rows: object[] = [];
    const seen = new Set<string>(),
      amounts: string[] = [];
    const masked = (s: string) => productHash(s).slice(0, 24);
    for (let i = 0; i < heads.length; i += 200) {
      const part = heads.slice(i, i + 200);
      const { book } = await loadBooks(c, [...new Set(part.map((h) => h.quoteId).filter(Boolean))]);
      for (const current of await readCandidates(c, part)) {
        const { proposal: p } = propose(current, book),
          b = current.basis;
        counts[p.classification]++;
        counts.lines += current.lines.length;
        if (!current.head.head) counts.noSource++;
        if (current.head.business === "processing") counts.processing++;
        if (b.frozen || b.locked || ["completed", "cancelled"].includes(b.lifecycle)) counts.protected++;
        if (p.date.pending) counts.datePending++;
        if (p.date.warning) counts.dateUnknown++;
        if (p.before === "") counts.unpriced++;
        else amounts.push(p.before);
        for (const l of current.links) if (l.proved) seen.add(l.eventId);
        if (details)
          rows.push({
            order: masked(p.id),
            classification: p.classification,
            reason: p.reason,
            version: p.version,
            head: masked(current.head.head ?? ""),
            scope: current.scope,
            source: masked(p.quoteId + "|" + p.revisionId),
            months: p.months,
            frozen: b.frozen,
            delivery: p.date.day,
            contract: p.date.contract,
            dateEvidence: p.date.fingerprint,
            total: p.before || null,
            prior: current.links.map((l) => ({
              event: masked(l.eventId),
              before: l.beforeId ? masked(l.beforeId) : null,
              after: l.afterId ? masked(l.afterId) : null,
              proved: l.proved,
            })),
            lines: p.lines.map((l) => ({
              color: l.colorId ? masked(l.colorId) : null,
              plan: masked(l.priceVersionId),
              amount: l.before,
              quantity: l.quantity || null,
              basis: l.basis,
              offset: l.basis === null ? null : difference(l.before, l.basis),
              rate: l.rate,
              price: l.priceId,
            })),
          });
      }
    }
    if (counts.A + counts.B + counts.C !== heads.length) throw new Error("有效订单投影不完整");
    const legacy = (
      await c.query("SELECT id::text FROM quote_fx_events WHERE jsonb_array_length(result->'orders')>0 ORDER BY id")
    ).rows;
    const unresolved = legacy.filter((x) => !seen.has(x.id)).map((x) => masked(x.id));
    return {
      digest,
      counts,
      unresolved,
      amount: amounts.length ? total(...amounts) : null,
      ...(details ? { rows } : {}),
    };
  });
}
