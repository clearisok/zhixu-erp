import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { parseDraft } from "./registry.js";

function draft() {
  return {
    id: randomUUID(),
    version: 0,
    rate: "6.50",
    startsOn: "2027-01-01",
    reason: "冬季交期重新确认",
    lines: [{
      quoteId: "sample",
      revisionId: "rev",
      priceVersionId: "plan",
      version: 1,
      brandVersion: 1,
      previousId: "base",
      originHash: "fixture",
      delta: "0.30",
      confirmed: "30.20",
      confirmedOn: "2026-12-01",
      evidence: "Synthetic receipt",
      ack: true,
    }],
  };
}

test("FX short reason is normalized separately from the full reason and confirmation evidence", () => {
  const input = { ...draft(), shortReason: "  大货 e\u0301价  " };
  const parsed = parseDraft(input, true);
  assert.equal(parsed.shortReason, "大货 é价");
  assert.equal(parsed.reason, input.reason);
  assert.equal(parsed.lines[0].evidence, input.lines[0].evidence);
  assert.equal(input.shortReason, "  大货 e\u0301价  ");
  assert.equal(input.rate, "6.50");
  assert.equal(parseDraft({ ...input, reason: "", shortReason: "涨" }, true).shortReason, "涨");
  assert.throws(() => parseDraft({ ...input, reason: "长".repeat(1001) }, true), /格式错误/);
});

test("legacy and unfinished drafts can be resumed but need an explicit valid reason to preview or publish", () => {
  const legacy = draft();
  assert.equal(parseDraft(legacy, false).shortReason, undefined);
  assert.throws(() => parseDraft(legacy, true), /调价原因/);
  for (const shortReason of ["", "   ", "大货批量让利", "a\u200Bb", "含\n换行"]) {
    const input = { ...legacy, shortReason };
    assert.equal(parseDraft(input, false).shortReason, shortReason);
    assert.throws(() => parseDraft(input, true), /调价原因/);
  }
  for (const shortReason of [null, 1, [], {}, "\0", "长".repeat(1001)]) {
    assert.throws(() => parseDraft({ ...legacy, shortReason }, false), /格式错误/);
  }
  assert.throws(() => parseDraft({ ...legacy, lines: [{ ...legacy.lines[0], shortReason: "越权" }] }, false), /不支持/);
});
