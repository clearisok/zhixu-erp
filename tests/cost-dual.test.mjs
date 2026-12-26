import { exportReport } from "../tools/cost/export.ts";
import ExcelJS from "exceljs";
import assert from "node:assert/strict";
import test from "node:test";
import { dualFixture } from "./fixtures/cost-dual.mjs";
import { byFactory, calculate, warnings } from "../server/cost/model.ts";
import {
  compareCosts,
  costStatus,
  delta,
  demandUsage,
  factoryName,
  groupWarnings,
  validRate,
} from "../server/cost/summary.ts";
import { Ledger } from "../tools/cost/ledger.ts";

test("cost • independent weighted scopes, clear on effective status even for short shipment", () => {
  const c = calculate(dualFixture());
  const { purchase, comparable, issue, active } = compareCosts(c, "7");
  assert.deepEqual(
    [
      byFactory(c).length,
      purchase.quantity,
      comparable.quantity,
      active.quantity,
      issue.quantity,
    ],
    [3, 40, 30, 36, 29],
  );
  assert.equal(issue.amount.fabric, 56);
  assert.equal(issue.amount.trim, 14);
  assert.equal(issue.amount.own, 70);
  assert.equal(issue.amount.customer, 7);
  assert.equal(issue.amount.freight, 2.469146);
  assert.equal(issue.amount.department, 2.469134);
  assert.equal(issue.amount.usd, 27.7);
  const bulk = structuredClone(c[0]);
  bulk.ordered = 100000;
  assert.equal(
    compareCosts([bulk], "999999").purchase.amount.labor,
    109999890000,
  );
  assert.equal(issue.amount.labor, 193.9);
  assert.equal(issue.amount.total, 266.369146);
  assert.equal(issue.amount.reference, 273.369146);
  assert.equal(comparable.amount.usd, 29);
  assert.equal(comparable.amount.total, 305.469146);
  assert.equal(purchase.amount.usd, 53);
  assert.equal(purchase.amount.total, 575.938292);
  assert.equal(comparable.usage.quantity, 20);
  assert.equal(issue.usage.quantity, 14);
  assert.equal(c[0].detail.issues[0].domestic, true);
  assert.equal(c[0].detail.issues[0].regularCents, 2400);
  assert.equal(c[0].detail.demands.filter((x) => x.reminder).length, 1);
  assert.equal(
    warnings(c[0]).some((x) => x.label === "未出完"),
    false,
  );
  assert.equal(demandUsage(c[0], c[0].detail.demands[0]).issue.perPiece, 0.875);
  assert.equal(compareCosts([c[2], c[3]], "7").issue, null);
  assert.equal(compareCosts(c, "").purchase.amount.total, null);
  assert.equal(compareCosts(c, "").purchase.amount.usd, 53);
});
test("cost • known subtotal includes only identified own costs, even with partial USD coverage", () => {
  const e = dualFixture();
  e.labor = e.labor.filter((w) => w.expcontractno !== "B2");
  const cs = calculate(e);
  const { purchase, comparable, issue } = compareCosts(cs, "7");
  // B2 is unpriced. B1 has two work rows, but its labor counts only once.
  assert.equal(purchase.amount.known, 449.938292);
  assert.equal(purchase.unit.known, 11.248457);
  assert.equal(issue.amount.known, 134.069146);
  assert.equal(issue.unit.known, 4.623074);
  assert.equal(purchase.amount.labor, null);
  assert.equal(purchase.amount.total, null);
  assert.equal(delta(comparable.unit.total, issue.unit.total), null);
  assert.equal(compareCosts(cs, "").purchase.amount.known, 204.938292);
  const customerOnly = cs[1];
  customerOnly.purchases = customerOnly.purchases.filter(
    (p) => p.category === "客供辅料",
  );
  customerOnly.detail.fees = [];
  assert.equal(compareCosts([customerOnly], "7").purchase.amount.known, null);
  customerOnly.detail.usdMicros = 0;
  assert.equal(compareCosts([customerOnly], "7").purchase.amount.known, 0);
});
test("cost • fabric price is weighted by physical quantity, deltas compare only shipped effective contracts", () => {
  const cs = calculate(dualFixture());
  cs[0].purchases[0].quantity = "5";
  const { comparable, issue } = compareCosts(cs, "7");
  assert.equal(comparable.usage.price, 5.333333);
  assert.equal(issue.usage.price, 4);
  assert.deepEqual(delta(comparable.amount.total, issue.amount.total), {
    difference: -39.1,
    rate: -39.1 / 305.469146,
  });
  assert.deepEqual(delta(0, 1), { difference: 1, rate: null });
  assert.equal(delta(null, 1), null);
  assert.equal(delta(1, undefined), null);
  cs[0].purchases[0].quantity = "0";
  assert.equal(compareCosts([cs[0]], "7").purchase.usage.price, null);
  cs[0].purchases[0].unit = "码";
  assert.equal(compareCosts(cs, "7").comparable.usage, null);
});
test("cost • prefer contract factory, label every subcontractor fallback and group warnings without counting BOM reminders", () => {
  const e = dualFixture();
  e.labor[0].suppliershortname = "乙";
  e.labor.at(-1).suppliershortname = "丙";
  assert.equal(factoryName([calculate(e)[0]]), "外协：乙 / 外协：丙");
  e.contracts[0].order.factory = "甲";
  e.labor[1].suppliershortname = "丁";
  e.labor[2].status = "草拟";
  delete e.freight[0].feeamount;
  const cs = calculate(e);
  assert.equal(factoryName(cs.slice(0, 2)), "甲 / 外协：丁");
  assert.equal(factoryName([cs[3]]), "待核");
  assert.equal(costStatus(cs), "已出清 / 已生效无实出 / 未生效");
  cs[2].exceptions.push({ label: "单据金额差异", detail: "合成测试" });
  assert.deepEqual(groupWarnings(cs), {
    工价: 1,
    运费: 1,
    面辅料: 1,
    外协数量: 1,
    其他: 2,
  });
  const v = compareCosts(cs, "7");
  assert.equal(v.issue.pending, 1);
  assert.equal(v.issue.amount.total, 265.134579);
  assert.equal(v.issue.amount.total, v.issue.amount.known);
});
test("cost • missing freight and unresolved work are explicit, legitimate zeros stay numeric", () => {
  const e = dualFixture();
  delete e.freight[0].feeamount;
  delete e.freight[1].yfbillno;
  e.freight[1].feeamount = "0.00";
  e.labor.at(-1).price = "2";
  const a = compareCosts([calculate(e)[0]], "7").purchase;
  assert.equal(a.amount.freight, null);
  assert.equal(a.pending, 2);
  assert.equal(a.amount.usd, null);
  assert.equal(a.amount.total, null);
  e.labor.pop();
  e.freight[0].feeamount = "0E-8";
  const b = compareCosts([calculate(e)[0]], "7").purchase;
  assert.equal(b.amount.freight, 0);
  assert.equal(b.amount.total, 127);
});
test("cost • a missing issue unit keeps verified amounts but never borrows the purchase unit", async () => {
  const e = dualFixture();
  const before = compareCosts(calculate(e), "6.5");
  delete e.issues[0].qtyunit;
  const cs = calculate(e);
  const after = compareCosts(cs, "6.5");
  assert.deepEqual(after.issue.amount, before.issue.amount);
  assert.deepEqual(after.purchase, before.purchase);
  assert.equal(after.issue.usage, null);
  assert.equal(cs[0].detail.issues[0].unit, "");
  assert.equal(demandUsage(cs[0], cs[0].detail.demands[0]).issue, null);
  assert.ok(demandUsage(cs[0], cs[0].detail.demands[0]).purchase);
  assert.ok(warnings(cs[0]).some(w => w.label === "面料缺出库单位"));
  const ledger = new Ledger(":memory:");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await exportReport(ledger.sync(e, "D", "6.5")));
  ledger.close();
  const issued = workbook.getWorksheet("出库明细");
  const line = cs[0].detail.issues[0];
  const row = issued.getRows(4, issued.rowCount - 3).find(r => r.getCell(6).text === line.ref);
  assert.equal(row.getCell(13).value, "待核");
  assert.equal(row.getCell(15).value, line.cents / 100);
  e.issues[0].qtyunit = "m".repeat(17);
  assert.throws(() => calculate(e), /出库单位异常/);
});
test("cost • precise joins, no ambiguous PO or allocation repeats, no unit mixing", () => {
  const e = dualFixture();
  e.labor[0].insideorderno = "D-A(alt)";
  assert.ok(calculate(e)[0].exceptions.some((x) => x.label === "外协款号差异"));
  e.labor[0].cncolor = "其他";
  assert.throws(() => calculate(e));
  const mixed = dualFixture();
  mixed.issues[0].qtyunit = "码";
  assert.equal(compareCosts(calculate(mixed), "7").issue.usage, null);
  for (const fn of [
    (a) => a.issues.pop(),
    (a) => (a.issues[0].num_dyc = "2"),
    (a) => a.issues.push(a.issues[0]),
    (a) => a.freight.push(a.freight[0]),
    (a) => (a.freight[0].currency = "USD"),
    (a) => (a.freight[0].insideorderno = "F"),
    (a) => (a.labor[0].currencyname = "CNY"),
    (a) => (a.labor[0].qtyunit = "打"),
    (a) => (a.labor[0].expcontractno = "B4"),
    (a) => (a.issues[0].status = "草拟"),
  ]) {
    const a = dualFixture();
    fn(a);
    assert.throws(() => calculate(a));
  }
});
test("cost • rate edit preserves evidence and historical contract basis, rejects stale and invalid edits", () => {
  const db = new Ledger(":memory:"),
    e = dualFixture();
  const old = db.sync({ ...e, schema: 1 }, "D");
  const first = db.sync(e, "D", "7");
  assert.throws(() => db.decide(first.id, "1", true, "无须人工确认"));
  for (const x of ["", "0", "-1", "2.22.2", "1e2", "1.0000001", null, 4]) {
    assert.ok(!validRate(x));
    assert.throws(() => db.changeRate(first.id, x));
  }
  const saved = db.changeRate(first.id, "7.123456");
  assert.deepEqual(saved.contracts, first.contracts);
  assert.equal(saved.syncedAt, first.syncedAt);
  assert.equal(db.get(first.id).exchangeRate, "7");
  assert.equal(db.get(old.id).version, 1);
  assert.throws(() => db.changeRate(first.id, "8"));
  assert.equal(db.sync(e, "D").exchangeRate, "7.123456");
  e.freight.push(e.freight[0]);
  assert.throws(() => db.sync(e, "D"));
  assert.equal(db.list().length, 4);
  db.close();
});

