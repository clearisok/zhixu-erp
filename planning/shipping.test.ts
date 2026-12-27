import assert from "node:assert/strict";
import test from "node:test";
import {
  defaults,
  shipping,
  type Need,
  type ShippingOptions,
} from "./shipping.ts";
import { plus, type Material } from "./model.ts";
import type { Stock } from "./stock.ts";

const now = "2026-12-24";
const cloth: Material = {
  id: "M",
  name: "面料",
  unit: "米",
  supplier: "模拟甲",
  contracts: ["A", "B"],
};
const need = (days: number, qty = 100, order = "A"): Need => ({
  material: cloth.id,
  order,
  qty,
  date: plus(now, days),
  use: plus(now, days + 2),
});
const run = (
  needs: Need[],
  opts: Partial<ShippingOptions> = {},
  stock: Pick<Stock, "domestic" | "bookings"> = {
    domestic: 10000,
    bookings: [],
  },
  patch: Partial<Material> = {},
) =>
  shipping({ ...cloth, ...patch }, stock, needs, now, {
    ...defaults(),
    ...opts,
  });
const reserve = {
  id: "R",
  qty: 100,
  date: "2026-12-25",
  mode: "陆运",
  booked: "2026-12-23",
};
const split = [need(23, 5000), need(8, 2000), need(10, 3000)];

test("案例4：国内一万米按时限分成快陆、陆运、海运，保留原始输入", () => {
  const initial = structuredClone(split);
  const { advice, warnings } = run(split);
  assert.deepEqual(warnings, []);
  assert.deepEqual(
    advice.map((a) => [a.mode, a.qty, a.available, a.latest, a.eta]),
    [
      ["快陆", 2000, 10000, "2026-12-24", "2027-01-01"],
      ["陆运", 3000, 8000, "2026-12-24", "2027-01-03"],
      ["海运", 5000, 5000, "2026-12-29", "2027-01-11"],
    ],
  );
  assert.ok(
    advice.every((a) => a.purchase === null && a.cost === null && a.late === 0),
  );
  assert.deepEqual(initial, split);
});

test("空运6天、快递4天均为自然日，无法按时到达须显示实际延迟", () => {
  const { advice, warnings } = run([need(6), need(4), need(3)]);
  assert.deepEqual(
    advice.map((a) => [a.mode, a.late, a.latest]),
    [
      ["快递", 1, "2026-12-23"],
      ["快递", 0, "2026-12-24"],
      ["空运", 0, "2026-12-24"],
    ],
  );
  assert.equal(warnings.length, 1);
  assert.match(warnings[0].reason, /运输时间不足/);
});

test("案例6：预约不再生成建议，不二次扣减国内可发量", () => {
  const stock = { domestic: 30, bookings: [reserve] };
  const before = structuredClone(stock);
  const { advice } = run([need(12, 60), need(13, 90, "B")], {}, stock);
  assert.deepEqual(
    advice.map((a) => [a.status, a.order, a.qty, a.available]),
    [
      ["预约", "A", 60, 30],
      ["预约", "B", 40, 30],
      ["建议", "B", 30, 30],
      ["待补", "B", 20, 0],
    ],
  );
  assert.equal(advice[0].booking, "R");
  assert.equal(advice[0].booked, reserve.booked);
  assert.equal(advice[0].eta, "2027-01-04");
  assert.equal(advice[3].depart, null);
  assert.equal(advice[3].eta, null);
  assert.deepEqual(stock, before);
});

test("预约晚到优先覆盖远期需求，只有不可避免的晚到部分需要协调原预约", () => {
  const stock = { domestic: 100, bookings: [reserve] };
  const { advice, warnings } = run([need(6, 80), need(14, 70)], {}, stock);
  assert.deepEqual(
    advice.map((a) => [a.status, a.qty, a.late]),
    [
      ["预约", 30, 5],
      ["建议", 50, 0],
      ["预约", 70, 0],
    ],
  );
  assert.equal(warnings[0].source, reserve.id);
  assert.match(warnings[0].reason, /原预约/);
});

test("过期未发、不明时效和无需求的预约都留待核对", () => {
  const bookings = [
    { ...reserve, date: "2026-12-22" },
    { ...reserve, id: "X", mode: "未知" },
    { ...reserve, id: "Y", date: "", mode: "" },
  ];
  const { advice, warnings } = run([need(15)], {}, { domestic: 0, bookings });
  assert.equal(advice.length, 3);
  assert.equal(warnings.length, 3);
  assert.equal(advice[0].status, "预约");
  assert.match(advice[0].reason, /未确认发出/);
  assert.equal(advice[2].depart, null);
  assert.equal(advice[2].eta, null);
  assert.equal(
    run([], {}, { domestic: 0, bookings: [reserve] }).advice[0].qty,
    100,
  );
});

