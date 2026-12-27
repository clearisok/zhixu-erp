// Build a test copy. Use a separate, ephemeral loopback port
// and an in-memory SQLite per run. No acceptance scenarios are overwritten.
import assert from "node:assert/strict";
import { execFileSync, fork } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRequire } from "node:module";
const { chromium } = createRequire(resolve(".tmp-planner", "browser.mjs"))(
  "playwright-core",
);
execFileSync(process.execPath, ["planning/preview.mjs", "test-build"], {
  stdio: "inherit",
});
const server = fork(resolve("planning/preview.mjs"), ["test-server"], {
  execArgv: ["--import", "tsx"],
});
const out = resolve("outputs/zhixu-demo");
mkdirSync(out, { recursive: true });
let browser;
try {
  const [url] = await Promise.race([
    once(server, "message"),
    once(server, "exit").then(() => {
      throw Error("预览服务退出");
    }),
  ]);
  browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH ||
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
    args: process.platform === "darwin" ? ["--use-mock-keychain"] : [],
  });
  const p = await browser.newPage({
    viewport: { width: 1440, height: 950 },
    locale: "zh-CN",
    acceptDownloads: true,
  });
  p.setDefaultTimeout(6000);
  const errors = [],
    calls = [];
  function check(page) {
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => {
      if (!r.url().startsWith(url + "/") && !r.url().startsWith("blob:"))
        errors.push(r.url());
      if (r.url().includes("/api/v1/")) errors.push(r.url());
      if (r.url().includes("/api/")) calls.push(r.url().split("/api/")[1]);
    });
    page.on("response", (r) => {
      if (!r.ok()) errors.push(r.status() + " " + r.url());
    });
  }
  check(p);
  let count = 0;
  const snap = async (name, page = p) => {
    await page.evaluate(
      () =>
        new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(() => r(0))),
        ),
    );
    await page.screenshot({ path: resolve(out, name + ".png") });
    count++;
  };
  const button = (name) => p.getByRole("button", { name, exact: true });
  const tab = async (name) => {
    await p
      .locator('nav[aria-label="齐套视图"]')
      .getByText(name, { exact: true })
      .click();
  };
  const has = async (text, root = p) => {
    await root
      .getByText(text, { exact: false })
      .filter({ visible: true })
      .first()
      .waitFor();
  };
  let time = performance.now();
  await p.goto(url);
  const side = async (name) =>
    p
      .getByRole("navigation", { name: "主导航", exact: true })
      .getByRole("button", { name, exact: true })
      .click();
  const summary = p.locator(".demo-summary");
  const firstSlot = p.locator("button.wb-week").first();
  await has("1,700 / 1,800 件", summary);
  await has("黑色拉链缺 100 条", summary);
  const productionMs = performance.now() - time;
  await snap("00-production");
  await p.locator(".ps-group-nav button").nth(1).click();
  await has("3,000 / 5,000 件", summary);
  assert.match(await firstSlot.innerText(), /黑色/);
  await snap("00a-group2");
  await button("试用白色先做 · 多出运 2,000 件").click();
  await has("5,000 / 5,000 件", summary);
  assert.match(await firstSlot.innerText(), /白色/);
  await snap("00b-white-first");
  await button("恢复原方案").click();
  await has("3,000 / 5,000 件", summary);
  assert.match(await firstSlot.innerText(), /黑色/);
  await button("试排 FT2632-C · 白色").click();
  assert.equal(await p.getByLabel("排单段").inputValue(), "S-B2");
  await p
    .getByRole("group", { name: "排单与物料" })
    .getByRole("button", { name: "生产组" })
    .click();
  await has("3,000 / 5,000 件", summary);
  await side("物料追踪");
  await button("出运建议").click();
  await p.locator(".mt-advice").waitFor();
  await has("FT2618-KH", p.locator(".mt-advice"));
  await snap("00c0-original-advice");
  await button("物料详情").click();
  const search = p.getByPlaceholder("合同、款号、物料、颜色、单号");
  await search.fill("FT2618-KH");
  const zipper = p
    .locator(".mt-item button")
    .filter({ hasText: "黑色拉链" })
    .first();
  await zipper.waitFor();
  await p.waitForLoadState("networkidle");
  await snap("00c-materials");
  await zipper.click();
  await button("模拟到货 · 黑色 · 1组").waitFor();
  await snap("00d-material");
  await has("1,700 / 1,800 件", summary);
  await button("模拟补到 100 条").click();
  await has("1,800 / 1,800 件", summary);
  await snap("00d2-replenished");
  await side("生产排单");
  await has("1,800 / 1,800 件", summary);
  await button("恢复原方案").click();
  await has("1,700 / 1,800 件", summary);
  await side("物料追踪");
  await search.fill("FT2618-KH");
  await zipper.click();
  await button("模拟到货 · 黑色 · 1组").click();
  assert.equal(await p.getByLabel("排单段").inputValue(), "S-A1");
  assert.equal(await p.getByLabel("模拟物料").inputValue(), "Z01");
  await button("添加模拟到货").waitFor();
  await snap("00e-arrival");
  await side("跟单台");
  await has("FT2618-KH", p.locator(".wf-wrap"));
  await snap("00f-follow");
  await side("订单流程");
  await has("FT2618-KH", p.locator(".v5"));
  await snap("00g-workflow");
  await side("订单中心");
  await has("FT2618-KH", p.locator(".wb-contracts"));
  await p
    .locator(".wb-contracts button")
    .filter({ hasText: "FT2632-C" })
    .click();
  await has("防水拉链", p.locator(".wb-inspector"));
  await snap("00g2-orders");
  await button("查看订单").click();
  await has("FT2632-C", p.locator(".wf-wrap"));
  await side("出运批次");
  await button("模拟批次 Z02-8").waitFor();
  assert.equal(await button("模拟批次 F01-2").count(), 0);
  await snap("00g3-order-transit");
  await side("生产排单");
  await has("1,700 / 1,800 件", summary);
  await side("出运批次");
  const invoice = button("模拟批次 F01-2");
  await invoice.waitFor();
  await snap("00h-transit");
  await invoice.click();
  await has("斜纹面料", p.getByRole("dialog"));
  await snap("00i-batch");
  await p.keyboard.press("Escape");
  await button("分批出运建议").click();
  await has("空运");
  await side("生产排单");
  await has("1,700 / 1,800 件", summary);

  time = performance.now();
  await button("动态齐套").click();
  await has("FT2618-KH");
  const readyMs = performance.now() - time;
  await snap("01-overview");
  const row = p.locator("tbody tr").first();
  assert.match(await row.innerText(), /1,700/);
  await row.getByRole("button").first().click();
  await has("1,080");
  await snap("02-order");
  await p.keyboard.press("Escape");
  await p.getByLabel("快速查找").fill("FT2632-C");
  assert.equal(await p.locator("tbody tr").count(), 2);
  await button("显示列").click();
  await p.getByLabel("可包装", { exact: true }).uncheck();
  assert.equal(
    await p.getByRole("columnheader", { name: "可包装" }).count(),
    0,
  );
  await p.getByLabel("可包装", { exact: true }).check();
  await button("清空筛选").click();
  await tab("每日时间轴");
  await snap("03-timeline");
  await p.getByLabel("时间轴指标").selectOption("consumed");
  await has("1,080");
  await button("收起物料").click();
  assert.equal(await p.locator("tr.detail").count(), 0);
  await button("展开全部").click();
  const frame = await p.locator(".gantt").evaluate(async (el) => {
    let last = performance.now();
    const frames = [];
    for (let i = 0; i < 45; i++) {
      el.scrollLeft = i * 20;
      el.scrollTop = i * 9;
      await new Promise((r) => requestAnimationFrame(r));
      const n = performance.now();
      frames.push(n - last);
      last = n;
    }
    return {
      p95: frames.sort((a, b) => a - b)[42],
      x: el.scrollLeft,
      y: el.scrollTop,
    };
  });
  assert.ok(frame.x > 0 && frame.y > 0);
  await tab("缺料风险");
  await snap("04-risks");
  await button("今天").click();
  await has("可能停工");
  await has("已预约未出运");
  await button("清空筛选").click();
  await tab("分色排单");
  await snap("05-colors");
  const white = p.locator("tbody tr").filter({ hasText: "白色" }).first();
  await white.getByText("锁定", { exact: true }).click();
  assert.match(await white.innerText(), /12\/26/);
  await button("撤销").click();
  await p.getByLabel("B2组别").selectOption("12组");
  await button("撤销").click();
  assert.equal(await p.getByLabel("B2组别").inputValue(), "2组");
  await tab("出运建议");
  await has("空运");
  await has("海运");
  await snap("06-freight");
  await p.locator("tr").filter({ hasText: "海运" }).first().click();
  await has("最晚采购");
  assert.match(
    await p.locator(".days [aria-pressed=true]").innerText(),
    /01\/14/,
  );
  await snap("06b-deadlines");
  await p.keyboard.press("Escape");
  await tab("物料分配");
  await snap("07-allocation");
  await tab("方案对比");
  await has("增加 2000 件");
  await snap("08-simulation");
  await button("试用换色顺序").click();
  await p.getByPlaceholder("例如 白色先做").fill("先白后黑");
  await button("保存本地方案").click();
  await has("已载入 1 份");
  await p.reload();
  await tab("方案对比");
  await has("先白后黑");
  await button("按建议模拟到货").click();
  await p.getByPlaceholder("例如 白色先做").fill("按建议到货");
  await button("保存本地方案").click();
  await has("已载入 2 份");
  await button("运输策略").click();
  assert.equal(await button("刷新模拟发运").isEnabled(), true);
  const beforeDelay = await row.innerText();
  await p.getByLabel("运输延迟 · 天").fill("30");
  assert.notEqual(await row.innerText(), beforeDelay);
  await button("撤销").click();
  assert.equal(await row.innerText(), beforeDelay);
  await p.getByLabel("运输延迟 · 天").fill("3");
  await snap("09-comparison");
  await button("恢复原方案").click();
  await tab("生产总览");
  await p.getByLabel("库存口径").selectOption("confirmed");
  assert.match(await row.innerText(), /900/);
  await button("恢复原方案").click();
  time = performance.now();
  const [download] = await Promise.all([
    p.waitForEvent("download"),
    button("导出 Excel").click(),
  ]);
  const file = resolve(out, "production.xlsx");
  await download.saveAs(file);
  const exportMs = performance.now() - time;
  const excel = JSON.parse(
    execFileSync("python3", ["planning/check_excel.py", file, "--sample"], {
      encoding: "utf8",
    }),
  );
  const phone = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
    locale: "zh-CN",
  });
  check(phone);
  await phone.goto(url);
  await has("1,700 / 1,800 件", phone.locator(".demo-summary"));
  await snap("10a-mobile-production", phone);
  await phone.getByLabel("当前生产组").selectOption("2组");
  await phone.getByRole("button", { name: /试用白色先做/ }).tap();
  await has("5,000 / 5,000 件", phone.locator(".demo-summary"));
  await phone.getByRole("button", { name: "恢复原方案" }).tap();
  await has("3,000 / 5,000 件", phone.locator(".demo-summary"));
  await phone.getByRole("button", { name: "动态齐套" }).tap();
  await has("FT2618-KH", phone);
  assert.equal(
    await phone.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await snap("10-mobile", phone);
  await phone.locator("tbody tr").first().getByRole("button").tap();
  await has("1,080", phone);
  await snap("11-mobile-detail", phone);
  assert.deepEqual(errors, []);
  const report = {
    chrome: browser.version(),
    productionMs,
    readyMs,
    exportMs,
    frame,
    calls,
    count,
    excel,
    errors,
  };
  writeFileSync(resolve(out, "browser.json"), JSON.stringify(report, null, 2));
  console.log(report);
} finally {
  await browser?.close();
  server.kill("SIGTERM");
}