// B3 has no issues. Keep the unrelated linked trims and the overseas reminder.
function fabricCase(...rows) {
  const e = dualFixture();
  const c = e.contracts[2];
  const [initial] = c.materials;
  e.purchases = e.purchases.filter((r) => r.id !== initial.cgmxid);
  c.materials.splice(
    0,
    1,
    ...rows.map((row, i) => ({
      id: "F" + i,
      ExpContractID: c.order.id,
      ExpContractNo: c.order.BillNo,
      insideorderno: c.order.InsideOrderNo,
      styleno: c.order.GoodsDesc,
      lx: "面料",
      SupplyType: "自购",
      CnName: "针织布",
      CnColor: "黑",
      TotalNum: "23.00",
      requestUnit: "米",
      ...row,
    })),
  );
  return e;
}

test("cost • fabric state is per demand, never priced from the BOM or an orphan PO", async () => {
  const e = fabricCase(
    { fabricPurStatus: "未采购" },
    { fabricPurStatus: "已结束", requestUnit: "千克" },
    { fabricPurStatus: "已结束", unlinkedPO: "PO-UNLINKED" },
    { fabricPurStatus: "已采购" },
    { cgmxid: "missing", cgdh: "PO-MISSING", goodsamount: "500" },
    { cgdh: "PO-NO-LINE" },
  );
  const rows = e.contracts[2].materials;
  rows.push({ ...rows[0] });
  const db = new Ledger(":memory:");
  const report = db.sync(e, "D", "6.5");
  const c = report.contracts[2];
  const states = ["待采购", "已结束未采购", ...Array(4).fill("采购关联异常")];
  const gaps = c.exceptions.filter((x) => x.fabric);
  assert.deepEqual(
    gaps.map((w) => w.fabric.status),
    states,
  );
  assert.match(gaps[1].detail, /需求 F1.*23 千克/);
  assert.match(gaps[2].detail, /PO-UNLINKED/);
  assert.match(gaps[4].detail, /PO-MISSING/);
  assert.equal(groupWarnings([c]).面辅料, 6);
  assert.deepEqual(c.missing, Array(6).fill("自购面料"));
  assert.equal(c.detail.demands.filter((x) => x.reminder).length, 1);
  assert.ok(
    c.detail.demands
      .filter((x) => x.fabricStatus)
      .every(
        (x) => !x.unit && !x.purchases.length && !demandUsage(c, x).purchase,
      ),
  );
  const { purchase } = compareCosts([c], "6.5");
  assert.equal(purchase.amount.fabric, null);
  assert.equal(purchase.amount.own, 10);
  assert.equal(purchase.usage, null);
  assert.equal(purchase.missingMaterial, true);
  assert.equal(purchase.fabricStatus, undefined);
  assert.deepEqual(db.changeRate(report.id, "7").contracts, report.contracts);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await exportReport(db.get(report.id)));
  db.close();
  const details = wb.getWorksheet("单耗明细").getSheetValues().slice(4);
  const issues = wb.getWorksheet("待核明细").getSheetValues().slice(4);
  assert.deepEqual(
    details
      .filter((r) => r[2] === "B3" && r[3] === "自购面料")
      .map((r) => r[16]),
    states,
  );
  assert.deepEqual(
    issues.filter((r) => r[2] === "B3" && r[5] === "面辅料").map((r) => r[3]),
    states.map((s) => "自购面料 · " + s),
  );
});

