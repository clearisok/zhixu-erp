import assert from "node:assert/strict";
import { loadExistingBootstrapActor } from "../sales-orders/bootstrap-runner.ts";
import { createAinuokeSalesOrder } from "../sales-orders/service.ts";
import { day } from "./next-fulfillment-fixture.mjs";

export async function prepareTwoPages({ pool, request }) {
  const admin = await loadExistingBootstrapActor(pool, "demo");
  const list = () => request("follow", "sales-orders?limit=50&offset=0");
  const initial = await list();
  for (let i = initial.page.total; i < 51; i++) {
    const key = "DRILL-" + i;
    await createAinuokeSalesOrder(pool, admin, {
      source: {
        sourceId: key,
        sourceRowIdentity: key,
        salesContractNo: key,
        insideOrderNo: key,
        lifecycleStatusRaw: "生效",
        contractDate: "2026-11-01",
        contractDeliveryDate: day(50),
        styleNo: key,
        companyNameSnapshot: "演练",
        customerNameSnapshot: "合成样例",
        brandNameSnapshot: "合成",
        quantity: 100,
        sourceHash: key,
        fetchedAt: "2026-11-01T04:00:00Z",
      },
      colors: [],
    });
  }
  const firstPage = await list();
  assert.equal(firstPage.page.total, 51);
  return firstPage;
}

