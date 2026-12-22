import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { chmod, mkdtemp, writeFile, symlink, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { decodeGps, loadGpsSnapshot } from "../cargo/gps-source.ts";
import {
  matchContracts,
  gpsMaterials,
  gpsDetail,
  batchPhase,
  verifyGpsPhases,
} from "../cargo/gps-view.ts";
import { exposure, scheduleFor } from "../cargo/gps-schedule.ts";
import { gpsSample } from "./gps-fixture.mjs";

test("snapshot allowlist, unique keys, totals, dates and split ownership fail closed", () => {
  const source = gpsSample();
  source.orders[0].private = "never return";
  source.orders[0].items[0].batches[0].note = "never return";
  assert.ok(!JSON.stringify(decodeGps(source)).includes("never return"));
  for (const invalidate of [
    (s) => (s.version = "future"),
    (s) => (s.orders[0].checkedAt = "2026-02-30T12:00:00+08:00"),
    (s) => (s.orders[1].sourceId = s.orders[0].sourceId),
    (s) => (s.orders[2].sourceId = "other"),
    (s) => (s.orders[2].items[0].id = s.orders[0].items[0].id),
    (s) => s.orders[0].plans[0].exceptions.push(s.orders[1].items[0].id),
    (s) => (s.orders[0].plans[0].end = "2025-01-01"),
    (s) => (s.orders[0].items[0].shipment = 99),
    (s) => (s.orders[1].items[0].need = -1),
    (s) => (s.orders[0].items[0].accepted = 7),
    (s) => (s.orders[1].items[0].batches[0].review = true),
    (s) => (s.orders[1].items[0].batches[0].mode = "Air"),
    (s) => (s.orders[0].items[0].batches[0].arrived = "2026-06-02"),
    (s) => (s.orders[0].items[0].batches[0].arrived = "2026-06-06"),
    (s) => (s.day = "2026-02-29"),
    (s) => (s.rules.面料 = 1.5),
    (s) => (s.phaseCounts.待复核 = 3),
  ]) {
    const x = gpsSample();
    invalidate(x);
    assert.throws(() => decodeGps(x), /invalid_cargo_snapshot/);
  }
  assert.throws(
    () => verifyGpsPhases(decodeGps({ ...source, phaseCounts: { 在途: 2 } })),
    /cargo_phase_mismatch/,
  );
});

test("a private file and the recorded digest must both match before serving", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "gps-check-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  const body = JSON.stringify(gpsSample()),
    file = join(root, "cargo.json");
  const digest = createHash("sha256").update(body).digest("hex");
  await writeFile(file, body, { mode: 0o600 });
  assert.equal((await loadGpsSnapshot(root, digest)).orders.length, 3);
  await assert.rejects(loadGpsSnapshot(root, "0".repeat(64)));
  if (process.platform !== "win32") {
    await chmod(file, 0o644);
    await assert.rejects(loadGpsSnapshot(root, digest));
    await rm(file);
    const target = join(root, "other");
    await writeFile(target, body, { mode: 0o600 });
    await symlink(target, file);
    await assert.rejects(loadGpsSnapshot(root, digest));
  }
});

