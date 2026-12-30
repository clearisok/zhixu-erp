import assert from "node:assert/strict";
import test from "node:test";
import { createSyntheticQuoteFixture } from "../../../../server/integration/quote-fixture";
import { parseQuoteAuthority, validateQuoteAuthority, isEnabledServerRoute } from "../../authority/quote-authority";
import { createQuoteEditorPersistence } from "../quote-editor-persistence";
import type { QuoteServerEditorAdapter } from "../quote-server-editor-adapter";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { assertRuntimeBuildIdentity } from "../../../../server/build-identity";
import type { QuoteAttachmentController } from "../../model/quote-attachment-controller";
import { createServerQuoteAttachmentController } from "../../model/quote-attachment-controller";
import { createQuoteAttachmentClient, QuoteAttachmentServerError } from "../quote-attachment-client";
import { mergeAttachmentMirror } from "../quote-attachment-draft";
import { quoteServerClient } from "../quote-server-client";
import { quoteSnapshotFromBrowser } from "../../../../server/quotes/model";
import { createQuoteDraft, getDefaultRevision } from "../../model/quote-view-model";
import { applyCostSyncDecisions, createCostSyncCandidates } from "../../model/price-version-cost-sync";
import { confirmedCommercialTermsServerClient } from "../../../confirmed-commercial-terms/client";

test("compiled Quote authority and runtime must agree; malformed identity/illegal master combination reject", async () => {
  const directory = await mkdtemp(join(tmpdir(), "quote-authority-test-"));
  const identity = { gitCommit: "a".repeat(40), buildId: "synthetic", buildTime: "2026-10-08T10:00:00+08:00", masterSettingsAuthority: "server", identityMode: "session", quoteWriterMode: "writable", quoteAuthority: "server" };
  const environment = { ZHIXU_GIT_COMMIT: identity.gitCommit, ZHIXU_BUILD_ID: identity.buildId, ZHIXU_BUILD_TIME: identity.buildTime, NEXT_PUBLIC_ZHIXU_MASTER_SETTINGS_AUTHORITY: "server", ZHIXU_IDENTITY_MODE: "session", NEXT_PUBLIC_ZHIXU_QUOTE_AUTHORITY: "server" };
  try {
    await writeFile(join(directory, "build-info.json"), JSON.stringify(identity));
    assert.equal((await assertRuntimeBuildIdentity(directory, "server", environment)).quoteAuthority, "server");
    await assert.rejects(assertRuntimeBuildIdentity(directory, "server", { ...environment, NEXT_PUBLIC_ZHIXU_QUOTE_AUTHORITY: "browser" }));
    for (const quoteAuthority of [null, false, 0, "unknown"]) {
      await writeFile(join(directory, "build-info.json"), JSON.stringify({ ...identity, quoteAuthority }));
      await assert.rejects(assertRuntimeBuildIdentity(directory, "server", environment));
    }
    await writeFile(join(directory, "build-info.json"), JSON.stringify({ ...identity, masterSettingsAuthority: "browser" }));
    await assert.rejects(assertRuntimeBuildIdentity(directory, undefined, environment));
  } finally {
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep) && directory.includes("quote-authority-test-"));
    await rm(directory, { recursive: true, force: true });
  }
});

