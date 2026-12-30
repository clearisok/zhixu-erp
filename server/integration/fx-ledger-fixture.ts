import { fxEvent } from "../quotes/fx.js";
import { readOrderCommercialState } from "../sales-orders/commercial-version-service.js";
import type { FxSearch, FxDraft, FxPreviewV5, FxReview, FxSave } from "../../features/quote-center/model/fx-ledger.js";
import type { TestContext } from "node:test";
import { readPricingColors } from "../sales-orders/color-commercial.js";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import pg from "pg";
import { startDisposablePostgres } from "./postgres-container.js";
import { runMigrations } from "../db/migration-runner.js";
import { synchronizePermissionCatalog, permissionsForUser } from "../auth/permissions.js";
import { PERMISSION_KEYS } from "../../features/permissions/model/permissions.js";
import type { TrustedIdentity } from "../auth/session.js";
import { createSyntheticQuoteFixture } from "./quote-fixture.js";
import { createTrustedQuoteService } from "../quotes/service.js";
import { createQuoteRepository } from "../quotes/repository.js";
import { quoteSnapshotFromBrowser } from "../quotes/model.js";
import { createAinuokeSalesOrder } from "../sales-orders/service.js";
import { previewOrderBusinessSource, adoptOrderBusinessSource } from "../sales-orders/business-source-service.js";

export async function ledgerFixture(t: TestContext, options: { unconfirmed?: boolean; domestic?: boolean } = {}) {
  process.env.WEAVEOPS_FX_LEDGER = "1";
  t.after(() => {
    delete process.env.WEAVEOPS_FX_LEDGER;
  });
  const db = await startDisposablePostgres(),
    pool = new pg.Pool({ connectionString: await db.createDatabase("quote_workspace") });
  t.after(async () => {
    await pool.end();
    await db.stop();
  });
  await runMigrations(pool, resolve("database/migrations"));
  await synchronizePermissionCatalog(pool);
  await pool.query("INSERT INTO app_roles(id,name) VALUES('price-test','Synthetic')");
  for (const p of PERMISSION_KEYS) await pool.query("INSERT INTO app_role_permissions VALUES('price-test',$1)", [p]);
  const u = (
    await pool.query(
      "INSERT INTO app_users(username,password_hash,display_name,role) VALUES('price-test','unused','Synthetic','viewer') RETURNING id::text,public_id::text",
    )
  ).rows[0];
  await pool.query("INSERT INTO app_user_roles VALUES($1,'price-test')", [u.id]);
  const actor: TrustedIdentity = {
    internalUserId: u.id,
    userId: u.public_id,
    username: "price-test",
    userName: "Synthetic",
    permissions: await permissionsForUser(pool, u.id),
  };
  await pool.query(
    "INSERT INTO quote_master_brands(id,name,normalized_name,status,default_usd_cny_rate) VALUES('missing-brand','Synthetic','synthetic','active',6.7)",
  );
  const q = createSyntheticQuoteFixture("fx-sample");
  for (const r of q.revisions) {
    r.imageAttachmentIds = [];
    r.fileAttachmentIds = [];
    r.styleImageAttachmentId = null;
    r.baseInfo.quoteStyleNo = "sample";
    r.baseInfo.styleName = "test";
    for (const pv of r.priceVersions) {
      pv.quantity = r === q.revisions[0] ? 9000 : 100;
      pv.fabrics = [];
      pv.trims = [];
      pv.labor.value = 2;
      pv.pricingParameters.laborCurrency = "USD";
      pv.pricingParameters.usdCnyRate = 6.7;
      pv.otherCosts[0].amount = 14.9;
      pv.confirmation = {
        quotedGarmentPrice: 30,
        confirmedGarmentPrice: r === q.revisions[0] ? 32.6 : 29,
        quotedLaborPrice: 2,
        confirmedLaborPrice: 2,
        note: "original",
        confirmedAt: "2026-10-02T01:00:00Z",
      };
    }
  }
  const r = q.revisions[1],
    pv = r.priceVersions[0];

  if (options.unconfirmed) for (const plan of r.priceVersions) plan.confirmation = null;
  if (options.domestic) {
    pv.pricingParameters.laborCurrency = "CNY";
    pv.pricingParameters.usdCnyRate = null;
  }
  const repo = createQuoteRepository(pool);
  await repo.create(quoteSnapshotFromBrowser(q));
  let n = 0;
  const order = async (
    revision: { revisionId: string; priceVersions: { id: string }[] } = r,
    black = 40,
    white = 60,
    planIndex: number | "split" = 0,
    day: string | null = "2026-12-01",
    adopt = true,
    quoteId = q.id,
  ) => {
    const i = ++n;
    const id = (
      await createAinuokeSalesOrder(pool, actor, {
        source: {
          sourceId: "PRICE-" + i,
          sourceRowIdentity: "ROW-" + i,
          salesContractNo: "SYN-PRICE-" + i,
          insideOrderNo: "IN-" + i,
          lifecycleStatusRaw: "生效",
          contractDate: "2026-10-01",
          contractDeliveryDate: day,
          styleNo: "Synthetic",
          companyNameSnapshot: "Synthetic",
          customerNameSnapshot: "Synthetic",
          brandNameSnapshot: "Synthetic",
          quantity: black + white,
          sourceHash: "HASH-" + i,
          fetchedAt: "2026-10-17T00:00:00Z",
        },
        colors: [
          { sourceLineIdentity: "black", colorName: "Black", quantity: black, deliveryDate: null, sourceHash: "black" },
          { sourceLineIdentity: "white", colorName: "White", quantity: white, deliveryDate: null, sourceHash: "white" },
        ],
      })
    ).salesOrder.id;
    if (!adopt) return id;
    const plans =
      planIndex === "split"
        ? {
            assignments: (await readPricingColors(pool, id)).map((color) => ({
              colorId: color.id,
              priceVersionId: revision.priceVersions[color.colorName === "White" ? 1 : 0].id,
            })),
          }
        : { priceVersionId: revision.priceVersions[planIndex].id };
    const selection = { kind: "quote", quoteId, revisionId: revision.revisionId, ...plans },
      p = await previewOrderBusinessSource(pool, actor, id, selection);
    await adoptOrderBusinessSource(pool, actor, id, {
      selection,
      requestId: randomUUID(),
      expectedVersion: 0,
      fingerprint: p.fingerprint,
      reason: "Synthetic basis",
    });
    return id;
  };

  return { pool, actor, repo, q, r, pv, order };
}

