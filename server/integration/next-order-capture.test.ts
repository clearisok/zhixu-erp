import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  reliableWorkerFixture,
  selectedConfig,
} from "./selected-source-fixture.js";
import { createSessionCollector } from "../ainuoke-source/session-collector.js";
import {
  captureOrderColors,
  verifyOrderRead,
  type OrderRead,
} from "../ainuoke-source/next-order-capture.js";
import type { ReliableEnvelope } from "../ainuoke-source/reliable-capture.js";

const contract = "SYN-SALES-1";
test("recheck both 6087105 passes before accepting signed order evidence", () => {
  const raw = reliableWorkerFixture("catalog-contracts", "", [contract]) as {
    capture: ReliableEnvelope;
  };
  const [pages, verification] = raw.capture.reads
    .filter((r) => r.reportId === "6087105")
    .map((r) => r.pages);
  const read = { contract, pages, verification } as unknown as Extract<
    OrderRead,
    { pages: unknown }
  >;
  const now = Date.now();
  verifyOrderRead(read, now);
  assert.throws(() => verifyOrderRead(read, now + 601000), /stale/);
  assert.throws(() => verifyOrderRead({ ...read, verification: [] }, now));
  assert.throws(() =>
    verifyOrderRead({ contract, problem: "auth_expired" }, now),
  );
  read.verification[0].rows[0].values.Size1 = 999;
  assert.throws(() => verifyOrderRead(read, now), /report_content_changed/);
  read.verification[0].rows[0].values.BillNo = "SYN-SALES-2";
  assert.throws(() => verifyOrderRead(read, now), /source_scope_mismatch/);
});

test("order-only cannot use an unleased session or a legacy config", async (t) => {
  const owner = createSessionCollector();
  t.after(() => owner.close());
  const key = randomUUID();
  await assert.rejects(
    captureOrderColors(selectedConfig, owner, { key }, contract, Date.now),
    /scope_invalid/,
  );
  await assert.rejects(
    owner.collect(
      selectedConfig,
      { mode: "catalog-contracts", contracts: [contract] },
      {
        capturePolicy: "integrity-v2",
        nextWindow: key,
        nextOrderOnly: true,
      },
    ),
    /scope_invalid/,
  );
});
