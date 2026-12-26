import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { syntheticEdition } from "./gps-fixture.mjs";
import { Accounts, Vault } from "../personal-ainuoke/accounts.ts";

test(
  "Next Junto · personal connections, automatic reuse and stale tabs",
  { timeout: 120000 },
  async (t) => {
    const f = await startFulfillment(t, { withUi: true });
    const dir = await mkdtemp(join(tmpdir(), "personal-test-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const attempts = [],
      active = new Set();
    let clock = Date.now();
    const accounts = new Accounts(
      new Vault(dir, randomBytes(32)),
      {
        async login(actor) {
          attempts.push(actor);
          active.add(actor);
          return "connected";
        },
        async drop(actor) {
          active.delete(actor);
        },
        async status(actor) {
          return active.has(actor) ? "connected" : "idle";
        },
      },
      () => clock,
    );
    let autoConnection;
    const origin = await f.serve("enabled", {
      ...(await syntheticEdition(f.pool)),
      personalAccount: (a, c) => {
        const result = accounts.run(a, c);
        if (c.action === "auto") autoConnection = result;
        return result;
      },
    });
    const route = "/system-settings/ainuoke-account";
    const url = origin + "/api/v1/me/ainuoke-account";
    assert.equal((await fetch(url)).status, 401);
    const cookie = await f.login("buyer", origin);
    const id = (
      await (
        await fetch(origin + "/api/v1/auth/me", { headers: { cookie } })
      ).json()
    ).user.id;
    const headers = {
      cookie,
      "X-Zhixu-Current-User": id,
      "Content-Type": "application/json",
      "X-Zhixu-Request": "1",
      origin,
    };
    const getAccount = await fetch(url, { headers });
    assert.equal(getAccount.status, 200);
    assert.equal(getAccount.headers.get("cache-control"), "no-store");
    const { revision } = await getAccount.json();
    const sample = {
      action: "save",
      username: "demo",
      password: "demo",
      consent: true,
      revision,
    };
    assert.equal(
      (
        await fetch(url, {
          method: "POST",
          headers: { ...headers, origin: "https://different.invalid" },
          body: JSON.stringify(sample),
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(url, {
          method: "POST",
          headers,
          body: JSON.stringify({ ...sample, userId: id }),
        })
      ).status,
      400,
    );
    assert.equal((await fetch(url + "?userId=" + id, { headers })).status, 400);
    assert.equal(
      (
        await fetch(url, {
          method: "POST",
          headers,
          body: JSON.stringify({ action: "auto" }),
        })
      ).status,
      400,
    );
    assert.equal(
      (await fetch(f.origin + "/api/v1/me/ainuoke-account", { headers }))
        .status,
      404,
    );
    assert.equal(attempts.length, 0);
    await withDeskBrowser(
      t,
      { ...f, origin },
      async ({
        login,
        command,
        evaluate,
        visit,
        until,
        has,
        screen,
        errors,
      }) => {
        const click = async (label) => {
          const btn =
            "[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===" +
            JSON.stringify(label) +
            "&&!b.disabled)";
          await until("!!" + btn, label);
          await evaluate(btn + ".click()");
        };
        const size = (width) =>
          command("Emulation.setDeviceMetricsOverride", {
            width,
            height: width < 500 ? 844 : 920,
            deviceScaleFactor: 1,
            mobile: false,
          });
        await size(1440);
        await login("buyer");
        await visit(route);
        await has("验证并保存");
        assert.equal(attempts.length, 0);
        await screen("account-1440");
        await evaluate(
          "document.querySelector('.wo-personal-account input:not([type])').value='demo-user';document.querySelector('.wo-personal-account input[type=password]').value='synthetic-private';document.querySelector('.wo-personal-consent input').click()",
        );
        await click("验证并保存");
        await has("会话已建立");
        assert.equal(attempts.length, 1);
        assert.ok(
          !(await evaluate(
            "JSON.stringify([localStorage,sessionStorage,document.body.innerText]).includes('synthetic-private')",
          )),
        );
        clock += 9 * 3600000;
        await login("buyer");
        await visit(route);
        await has("暂停自动登录");
        assert.equal(attempts.length, 1);
        await size(390);
        await screen("account-390");
        await login("finance");
        await click("暂停自动登录");
        await has("织序登录账号已更换");
        await visit(route);
        await has("尚未绑定");
        await screen("account-bind-390");
        assert.equal(
          await evaluate("document.documentElement.scrollWidth<=innerWidth"),
          true,
        );
        await login("buyer");
        await visit(route);
        await has("暂停自动登录");
        await click("暂停自动登录");
        await has("恢复并连接");
        await login("buyer");
        await visit(route);
        await has("恢复并连接");
        assert.equal(attempts.length, 1);
        await click("恢复并连接");
        await has("已恢复自动登录");
        assert.equal(attempts.length, 2);
        active.clear();
        clock += 60000;
        const previousConnection = autoConnection;
        await login("buyer");
        await visit(route);
        // Explicit sign-in doesn't wait for the personal connection. If its
        // status read raced the login, use the existing read-only refresh.
        await until(
          "document.body.innerText.includes('会话已建立') || !!document.querySelector('[role=alert]')",
          "personal connection or pending sign-in",
        );
        assert.notEqual(autoConnection, previousConnection);
        assert.equal((await autoConnection).connected, true);
        const warning = await evaluate("document.querySelector('[role=alert]')?.innerText");
        if (warning) {
          assert.match(warning, /正在处理连接请求，请稍后刷新。/);
          await click("刷新状态");
        }
        await has("会话已建立");
        assert.equal(attempts.length, 3);
        await click("解除绑定");
        await click("确认解除");
        await has("尚未绑定");
        assert.equal(active.size, 0);
        assert.deepEqual(errors, []);
      },
    );
  },
);
