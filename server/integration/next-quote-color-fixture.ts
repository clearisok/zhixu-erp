import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { copyPriceVersion } from "../../features/quote-center/model/quote-calculations.js";
import { createQuoteDraft } from "../../features/quote-center/model/quote-view-model.js";
import { summarizeRevisionConfirmations } from "../../features/quote-center/model/quote-workflows.js";
import type { TrustedIdentity } from "../auth/session.js";
import { quoteSnapshotFromBrowser } from "../quotes/model.js";
import { createQuoteRepository } from "../quotes/repository.js";
import { createTrustedQuoteService } from "../quotes/service.js";
import { adoptOrderBusinessSource, previewOrderBusinessSource } from "../sales-orders/business-source-service.js";
import { readPricingColors } from "../sales-orders/color-commercial.js";
import { createAinuokeSalesOrder } from "../sales-orders/service.js";

/** Add one adopted and one unmatched contract to an isolated Next demo database. */
export async function createColorQuoteExample(pool: Pool, actor: TrustedIdentity) {
  const quoteId = "TS-150";
  const date = "2026-12-20";
  const quote = createQuoteDraft(quoteId, "QT-DEMO-150", date, {
    manufacturingCountry: "柬埔寨", manufacturingPresetId: "kh", manufacturingPresetName: "柬埔寨制作",
    laborCurrency: "USD", usdCnyRate: 6.7, markupRate: 5,
  });
  const revision = quote.revisions[0];
  const { revisionId } = revision;
  revision.createdBy = actor.userName;
  revision.baseInfo = {
    ...revision.baseInfo, brandId: "brand0", brandName: "青禾", salespersonId: "rep0",
    salespersonName: "陈晴", quoteStyleNo: quoteId, styleName: "拼色短袖",
  };
  const solid = revision.priceVersions[0];
  solid.name = "素色";
  solid.quantity = 1000;
  solid.labor = { value: 2, description: "车缝与整烫" };
  solid.fabrics = [{
    id: "TS-150-fabric", lineGroupId: "fabric", sourceLibraryItemId: null, name: "棉氨汗布",
    composition: "95%棉 5%氨纶", segmentLengthCm: 100, netWidthCm: 150, gsm: 180,
    lossRate: 5, supplier: "锦和纺织", unitPrice: 12, purchaseUnit: "meter",
  }];
  const stripe = copyPriceVersion(solid, { id: "TS-150-stripe", name: "彩条", quantity: 500, description: "" });
  stripe.labor.value = 2.3;
  stripe.fabrics[0].unitPrice = 14;
  stripe.fabrics[0].independentFields = ["unitPrice"];
  revision.priceVersions.push(stripe);
  revision.confirmationSummary = summarizeRevisionConfirmations(revision);
  await createQuoteRepository(pool).create(quoteSnapshotFromBrowser(quote));
  const service = createTrustedQuoteService(pool);
  for (const [i, plan] of revision.priceVersions.entries()) {
    await service.confirmationWorkflow(actor, quoteId, {
      action: "confirmation.save", lockExceptionReason: "演示已核价，其他方案按原资料锁定", expectedVersion: i + 1, revisionId, priceVersionId: plan.id,
      confirmedLaborPrice: String(plan.labor.value), confirmedGarmentPrice: plan.id === solid.id ? "31" : "36",
      note: "本机逐色报价演示",
    });
  }

  async function contract(number: string) {
    const { salesOrder } = await createAinuokeSalesOrder(pool, actor, {
      source: {
        sourceId: number, sourceRowIdentity: "ROW-" + number, salesContractNo: number,
        insideOrderNo: "IN-" + number, lifecycleStatusRaw: "生效", contractDate: date,
        contractDeliveryDate: "2027-02-15", styleNo: quoteId, companyNameSnapshot: "青禾制衣",
        customerNameSnapshot: "青禾服饰", brandNameSnapshot: "青禾", quantity: 1500,
        sourceHash: number, fetchedAt: date + "T11:00:00Z",
      },
      colors: [
        { sourceLineIdentity: "pink", colorName: "粉色", quantity: 1000, deliveryDate: null, sourceHash: "pink" },
        { sourceLineIdentity: "navy", colorName: "藏青*奶白", quantity: 500, deliveryDate: null, sourceHash: "navy" },
      ],
    });
    return salesOrder.id;
  }

  const orderId = await contract("DEMO-150");
  const selection = {
    kind: "quote", quoteId, revisionId,
    assignments: (await readPricingColors(pool, orderId)).map(color => ({
      colorId: color.id, priceVersionId: color.sourceLineIdentity === "pink" ? solid.id : stripe.id,
    })),
  };
  const preview = await previewOrderBusinessSource(pool, actor, orderId, selection);
  await adoptOrderBusinessSource(pool, actor, orderId, {
    selection, requestId: randomUUID(), expectedVersion: preview.version, fingerprint: preview.fingerprint,
    reason: "同一合同逐色采用不同方案",
  });
  const unpricedId = await contract("DEMO-150-B");
  return { quoteId, revisionId, orderId, unpricedId };
}
