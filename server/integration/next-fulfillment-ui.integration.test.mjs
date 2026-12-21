import assert from "node:assert/strict";
import test from "node:test";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import {
  waitForChromiumEndpoint,
  stopOwnedChromium,
} from "./chromium-endpoint.mjs";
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
    assert.equal(build.buildId, "weaveops-next-v5");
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
    const temp = await mkdtemp(join(tmpdir(), "next-drill-chrome-"));
    const output =
      process.env.WEAVEOPS_DRILL_EVIDENCE === "1"
        ? await mkdtemp(join(tmpdir(), "next-drill-images-"))
        : null;
    if (output) t.diagnostic("Isolated evidence " + output);
    const browser = spawn(
      process.env.CHROME_PATH ?? "google-chrome",
      [
        "--headless=new",
        "--no-default-browser-check",
        "--no-first-run",
        "--remote-debugging-port=0",
        "--user-data-dir=" + temp,
        "about:blank",
      ],
      { stdio: "ignore", windowsHide: true },
    );
    let ws,
      session,
      id = 0;
    const pending = new Map(),
      errors = [];
    try {
      const profile = temp;
      const [port, path] = await Promise.race([
        waitForChromiumEndpoint(profile),
        new Promise((_, reject) => browser.once("error", reject)),
      ]);
      ws = new WebSocket("ws://127.0.0.1:" + port + path);
      await new Promise((r, j) => {
        ws.addEventListener("open", r, { once: true });
        ws.addEventListener("error", j, { once: true });
      });
      const command = (method, params = {}, sid = session) =>
        new Promise((r, j) => {
          pending.set(++id, { r, j });
          ws.send(JSON.stringify({ id, method, params, sessionId: sid }));
        });
      ws.addEventListener("message", ({ data }) => {
        const msg = JSON.parse(String(data)),
          p = pending.get(msg.id);
        if (p) {
          pending.delete(msg.id);
          if (msg.error) p.j(Error(JSON.stringify(msg.error)));
          else p.r(msg.result);
        }
        if (msg.method === "Runtime.exceptionThrown")
          errors.push(msg.params.exceptionDetails.text);
      });
      const target = await command(
        "Target.createTarget",
        { url: "about:blank" },
        undefined,
      );
      session = (
        await command(
          "Target.attachToTarget",
          { targetId: target.targetId, flatten: true },
          undefined,
        )
      ).sessionId;
      await command("Page.enable");
      await command("Runtime.enable");
      await command("Network.enable");
      const evaluate = async (expression) => {
        const r = await command("Runtime.evaluate", {
          expression,
          awaitPromise: true,
          returnByValue: true,
        });
        assert.equal(
          r.exceptionDetails,
          undefined,
          JSON.stringify(r.exceptionDetails),
        );
        return r.result.value;
      };
      const login = async (username) => {
        const cookie = await x.login(username),
          split = cookie.indexOf("=");
        await command("Network.setCookie", {
          name: cookie.slice(0, split),
          value: cookie.slice(split + 1),
          domain: "127.0.0.1",
          path: "/",
          httpOnly: true,
        });
      };

      const until = async (expression, label) => {
        const end = performance.now() + 15000;
        while (performance.now() < end) {
          try {
            if (await evaluate(expression)) return;
          } catch (error) {
            if (
              !/Inspected target navigated or closed|Execution context was destroyed|Cannot find context with specified id/.test(
                String(error),
              )
            )
              throw error;
          }
          await pause(10);
        }
        throw Error("Timed out waiting for " + label);
      };
      const has = (text) =>
        until(
          "document.body.innerText.includes(" + JSON.stringify(text) + ")",
          text,
        );
      const navigate = async (space, order = x.primary) => {
        await evaluate("window.oldDocument=true");
        await command("Page.navigate", {
          url: x.origin + "/workbench?space=" + space + "&focus=" + order,
        });
        await until(
          "!window.oldDocument && document.readyState==='complete'",
          "navigation",
        );
      };
      const screen = async (name) => {
        await evaluate(
          "document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))",
        );
        assert.ok(
          await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),
          name,
        );
        if (output)
          await writeFile(
            join(output, name + ".png"),
            Buffer.from(
              (await command("Page.captureScreenshot", { format: "png" })).data,
              "base64",
            ),
          );
      };
      const expand = async () => {
        await has("物料对账");
        await evaluate(
          "[...document.querySelectorAll('summary')].find(s=>s.textContent==='物料对账').click()",
        );
      };
      const content = () => evaluate("document.body.innerText");
      const resources = () =>
        evaluate(
          "performance.getEntriesByType('resource').map(e=>new URL(e.name).pathname).filter(p=>p.startsWith('/api/v1/')).join(' ')",
        );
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
            assert.doesNotMatch(await content(), /新增需求/);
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
    } finally {
      await stopOwnedChromium(browser, {
        gracefulClose: () =>
          ws?.send(JSON.stringify({ method: "Browser.close", id: ++id })),
      });
      ws?.close();
      await rm(temp, { recursive: true, force: true });
    }
  },
);