test("explicit Quote authority defaults Browser, rejects illegal combinations, isolates unsupported routes", () => {
  assert.equal(parseQuoteAuthority(), "browser");
  assert.equal(parseQuoteAuthority("server"), "server");
  assert.throws(() => parseQuoteAuthority("unknown"));
  assert.throws(() => validateQuoteAuthority("server", "browser", "writable"));
  assert.throws(() => validateQuoteAuthority("server", "server", "frozen"));
  validateQuoteAuthority("server", "server", "writable");
  const previous = process.env.NEXT_PUBLIC_ZHIXU_ORDER_READ;
  try {
    process.env.NEXT_PUBLIC_ZHIXU_ORDER_READ = "disabled";
    for (const path of ["/quote-center", "/quote-center/new", "/quote-center/detail", "/basic-settings/brands"]) assert.ok(isEnabledServerRoute(path));
    for (const path of ["/order-center", "/closing-center", "/closing-center/detail", "/production-scheduling", "/system-settings/data-management"]) assert.equal(isEnabledServerRoute(path), false);
    process.env.NEXT_PUBLIC_ZHIXU_ORDER_READ = "snapshot";
    for (const path of ["/order-center", "/production-scheduling", "/closing-center", "/closing-center/detail"]) assert.ok(isEnabledServerRoute(path));
    for (const path of ["/closing-center/unknown", "/system-settings/data-management"]) assert.equal(isEnabledServerRoute(path), false);
  } finally { if (previous === undefined) delete process.env.NEXT_PUBLIC_ZHIXU_ORDER_READ; else process.env.NEXT_PUBLIC_ZHIXU_ORDER_READ = previous; }
});

test("per-editor version advances after confirmed saves; concurrent writes rejected without Browser fallback", async () => {
  const quote = createSyntheticQuoteFixture("persistence-synthetic");
  let release!: () => void;
  const wait = new Promise<void>((done) => { release = done; });
  const versions: number[] = [];
  const adapter: QuoteServerEditorAdapter = {
    async load() { throw new Error("not used"); },
    async save(next, expectedVersion) { versions.push(expectedVersion); await wait; return { quote: structuredClone(next), expectedVersion: expectedVersion + 1 }; },
  };
  const persistence = createQuoteEditorPersistence({ quote, expectedVersion: 1 }, adapter);
  const first = persistence.save(quote);
  await assert.rejects(persistence.save(quote));
  release(); await first;
  assert.equal(persistence.getVersion(), 2);
  const revision = structuredClone(quote.revisions.find((r) => r.revisionId === quote.defaultRevisionId)!);
  revision.imageAttachmentIds = ["new-server-attachment"];
  persistence.acceptAttachment({ revision, attachments: [], version: 3 });
  assert.equal(persistence.getVersion(), 3);
  assert.equal(persistence.getBaseline().revisions.find((r) => r.revisionId === quote.defaultRevisionId)!.imageAttachmentIds[0], "new-server-attachment");
  await persistence.save(persistence.getBaseline());
  assert.deepEqual(versions, [1, 3]);
});

test("409/network failure keeps prior baseline/version and dirty draft; no automatic retry", async () => {
  const quote = createSyntheticQuoteFixture("persistence-conflict");
  let calls = 0;
  const adapter: QuoteServerEditorAdapter = {
    async load() { throw new Error("not used"); },
    async save() { calls++; throw Object.assign(new Error("Synthetic conflict"), { status: 409 }); },
  };
  const persistence = createQuoteEditorPersistence({ quote, expectedVersion: 7 }, adapter);
  const draft = structuredClone(quote);
  draft.revisions[0].baseInfo.note = "Unsaved synthetic draft";
  await assert.rejects(persistence.save(draft), { status: 409 });
  assert.deepEqual(persistence.getBaseline(), quote);
  assert.equal(persistence.getVersion(), 7);
  assert.equal(draft.revisions[0].baseInfo.note, "Unsaved synthetic draft");
  await assert.rejects(persistence.save(draft));
  assert.equal(calls, 1);
});

