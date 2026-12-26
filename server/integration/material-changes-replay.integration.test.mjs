import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startCatalogFixture } from "./ainuoke-catalog-fixture.ts";
import {
  selectedConfig,
  reliableWorkerFixture,
} from "./selected-source-fixture.ts";
import { validateCatalogDiagnostic } from "../ainuoke-source/sync-diagnostics.ts";
import { previewCatalog } from "../ainuoke-source/catalog.ts";
import { materialFeed } from "../local-edition/material-feed.ts";
import {
  replayChanges,
  pendingPublications,
} from "../local-edition/change-replay.ts";
import { groupFreight } from "./personal-groups-fixture.mjs";
import { gpsSample } from "./gps-fixture.mjs";
import { projectFreight } from "../cargo/direct-freight.ts";
import { collectFacts, compareFacts } from "../cargo/change-facts.ts";
const archive = { ...gpsSample(), orders: [] };
function update(dataset, field, value) {
  dataset.rows[0][dataset.fields.indexOf(field)] = value;
}
function quantity(feed, n) {
  update(feed.materials, "rknum", n);
  update(feed.ledgers[6086875], "Num", n);
}
test("raw evidence ignores display defaults, unstable units, duplicate joins, style and ownership changes", () => {
  const feed = groupFreight(["abc", "def"]);
  const owners = feed.contracts.map(([sourceId, contract]) => ({
    id: contract,
    sourceId,
    contract,
  }));
  function frame(f) {
    const facts = collectFacts(randomUUID());
    return facts.finish(projectFreight(f, archive, facts.observe), owners);
  }
  const baseline = frame(feed);
  function diff(fn) {
    const copy = structuredClone(feed);
    fn(copy);
    return compareFacts(baseline, frame(copy), "new", copy.at);
  }
  assert.deepEqual(
    diff((f) => quantity(f, null)),
    [],
  );
  assert.deepEqual(
    diff((f) => update(f.ledgers[6086875], "QtyUnit", "码")),
    [],
  );
  assert.deepEqual(
    diff((f) => f.materials.rows.shift()),
    [],
  );
  assert.deepEqual(
    diff((f) => (f.contracts[0][2] = "NEW")),
    [],
  );
  const [x] = diff((f) => {
    quantity(f, 60);
    f.materials.rows.push(f.materials.rows[0]);
  });
  assert.equal(x.evidence.old, 90);
  assert.equal(x.evidence.flag, "回退");
  const [missing] = diff((f) => {
    update(f.materials, "rkmxid", null);
    update(f.materials, "rknum", null);
  });
  assert.equal(missing.evidence.flag, "缺行");
  assert.equal(missing.evidence.after, null);
  assert.equal(missing.evidence.before.doc, "IN-101");
  owners[0].id = "different";
  assert.deepEqual(
    diff((f) => quantity(f, 15)),
    [],
  );
});
test("offline app replays all verified publications, retries after rollback and breaks on crash, missing or corrupt predecessor", async (t) => {
  const { pool, close } = await startCatalogFixture();
  t.after(close);
  const root = await mkdtemp(join(tmpdir(), "weaveops-changes-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const create = () => materialFeed(root, "fixture", { owner: "SYN" });
  const { capture } = await validateCatalogDiagnostic(
    reliableWorkerFixture("catalog-discovery", "", [], 3),
    selectedConfig,
    { mode: "catalog-discovery", contracts: [] },
    Date.now(),
  );
  const { rows, bundle } = await previewCatalog(capture.bundle);
  const f = groupFreight(rows.map((r) => r.salesContractNo));
  f.contracts = rows.map((r) => [
    r.sourceId,
    r.salesContractNo,
    r.styleNo ?? "",
  ]);
  for (const n of ["6086259", "6086354", "6086930"])
    f.ledgers[n] = { report: n, fields: ["id"], rows: [[888]] };
  let feed = create();
  async function publish(n) {
    await feed.beginRound();
    const requestId = randomUUID();
    await feed.directory.write({ requestId, bundle });
    quantity(f, n);
    await feed.freight.write({ ...f, requestId, at: new Date().toISOString() });
    assert.equal(feed.publishedInRound(), true);
    await feed.endRound();
    return (await feed.freight.manifest()).hash;
  }
  const read = () =>
    pool
      .query("SELECT evidence FROM material_change_events ORDER BY occurred_at")
      .then((r) => r.rows.map((x) => x.evidence));
  const first = await publish(100),
    mid = await publish(80),
    tip = await publish(100);
  assert.deepEqual(await pendingPublications(create(), tip), [first, mid, tip]);
  await replayChanges(pool, create(), archive, first);
  assert.equal((await read()).length, 0);
  await pool.query(
    "ALTER TABLE material_change_events ADD CONSTRAINT simulated_failure CHECK(false)",
  );
  await assert.rejects(
    replayChanges(pool, create(), archive, tip),
    /simulated_failure/,
  );
  assert.equal(
    (await pool.query("SELECT publication FROM material_change_heads")).rows[0]
      .publication,
    first,
  );
  await pool.query(
    "ALTER TABLE material_change_events DROP CONSTRAINT simulated_failure",
  );
  await replayChanges(pool, create(), archive, tip);
  await replayChanges(pool, create(), archive, tip);
  const events = await read();
  assert.deepEqual(
    events.map((x) => [x.old, x.after]),
    [
      [100, 80],
      [80, 100],
    ],
  );
  assert.equal(events[0].segment, events[1].segment);
  await feed.beginRound(); // stopped before publishing
  feed = create();
  await replayChanges(pool, feed, archive, await publish(40));
  assert.equal((await read()).length, 2);
  await feed.beginRound();
  await feed.endRound();
  assert.equal(await feed.interrupted(), true);
  await replayChanges(pool, feed, archive, await publish(25));
  const lost = await publish(15);
  const next = await publish(10);
  await writeFile(
    join(root, (await feed.freight.manifest(lost)).meta.file),
    "corrupt",
  );
  await replayChanges(pool, feed, archive, next);
  assert.equal((await read()).length, 2);
  await replayChanges(pool, feed, archive, await publish(0));
  assert.equal((await read()).at(-1).old, 10);
  assert.equal((await read()).at(-1).after, 0);
  assert.ok(
    (await pool.query("SELECT gap_from FROM material_change_heads")).rows[0]
      .gap_from,
  );
});