test("cost • no false closure for missing status, unrelated supply or partially matched orders", () => {
  for (const [fabricPurStatus, label] of [
    ["已结束", "已结束未采购"],
    ["未采购", "待采购"],
    ["已采购", "采购关联异常"],
    [undefined, undefined],
    ["未知", undefined],
  ]) {
    const cs = calculate(fabricCase({ fabricPurStatus }));
    const { purchase } = compareCosts([cs[2]], "6.5");
    assert.equal(purchase.fabricStatus, label);
    assert.equal(purchase.amount.fabric, null);
    assert.equal(compareCosts(cs, "6.5").purchase.amount.fabric, 120);
    assert.equal(compareCosts(cs, "6.5").purchase.fabricStatus, undefined);
  }
  const e = fabricCase({ SupplyType: "厂供", fabricPurStatus: "已结束" });
  assert.deepEqual(calculate(e)[2].missing, []);
  const partial = dualFixture();
  const c = partial.contracts[2];
  c.materials.push({ ...c.materials[0], cgmxid: "unknown" });
  const checked = calculate(partial)[2];
  assert.equal(checked.exceptions.filter((w) => w.fabric).length, 1);
  assert.equal(compareCosts([checked], "6.5").purchase.amount.fabric, 40);
  const mismatch = dualFixture();
  mismatch.contracts[2].materials[0].cgdh = "P-OTHER";
  const isolated = calculate(mismatch)[2];
  assert.equal(isolated.detail.demands[0].fabricStatus, "采购关联异常");
  assert.equal(compareCosts([isolated], "6.5").purchase.amount.fabric, null);
  const invalid = dualFixture();
  invalid.purchases.shift();
  assert.throws(() => calculate(invalid), /采购关联异常.*已出库/);
  const crossed = dualFixture();
  crossed.purchases[0].expcontractno = "B3";
  assert.throws(() => calculate(crossed), /采购关联异常/);
});