test("linked terms shares editor lock, binds Quote CAS, and does not advance aggregate baseline/version", async () => {
  const quote = createSyntheticQuoteFixture("linked-persistence");
  const revision = getDefaultRevision(quote), price = revision.priceVersions[0];
  let release!: () => void;
  const gate = new Promise<void>(done => { release = done; });
  let calls = 0;
  const persistence = createQuoteEditorPersistence({ quote, expectedVersion: 7 }, undefined, undefined, { ...confirmedCommercialTermsServerClient,
    async updateByQuote(quoteId, revisionId, priceVersionId, input) {
      calls++; assert.equal(input.expectedVersion, 0); assert.equal(input.expectedQuoteVersion, 7);
      assert.equal(input.confirmedLaborPrice, "1.23456789"); await gate;
      return { linkage: "linked", scope: "quote", quoteProvenance: { quoteId, revisionId, priceVersionId }, associatedSalesOrderIds: ["synthetic-order"], current: null, verifiedQuoteVersion: 7 };
    },
  });
  const write = persistence.linkedConfirmation({ revisionId: revision.revisionId, priceVersionId: price.id, expectedQuoteVersion: 7 }, { expectedVersion: 0, customerConfirmedPrice: "0", confirmedLaborPrice: "1.23456789", laborCurrency: "CNY" });
  await assert.rejects(persistence.save(quote));
  await assert.rejects(persistence.workflow({ action: "price.delete", revisionId: revision.revisionId, priceVersionId: price.id }));
  release(); await write;
  assert.equal(calls, 1); assert.equal(persistence.getVersion(), 7); assert.deepEqual(persistence.getBaseline(), quote);
});

test("linked conflict/unknown outcome preserves exact input and blocks replay; stale captured Quote CAS makes no request", async () => {
  for (const status of [409, 0]) {
    const quote = createSyntheticQuoteFixture(`linked-failure-${status}`);
    const revision = getDefaultRevision(quote), price = revision.priceVersions[0]; let calls = 0;
    const persistence = createQuoteEditorPersistence({ quote, expectedVersion: 7 }, undefined, undefined, { ...confirmedCommercialTermsServerClient,
      async updateByQuote() { calls++; throw Object.assign(new Error("Synthetic unknown result"), { status }); },
    });
    const target = { revisionId: revision.revisionId, priceVersionId: price.id, expectedQuoteVersion: 7 };
    const input = { expectedVersion: 3, customerConfirmedPrice: "0", confirmedLaborPrice: "1.23456789", laborCurrency: "CNY" as const };
    await assert.rejects(persistence.linkedConfirmation(target, input), { status });
    assert.deepEqual(input, { expectedVersion: 3, customerConfirmedPrice: "0", confirmedLaborPrice: "1.23456789", laborCurrency: "CNY" });
    await assert.rejects(persistence.linkedConfirmation(target, input));
    assert.equal(calls, 1); assert.equal(persistence.getVersion(), 7); assert.deepEqual(persistence.getBaseline(), quote);
    const stale = createQuoteEditorPersistence({ quote, expectedVersion: 8 }, undefined, undefined, { ...confirmedCommercialTermsServerClient, async updateByQuote() { calls++; throw new Error("must not call"); } });
    await assert.rejects(stale.linkedConfirmation(target, input)); assert.equal(calls, 1);
  }
});

test("attachment/aggregate share the write lock; uncertain attachment failure preserves baseline and blocks retry", async () => {
  const quote = createSyntheticQuoteFixture("persistence-attachment-lock");
  let release!: () => void;
  const wait = new Promise<void>(done => { release = done; });
  const versions: number[] = [];
  const persistence = createQuoteEditorPersistence({ quote, expectedVersion: 1 }, {
    async load() { throw new Error("not used"); },
    async save(next, expectedVersion) { versions.push(expectedVersion); return { quote: structuredClone(next), expectedVersion: expectedVersion + 1 }; },
  });
  let unlinkCalls = 0;
  const raw: QuoteAttachmentController = {
    mode: "server", load: async () => [], get: async () => null, blob: async () => null, canRename: () => true,
    upload: async () => { throw new Error("not used"); }, rename: async () => { throw new Error("not used"); },
    async style(revision) {
      await wait;
      const snapshot = { revision: { ...revision, styleImageAttachmentId: null }, attachments: [], version: 2 };
      persistence.acceptAttachment(snapshot);
      return snapshot;
    },
    async unlink() { unlinkCalls++; throw new Error("Synthetic transport outcome unknown"); },
  };
  const controller = persistence.coordinate(raw);
  const command = controller.style(quote.revisions[0], null);
  await assert.rejects(persistence.save(quote));
  release(); await command;
  assert.equal(persistence.getVersion(), 2);
  await persistence.save(persistence.getBaseline());
  assert.deepEqual(versions, [2]);
  const before = persistence.getBaseline();
  await assert.rejects(controller.unlink(quote.revisions[0], "synthetic-id"));
  assert.equal(persistence.getVersion(), 3);
  assert.deepEqual(persistence.getBaseline(), before);
  await assert.rejects(persistence.save(quote));
  await assert.rejects(controller.unlink(quote.revisions[0], "synthetic-id"));
  assert.equal(unlinkCalls, 1);
  assert.deepEqual(versions, [2]);
});