test("multiple tracks are kept together, ambiguous identities and mixed contracts are withheld", () => {
  const s = verifyGpsPhases(decodeGps(gpsSample()));
  const a = { id: "a", contract: "DEMO-670", sourceId: "670" },
    b = { id: "b", contract: "DEMO-222", sourceId: "222" };
  assert.equal(matchContracts(s, [{ ...a, sourceId: "bad" }]).length, 0);
  assert.equal(matchContracts(s, [{ ...a, contract: "DEMO-67" }]).length, 0);
  assert.equal(matchContracts(s, [a, { ...a, id: "second" }]).length, 0);
  assert.equal(matchContracts(s, [a, { ...b, id: a.id }]).length, 0);
  const data = matchContracts(s, [a, b]);
  assert.equal(data[0].tracks.length, 2);
  const d = gpsDetail(s, data[0], false);
  assert.equal(d.schedule, null);
  assert.equal(d.order.needsCheck, 1);
  assert.equal(d.order.confirmed, 0);
  const read = (filter, q = "", offset = 0) =>
    gpsMaterials(s, data, filter, q, offset, 1);
  assert.equal(read("all", "Ｒ").total, 0);
  assert.equal(read("all", "ＤＥＭＯ 拉链 inv-1").total, 1);
  assert.equal(read("all", "inv-2 DEMO-670").total, 0);
  assert.equal(read("all", "", 2).rows[0].orderId, "b");
  assert.equal(read("all", "", 3).rows.length, 0);
  for (const key of ["self", "check", "missing-unit", "transit", "undated"])
    assert.equal(read(key).total, 1);
  const item = s.orders[0].items[0];
  item.batches[0].qty = 0;
  assert.equal(read("not-shipped").total, 1);
  item.excluded = true;
  assert.equal(read("not-shipped").total, 0);
  assert.equal(read("excluded").total, 1);
});

test("shipment priority includes history, dated/undated, mixed, review and stale ETA recovery", () => {
  const s = decodeGps(gpsSample());
  const b = s.orders[0].items[0].batches[0];
  const old = { day: "2026-04-01", shipDay: "2026-04-01", eta: null };
  const phase = (...lines) =>
    batchPhase(
      lines.map((x) => ({ ...b, ...x })),
      s.start,
      s.day,
    );
  assert.equal(phase({ review: true }, { undated: true }), "待复核");
  assert.equal(phase({ undated: true }, { arrived: s.day }), "全部到厂");
  assert.equal(phase({ undated: true }, {}), "部分到厂");
  assert.equal(phase({ day: null }), "待复核");
  assert.equal(phase({ day: "2026-06-06" }), "预约出运");
  assert.equal(phase(old), "历史未核实");
  assert.equal(phase({ ...old, eta: "2026-04-30" }), "历史未核实");
  assert.equal(phase({ ...old, priorEta: s.day }), "待补时效");
  assert.equal(
    phase({ ...old, eta: "2026-04-30", shipDay: s.day }),
    "逾期待核实",
  );
  assert.equal(phase({ eta: s.day }), "今日预计");
  assert.equal(phase({}), "在途");
});

test("plan coverage honors rule overrides, accepted caps and historical receipts without fabricating dates", () => {
  const s = decodeGps(gpsSample()),
    track = s.orders[0],
    p = track.plans[0],
    d = track.items[0],
    b = d.batches[0];
  const run = (props = {}, ...entries) =>
    exposure(s, p, {
      ...d,
      ...props,
      batches: entries.length
        ? entries.map((e) => ({ ...b, ...e }))
        : d.batches,
    });
  assert.equal(run().rank, 2);
  assert.equal(run().deadline, "2026-06-07");
  assert.equal(run({ name: "吊牌" }).deadline, p.pack);
  assert.equal(run({}, { eta: "2026-06-11" }).rank, 0);
  assert.equal(run({ name: "主唛" }, { eta: "2026-06-08" }).rank, 3);
  assert.equal(run({ review: true }).rank, 1);
  const capped = run({ review: true, accepted: 4 }, { arrived: s.day });
  assert.equal(capped.logged, 4);
  assert.equal(capped.rank, 1);
  assert.equal(run({ unit: "" }).rank, 1);
  assert.equal(run({ stale: true }).rank, 1);
  assert.equal(run({}, { review: true }).rank, 1);
  assert.equal(run({}, { day: "2026-06-10" }).rank, 1);
  assert.equal(run({}, { eta: "2026-06-04" }).rank, 1);
  assert.equal(run({}, { undated: true }).eta, null);
  assert.equal(run({}, { undated: true }).rank, 4);
  assert.equal(
    run({}, { undated: true, qty: 3 }, { eta: "2026-06-06", qty: 5 }).eta,
    "2026-06-06",
  );
  assert.equal(run({}, { arrived: s.day }).eta, s.day);
  p.exceptions.push(d.id);
  assert.equal(run().rank, 5);
  const plan = scheduleFor(s, s.orders)[0];
  assert.equal(plan.total, 0);
  assert.equal(plan.rank, 1);
  assert.equal(plan.estimate, null);
});