test("cost • Excel compares only matching contracts in a mixed factory and preserves partial known costs", async () => {
  const e = dualFixture();
  e.contracts[0].order.factory = "甲";
  e.contracts[1].order.Status = "草拟";
  e.labor[1].suppliershortname = "乙";
  e.labor[1].status = "草拟";
  const db = new Ledger(":memory:");
  const report = db.sync(e, "D", "7");
  const w = new ExcelJS.Workbook();
  await w.xlsx.load(await exportReport(db.get(report.id)));
  db.close();
  const rows = w.getWorksheet("双口径核算").getSheetValues().slice(4);
  const [p, o] = rows.filter((row) => row[1] === "D-A");
  assert.equal(p[21], "甲 / 外协：乙");
  assert.equal(p[22], "已出清 / 未生效");
  assert.equal(p[6], "工价待核");
  assert.equal(p[24], 179.469146);
  assert.equal(p[25], 4);
  assert.equal(p[26], "米");
  assert.equal(p[31], "—");
  assert.equal(p[33], 1);
  assert.equal(p[38], 3);
  assert.equal(o[21], "甲");
  assert.equal(o[30], 128.234573);
  assert.equal(o[31], -30.4);
  assert.equal(o[32], -30.4 / 128.234573);
  const single = w
    .getWorksheet("单件构成")
    .getSheetValues()
    .find((r) => r?.[1] === "D-A" && r[3] === "出库");
  assert.deepEqual(single.slice(20, 23), o.slice(27, 30));
  assert.ok(
    w
      .getWorksheet("工价明细")
      .getSheetValues()
      .some((r) => r?.[12] === "乙"),
  );
  assert.ok(
    w
      .getWorksheet("待核明细")
      .getSheetValues()
      .some((r) => r?.[5] === "工价" && r[6] === "外协：乙"),
  );
});