export function confirmFixturePlan(
  { pool, actor, q, r }: Awaited<ReturnType<typeof ledgerFixture>>,
  expectedVersion: number,
  plan = 0,
  amount = "29",
) {
  return createTrustedQuoteService(pool).confirmationWorkflow(actor, q.id, {
    action: "confirmation.save", lockExceptionReason: "演示已核价，其他方案按原资料锁定",
    expectedVersion,
    revisionId: r.revisionId,
    priceVersionId: r.priceVersions[plan].id,
    confirmedLaborPrice: "2",
    confirmedGarmentPrice: amount,
    note: "Synthetic confirmation",
  });
}

export function ledgerOperations({ pool, actor, q, r, pv }: Awaited<ReturnType<typeof ledgerFixture>>) {
  const run = <T>(action: string, data: Record<string, unknown> = {}) =>
    fxEvent(pool, actor, { action: "v5." + action, ...data }) as Promise<T>;
  const options = () => run<FxSearch>("search", { brandIds: ["missing-brand"], term: "sample" });
  const draft = async (rate: string, startsOn: string, confirmed: string, revision = r, price = pv) => {
    const o = (await options()).items.find(
      (x) => x.revisionId === revision.revisionId && x.priceVersionId === price.id,
    )!;
    const value: FxDraft = {
      id: randomUUID(),
      version: 0,
      shortReason: "客户议价",
      reason: "Customer amendment",
      rate,
      startsOn,
      lines: [
        {
          quoteId: q.id,
          revisionId: o.revisionId,
          priceVersionId: o.priceVersionId,
          version: o.version,
          brandVersion: o.brandVersion,
          previousId: o.previous.id,
          originHash: o.originHash,
          delta: "0.45",
          confirmed,
          confirmedOn: "2026-10-01",
          evidence: "Agreement No. 5",
          ack: true,
        },
      ],
    };
    return value;
  };
  const preview = (draft: FxDraft) => run<FxPreviewV5>("preview", { draft });
  const review = (orderId: string) => run<FxReview>("review", { orderId });
  const decide = async (orderId: string, kind: string) =>
    run<FxSave>("decide", {
      orderId,
      kind,
      quoteId: q.id,
      fingerprint: (await review(orderId)).fingerprint,
      requestId: randomUUID(),
      reason: "Reviewed",
    });
  const publish = async (draft: FxDraft, selected: string[]) =>
    run<FxSave>("publish", {
      draft,
      selected,
      fingerprint: (await preview(draft)).fingerprint,
      requestId: randomUUID(),
    });
  const line = async (id: string) => (await readOrderCommercialState(pool, id)).current!.lines!;

  return { run, options, draft, preview, review, decide, publish, line };
}