test("version commands share save/attachment lock, use latest confirmed version and block after uncertainty", async () => {
  const quote = createSyntheticQuoteFixture("version-write-lock");
  let release!: () => void;
  const wait = new Promise<void>(done => { release = done; });
  const versions: number[] = [];
  let calls = 0;
  const persistence = createQuoteEditorPersistence({ quote, expectedVersion: 4 }, {
    async load() { throw new Error("not used"); },
    async save(next, expectedVersion) { return { quote: next, expectedVersion: expectedVersion + 1 }; },
  }, { ...quoteServerClient, async versionWorkflow(_id, command) {
    calls++; versions.push(command.expectedVersion);
    if (calls > 1) throw new Error("Uncertain transport outcome");
    await wait;
    return { quote: quoteSnapshotFromBrowser(quote), version: command.expectedVersion + 1 };
  } });
  await persistence.save(quote);
  const command = { action: "revision.create" as const, sourceRevisionId: quote.defaultRevisionId, reason: "其他" as const, note: "" };
  const pending = persistence.workflow(command);
  await assert.rejects(persistence.workflow(command));
  await assert.rejects(persistence.save(quote));
  const reject = async () => { throw new Error("must not be called"); };
  const raw: QuoteAttachmentController = { mode: "server", style: reject, load: reject, get: reject, blob: reject, upload: reject, rename: reject, unlink: reject, canRename: () => false };
  await assert.rejects(persistence.coordinate(raw).style(quote.revisions[0], null));
  release(); await pending;
  assert.equal(persistence.getVersion(), 6);
  const before = persistence.getBaseline();
  await assert.rejects(persistence.workflow(command));
  await assert.rejects(persistence.workflow(command));
  await assert.rejects(persistence.save(quote));
  assert.equal(calls, 2); assert.deepEqual(versions, [5, 6]);
  assert.equal(persistence.getVersion(), 6); assert.deepEqual(persistence.getBaseline(), before);
});

function syncDraft(scope: "all" | "current") {
  const quote = createSyntheticQuoteFixture("sync-persistence");
  const baseline = getDefaultRevision(quote);
  baseline.priceVersions.forEach(p => { p.fabrics = [{ ...p.fabrics[0], unitPrice: 10, independentFields: undefined }]; });
  const changed = structuredClone(baseline); changed.priceVersions[0].fabrics[0].unitPrice = 22;
  const candidates = createCostSyncCandidates(baseline, changed, changed.priceVersions[0].id);
  const applied = applyCostSyncDecisions(changed, candidates, Object.fromEntries(candidates.map(c => [c.id, { scope, selectedVersionIds: [c.sourcePriceVersionId] }])));
  return { quote, draft: { ...quote, revisions: quote.revisions.map(r => r.revisionId === baseline.revisionId ? applied.revision : r) } };
}
for (const scope of ["all", "current"] as const) for (const failure of ["409", "network"] as const) test(`applied cost-sync ${scope} draft survives ${failure}; baseline/version stay blocked`, async () => {
  const { quote, draft } = syncDraft(scope);
  let calls = 0, commands = 0;
  const persistence = createQuoteEditorPersistence({ quote, expectedVersion: 7 }, {
    async load() { throw new Error("not used"); },
    async save(value, version) {
      calls++; assert.equal(version, 7);
      assert.deepEqual(getDefaultRevision(value).priceVersions.map(p => p.fabrics[0].unitPrice), scope === "all" ? [22, 22] : [22, 10]);
      throw failure === "409" ? Object.assign(new Error("Synthetic conflict"), { status: 409 }) : new Error("Synthetic transport uncertainty");
    },
  }, { ...quoteServerClient, async versionWorkflow() { commands++; throw new Error("must not run"); } });
  await assert.rejects(persistence.save(draft));
  assert.equal(persistence.getVersion(), 7); assert.deepEqual(persistence.getBaseline(), quote);
  assert.deepEqual(getDefaultRevision(draft).priceVersions.map(p => p.fabrics[0].unitPrice), scope === "all" ? [22, 22] : [22, 10]);
  if (scope === "current") assert.ok(getDefaultRevision(draft).priceVersions[0].fabrics[0].independentFields?.includes("unitPrice"));
  await assert.rejects(persistence.save(draft));
  await assert.rejects(persistence.workflow({ action: "revision.create", sourceRevisionId: quote.defaultRevisionId, reason: "其他", note: "" }));
  assert.equal(calls, 1); assert.equal(commands, 0);
});
test("successful cost-sync advances version and adopts the authoritative Server baseline", async () => {
  const { quote, draft } = syncDraft("all");
  const response = structuredClone(draft); getDefaultRevision(response).baseInfo.note = "Server response";
  const persistence = createQuoteEditorPersistence({ quote, expectedVersion: 7 }, {
    async load() { throw new Error("not used"); },
    async save() { return { quote: response, expectedVersion: 8 }; },
  });
  const saved = await persistence.save(draft);
  assert.equal(saved.expectedVersion, 8); assert.equal(persistence.getVersion(), 8);
  assert.deepEqual(persistence.getBaseline(), response);
});

