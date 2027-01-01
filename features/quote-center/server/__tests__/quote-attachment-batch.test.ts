import assert from "node:assert/strict";
import test from "node:test";
import { createServerQuoteAttachmentController, PartialAttachmentBatchError } from "../../model/quote-attachment-controller";
import { createQuoteDraft, getDefaultRevision } from "../../model/quote-view-model";
import { quoteAttachmentClient, QuoteAttachmentServerError, QuoteAttachmentTransportError, type ServerAttachment } from "../quote-attachment-client";
import { createQuoteEditorPersistence } from "../quote-editor-persistence";

function batch(error: Error, phase: "upload" | "refresh" = "upload") {
  const quote = createQuoteDraft("batch", "QT-1", "2026-12-28");
  const revision = getDefaultRevision(quote);
  const persistence = createQuoteEditorPersistence({ quote, expectedVersion: 1 });
  const calls: [string, number, string][] = [];
  const rows: ServerAttachment[] = [];
  const rejected: [number, string][] = [];
  const progress: number[] = [];
  const starts: number[] = [];
  const controller = persistence.coordinate(createServerQuoteAttachmentController({
    quoteId: quote.id, revisionId: revision.revisionId,
    getVersion: persistence.getVersion, onCommitted: persistence.acceptAttachment,
    isSharedWithHistorical: () => false,
    client: {
      ...quoteAttachmentClient,
      async list() {
        if (calls.length === 2 && phase === "refresh") throw error;
        return rows;
      },
      async upload(_q, _r, version, file, kind, token) {
        calls.push([token, version, await file.text()]);
        if (calls.length === 2 && phase === "upload") throw error;
        const attachment = { id: token, name: file.name, originalName: file.name, kind,
          mimeType: file.type, size: file.size, sha256: "hash", createdAt: "2026-12-28", createdBy: "test",
          position: rows.length, isStyleImage: rows.length === 0 };
        rows.push(attachment);
        return { version: version + 1, attachment, replayed: false };
      },
    },
  }));
  // Distinct uploads may share a name. Retry by request identity, never by name.
  const files = ["a", "b", "c"].map(data => new File([data], "photo.png", { type: "image/png" }));
  const upload = (indices: number[]) => controller.upload(getDefaultRevision(persistence.getBaseline()),
    indices.map(i => files[i]), "image", "test", snapshot => progress.push(snapshot.version!), {
      tokens: indices.map(i => "token-" + i),
      onStart: i => starts.push(indices[i]),
      onRejected: (i, message) => rejected.push([indices[i], message]),
    });
  return { upload, calls, starts, rejected, progress, persistence };
}

test("a rejected file leaves the version intact, later files upload and a targeted retry reuses its token", async () => {
  const run = batch(new QuoteAttachmentServerError(415, "invalid_image_signature"));
  assert.equal(await run.upload([0, 1, 2]), 2);
  assert.deepEqual(run.rejected.map(([i]) => i), [1]);
  assert.match(run.rejected[0][1], /图片/);
  assert.equal(await run.upload([1]), 1);
  assert.deepEqual(run.starts, [0, 1, 2, 1]);
  assert.deepEqual(run.calls, [["token-0", 1, "a"], ["token-1", 2, "b"], ["token-2", 2, "c"], ["token-1", 3, "b"]]);
  assert.deepEqual(run.progress, [2, 3, 4]);
  assert.deepEqual(getDefaultRevision(run.persistence.getBaseline()).imageAttachmentIds, ["token-0", "token-2", "token-1"]);
});

test("unknown outcomes and failed refreshes stop the batch and block both a retry and the unsent tail", async () => {
  for (const [error, phase] of [
    [new QuoteAttachmentTransportError(), "upload"],
    [new QuoteAttachmentServerError(409, "quote_version_conflict"), "upload"],
    [new QuoteAttachmentServerError(503, "attachment_commit_ambiguous_check_status"), "upload"],
    [new QuoteAttachmentServerError(415, "invalid_image_signature"), "refresh"],
  ] as const) {
    const run = batch(error, phase);
    await assert.rejects(run.upload([0, 1, 2]), (failure: unknown) => failure instanceof PartialAttachmentBatchError
      && failure.completed === 1 && failure.phase === phase && failure.needsReconciliation);
    await assert.rejects(run.upload([1]));
    await assert.rejects(run.upload([2]));
    assert.deepEqual(run.starts, [0, 1]);
    assert.deepEqual(run.rejected, []);
    assert.deepEqual(run.progress, [2]);
    assert.deepEqual(run.calls, [["token-0", 1, "a"], ["token-1", 2, "b"]]);
    assert.equal(run.persistence.getVersion(), 2);
  }
});
