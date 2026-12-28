import {ledgerEnabled} from './fx-ledger/common.js';
import {ledgerAction} from './fx-ledger/service.js';
import {readFxRegister} from "./fx-register.js";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { requirePermission } from "../auth/permissions.js";
import type { TrustedIdentity } from "../auth/session.js";
import { HttpError } from "../http/errors.js";
import { applyFxOrders, applySaleRule } from "../sales-orders/sale-adjustment-service.js";
import { lockEffectiveAttribution } from "../sales-orders/effective-attribution.js";
import { productHash } from "../sales-orders/product-snapshot.js";
import { lockQuoteTermsContext } from "../confirmed-commercial-terms/repository.js";
import { appendOperationLog } from "../operation-logs/repository.js";
import { transaction, readQuoteAggregateInTransaction, saveQuoteAggregateInTransaction } from "./repository.js";
import { applyQuoteVersionCommand } from "./version-workflows.js";
import { readRoots } from "./internal-summary.js";
import { readBusinessSources } from "./business-source.js";
import { canonicalDecimal } from "./model.js";
import { projectForBrowser } from "../../features/quote-center/model/exact-decimal-view.js";
import { calculatePriceVersionMetrics } from "../../features/quote-center/model/quote-calculations.js";
import { truncateFinalQuoteValue } from "../../features/quote-center/model/final-quote-format.js";
import {
  confirmationAggregateStatus,
  summarizeRevisionConfirmations,
} from "../../features/quote-center/model/quote-workflows.js";
import type { PriceVersion, QuoteRevision } from "../../features/quote-center/model/quote-view-model.js";
import {
  suggestedReduction,
  type FxLine,
  type FxPreview,
  type FxStyle,
} from "../../features/quote-center/model/fx.js";