// Optional diagnostic on the same isolated build. Never assert a machine-specific
// latency budget, or require a future implementation to keep loading every page.
export async function measureHandoff(
  t,
  fixture,
  { login, navigate, command, evaluate, has, until, expand, screen },
) {
  const { request, primary } = fixture;
  const firstPage = await prepareTwoPages(fixture);
  const focus =
    firstPage.salesOrders.find((order) => order.id === primary) ??
    firstPage.salesOrders[0];
  await command("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1024,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const step = (label) =>
    evaluate(
      "[...document.querySelectorAll('nav[aria-label=订单流程] button')].find(b=>b.innerText.trim()===" +
        JSON.stringify(label) +
        ").click()",
    );
  const active = (label) =>
    until(
      "document.querySelector('nav[aria-label=订单流程] [aria-current=step]')?.innerText.trim()===" +
        JSON.stringify(label),
      label,
    );
  const offsets = () =>
    evaluate(
      "performance.getEntriesByType('resource').filter(e=>new URL(e.name).pathname==='/api/v1/sales-orders').map(e=>new URL(e.name).searchParams.get('offset'))",
    );
  for (const [job, space, label, other, needle] of [
    ["follow", "orders", "订单履约", "采购协同", "预计晚于上线"],
    ["buyer", "buy", "采购协同", "订单履约", "100 / 60 / 40 套"],
    ["planner", "make", "生产排单", "订单履约", "预计晚于上线"],
    ["finance", "money", "经营核算", "订单履约", "−¥104.20"],
  ]) {
    await login(job);
    const timings = { direct: [], back: [], refresh: [], offsets: [] };
    async function time(bucket, action) {
      const start = performance.now();
      await action();
      await active(label);
      await until(
        "document.querySelector('[aria-label=工作区订单范围]')?.value===" +
          JSON.stringify(primary),
        "contract",
      );
      if (job === "buyer") await expand();
      await has(needle);
      if (job === "finance") await has("全年度");
      if (job === "planner") await has("缝线");
      timings[bucket].push(Math.round(performance.now() - start));
    }
    for (let i = 0; i < 5; i++) {
      await command("Network.setCacheDisabled", { cacheDisabled: true });
      await time("direct", () => navigate(space));
      await command("Network.setCacheDisabled", { cacheDisabled: false });
      const requests = [await offsets()];
      await step(other);
      await active(other);
      await time("back", () => step(label));
      requests.push(await offsets());
      await time("refresh", async () => {
        await evaluate(
          "window.previousWorkflow=document.querySelector('.v5');document.querySelector('[aria-label=刷新记录]').click()",
        );
        await until(
          "!window.previousWorkflow.isConnected&&document.querySelector('[aria-busy=false] .v5')!==null",
          "refresh",
        );
      });
      requests.push(await offsets());
      timings.offsets.push(requests);
    }
    t.diagnostic(job + " " + JSON.stringify(timings));
  }
  // Force the second request to fail. Neither a page-one order nor a deep
  // link to the final contract may be replaced by another order or a blank desk.
  await login("follow");
  const last = (await request("follow", "sales-orders?limit=50&offset=50"))
    .salesOrders[0];
  assert.ok(!firstPage.salesOrders.some((o) => o.id === last.id));
  const selector = "document.querySelector('[aria-label=工作区订单范围]')";
  const offline = () =>
    command("Network.setBlockedURLs", {
      urls: ["*/sales-orders?limit=50&offset=50"],
    });
  for (const contract of [focus, last]) {
    await offline();
    await navigate("orders", contract.id);
    await has("其余订单读取失败");
    await has("本单履约路径");
    assert.equal(await evaluate(selector + ".value"), contract.id);
    assert.equal(
      await evaluate(selector + ".options.length"),
      contract === focus ? 51 : 52,
    );
    assert.ok(
      await evaluate(
        "document.querySelector('.v5-context').innerText.includes(" +
          JSON.stringify(contract.salesContractNo || contract.orderNo) +
          ")",
      ),
    );
    await screen(
      contract === focus ? "page-one-interrupted" : "page-two-interrupted",
    );
    await command("Network.setBlockedURLs", { urls: [] });
    const firstReads = (await offsets()).filter((o) => o === "0").length;
    assert.equal(firstReads, 1);
    await evaluate(
      "window.savedWorkflow=document.querySelector('.v5');document.querySelector('.wn-notice[role=alert] button').click()",
    );
    await until(
      selector + "?.options.length===52&&!document.querySelector('.wn-notice')",
      "complete after retry",
    );
    assert.equal(await evaluate(selector + ".value"), contract.id);
    assert.ok(await evaluate("window.savedWorkflow.isConnected"));
    assert.equal((await offsets()).filter((o) => o === "0").length, firstReads);
    assert.ok((await offsets()).includes("50"));
    if (contract === focus) await screen("last-page-recovered");
  }
  // If even the individual read is offline, do not substitute an unrelated
  // contract or infer the requested order is missing from a partial page.
  await command("Network.setBlockedURLs", {
    urls: ["*/sales-orders?limit=50&offset=50", "*/sales-orders/" + last.id],
  });
  await navigate("", last.id);
  await has("其余订单读取失败");
  assert.equal(
    await evaluate("document.querySelector('.wf-summary')===null"),
    true,
  );
  assert.doesNotMatch(
    await evaluate("document.body.innerText"),
    /找不到对应订单/,
  );
  await command("Network.setBlockedURLs", { urls: [] });
  await evaluate(
    "document.querySelector('.wn-notice[role=alert] button').click()",
  );
  await until(
    "document.querySelector('.wf-summary')?.innerText.includes(" +
      JSON.stringify(last.styleNo) +
      ")",
    "requested contract, no substitute",
  );
  await offline();
  await navigate("", "");
  await has("其余订单读取失败");
  await has("部分记录");
  assert.equal(
    await evaluate("document.querySelectorAll('.wf-list button').length>0"),
    true,
  );
  assert.doesNotMatch(
    await evaluate("document.querySelector('.wf-queue').innerText"),
    /单 · 按跟进优先级/,
  );
  await screen("queue-interrupted");
  await login("buyer");
  await navigate("buy", "");
  await has("其余订单读取失败");
  await has("订单列表尚未读全");
  assert.doesNotMatch(
    await evaluate("document.body.innerText"),
    /新增(?:本站)?需求|合并采购/,
  );
  await navigate("buy", primary);
  await expand();
  await has("100 / 60 / 40 套");
  await has("无排单查看权限");
  assert.doesNotMatch(
    await evaluate("document.body.innerText"),
    /新增(?:本站)?需求|登记采购合同/,
  );
  await command("Network.setBlockedURLs", { urls: [] });
  t.diagnostic(
    "51 orders: first + final contract readable on page-two failure, full recovery, no partial totals or batch actions",
  );
}