test("按期方案的模拟运价齐备才能比较成本，未知价格不能视为零", () => {
  const modes = [
    { name: "快线", days: 4, rate: 0.3 },
    { name: "普通", days: 6, rate: 0.5 },
    { name: "慢线", days: 20, rate: 0.1 },
  ];
  const opts = { strategy: "成本优先", modes } as const;
  const first = run([need(8, 120)], opts).advice[0];
  assert.equal(first.mode, "快线");
  assert.equal(first.cost, 36);
  const unknown = run([need(8)], {
    ...opts,
    modes: [...modes, { name: "快递", days: 1 }],
  }).advice[0];
  assert.equal(unknown.mode, "普通");
  assert.match(unknown.reason, /运价不全/);
});

test("策略比较保持日需求追溯，合批共用同票，减少加急不掩盖延期", () => {
  const rows = run(split, { strategy: "合并批次" }).advice;
  assert.equal(new Set(rows.map((a) => a.batch)).size, 1);
  assert.ok(rows.every((a) => a.mode === "快陆" && a.depart === now));
  assert.equal(
    rows.reduce((sum, a) => sum + a.qty, 0),
    10000,
  );
  const { advice } = run([need(2), need(7)], { strategy: "减少加急" });
  assert.deepEqual(
    advice.map((a) => [a.mode, a.urgent, a.late]),
    [
      ["陆运", false, 8],
      ["空运", true, 0],
    ],
  );
});

test("只维持预约时不新增，自定义指定方式及总量上限，受限方式不替换", () => {
  const stock = { domestic: 110, bookings: [reserve] };
  const hold = run([need(15, 200)], { strategy: "维持预约" }, stock);
  assert.deepEqual(
    hold.advice.map((a) => a.status),
    ["预约", "待补"],
  );
  const custom = {
    strategy: "自定义",
    customQty: 120,
    customMode: "陆运",
  } as const;
  const result = run([need(19, 200), need(22)], custom, stock);
  assert.deepEqual(
    result.advice.map((a) => [a.status, a.qty]),
    [
      ["预约", 100],
      ["建议", 100],
      ["建议", 10],
      ["待补", 90],
    ],
  );
  const capped = run([need(2), need(20)], custom);
  assert.deepEqual(
    capped.advice.map((a) => [a.status, a.qty]),
    [
      ["建议", 100],
      ["建议", 20],
      ["待补", 80],
    ],
  );
  assert.equal(capped.advice[0].late, 8);
  const blocked = run([need(20)], { ...custom, allowed: ["陆运"] }, stock, {
    allowed: ["海运"],
  });
  assert.equal(blocked.advice[0].status, "预约");
  const restricted = run(
    [need(10)],
    { ...custom, allowed: ["陆运"] },
    undefined,
    { allowed: ["海运"] },
  );
  assert.equal(restricted.advice[0].status, "待核");
});

test("案例16：每周四发车，节假日双向跳过，订舱、入库、供应商及采购逆推", () => {
  // 12/24 周四，订舱 1 天排除当天，12/31 休假，下一班为 1/7。
  const opts = {
    modes: [{ name: "周班", days: 10, weekdays: [4] }],
    holidays: ["2026-12-31"],
    bookingDays: 1,
    customsDays: 1,
    extraDays: 2,
    pickupDays: 2,
    supplierDays: 3,
  };
  const { advice } = run([need(20), need(27)], opts, undefined, {
    purchaseDays: 10,
  });
  assert.deepEqual(
    advice.map((a) => [a.depart, a.eta, a.latest, a.late]),
    [
      ["2027-01-07", "2027-01-20", "2026-12-24", 7],
      ["2027-01-07", "2027-01-20", "2027-01-07", 0],
    ],
  );
  const row = advice[1];
  assert.equal(row.bookBy, "2027-01-06");
  assert.equal(row.inbound, "2027-01-05");
  assert.equal(row.supplier, "2027-01-02");
  assert.equal(row.purchase, "2026-12-23");
});

test("案例9：供应商延期、国内入库和指定发运日取最晚，列出所有受影响订单", () => {
  const result = run(
    [need(5), need(6, 90, "B")],
    { ready: "2026-12-25", departure: "2026-12-26" },
    undefined,
    { supplierDate: "2026-12-27" },
  );
  assert.deepEqual(
    result.warnings.map((w) => w.order),
    ["A", "B"],
  );
  assert.deepEqual(
    result.advice.map((a) => [a.eta, a.late]),
    [
      ["2026-12-31", 2],
      ["2026-12-31", 1],
    ],
  );
  assert.match(result.advice[0].reason, /供应商交货/);
});

