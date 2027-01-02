import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { dispatch } from "./next-fulfillment-scenario.mjs";
import { measureHandoff } from "./next-fulfillment-timing.mjs";

test(
  "Next contract handoff in the built application at desktop and phone widths",
  { timeout: 160000 },
  async (t) => {
    const build = JSON.parse(
      await readFile("dist/client/build-info.json", "utf8"),
    );
    assert.equal(
      build.buildId,
      process.env.WEAVEOPS_TEST_JUNTO === "1"
        ? "weaveops-next-junto-v5"
        : "weaveops-next-v5",
    );
    assert.equal(build.identityMode, "session");
    assert.equal(build.quoteAuthority, "server");
    const x = await startFulfillment(t, { withUi: true });
    await dispatch(x);
    const history = async () => (await x.request("buyer", "cargo")).history;
    const before = await history();
    const snapshot = await x.request(
      "finance",
      "sales-orders/" + x.primary + "/commercial-versions",
    );

    await withDeskBrowser(
      t,
      x,
      async ({
        command,
        evaluate,
        until,
        login,
        has,
        screen,
        visit,
        errors,
      }) => {
        const navigate = (space, order = x.primary) =>
          visit("/workbench?space=" + space + "&focus=" + order);
        const expand = async () => {
          await has("物料对账");
          await evaluate(
            "[...document.querySelectorAll('summary')].find(s=>s.textContent==='物料对账').click()",
          );
        };
        const openThreadIfCollapsed = async () => {
          await until(
            "!!document.querySelector('.v5-risk-row')",
            "ledger loaded",
          );
          await evaluate(
            "[...document.querySelectorAll('.v5-risk-summary')].find(b=>b.offsetWidth && b.innerText.includes('缝线') && b.getAttribute('aria-expanded')==='false')?.click()",
          );
        };
        const content = () => evaluate("document.body.innerText");
        const resources = () =>
          evaluate(
            "performance.getEntriesByType('resource').map(e=>new URL(e.name).pathname).filter(p=>p.startsWith('/api/v1/')).join(' ')",
          );
        if (build.buildId === "weaveops-next-junto-v5") {
          for (const width of [1440, 390]) {
            await command("Emulation.setDeviceMetricsOverride", {
              width,
              height: width === 390 ? 844 : 1024,
              deviceScaleFactor: 1,
              mobile: width === 390,
            });
            await visit("/login");
            await has("保持登录 5 天");
            const page = await content();
            assert.doesNotMatch(page, /登录本地工作台|试用账号|demo|启动窗口/);
            assert.match(page, /登录 Next 工作台/);
            assert.doesNotMatch(page, /Junto 版 WeaveOps 账号|网页版使用帮助/);
            await screen("junto-login-" + width);
          }
        }
        for (const width of [1440, 390]) {
          await command("Emulation.setDeviceMetricsOverride", {
            width,
            height: width === 390 ? 844 : 1024,
            deviceScaleFactor: 1,
            mobile: width === 390,
          });
          for (const [job, space] of [
            ["follow", "orders"],
            ["buyer", "buy"],
            ["planner", "make"],
            ["finance", "money"],
          ]) {
            await login(job);
            await navigate(space);
            assert.equal(
              await evaluate(
                "fetch('/api/v1/auth/me').then(r=>r.json()).then(r=>r.user.username)",
              ),
              "drill-" + job,
            );
            await until(
              "document.querySelector('[aria-label=工作区订单范围]')?.value===" +
                JSON.stringify(x.primary),
              "order focus",
            );
            if (job === "buyer") {
              assert.doesNotMatch(await resources(), /reconciliation/);
              // Interrupt one read only. The retry must re-fetch the same order.
              await command("Network.setBlockedURLs", {
                urls: ["*/cargo/orders/*/reconciliation"],
              });
              await expand();
              await has("无法读取台账");
              await command("Network.setBlockedURLs", { urls: [] });
              await evaluate(
                "[...document.querySelectorAll('details button')].find(b=>b.textContent.includes('重新核对')).click()",
              );
              await openThreadIfCollapsed();
              await has("100 / 60 / 40 套");
              await has("无排单查看权限");
              assert.ok(
                await evaluate(
                  "[...document.querySelectorAll('details td')].some(td=>td.textContent.includes('无排单查看权限'))",
                ),
              );
              assert.doesNotMatch(
                await content(),
                /未定上线日|暂无在排窗口|排单读取失败/,
              );
              await has("来源是否就绪尚未核实");
              assert.doesNotMatch(await resources(), /production-scheduling/);
              await evaluate(
                "(()=>{const el=[...document.querySelectorAll('details tr')].find(n=>n.textContent.includes('缝线'));el.scrollIntoView({block:'center'});const c=el.querySelector('td:nth-child(9)');c.scrollIntoView({block:'nearest',inline:'center'});})()",
              );
            } else if (job === "finance") {
              await has("−¥104.20");
              await has("全年度");
              const text = await content();
              for (const value of [
                "¥2,900.00",
                "¥3,004.20",
                "销售 CNY",
                "加工 USD",
                "项待核",
              ])
                assert.ok(text.includes(value), value);
              assert.doesNotMatch(text, /PO-5|P5-A|P5-B/);
            } else {
              await has("预计晚于上线");
              await has("缝线");
              assert.doesNotMatch(await content(), /新增(?:本站)?需求/);
            }
            if (job !== "finance") {
              assert.doesNotMatch(
                await content(),
                /¥2,900|¥3,004|预估毛利|经营核算/,
              );
              assert.doesNotMatch(
                await resources(),
                /\/api\/v1\/(?:quotes|closing)\b/,
              );
            }
            await screen(job + "-" + width);
            if (job === "finance") {
              await evaluate(
                "(()=>{const e=document.querySelector('.v5-extra input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'50');e.dispatchEvent(new Event('input',{bubbles:true}))})()",
              );
              await has("−¥154.20");
              await evaluate(
                "(()=>{const e=document.querySelector('[aria-label=工作区订单范围]');e.value=" +
                  JSON.stringify(x.secondary) +
                  ";e.dispatchEvent(new Event('change',{bubbles:true}))})()",
              );
              await has("尚未采用成交版本");
              assert.doesNotMatch(
                await content(),
                /¥2,900|¥3,004|¥154\.20|¥104\.20/,
              );
              await screen("pending-" + width);
              await navigate("buy");
              await has("当前账号无权访问此工作区");
              assert.doesNotMatch(await content(), /物料对账|P5-A/);
            }
          }
        }
        await login("follow");
        await navigate("buy");
        await command("Network.setBlockedURLs", {
          urls: ["*/production-scheduling/orders/*"],
        });
        await expand();
        await has("排单读取失败");
        await openThreadIfCollapsed();
        assert.ok(
          await evaluate(
            "[...document.querySelectorAll('details td')].some(td=>td.textContent.includes('排单读取失败'))",
          ),
        );
        await has("100 / 60 / 40 套");
        assert.doesNotMatch(
          await content(),
          /无排单查看权限|暂无在排窗口|未定上线日/,
        );
        await evaluate(
          "[...document.querySelectorAll('details td')].find(td=>td.textContent.includes('排单读取失败')).scrollIntoView({block:'center',inline:'end'})",
        );
        await screen("schedule-error");
        await command("Network.setBlockedURLs", { urls: [] });
        await evaluate(
          "[...document.querySelectorAll('details button')].find(b=>b.textContent.includes('重新核对')).click()",
        );
        await has("最早上线");
        await has("预计晚于上线");
        await navigate("buy", x.secondary);
        await expand();
        await has("暂无在排窗口");
        assert.doesNotMatch(
          await content(),
          /无排单查看权限|排单读取失败|未定上线日/,
        );
        await evaluate(
          "[...document.querySelectorAll('details caption,details h3,details table')].find(td=>td.textContent.includes('暂无在排窗口'))?.scrollIntoView({block:'center',inline:'end'})",
        );
        await screen("schedule-empty");
        if (process.env.WEAVEOPS_DRILL_TIMING === "1") {
          await measureHandoff(t, x, {
            login,
            navigate,
            command,
            evaluate,
            has,
            until,
            expand,
            screen,
          });
        }
        assert.deepEqual(errors, []);
        assert.deepEqual(await history(), before);
        assert.deepEqual(
          await x.request(
            "finance",
            "sales-orders/" + x.primary + "/commercial-versions",
          ),
          snapshot,
        );
      },
    );
  },
);