function fail(message: string): never {
  throw new HttpError(409, "quote_fx_conflict", message);
}
function price(version: PriceVersion) {
  const amount = calculatePriceVersionMetrics(version).garmentSellingPrice;
  return (version.pricingParameters.fxOffset === undefined ? truncateFinalQuoteValue(amount) : amount).toFixed(2);
}
export async function fxEvent(pool: Pool, actor: TrustedIdentity, body: Record<string, unknown>) {
  if(ledgerEnabled()){
    if(typeof body.action==="string" && body.action.startsWith("v5."))return ledgerAction(pool,actor,body);
    if(body.action==="apply"||body.action==="preview")fail("汇率事件已升级，请刷新后使用新表单");
  } else if (body.action === "v5.pricingLock") {
    // Explicitly distinguish an installation without a ledger from a failed lock check.
    requirePermission(actor.permissions, "quote.view");
    return { enabled: false, locked: false };
  }
  for (const p of [
    "quote.view",
    "quote.cost.view",
    "quote.confirm",
    "quote.edit",
    "quote.settings.edit",
    "quote.revision.update",
    "commercial.labor.view",
    "commercial.sale.view",
    "commercial.sale.edit",
    "settings.brand.edit",
  ] as const)
    requirePermission(actor.permissions, p);
  const { action, items, rate, fingerprint } = body;
  if(action==="brands"||action==="search"||action==="history")return readFxRegister(pool,actor,body);
  if (
    !Array.isArray(items) ||
    !items.length ||
    items.length > 25 ||
    items.some((i) => typeof i?.id !== "string" || !Number.isSafeInteger(i.version)) ||
    new Set(items.map((i) => i.id)).size !== items.length
  )
    fail("请重新勾选款式");
  const commit = action === "apply";
  const lines = body.lines as FxLine[];
  if (action !== "load") {
    if (
      (!commit && action !== "preview") ||
      typeof rate !== "string" ||
      !/^\d{1,3}(?:\.\d{1,6})?$/.test(rate) ||
      Number(rate) <= 0
    )
      fail("请填写新汇率");
    if (
      !Array.isArray(lines) ||
      !lines.length ||
      lines.some(
        (l) =>
          !l ||
          !items.some((i) => i.id === l.id && i.version === l.version) ||
          typeof l.plan !== "string" ||
          typeof l.delta !== "string" ||
          !/^-?\d{1,9}(?:\.\d{1,2})?$/.test(l.delta),
      )
    )
      fail("请核对调整差额");
  }
  return transaction(pool, false, async (c) => {
    await c.query("SET TRANSACTION ISOLATION LEVEL SERIALIZABLE");
    await lockEffectiveAttribution(c);
    const ids = items.map((i) => i.id);
    await c.query("SELECT id FROM quote_center_quotes WHERE id=ANY($1::text[]) ORDER BY id FOR UPDATE", [ids]);
    const roots = await readRoots(c, ids);
    if (items.some((i) => !roots.some((r) => r.id === i.id && r.version === i.version)))
      fail("报价已变化，请刷新后重新选择");
    const brands = (
      await c.query(
        "SELECT id,version FROM quote_master_brands WHERE id=ANY($1::text[]) AND status='active' ORDER BY id FOR UPDATE",
        [roots.map((r) => r.baseInfo.brandId)],
      )
    ).rows;
    const { sources } = await readBusinessSources(c, roots, ["garmentPrice", "confirmedGarment", "confirmedLabor"]);
    const styles: FxStyle[] = [];
    const changes: FxPreview["changes"] = [];
    const orders: FxPreview["orders"] = [];
    const brandsChanged = new Set<string>();
    const revisions: string[] = [];
    const sourceRevisions: { quoteId: string; revisionId: string }[] = [];
    const newRate = action === "load" ? "" : canonicalDecimal(String(rate));
    const eventId = randomUUID();
    for (const source of sources.sort((a, b) => a.id.localeCompare(b.id))) {
      const { id, baseInfo, version } = source;
      const brand = brands.find((b) => b.id === baseInfo.brandId);
      if (!brand || baseInfo.quoteType === "processing") continue;
      const plans = source.versions.flatMap((v) => {
        const pv = projectForBrowser(v.cost) as PriceVersion;
        const params = pv.pricingParameters;
        if (params.laborCurrency !== "USD" || pv.labor.value == null || !params.usdCnyRate) return [];
        return [
          {
            id: v.id,
            name: v.name,
            rate: String(params.usdCnyRate),
            labor: String(pv.labor.value),
            quoted: price(pv),
            confirmed: v.confirmation?.garment ?? null,
          },
        ];
      });
      if (!plans.length) continue;
      const style = baseInfo.quoteStyleNo || source.quoteCode;
      styles.push({
        id,
        version,
        style,
        brandId: brand.id,
        brand: baseInfo.brandName,
        brandVersion: brand.version,
        plans,
      });
      if (action === "load" || !lines.some((l) => l.id === id)) continue;
      const record = await readQuoteAggregateInTransaction(c, id);
      if (!record) fail("报价不存在");
      const old = record.quote.revisions.find((r) => r.revisionId === source.revisionId);
      if (!old || !old.revisionId || record.quote.defaultRevisionId !== old.revisionId)
        fail("报价来源版本已变化，请刷新后重新选择");
      sourceRevisions.push({ quoteId: id, revisionId: old.revisionId });
      const next = applyQuoteVersionCommand(
        record.quote,
        {
          action: "revision.create",
          sourceRevisionId: old.revisionId,
          note: "汇率调整",
          reason: "客户调价",
          expectedVersion: version,
        },
        { actor: actor.userName, id: randomUUID, now: new Date().toISOString() },
      );
      const revision = next.revisions.at(-1)!;
      const adjustments = new Map<string, string>();
      const rates = new Set<string>();
      for (const pv of revision.priceVersions) {
        const original = old.priceVersions.find((p) => p.id === pv.id)!;
        const fact = source.versions.find((v) => v.id === pv.id)!.confirmation!;
        if (fact.linkage === "unknown") fail("存在未核实的订单关联");
        if (commit)
          await lockQuoteTermsContext(c, { quoteId: id, revisionId: old.revisionId, priceVersionId: pv.id });
        pv.confirmation = structuredClone(original.confirmation);
        if (fact.linkage === "linked") {
          if (fact.labor === null && fact.garment === null) pv.confirmation = null;
          else
            pv.confirmation = {
              quotedGarmentPrice: price(projectForBrowser(original) as PriceVersion),
              quotedLaborPrice: original.labor.value ?? "0",
              confirmedLaborPrice: fact.labor,
              confirmedGarmentPrice: fact.garment,
              laborCurrencyAtConfirmation: fact.currency ?? original.pricingParameters.laborCurrency,
              confirmedAt: original.confirmation?.confirmedAt ?? null,
              note: original.confirmation?.note ?? "",
            };
        }
        const selected = lines.find((l) => l.id === id && l.plan === pv.id);
        if (!selected) continue;
        const plan = plans.find((p) => p.id === pv.id);
        if (!plan || selected.brandVersion !== brand.version || plan.rate === newRate)
          fail("汇率未变化或方案已更新，请重新预览");
        const amount = canonicalDecimal(
          selected.delta.startsWith("-") ? selected.delta.slice(1) : "-" + selected.delta,
        );
        const adjust = (value: string) => applySaleRule(value, { kind: "amount", value: amount });
        const sale = adjust(plan.quoted);
        const adjusted = fact.garment === null ? null : adjust(fact.garment);
        pv.pricingParameters.usdCnyRate = newRate;
        delete pv.pricingParameters.fxOffset;
        const raw = calculatePriceVersionMetrics(projectForBrowser(pv) as PriceVersion).garmentSellingPrice;
        pv.pricingParameters.fxOffset = String(Number(sale) - raw);
        if (pv.confirmation) {
          pv.confirmation.quotedGarmentPrice = sale;
          pv.confirmation.confirmedGarmentPrice = adjusted;
        }
        adjustments.set(pv.id, amount);
        rates.add(plan.rate);
        changes.push({ style, name: pv.name, before: plan.quoted, after: sale, confirmed: fact.garment, adjusted });
        Object.assign(changes.at(-1)!, {
          brand:baseInfo.brandName,delta:selected.delta,
          suggested: suggestedReduction(plan.labor, plan.rate, newRate),
          id,
          priceVersionId: pv.id,
          oldRate: plan.rate,
          termsVersion: fact.termsVersion,
        });
      }
      if (!adjustments.size) fail("没有可调整方案");
      revision.note = "汇率调整" + [...rates].join("/") + "➡️" + newRate;
      revision.confirmationSummary = summarizeRevisionConfirmations(revision as unknown as QuoteRevision);
      next.aggregateStatus = confirmationAggregateStatus(revision.confirmationSummary);
      orders.push(...(await applyFxOrders(c, actor, id, old.revisionId, adjustments, revision.note, commit)));
      brandsChanged.add(brand.id);
      if (commit) {
        await saveQuoteAggregateInTransaction(c, next, version);
        revisions.push(revision.revisionId);
        await appendOperationLog(c, actor, {
          module: "报价中心",
          action: "创建报价版本",
          entityType: "QuoteRevision",
          entityId: revision.revisionId,
          quoteId: id,
          beforeData: { values: { revisionId: old.revisionId } },
          afterData: { values: { revisionId: revision.revisionId } },
          metadata: { workflowAction: "fx.apply", eventId, reason: revision.note },
        });
      }
    }
    if (action === "load") return styles;
    if (changes.length !== lines.length) fail("方案选择重复或失效");
    if(orders.length){
      const names=(await c.query("SELECT id::text, order_no FROM sales_orders WHERE id=ANY($1::uuid[])",[orders.map(o=>o.id)])).rows;
      for(const order of orders)order.number=names.find(n=>n.id===order.id)?.order_no;
    }
    const hash = productHash({ items, lines, sourceRevisions, changes, orders, newRate });
    if (commit) {
      if (hash !== fingerprint) fail("订单或报价已变化，请重新预览");
      await c.query(
        "UPDATE quote_master_brands SET default_usd_cny_rate=$1,fx_event_active=true,version=version+1,updated_at=now() WHERE id=ANY($2::text[])",
        [newRate, [...brandsChanged]],
      );
      await c.query("INSERT INTO quote_fx_events(id,actor_id,new_rate,plan,result) VALUES ($1,$2,$3,$4,$5)", [
        eventId,
        actor.internalUserId,
        newRate,
        { lines, items, sourceRevisions },
        { changes, orders, revisions },
      ]);
    }
    return { changes, orders, fingerprint: hash };
  });
}
