import test from "node:test";
import assert from "node:assert/strict";
import { ledgerFixture, ledgerOperations } from "./fx-ledger-fixture.js";
import { createTrustedQuoteService } from "../quotes/service.js";
import { createQuoteMasterService } from "../quote-masters/service.js";
import { shanghaiToday } from "../../features/quote-center/model/fx-ledger.js";

test("a quick quote selects the dated brand policy on first save without rewriting prior drafts", async (t) => {
  const f = await ledgerFixture(t);
  const { draft, publish } = ledgerOperations(f);
  const { actor, pool, repo } = f;
  const service = createTrustedQuoteService(pool);
  const masters = createQuoteMasterService(pool);
  const fresh = async () => {
    const created = await service.createRuntimeDraft(actor);
    return (await repo.getById(created.quote.id))!.quote;
  };
  const day = shanghaiToday(),
    yesterday = new Date(Date.parse(day) - 86400000).toISOString().slice(0, 10);
  const brandId = "missing-brand";
  const selected = (q: Awaited<ReturnType<typeof fresh>>, value: string) => {
    const r = q.revisions[0];
    r.baseInfo.brandId = brandId;
    r.baseInfo.brandName = "Synthetic";
    r.priceVersions[0].pricingParameters.usdCnyRate = value;
    return q;
  };
  const saved = async (id: string) =>
    (
      await pool.query(
        "SELECT quote_version AS v,quote_day::text AS day,policy_seq::text AS seq,actual_rate::text AS rate,override_reason AS reason FROM quote_fx_defaults WHERE quote_id=$1 ORDER BY quote_version",
        [id],
      )
    ).rows;
  const old = selected(await fresh(), "6.7");
  await service.saveAggregate(actor, old, 1);
  await publish(await draft("6.50", "2027-01-01", "28.55"), []);
  const policy = await masters.resolveDefaults(brandId, undefined, day);
  assert.equal(policy.usdCnyRate, "6.5");
  const q = selected(await fresh(), policy.usdCnyRate);
  await service.saveAggregate(actor, q, 1);
  const initial = await saved(q.id);
  assert.equal(initial.length, 1);
  assert.deepEqual(initial[0], { v: 2, day, seq: "1", rate: "6.5", reason: null });
  const back = selected(await fresh(), "6.7");
  back.revisions[0].baseInfo.quoteDate = yesterday;
  await assert.rejects(masters.resolveDefaults(brandId, undefined, yesterday), { code: "fx_missing_policy" });
  await assert.rejects(service.saveAggregate(actor, back, 1), { code: "fx_default_changed" });
  back.revisions[0].baseInfo.note = "Signed historical basis";
  await service.saveAggregate(actor, back, 1);
  assert.deepEqual(await saved(back.id), [
    { v: 2, day: yesterday, seq: null, rate: "6.7", reason: "Signed historical basis" },
  ]);
  const stale = selected(await fresh(), "6.5");
  await publish(await draft("6.3", "2027-02-01", "28.1"), []);
  await assert.rejects(service.saveAggregate(actor, stale, 1), { code: "fx_default_changed" });
  assert.equal((await repo.getById(stale.id))!.version, 1);
  assert.equal((await saved(stale.id)).length, 0);
  stale.revisions[0].baseInfo.note = "Customer agreed to use 6.5";
  await service.saveAggregate(actor, stale, 1);
  assert.deepEqual(await saved(stale.id), [{ v: 2, day, seq: "2", rate: "6.5", reason: "Customer agreed to use 6.5" }]);
  for (const existing of [old, q]) {
    const stored = (await repo.getById(existing.id))!.quote;
    stored.revisions[0].baseInfo.styleName = "untouched rate";
    await service.saveAggregate(actor, stored, 2);
    const unchanged = (await repo.getById(existing.id))!.quote;
    assert.equal(
      unchanged.revisions[0].priceVersions[0].pricingParameters.usdCnyRate,
      existing.revisions[0].priceVersions[0].pricingParameters.usdCnyRate,
    );
  }
  assert.deepEqual(await saved(old.id), []);
  assert.deepEqual(await saved(q.id), initial);
});