test("self-buy follow-up, separate denominators, zero quantities and complete contract search", () => {
  const s = decodeGps(gpsSample());
  const pairs = s.orders
    .slice(0, 2)
    .map((o) => ({
      id: o.contract,
      contract: o.contract,
      sourceId: o.sourceId,
    }));
  const data = matchContracts(s, pairs);
  const d = s.orders[0].items[0];
  const read = (filter = "all", q = "") =>
    gpsMaterials(s, data, filter, q, 0, 1);
  assert.equal(read("chase").total, 0);
  const first = read().rows[0];
  assert.equal(first.purchaseGap, 1);
  assert.equal(first.demandGap, 0);
  d.need = 11;
  d.purchase = 10;
  d.inbound = 9.9;
  assert.equal(read("chase").total, 0);
  d.inbound = 9.8;
  assert.equal(read("chase").total, 1);
  assert.equal(read("chase").rows[0].demandGap, 1.2);
  assert.equal(read("chase").rows[0].purchaseGap, 0.2);
  d.review = true;
  assert.equal(read("chase").total, 0);
  d.review = false;
  d.need = 8;
  d.inbound = 0;
  assert.equal(read("chase").total, 0);
  assert.equal(read().rows[0].dispatched, true);
  d.batches[0].day = "2026-06-15";
  assert.equal(read("chase").total, 1);
  assert.equal(read().rows[0].sent, 0);
  d.unit = "";
  assert.equal(read().rows[0].demandGap, null);
  assert.equal(read("chase").total, 0);
  const many = read("all", "ＩＮＶ");
  assert.equal(many.rows.length, 1);
  assert.equal(many.total, 3);
  assert.deepEqual(many.orderIds, ["DEMO-670", "DEMO-222"]);
});

test("document hits keep contracts and allocations separate without expanding material pagination", () => {
  const sample = gpsSample();
  const item = sample.orders[1].items[0];
  const batch = item.batches[0];
  const id = "a".repeat(32);
  item.batches.push({
    ...batch,
    id,
    invoice: "INV-1 / OTHER",
    dispatch: "OUT",
    issue: "STOCK",
  });
  item.shipment += batch.qty;
  const s = decodeGps(sample);
  const orders = matchContracts(s, [
    { id: "a", contract: "DEMO-670", sourceId: "670" },
    { id: "b", contract: "DEMO-222", sourceId: "222" },
  ]);
  const read = (q, offset = 0) => gpsMaterials(s, orders, "all", q, offset, 1);
  assert.deepEqual(read("ＩＮＶ-１").orderIds, ["a", "b"]);
  const second = read("ＤＥＭＯ-222 ＩＮＶ");
  assert.equal(second.total, 1);
  assert.deepEqual(second.rows[0].matches, [
    { kind: "invoice", value: "INV-2", allocationId: batch.id },
    { kind: "invoice", value: "INV-1", allocationId: id },
  ]);
  assert.deepEqual(read("inv-1", 1).rows[0].matches, [
    second.rows[0].matches[1],
  ]);
  for (const [q, kind] of [
    ["OUT", "dispatch"],
    ["STOCK", "issue"],
  ])
    assert.deepEqual(read(q).rows[0].matches, [
      { kind, value: q, allocationId: id },
    ]);
  for (const q of ["卡其布", "DEMO-222"])
    assert.equal(read(q).rows[0].matches, undefined);
});