for (const completed of [0, 1]) test(`known upload rejection after ${completed} commits preserves draft, mirrors and confirmed CAS; explicit save remains usable`, async () => {
  const quote = createQuoteDraft("rejected-attachment", "QT-REJECTED", "2026-12-02");
  let draft = structuredClone(quote);
  getDefaultRevision(draft).baseInfo.styleName = "Unsaved name survives rejection";
  const persistence = createQuoteEditorPersistence({ quote, expectedVersion: 7 }, {
    async load() { throw new Error("must not reload"); },
    async save(next, version) { assert.equal(version, 7 + completed); return { quote: next, expectedVersion: version + 1 }; },
  });
  let calls = 0;
  const rows: import("../quote-attachment-client").ServerAttachment[] = [];
  const client = { list: async () => rows, upload: async () => {
    calls++;
    if (calls > completed) throw new QuoteAttachmentServerError(415, "unsupported_attachment_type");
    const row = { id: "00000000-0000-4000-8000-000000000001", kind: "file" as const, name: "first.prj", originalName: "first.prj",
      size: 1, mimeType: "application/octet-stream", sha256: "a".repeat(64), createdAt: "2026-12-02", createdBy: "test", position: 0, isStyleImage: false };
    rows.push(row);
    return { attachment: row, version: 8, replayed: false };
  } } as unknown as ReturnType<typeof createQuoteAttachmentClient>;
  const revisionId = quote.defaultRevisionId;
  const controller = persistence.coordinate(createServerQuoteAttachmentController({ quoteId: quote.id, revisionId,
    getVersion: persistence.getVersion, client, isSharedWithHistorical: () => false,
    onCommitted: snapshot => { persistence.acceptAttachment(snapshot); draft = mergeAttachmentMirror(draft, revisionId, snapshot); } }));
  await assert.rejects(controller.upload(getDefaultRevision(draft), Array.from({ length: completed + 1 }, () => new File(["x"], "test.prj")), "file", "", () => undefined));
  assert.equal(calls, completed + 1, "no automatic retry");
  assert.equal(persistence.getVersion(), 7 + completed);
  assert.equal(getDefaultRevision(persistence.getBaseline()).fileAttachmentIds.length, completed);
  assert.notEqual(getDefaultRevision(persistence.getBaseline()).baseInfo.styleName, getDefaultRevision(draft).baseInfo.styleName);
  assert.equal(getDefaultRevision(draft).baseInfo.styleName, "Unsaved name survives rejection");
  await persistence.save(draft);
  assert.equal(persistence.getVersion(), 8 + completed);
  assert.equal(calls, completed + 1);
});

