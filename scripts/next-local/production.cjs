/* eslint-disable @typescript-eslint/no-require-imports -- Node CJS bootstrap loads TypeScript through tsx. */
const { randomUUID } = require("node:crypto");
module.exports = async ({ m, pool, actor, day }) => {
  const resource = async (kind, fields) => {
    const data = {
      name: fields.name,
      enabled: true,
      remark: "本机试用示例",
      ...fields,
    };
    const x = await m(
      "production-resources/service",
    ).executeProductionResourceCommand(
      pool,
      actor,
      m("production-resources/contract").parseProductionResourceCommand({
        requestId: randomUUID(),
        action: "create",
        kind,
        resourceId: null,
        expectedVersion: 0,
        data,
      }),
    );
    if (x.status !== "applied") throw Error(x.error.code);
    return x.resource;
  };
  const cal = await resource("calendars", {
    name: "示例工作日历",
    workingWeekdays: [1, 2, 3, 4, 5, 6],
    exceptions: [],
  });
  const site = await resource("sites", {
    name: "金边示例工厂",
    countryCode: null,
    productionCalendarId: cal.id,
    preProductionSampleLeadDays: 2,
  });
  const service = m("production-scheduling/service");
  const orders = (
    await m("sales-orders/repository").listSalesOrders(pool, {
      limit: 10,
      offset: 0,
      sortBy: "orderNo",
      sortDirection: "asc",
    })
  ).items;
  for (const [i, name] of ["针织一组", "梭织二组"].entries()) {
    const group = await resource("groups", {
      name,
      shortName: name,
      productionSiteId: site.id,
      sortOrder: i,
    });
    const o = orders.find((o) => o.styleNo === ["FX-670", "DR-992"][i]);
    const current = await service.readOrderProductionPlans(pool, actor, o.id);
    const data = {
      executionType: "internal",
      executorId: group.id,
      colorId: null,
      plannedQuantity: String(o.quantity),
      duration: { mode: "workdays", workdays: 5 + i },
      dates: { mode: "auto_queue", startDate: day(2 + i) },
      remark: "示例排期",
    };
    const preview = await service.previewProductionPlan(pool, actor, {
      action: "create",
      orderId: o.id,
      expectedPlanVersion: current.order.planVersion,
      assignmentId: null,
      expectedVersion: 0,
      data,
    });
    const x = await service.executeProductionPlan(pool, actor, {
      requestId: randomUUID(),
      intent: preview.intent,
      previewHash: preview.previewHash,
    });
    if (x.status !== "applied") throw Error(x.error.code);
  }
};
