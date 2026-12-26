import assert from "node:assert/strict";
import test from "node:test";
import {
  basis,
  byFactory,
  calculate,
  summarize,
  perPiece,
} from "../server/cost/model.ts";

function example() {
  const contracts = [10, 12, 4, 0].map((n, i) => {
    const BillNo = "B" + i,
      InsideOrderNo = "F" + Math.floor(i / 2),
      id = String(i + 1);
    return {
      order: {
        BillNo,
        GoodsDesc: "S",
        InsideOrderNo,
        id,
        Status: "生效",
        Num: "10",
        QtyUnit: "件",
      },
      colors: [{ BillNo, SizeNum: "10" }],
      shipments: n
        ? [
            {
              id,
              ExpContractNo: BillNo,
              GoodsNo: "S",
              insideorderno: InsideOrderNo,
              billno: "G" + i,
              Num: String(n),
              QtyUnit: "件",
            },
          ]
        : [],
      materials: [],
    };
  });
  const purchases = [];
  for (const [index, one] of contracts.entries()) {
    const { id, InsideOrderNo, BillNo } = one.order;
    for (const [lx, SupplyType, amount] of [
      ["面料", "自购", "10.20"],
      ["辅料", "自购", "2.20"],
      ["辅料", "客供", index === 3 ? "0" : "3.00"],
    ]) {
      const ref = id + (SupplyType === "客供" ? "9" : "1");
      const line = {
        id: ref,
        lx,
        SupplyType,
        ExpContractID: id,
        ExpContractNo: BillNo,
        styleno: "S",
        insideorderno: InsideOrderNo,
        cgmxid: ref,
        cgid: id,
        cgdh: "P" + id,
        cgnum: "1",
        cgprice: amount,
        goodsamount: amount,
        CurrencyName: "RMB",
        CnName: "样品",
      };
      one.materials.push(line, { ...line });
      purchases.push({
        category: lx,
        id: ref,
        purcontractid: id,
        purcontractno: line.cgdh,
        styleno: "S",
        insideorderno: InsideOrderNo,
        ordernum: "1.00",
        price: amount,
        goodsamount: amount,
        currencyname: "CNY",
        qtyunit: "米",
      });
    }
  }
  return { schema: 1, contracts, purchases };
}
test("cost • each contract chooses its own denominator before grouping by factory, weighted again by business", () => {
  const cs = calculate(example());
  assert.deepEqual(
    cs.map((c) => basis(c).quantity),
    [10, 12, 10, 10],
  );
  assert.deepEqual(
    byFactory(cs).map((g) => summarize(g).quantity),
    [22, 20],
  );
  const s = summarize(cs);
  assert.equal(s.shipped, 26);
  assert.equal(s.quantity, 42);
  assert.equal(s.ordered, 40);
  assert.deepEqual(s.amounts, {
    自购面料: 4080,
    自购辅料: 880,
    客供辅料: 900,
    自购合计: 4960,
    含客供合计: 5860,
  });
  assert.equal(perPiece(s.amounts.自购合计, s.quantity), 118);
  assert.equal(perPiece(101, 2), 51);
  assert.equal(cs[3].purchases.length, 3);
  assert.equal(summarize([cs[3]]).amounts.客供辅料, 0);
  assert.ok(cs[3].exceptions.some((x) => x.label === "零金额"));
});
test("cost • short closure is invalidated by a different shipment with the same quantity", () => {
  const e = example(),
    prev = calculate(e);
  prev[2].decision = { confirmed: true, reason: "confirmed", at: "2026-01-01" };
  assert.equal(summarize(calculate(e, prev)).quantity, 36);
  e.contracts[2].shipments[0].id = "changed";
  assert.equal(summarize(calculate(e, prev)).quantity, 42);
});
test("cost • unpriced needs, third-party fabric and amount overrides stay explicit", () => {
  const e = example(),
    c = e.contracts[0];
  c.materials = c.materials.filter((r) => r.lx === "面料");
  const { id, ExpContractID, ExpContractNo, styleno, insideorderno } =
    c.materials[0];
  const common = {
    id,
    ExpContractID,
    ExpContractNo,
    styleno,
    insideorderno,
    CnName: "样品",
  };
  c.materials.push(
    { ...common, lx: "辅料", SupplyType: "自购" },
    { ...common, id: "2", lx: "面料", SupplyType: "厂供" },
  );
  e.purchases[0].price = "10.105000";
  for (const row of c.materials.filter((x) => x.cgmxid)) row.cgprice = "10.105";
  const [first] = calculate(e);
  assert.equal(first.purchases[0].difference, 9);
  assert.equal(first.purchases[0].cents, 1020);
  assert.deepEqual(first.missing, ["自购辅料"]);
  assert.ok(first.exceptions.some((x) => x.label === "厂供面料未计入"));
  assert.equal(summarize([first]).amounts.自购辅料, null);
});
test("cost • inconsistent contract, shipment, price, quantity or identity blocks publication", () => {
  for (const change of [
    (e) => (e.contracts[0].colors[0].SizeNum = "11"),
    (e) => (e.contracts[0].shipments[0].id = "2"),
    (e) => (e.contracts[0].shipments[0].Num = "-3"),
    (e) => (e.contracts[0].shipments[0].GoodsNo = "other"),
    (e) => (e.purchases[0].currencyname = "USD"),
    (e) => (e.purchases[0].price = ""),
    (e) => (e.purchases[0].goodsamount = "99"),
    (e) => (e.purchases[0].purcontractid = "22"),
    (e) => (e.contracts[0].materials[1].SupplyType = "客供"),
    (e) => e.purchases.shift(),
    (e) => (e.contracts[0].materials[0].cgnum = "100"),
    (e) => (e.contracts[0].order.Num = "1.5"),
    (e) =>
      e.contracts[1].materials.push({
        ...e.contracts[0].materials[0],
        ExpContractNo: "B1",
        ExpContractID: "2",
      }),
  ]) {
    const e = example();
    change(e);
    assert.throws(() => calculate(e));
  }
});
