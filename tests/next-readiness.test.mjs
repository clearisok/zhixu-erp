import test from "node:test";
import assert from "node:assert/strict";
import { lead, readiness, shift } from "../features/next-desk/readiness.ts";
const now = "2026-12-20",
  start = shift(now, 10);
const line = {
  id: "1",
  order_id: "o",
  name: "羊毛",
  unit: "米",
  demand: "0.3000",
  supply: "客供",
};
const batch = (amount, n, arrived = null) => ({
  departed: now,
  eta: n === null ? null : shift(now, n),
  items: [{ line: "1", amount, arrived }],
});
const read = (shipments, lines = [line], day = start) =>
  readiness({ lines, shipments }, "o", day, now);
test("分类优先级与自然日倒推", () => {
  assert.deepEqual(
    ["吊牌", "主唛", "里布", "拉链", "四合扣", "面料", "其他", "包装纽扣"].map(
      lead,
    ),
    [0, 2, 5, 3, 3, 7, 7, 0],
  );
  assert.equal(shift("2028-03-01", -1), "2028-02-29");
});
test("按日累计到首次覆盖，按时、偏紧与迟到边界", () => {
  const r = read([batch("0.2", 3), batch("0.1", 1), batch("0.4", 11)]);
  assert.equal(r.eta, "2026-12-23");
  assert.equal(r.rank, 3);
  assert.equal(read([batch("0.3", 10)]).rank, 2);
  assert.equal(read([batch("0.3", 11)]).rank, 0);
  assert.equal(read([batch("0.3", 11, now)]).rank, 4);
  assert.equal(read([batch("0.3", 3)], undefined, null).rank, 1);
});
test("预约、缺日期、过期无收货、厂供与无数据均不推定覆盖", () => {
  for (const b of [
    batch("1", null),
    batch("1", -1),
    { ...batch("1", 3), departed: start },
  ]) {
    assert.equal(read([b]).rank, 1);
    assert.equal(read([b]).eta, null);
  }
  assert.equal(read([], []).rank, 1);
  assert.equal(read([], [{ ...line, supply: "厂供" }]).excluded, 1);
});
test("物理订单与行隔离，整单风险取最差，未齐不推算整单日期，精确差额", () => {
  const r = read(
    [batch("0.3", 11)],
    [line, { ...line, id: "2", unit: "件" }, { ...line, order_id: "other" }],
  );
  assert.equal(r.issues, 2);
  assert.equal(r.rank, 0);
  assert.equal(r.eta, null);
  assert.match(
    read(
      [batch("90000000000000.0122", 1)],
      [{ ...line, demand: "90000000000000.0123" }],
    ).rows[0].reason,
    /0\.0001米/,
  );
  assert.match(read([], [{ ...line, demand: "10" }]).rows[0].reason, /10米/);
});