test("cost • exported dual basis retains the selected FX, drill-down sources and customer split", async () => {
  const db = new Ledger(":memory:");
  const source = db.sync(dualFixture(), "D", "7");
  const revised = db.changeRate(source.id, "8");
  for (const r of [source, revised]) {
    const w = new ExcelJS.Workbook();
    await w.xlsx.load(await exportReport(db.get(r.id)));
    const s = w.getWorksheet("双口径核算");
    assert.equal(s.getCell("M4").value, Number(r.exchangeRate));
    assert.equal(s.getCell("F4").value, r === source ? 305.469146 : 334.469146);
    assert.equal(s.getCell("O4").value, 10);
    assert.equal(s.getCell("D5").value, 29);
    assert.equal(s.getCell("J5").value, 2.469134);
    assert.equal(s.getCell("L5").value, 27.7);
    assert.equal(w.getWorksheet("出库明细").rowCount, 12);
    assert.equal(w.getWorksheet("工价明细").rowCount, 8);
    assert.equal(w.getWorksheet("运费分配").rowCount, 11);
    assert.equal(
      w.getWorksheet("单耗明细").getCell("P7").value,
      "海外采购提醒",
    );
    const lookup = new Map(
      w
        .getWorksheet("核算依据")
        .getSheetValues()
        .slice(4)
        .map((v) => [v[2], v.slice(6, 8)]),
    );
    assert.deepEqual(lookup.get("B1"), [10, 8]);
    assert.deepEqual(lookup.get("B3"), [6, "不适用"]);
    assert.deepEqual(lookup.get("B4"), [4, "不适用"]);
  }
  db.close();
});