test("待核需求、异常参数、重复预约和不可靠库存不能建议出运", () => {
  const rows = [need(20)];
  for (const item of [
    run(rows, {}, { domestic: null, bookings: [] }),
    run(rows, { modes: [{ name: "无车", days: 3, weekdays: [] }] }),
    run(rows, { modes: [{ name: "错误", days: -1 }] }),
    run(rows, { ready: "2026-02-29" }),
    run(rows, {}, undefined, { stale: true }),
    run(rows, {}, undefined, { review: "核料待复核" }),
    run(rows, {}, { domestic: 200, bookings: [reserve, reserve] }),
    run([{ ...need(10), material: "未知物料" }]),
  ]) {
    assert.ok(item.warnings.length > 0);
    assert.ok(!item.advice.some((a) => a.status === "建议"));
  }
});

test("随机交叉校验：建议不超国内自由量，预约原量保持，合计不跨需求", () => {
  let seed = 229;
  function draw() {
    seed = (seed * 48271) % 2147483647;
    return seed % 1000;
  }
  for (let i = 0; i < 200; i++) {
    const domestic = draw(),
      reserved = draw() + 1;
    const needs = Array.from({ length: 5 }, (_, index) =>
      need(draw() % 23, draw(), String(index)),
    );
    const { advice } = run(
      needs,
      {},
      { domestic, bookings: [{ ...reserve, qty: reserved }] },
    );
    const sum = (rows: { qty: number }[]) =>
      rows.reduce((acc, a) => acc + a.qty, 0);
    assert.equal(sum(advice.filter((a) => a.status === "预约")), reserved);
    assert.equal(
      sum(advice.filter((a) => a.status === "建议")),
      Math.min(domestic, Math.max(0, sum(needs) - reserved)),
    );
    for (const n of needs)
      assert.equal(sum(advice.filter((a) => a.order === n.order)), n.qty);
  }
});

test("计件规格限制及小数米数均守恒", () => {
  const opts = {
    strategy: "自定义",
    customQty: 2.5,
    customMode: "海运",
  } as const;
  const invalid = run([need(20)], opts, undefined, { unit: "颗", quantum: 1 });
  assert.equal(invalid.advice[0].status, "待核");
  assert.match(invalid.warnings[0].reason, /计量/);
  const fractional = run(
    [need(20, 0.1), need(21, 0.2)],
    {},
    { domestic: 0.3, bookings: [] },
  );
  assert.deepEqual(
    fractional.advice.map((a) => [a.available, a.qty]),
    [
      [0.3, 0.1],
      [0.2, 0.2],
    ],
  );
  assert.equal(fractional.advice[1].status, "建议");
});

test("有效预约按预计到厂先后匹配，已过期未发的余量仍有来源和警告", () => {
  const bookings = [
    { ...reserve, id: "过期", date: "2026-12-23", eta: "2026-12-29" },
    { ...reserve, id: "后到", date: "2026-12-24", eta: "2027-01-03" },
    { ...reserve, id: "先到", date: "2026-12-26", eta: "2026-12-30" },
  ];
  const needs = [need(6), need(10, 100, "B")];
  for (const rows of [bookings, bookings.slice().reverse()]) {
    const { advice, warnings } = run(
      needs,
      {},
      { domestic: 200, bookings: rows },
    );
    assert.deepEqual(
      advice.map((a) => [a.status, a.booking, a.order, a.qty]),
      [
        ["预约", "先到", "A", 100],
        ["预约", "后到", "B", 100],
        ["预约", "过期", "", 100],
      ],
    );
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0].source, "过期");
    assert.equal(warnings[0].date, "2026-12-23");
    assert.match(warnings[0].reason, /未确认发出/);
  }
});

test("运输日数、班期和推算后的日期必须有效，不能静默截断日期", () => {
  const mode = { name: "试算", days: 3650 };
  for (const opts of [
    { modes: [{ ...mode, days: 3651 }] },
    { modes: [{ ...mode, days: 0.5 }] },
    { modes: [{ ...mode, weekdays: [7] }] },
    { modes: [mode], customsDays: 1 },
    { bookingDays: -1 },
    { extraDays: Infinity },
    { supplierDays: 3651 },
    { pickupDays: 1.5 },
    { ready: "9999-12-31" },
    { departure: "9999-12-31", holidays: ["9999-12-31"] },
    { supplierDate: "9999-12-31", supplierDays: 1 },
    { holidays: ["2026-02-29"] },
  ]) {
    const { advice, warnings } = run([need(20)], opts);
    assert.equal(advice[0].status, "待核");
    assert.equal(advice[0].eta, null);
    assert.match(warnings[0].reason, /运输参数或日期无效/);
  }
  const old = run([{ ...need(20), date: "0000-01-01" }]);
  assert.equal(old.advice[0].status, "待核");
  assert.match(old.warnings[0].reason, /倒排超出/);
  assert.equal(run([need(3650)], { modes: [mode] }).advice[0].late, 0);
  assert.equal(
    run([need(0)], { modes: [{ ...mode, days: 0 }] }).advice[0].eta,
    now,
  );
});