test("草稿恢复只在写入失败并阻断后读取，核对与接受均不写入，下次显式保存使用核对后的版本", async () => {
  const quote = createQuoteDraft("review-draft", "QT-REVIEW", "2026-12-28");
  const draft = structuredClone(quote);
  getDefaultRevision(draft).baseInfo.note = "我的备注";
  const response = { quote: structuredClone(quote), expectedVersion: 10 };
  getDefaultRevision(response.quote).fileAttachmentIds = ["server-file"];
  const expected = structuredClone(response);
  const writes: number[] = [], reads: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>(done => { release = done; });
  const persistence = createQuoteEditorPersistence({ quote, expectedVersion: 7 }, {
    async load(id) { reads.push(id); return response; },
    async save(value, version) {
      writes.push(version);
      if (writes.length === 1) { await gate; throw new Error("模拟版本冲突"); }
      return { quote: value, expectedVersion: version + 1 };
    },
  });
  await assert.rejects(persistence.readRecovery(), /没有待核对/);
  const pending = persistence.save(draft);
  await assert.rejects(persistence.readRecovery(), /没有待核对/);
  release();
  await assert.rejects(pending, /模拟版本冲突/);
  assert.deepEqual(reads, []);
  const review = await persistence.readRecovery();
  assert.deepEqual(reads, [quote.id]);
  assert.deepEqual(review.base, quote);
  assert.deepEqual(review.latest, expected);
  getDefaultRevision(review.base).baseInfo.note = "修改比较副本";
  getDefaultRevision(review.latest.quote).fileAttachmentIds.push("not-saved");
  review.latest.expectedVersion = 77;
  getDefaultRevision(response.quote).fileAttachmentIds = [];
  response.expectedVersion = 88;
  await assert.rejects(persistence.save(draft), /待核对/);
  assert.equal(persistence.getVersion(), 7);
  assert.deepEqual(persistence.getBaseline(), quote);
  review.accept();
  assert.deepEqual(persistence.getBaseline(), expected.quote);
  assert.equal(persistence.getVersion(), expected.expectedVersion);
  assert.throws(review.accept, /过期/);
  await assert.rejects(persistence.readRecovery(), /没有待核对/);
  assert.deepEqual(reads, [quote.id]);
  assert.deepEqual(writes, [7]);
  const restored = persistence.getBaseline();
  getDefaultRevision(restored).baseInfo.note = getDefaultRevision(draft).baseInfo.note;
  await persistence.save(restored);
  assert.deepEqual(writes, [7, 10]);
  assert.equal(persistence.getVersion(), 11);
  assert.deepEqual(persistence.getBaseline(), restored);
});

test("重读立即作废先前核对结果，较早请求晚到时也不能解锁或覆盖最新选择", async () => {
  const quote = createQuoteDraft("review-race", "QT-RACE", "2026-12-28");
  let release!: () => void;
  const gate = new Promise<void>(done => { release = done; });
  let reads = 0, writes = 0;
  const persistence = createQuoteEditorPersistence({ quote, expectedVersion: 2 }, {
    async load() {
      const attempt = ++reads;
      if (attempt === 2) await gate;
      return { quote, expectedVersion: 2 + attempt };
    },
    async save() { writes++; throw new Error("写入结果未知"); },
  });
  await assert.rejects(persistence.save(quote), /写入结果未知/);
  const first = await persistence.readRecovery();
  const delayed = persistence.readRecovery();
  assert.throws(first.accept, /过期/);
  await assert.rejects(persistence.save(quote), /待核对/);
  const latest = await persistence.readRecovery();
  release();
  await assert.rejects(delayed, /报价版本或可见范围已变化/);
  assert.equal(persistence.getVersion(), 2);
  await assert.rejects(persistence.save(quote), /待核对/);
  latest.accept();
  assert.equal(persistence.getVersion(), 5);
  assert.throws(first.accept, /过期/);
  assert.equal(writes, 1);
});

