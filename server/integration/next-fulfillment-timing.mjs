import assert from "node:assert/strict";
import { loadExistingBootstrapActor } from "../sales-orders/bootstrap-runner.ts";
import { createAinuokeSalesOrder } from "../sales-orders/service.ts";
import { day } from "./next-fulfillment-fixture.mjs";

// Optional diagnostic on the same isolated build. Never assert a machine-specific
// latency budget, or require a future implementation to keep loading every page.
export async function measureHandoff(
  t,
  fixture,
  { login, navigate, command, evaluate, has, until, expand, screen },
) {
  const { pool, request, primary } = fixture;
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
  // Verify recovery without turning an undesirable dependency into a passing requirement.
  await login("follow");
  await command("Network.setBlockedURLs", {
    urls: ["*/sales-orders?limit=50&offset=50"],
  });
  await navigate("orders", focus.id);
  await until(
    "document.body.innerText.includes('本单履约路径')||!!document.querySelector('.wn-empty [role=alert]')",
    "first page or error",
  );
  const blocked = await evaluate(
    "!!document.querySelector('.wn-empty [role=alert]')",
  );
  t.diagnostic(
    "Page 1 contract " +
      focus.salesContractNo +
      " blocked by page 2: " +
      blocked,
  );
  if (blocked) await screen("last-page-error");
  await command("Network.setBlockedURLs", { urls: [] });
  if (blocked)
    await evaluate("document.querySelector('.wn-empty button').click()");
  await has("本单履约路径");
  await until(
    "document.querySelector('[aria-label=工作区订单范围]')?.value===" +
      JSON.stringify(focus.id),
    "restored contract",
  );
  await screen("last-page-recovered");
}
