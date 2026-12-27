// Run with node --import tsx planning/local-browser.mjs. Clear browser state
// and in-memory histories per run. Only the private preview folder gets data.
import assert from "node:assert/strict";
import { execFileSync, fork } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import { calculate } from "./engine.ts";
import { plus } from "./model.ts";
import { orderMaterials, previewDispatch } from "./order-decision.ts";
import { freightSummary } from "./local-freight.ts";
import { loadLocalSource } from "./local-source.ts";
import { validate } from "./api.ts";
import { demoWorkbook } from "./demo-workbook.ts";
import { demoTracking } from "./demo-tracking.ts";
import { withTransport } from "./compare.ts";
const { chromium } = createRequire(resolve(".tmp-planner", "browser.mjs"))(
  "playwright-core",
);
process.umask(0o077);
const out = resolve(".tmp-planning-real", "acceptance-checks");
mkdirSync(out, { recursive: true, mode: 0o700 });
let browser,
  server,
  step = "source";
const evidence = { screens: [], external: 0, errors: 0 };
try {
  const source = await loadLocalSource();
  const { catalog, selected, input } = source.select();
  let trials = 0,
    tail,
    manyReasons;
  for (const c of catalog.filter((c) => !c.issue)) {
    for (const split of [false, true]) {
      const p = source.select([c.key], split).input;
      validate(p, p.version);
      const r = calculate(p);
      assert.equal(
        p.orders.reduce((n, o) => n + o.qty, 0),
        c.qty,
      );
      assert.equal(
        r.rows.reduce((n, d) => n + d.qty, 0),
        c.qty,
      );
      assert.ok(p.orders.every((o) => p.usage.some((u) => u.order === o.id)));
      if (!split) {
        const s = r.summary[0],
          items = orderMaterials(p, r);
        const reasons = new Set(r.warnings.map((w) => w.reason));
        if (reasons.size > (manyReasons?.size ?? 3))
          manyReasons = { key: c.key, size: reasons.size };
        assert.equal(items.length, p.materials.length);
        if (
          !tail &&
          s.ship > 0 &&
          s.ship < s.plan &&
          !s.incomplete &&
          s.first === s.end &&
          s.limit.length === 2 &&
          r.advice.length === 2 &&
          r.advice.every(
            (a) =>
              a.status === "待补" &&
              a.available === 0 &&
              a.date >= plus(p.today, 10),
          )
        ) {
          const dates = new Map(
            items
              .filter((i) => i.first)
              .map((i, k) => [i.m.id, plus(i.deadline, k ? -5 : -7)]),
          );
          const proposal = previewDispatch(p, r, dates, {});
          if (
            proposal.lots.length === 2 &&
            proposal.result.summary[0].ship === s.plan
          )
            tail = { key: c.key, s, dates, proposal, original: r };
        }
      }
      const tracking = demoTracking(p, r, new URLSearchParams("flat=1"));
      assert.ok(tracking.items.length > 0);
      assert.equal(demoWorkbook(p, r).orders.length, 1);
      for (const m of p.materials) {
        const proposed = r.advice.filter(
          (a) => a.material === m.id && a.status === "建议",
        );
        const sum = proposed.reduce((n, a) => n + a.qty, 0);
        assert.ok(sum <= (r.stocks[m.id].domestic ?? 0) + 1e-6);
        if (m.review || m.way !== "自购") assert.equal(sum, 0);
      }
      trials++;
    }
  }
  const r = calculate(input);
  const partial = r.summary.find((s) => s.executed > 0 && s.executed < s.plan);
  assert.ok(partial);
  const partialOrder = input.orders.find((o) => o.id === partial.order);
  const batches = freightSummary(r.advice).filter((a) => a.status === "建议");
  assert.ok(batches.length);
  assert.equal(
    withTransport(input).events.filter((e) => e.fromDomestic).length,
    batches.length,
  );
  Object.assign(evidence, {
    trials,
    contracts: catalog.length,
    eligible: catalog.filter((c) => !c.issue).length,
    selected: selected.length,
    days: r.rows.length,
    materials: input.materials.length,
    batches: batches.length,
  });
  step = "build";
  execFileSync(process.execPath, ["planning/preview.mjs", "real-test-build"], {
    stdio: "pipe",
  });
  server = fork(resolve("planning/preview.mjs"), ["real-test-server"], {
    execArgv: ["--import", "tsx"],
  });
  const [url] = await Promise.race([
    once(server, "message"),
    once(server, "exit").then(() => {
      throw Error("Local preview stopped");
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
  const errors = [];
  p.setDefaultTimeout(8500);
  await p.route("**/*", (route) => {
    const dest = route.request().url();
    if (
      (!dest.startsWith(url + "/") && !dest.startsWith("blob:")) ||
      dest.includes("/api/v1/")
    ) {
      evidence.external++;
      return route.abort();
    }
    return route.continue();
  });
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("response", (r) => {
    if (!r.ok())
      errors.push(String(r.status()) + " " + new URL(r.url()).pathname);
  });
  const button = (name) => p.getByRole("button", { name, exact: true });
  const side = async (name) =>
    p
      .locator(".ops-sidebar")
      .getByRole("button", { name, exact: true })
      .click();
  const tab = async (name) =>
    p
      .locator('nav[aria-label="齐套视图"]')
      .getByText(name, { exact: true })
      .click();
  async function snap(name) {
    await p.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(0))),
        ),
    );
    assert.ok(
      !/undefined|NaN|合成数据|合成到厂|模拟批次 |KH-SIM-01/.test(
        await p.locator("body").innerText(),
      ),
    );
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    assert.ok(
      await p
        .locator(".order-checks, .check-grid")
        .evaluateAll((els) =>
          els.every((el) => el.scrollWidth <= el.clientWidth + 1),
        ),
      name + " 核查明细超出可视区域",
    );
    await p.screenshot({ path: resolve(out, name + ".png") });
    evidence.screens.push(name);
  }
  step = "overview";
  const t = performance.now();
  await p.goto(url + "/production-scheduling?view=0");
  const rows = p.locator(".overview tbody tr");
  await rows.first().waitFor();
  evidence.firstMs = Math.round(performance.now() - t);
  assert.equal(await rows.count(), input.orders.length);
  assert.ok(
    (await p.locator(".stats").innerText()).includes(batches.length + " 批"),
  );
  await snap("01-overview");
  await rows
    .filter({ hasText: partialOrder.contract })
    .first()
    .locator("button")
    .first()
    .click();
  await p.getByRole("dialog").waitFor();
  await snap("02-detail");
  await p.getByRole("dialog").getByText("调整排单", { exact: true }).click();
  await p.getByLabel("排单段").waitFor();
  assert.equal(
    await p.getByLabel("排单段").inputValue(),
    input.segments.find((s) => s.order === partial.order).id,
  );
  step = "dates";
  await tab("每日时间轴");
  await p.getByLabel("时间轴指标").selectOption("consumed");
  await snap("03-calendar");
  await tab("分色排单");
  const s = input.segments.find((v) => v.order === partial.order);
  await p
    .getByLabel(partial.order + "组别")
    .selectOption(input.groups.find((g) => g.id !== s.group).id);
  await snap("04-schedule");
  await button("撤销").click();
  await tab("缺料风险");
  await snap("05-risk");
  await tab("物料分配");
  await snap("06-allocation");
  step = "shipping";
  await tab("出运建议");
  await button("建议 " + batches.length).click();
  const freight = p.locator(".shipment-grid tbody tr");
  assert.equal(await freight.count(), batches.length);
  await snap("07-freight");
  await freight.first().getByRole("button").click();
  await p.locator(".local-batches").waitFor();
  await snap("08-lots");
  await p.keyboard.press("Escape");
  step = "history";
  await tab("方案对比");
  await button("按建议模拟到货").click();
  await button("刷新模拟发运").waitFor();
  await p.getByPlaceholder("例如 白色先做").fill("仅回放·到货试算");
  await button("保存本地方案").click();
  await p.locator(".sim tr").filter({ hasText: "仅回放·到货试算" }).waitFor();
  await snap("09-arrivals");
  await button("恢复原方案").click();
  step = "excel";
  const [download] = await Promise.all([
    p.waitForEvent("download", { timeout: 30000 }),
    button("导出 Excel").click(),
  ]);
  const file = resolve(out, "trial.xlsx");
  await download.saveAs(file);
  evidence.excel = JSON.parse(
    execFileSync("python3", ["planning/check_excel.py", file], {
      encoding: "utf8",
    }),
  );
  assert.equal(evidence.excel.orders, input.orders.length);
  step = "queue";
  await button("生产组").click();
  await p.locator("button.wb-week").first().waitFor();
  await p.locator(".ps-group-nav button").nth(1).click();
  await snap("10-queue");
  step = "materials";
  await side("物料追踪");
  const search = p.getByPlaceholder("合同、款号、物料、颜色、单号");
  await search.fill(partialOrder.contract);
  await p.waitForLoadState("networkidle");
  const item = p.locator(".mt-item button").first();
  await item.waitFor();
  await snap("11-materials");
  await item.click();
  await p.locator(".mt-events-nav").getByText("到厂", { exact: true }).click();
  await snap("12-receipts");
  const mat = p.getByLabel("切换物料");
  const options = await mat.locator("option").count();
  let tested = false;
  for (let i = 0; i < options; i++) {
    await mat.selectOption({ index: i });
    if (
      !(await p
        .locator(".mt-events")
        .getByText("历史无日期", { exact: true })
        .count())
    )
      continue;
    await snap("12b-undated");
    tested = true;
    break;
  }
  assert.ok(tested);
  for (let i = 0; i < options; i++) {
    await mat.selectOption({ index: i });
    const b = p.getByRole("button", { name: /^模拟补到/ });
    if (await b.count()) {
      await b.first().click();
      break;
    }
  }
  await button("恢复原方案").waitFor();
  await snap("13-replenish");
  await button("恢复原方案").click();
  step = "orders";
  await side("订单中心");
  await p
    .locator(".wb-contracts button")
    .filter({ hasText: partialOrder.contract })
    .first()
    .click();
  await p.locator(".wb-inspector").waitFor();
  await snap("14-orders");
  await button("查看订单").click();
  await p.locator(".wf-wrap").waitFor();
  await snap("15-follow");
  await side("出运批次");
  const underlying = button("查看明细").first();
  await underlying.waitFor();
  await snap("16-transit");
  await underlying.click();
  await p.getByRole("dialog").waitFor();
  await snap("17-invoice");
  await p.keyboard.press("Escape");
  await button("分批出运建议").click();
  await p.locator(".shipment-grid").waitFor();
  step = "selection";
  await p.getByRole("button", { name: /选单试排/ }).click();
  await snap("18-picker");
  const pick = catalog.find(
    (c) => selected.includes(c.key) && c.colors.length >= 2,
  );
  await button("清空选择").click();
  await p.getByLabel("查找合同").fill(pick.contract);
  await p.locator(".local-option input").first().check();
  await p.getByLabel("分色试排").check();
  await button("试排 1 份合同").click();
  await p.waitForURL((u) => u.searchParams.get("split") === "1");
  await rows.first().waitFor();
  assert.equal(await rows.count(), pick.colors.length);
  await snap("19-colors");
  await tab("方案对比");
  await p.waitForLoadState("networkidle");
  assert.equal(await p.getByText("仅回放·到货试算").count(), 0);
  assert.ok(p.url().includes("split=1") && p.url().includes("set=" + pick.key));
  await tab("生产总览");
  await p.reload();
  await rows.first().waitFor();
  assert.equal(await rows.count(), pick.colors.length);
  step = "phone";
  await p.setViewportSize({ width: 390, height: 844 });
  await snap("20-mobile");
  await p.getByRole("button", { name: /选单试排/ }).click();
  await snap("21-mobile-selection");
  await button("恢复推荐组合").click();
  await p.waitForURL(url + "/production-scheduling?view=0");
  await rows.first().waitFor();
  assert.equal(await rows.count(), input.orders.length);
  await tab("出运建议");
  await snap("22-mobile-freight");
  await p.locator(".shipment-grid tbody button").first().click();
  await snap("23-mobile-detail");
  step = "single-order";
  assert.ok(tail, "副本中应有可通过两项补料解决的尾单");
  await p.setViewportSize({ width: 1280, height: 860 });
  await p.goto(url + "/production-scheduling?view=0&set=" + tail.key);
  const metrics = p.locator(".order-metrics");
  await metrics.waitFor();
  const metric = async (index) =>
    Number(
      (await metrics.locator("strong").nth(index).innerText()).replace(
        /[^0-9]/g,
        "",
      ),
    );
  assert.equal(await metric(1), tail.s.ship);
  assert.equal(await metric(2), tail.s.plan - tail.s.ship);
  assert.equal(await p.locator(".material-grid tbody tr").count(), 2);
  await snap("24-single-overview");
  step = "order-checks";
  const checks = p.locator(".order-checks");
  const check = (name) =>
    checks.locator(".check-summary").filter({ hasText: name });
  const review = check("数据核查"),
    transit = check("在途待签收");
  const lines = checks.locator(".check-grid tbody tr");
  const counts = (text) =>
    tail.original.warnings.filter((w) => w.reason.includes(text)).length;
  assert.equal(await lines.count(), 0);
  await checks.scrollIntoViewIfNeeded();
  await snap("32-summary");
  await review.press("Enter");
  assert.equal(await lines.count(), counts("未关联出运"));
  await snap("33-unlinked");
  await lines.first().getByRole("button").press("Enter");
  await p
    .getByRole("dialog")
    .getByText(/未关联出运/)
    .first()
    .waitFor();
  await p.keyboard.press("Escape");
  await checks
    .getByRole("group", { name: "核查类别" })
    .getByRole("button", { name: /跟进补货/ })
    .click();
  assert.equal(await lines.count(), counts("国内可发不足"));
  assert.doesNotMatch(await checks.innerText(), /待核/);
  await snap("34-supply");
  await checks
    .getByRole("group", { name: "核查类别" })
    .getByRole("button", { name: /复核单耗/ })
    .click();
  const nextChecks = checks.getByRole("button", { name: "下一页" });
  let seen = await lines.count();
  await snap("35-rates");
  while (seen < counts("复核固定用量")) {
    assert.ok(await nextChecks.isEnabled());
    await nextChecks.click();
    const added = await lines.count();
    assert.ok(added > 0);
    seen += added;
    assert.ok(seen <= counts("复核固定用量"));
  }
  assert.equal(seen, counts("复核固定用量"));
  assert.ok(await nextChecks.isDisabled());
  await transit.click();
  assert.equal(await review.getAttribute("aria-expanded"), "false");
  assert.equal(
    await lines.count(),
    Object.values(tail.original.stocks).filter((stock) => stock.arrivals.length)
      .length,
  );
  const deadlines = await lines.locator("td:last-child").allTextContents();
  assert.deepEqual(deadlines, [...deadlines].sort());
  await checks.scrollIntoViewIfNeeded();
  await snap("36-transit");
  await transit.click();
  assert.equal(await lines.count(), 0);
  assert.equal(await metric(1), tail.s.ship);
  step = "single-order";
  await button("查看补运方案").click();
  // No previous scenarios in this selection. Set the two assumptions solely
  // through the form. Keep the live instance and its scenario library intact.
  assert.equal(await p.locator(".freight-grid").count(), 0);
  for (const [id, date] of tail.dates) {
    const m = tail.proposal.source.materials.find((m) => m.id === id);
    await p.getByLabel((m.color || "") + m.name + "假设可发日").fill(date);
  }
  assert.equal(await p.locator(".freight-grid tbody tr").count(), 2);
  assert.equal(await metric(1), tail.s.ship);
  await snap("25-split-preview");
  await button("模拟 2 批到厂").click();
  assert.equal(await metric(2), 0);
  assert.equal(await metric(1), tail.s.plan);
  await button("查看调整后排单").click();
  await snap("26-covered");
  await tab("方案对比");
  await p.getByLabel("方案名称").fill("验收 · 双批补料");
  await button("保存本地方案").click();
  const saved = p
    .locator(".comparison-grid tr")
    .filter({ hasText: "验收 · 双批补料" });
  await saved.waitFor();
  await button("恢复原方案").click();
  await p.reload();
  await saved.getByText("载入", { exact: true }).click();
  assert.equal(await metric(1), tail.s.plan);
  await snap("27-order-comparison");
  await button("恢复原方案").click();
  await tab("动态排单");
  await button("调整当日").last().click();
  assert.equal(
    await p.getByLabel("指定日期", { exact: true }).inputValue(),
    tail.s.first,
  );
  await snap("28-day-editor");
  await p.keyboard.press("Escape");
  await tab("物料齐套");
  await snap("29-materials");
  await p.setViewportSize({ width: 390, height: 844 });
  await tab("生产总览");
  await snap("30-order-mobile");
  await review.click();
  await checks.scrollIntoViewIfNeeded();
  await snap("37-mobile-checks");
  await checks
    .getByRole("group", { name: "核查类别" })
    .getByRole("button", { name: /复核单耗/ })
    .click();
  await snap("39-mobile-rates");
  await transit.click();
  await snap("38-mobile-transit");
  await tab("方案对比");
  await snap("31-compare-mobile");
  assert.ok(
    await p
      .locator(".comparison-grid")
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  );
  step = "many-reasons";
  assert.ok(manyReasons);
  await p.goto(url + "/production-scheduling?view=0&set=" + manyReasons.key);
  await review.click();
  const chooser = checks.getByRole("combobox", { name: "核查类别" });
  assert.equal(await chooser.locator("option").count(), manyReasons.size);
  for (const index of [1, manyReasons.size - 1]) {
    await chooser.selectOption({ index });
    assert.ok((await lines.count()) > 0 && (await lines.count()) <= 8);
    assert.equal(await checks.locator(".check-grid").count(), 1);
  }
  await snap("40-many-reasons");
  evidence.errors = errors.length;
  if (errors.length)
    writeFileSync(resolve(out, "errors.log"), errors.join("\n"));
  assert.equal(errors.length, 0);
  assert.equal(evidence.external, 0);
  writeFileSync(
    resolve(out, "browser.json"),
    JSON.stringify(evidence, null, 2),
  );
  console.log(
    "通过",
    trials,
    "次逐单试算，",
    evidence.screens.length,
    "张页面截图，Excel",
    evidence.excel.sheets,
    "张工作表",
  );
} catch (error) {
  if (browser)
    await browser
      .contexts()[0]
      ?.pages()[0]
      ?.screenshot({ path: resolve(out, "failure.png") })
      .catch(() => {});
  writeFileSync(resolve(out, "failure.log"), String(error.stack));
  console.error("本机回放未通过", step, "，详见私有试算目录");
  process.exitCode = 1;
} finally {
  await browser?.close();
  server?.kill("SIGTERM");
}