test("核对失败、报价身份不符、可见范围变化或版本无效时保持阻断，同版重读成功仍需显式接受", async () => {
  const quote = createQuoteDraft("review-scope", "QT-SCOPE", "2026-12-28");
  const initial = { quote, expectedVersion: 7 };
  type Record = Awaited<ReturnType<QuoteServerEditorAdapter["load"]>>;
  const restricted: Record = { quote: structuredClone(quote), expectedVersion: 7, estimateVisibility: "restricted" };
  delete restricted.quote.activeEstimateCost;
  delete restricted.quote.estimateCostHistory;
  let result: Record | undefined;
  let writes = 0;
  const adapter: QuoteServerEditorAdapter = {
    async load() { if (!result) throw new Error("网络中断"); return result; },
    async save() { writes++; throw new Error("未获回执"); },
  };
  for (const [start, differentScope] of [[initial, restricted], [restricted, initial]] as const) {
    const persistence = createQuoteEditorPersistence(start, adapter);
    await assert.rejects(persistence.save(start.quote), /未获回执/);
    result = undefined;
    await assert.rejects(persistence.readRecovery(), /网络中断/);
    for (result of [
      differentScope, { ...start, quote: { ...start.quote, id: "different-quote" } },
      ...[6, 7.1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1].map(expectedVersion => ({ ...start, expectedVersion })),
    ]) {
      await assert.rejects(persistence.readRecovery(), /报价版本或可见范围已变化/);
      await assert.rejects(persistence.save(start.quote), /待核对/);
      assert.deepEqual(persistence.getBaseline(), start.quote);
      assert.equal(persistence.getVersion(), 7);
    }
    result = start;
    const review = await persistence.readRecovery();
    await assert.rejects(persistence.save(start.quote), /待核对/);
    review.accept();
    assert.equal(persistence.getVersion(), 7);
    assert.equal(persistence.canReadEstimate(), start === initial);
    assert.deepEqual(persistence.getBaseline(), start.quote);
    await assert.rejects(persistence.readRecovery(), /没有待核对/);
  }
  assert.equal(writes, 2);
});

test("附件回执更新基线后，不能接受基于旧附件状态的核对结果", async () => {
  const quote = createQuoteDraft("review-attachment", "QT-ATTACHMENT", "2026-12-28");
  const persistence = createQuoteEditorPersistence({ quote, expectedVersion: 4 }, {
    async load() { return { quote, expectedVersion: 5 }; },
    async save() { throw new Error("网络中断"); },
  });
  await assert.rejects(persistence.save(quote), /网络中断/);
  const review = await persistence.readRecovery();
  const revision = { ...getDefaultRevision(quote), fileAttachmentIds: ["confirmed-file"] };
  persistence.acceptAttachment({ revision, attachments: [], version: 5 });
  assert.throws(review.accept, /过期/);
  assert.deepEqual(getDefaultRevision(persistence.getBaseline()).fileAttachmentIds, ["confirmed-file"]);
  assert.equal(persistence.getVersion(), 5);
  await assert.rejects(persistence.save(quote), /待核对/);
});

test("已明确拒绝且可修正的保存错误不开放核对，也不阻断修正后的正常提交", async () => {
  const { QuoteServerError } = await import("../quote-server-client");
  const quote = createQuoteDraft("review-correctable", "QT-CORRECT", "2026-12-28");
  const writes: number[] = [];
  const persistence = createQuoteEditorPersistence({ quote, expectedVersion: 4 }, {
    async load() { throw new Error("不应读取"); },
    async save(value, version) {
      writes.push(version);
      if (writes.length === 1) throw new QuoteServerError(400, "trim_usage_required", "请填写辅料用量");
      return { quote: value, expectedVersion: version + 1 };
    },
  });
  await assert.rejects(persistence.save(quote), /请填写辅料用量/);
  await assert.rejects(persistence.readRecovery(), /没有待核对/);
  await persistence.save(quote);
  assert.deepEqual(writes, [4, 4]);
  assert.equal(persistence.getVersion(), 5);
});
