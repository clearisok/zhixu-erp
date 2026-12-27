import assert from "node:assert/strict";
import test from "node:test";
import { demoQueue } from "./demo-queue.ts";
import { calculate } from "./engine.ts";
import { sample } from "./sample.ts";

const directory = { search: "", offset: 0, limit: 20 };

test("生产组与订单目录按本地合同分页，色码行分别显示并共享物料关联", async () => {
  const p = sample(),
    client = demoQueue(p, calculate(p));
  const groups = await client.groups({
    ...directory,
    status: "relevant",
    limit: 2,
  });
  assert.equal(groups.total, p.groups.length);
  assert.equal(groups.hasMore, true);
  assert.deepEqual(
    groups.items.map((g) => [g.id, g.plannedQuantity, g.canCreate]),
    [
      ["1组", "1800", false],
      ["2组", "5000", false],
    ],
  );
  assert.equal(groups.ordersById.B1.contractNo, "SC-2632");
  assert.equal(groups.items[1].headAssignmentId, "S-B1");
  assert.equal(
    (await client.groups({ ...directory, status: "disabled" })).total,
    0,
  );
  assert.equal(
    (
      await client.groups({
        ...directory,
        status: "enabled",
        search: "一车间 金边",
        offset: 2,
      })
    ).items[0].id,
    "3组",
  );
  const queue = await client.queue("2组");
  assert.deepEqual(
    queue.assignments.map((a) => [
      a.orderId,
      a.colorNameSnapshot,
      a.plannedQuantity,
      a.plannedStartDate,
    ]),
    [
      ["B1", "黑色", "2000", "2026-12-24"],
      ["B1", "白色", "3000", "2026-12-26"],
    ],
  );
  const order = await client.order("B1");
  assert.deepEqual(order.assignments, queue.assignments);
  assert.equal(order.order.colors.length, 2);
  assert.equal(order.summary.quantity, "5000");
  assert.deepEqual(
    [order.canEdit, order.canCreate, order.canComplete],
    [false, false, false],
  );
  const list = await client.orders({
    ...directory,
    allocation: "all",
    search: "Po-b2 linden",
  });
  assert.deepEqual(list.items, [order.summary]);
  assert.deepEqual((await client.queue("15组")).assignments, []);
});

test("排单采用试算日窗口，执行历史不写预测或订单已完成量", async () => {
  const p = sample();
  const r = calculate(p),
    client = demoQueue(p, r);
  const queue = await client.queue("1组");
  assert.equal(r.rows.find((d) => d.order === "A1")?.executed, 900);
  assert.equal(queue.assignments[0].plannedQuantity, "1800");
  assert.equal(queue.assignments[0].plannedEndDate, "2026-12-25");
  assert.deepEqual(queue.executions, {});
  const actual = await client.executionHistory("S-A1");
  assert.equal(actual.execution, null);
  assert.deepEqual(actual.history, []);
  const plan = await client.history("S-F1");
  assert.equal(plan.assignment.requiredWorkdays, 3);
  assert.equal(plan.assignment.plannedEndDate, "2027-01-14");
  assert.equal(plan.history[0].snapshot.plannedQuantity, "10000");
  assert.equal(plan.history[0].recordedAt, r.time);
  assert.match(plan.history[0].reason, /本地试算/);
  assert.deepEqual((await client.history("S-F1", 1, 1)).history, []);
  const tracking = await client.orderTracking("B1");
  assert.equal(tracking.canEdit, false);
  assert.match(tracking.tracking!.remark, /本地试算.*黑色.*白色/);
  assert.deepEqual(
    (await client.orderTrackingHistory("B1")).history[0].snapshot,
    tracking.tracking,
  );
});

test("待排按已完成加已排计算，缺失订单总量保持未知", async () => {
  const p = sample();
  p.orders[0].done = 200;
  p.segments[0].qty = 1000;
  p.segments.find((s) => s.order === "C1")!.qty = 0;
  p.segments.find((s) => s.order === "D1")!.qty += 100;
  p.orders.find((o) => o.id === "E1")!.total = 99;
  const client = demoQueue(p, calculate(p));
  const detail = await client.order("A1");
  assert.equal(detail.summary.completedQuantity, "200");
  assert.equal(detail.summary.accountedQuantity, "1200");
  assert.equal(detail.summary.remainingQuantity, "600");
  assert.deepEqual(detail.executions, {});
  const remaining = await client.orders({
    ...directory,
    allocation: "remaining",
  });
  assert.deepEqual(
    remaining.items.map((o) => [o.id, o.allocationState]),
    [
      ["A1", "partial"],
      ["C1", "unassigned"],
    ],
  );
  assert.equal(
    (await client.orders({ ...directory, allocation: "overassigned" })).items[0]
      .overassignedQuantity,
    "100",
  );
  const unknown = (await client.orders({ ...directory, allocation: "unknown" }))
    .items[0];
  assert.equal(unknown.id, "E1");
  assert.equal(unknown.remainingQuantity, null);
});

test("锁定时段与外发资源按计算结果展示，快照隔离且无写接口", async () => {
  const p = sample();
  p.segments.find((s) => s.order === "B2")!.locked = true;
  p.groups[0].type = "外发";
  p.segments[0].locked = true;
  const client = demoQueue(p, calculate(p));
  const queue = await client.queue("2组");
  assert.equal(queue.assignments[0].id, "S-B2");
  assert.equal(queue.assignments[0].dateMode, "manual_fixed");
  queue.assignments[0].plannedQuantity = "999";
  assert.equal(
    (await client.queue("2组")).assignments[0].plannedQuantity,
    "3000",
  );
  const detail = await client.order("A1");
  const a = detail.assignments[0];
  assert.equal(a.outsourceFactoryId, "1组");
  assert.equal(
    detail.resources[a.resourceSnapshotHash].executionType,
    "outsource",
  );
  assert.deepEqual(Object.keys(client).sort(), [
    "executionHistory",
    "groups",
    "history",
    "order",
    "orderTracking",
    "orderTrackingHistory",
    "orders",
    "queue",
  ]);
  await assert.rejects(
    client.queue("1组", () => false),
    /已切换/,
  );
  await assert.rejects(client.order("不存在"), /找不到/);
});
