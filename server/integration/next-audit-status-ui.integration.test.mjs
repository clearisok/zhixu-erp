import assert from "node:assert/strict";
import test from "node:test";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { syntheticEdition } from "./gps-fixture.mjs";

// The browser changes only its GET response for status/error scenarios.
// Nothing writes a control, a source profile or a job, even in this fixture.
function watchAudit() {
  const read = window.fetch.bind(window);
  window.observed = [];
  window.fetch = async (input, options) => {
    const url = new URL(input.url ?? input, location.href);
    if (!url.pathname.includes("ainuoke")) return read(input, options);
    const method = options?.method ?? input.method ?? "GET";
    if (method === "GET" && url.pathname === "/api/v1/ainuoke-sync-audit/export" && window.demoLimit) {
      window.exportCalls++;
      return Response.json(
        {
          error: {
            code: "audit_export_scope_too_large",
            message:
              window.demoLimit === 10000
                ? "请缩小日期或报表范围后导出，最多10000批次"
                : "请缩小范围后导出，最多50000张表记录",
          },
        },
        { status: 413 },
      );
    }
    window.observed.push([method, url.pathname]);
    if (url.pathname !== "/api/v1/ainuoke-sync-audit" || method !== "GET")
      throw Error("unexpected sync request");
    if (window.failedRead) return new Response(null, { status: 503 });
    const res = await read(input, options);
    if (!res.ok || !window.control) return res;
    const value = await res.json();
    value.overview.controls = [
      {
        sourceKey: "synthetic",
        heartbeatAt: null,
        retryAt: null,
        ...window.control,
      },
    ];
    return Response.json(value);
  };
}
test(
  "sync audit separates metadata, empty filters, permissions and pages with GET requests only",
  { timeout: 120000 },
  async (t) => {
    const f = await startFulfillment(t, { withUi: true });
    const edition = await syntheticEdition(f.pool),
      origin = await f.serve("enabled", edition);
    const path = "ainuoke-sync-audit",
      route = "/system-settings/ainuoke-sync-records";
    const read = (job, status = 200) => f.request(job, path, undefined, status, origin);
    await read("follow", 403);
    for (const job of ["follow", "finance", "buyer"])
      await f.pool.query("INSERT INTO app_role_permissions SELECT $1,unnest($2::text[])", [
        "drill-" + job,
        ["ainuoke.view", "audit_log.view"],
      ]);
    await f.pool.query(
      "DELETE FROM app_role_permissions WHERE role_id='drill-buyer' AND permission_key='order.view'",
    );
    assert.equal((await read("buyer")).edition, undefined);
    assert.equal((await f.request("follow", path)).edition, undefined);
    assert.deepEqual((await read("finance")).edition, {
      weaveopsAt: edition.weaveopsAt,
    });
    const empty = await read("follow");
    assert.deepEqual(empty.edition, {
      weaveopsAt: edition.weaveopsAt,
      gpsAt: edition.gps.capturedAt,
    });
    assert.equal(empty.total, 0);
    assert.deepEqual(empty.overview.controls, []);
    const add = async (count) =>
      f.pool.query(
        `WITH batches AS (
 INSERT INTO ainuoke_sync_audit_batches(id,source_key,sync_type,status,contracts)
 SELECT gen_random_uuid(),'synthetic','manual','success',ARRAY['DEMO-670'] FROM generate_series(1,$1::integer) RETURNING id
 ) INSERT INTO ainuoke_sync_audit_tables(batch_id,report_id,source_name,status,write_completed_at)
 SELECT id,'6087051','验收样表','success','2026-06-04 12:34:00+08' FROM batches`,
        [count],
      );
    await withDeskBrowser(
      t,
      { ...f, origin },
      async ({ login, visit, until, has, command, evaluate, screen, errors }) => {
        await command("Page.addScriptToEvaluateOnNewDocument", {
          source: "(" + watchAudit.toString() + ")()",
        });
        const click = async (label) => {
          const button =
            "[...document.querySelectorAll('.asa-workspace button')].find(b=>!b.disabled && b.textContent===" +
            JSON.stringify(label) +
            ")";
          await until("!!" + button, label);
          await evaluate(button + ".click()");
        };
        const press = async (key, shift = false) => {
          const params = {
            key,
            code: key,
            windowsVirtualKeyCode: { Enter: 13, Tab: 9, Escape: 27 }[key],
            modifiers: shift ? 8 : 0,
          };
          await command(
            "Input.dispatchKeyEvent",
            key === "Enter" ? { ...params, type: "keyDown", text: "\r" } : { ...params, type: "rawKeyDown" },
          );
          await command("Input.dispatchKeyEvent", { ...params, type: "keyUp" });
        };
        const reload = () => click("更新记录");
        const checkEmpty = async () => {
          await has("当前条件下无记录");
          assert.match(
            await evaluate("document.querySelector('.asa-pagination').innerText"),
            /共\s*0\s*批次/,
          );
          assert.doesNotMatch(
            await evaluate("document.body.innerText"),
            /1–0|同步已启用|同步已暂停|管理员已停用/,
          );
        };
        await command("Emulation.setDeviceMetricsOverride", {
          width: 1440,
          height: 1000,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await login("follow");
        await visit(route);
        await checkEmpty();
        const live = "document.querySelector('.asa-filters [role=status][aria-live=polite]')";
        await until(live + "?.textContent.includes('无记录')", "announce empty results");
        await evaluate("void (window.originalAuditStatus=" + live + ")");
        await has("当前状态无法确认");
        assert.match(
          await evaluate("document.querySelector('.asa-snapshots').innerText"),
          /08:00:00[\s\S]*10:00:00[\s\S]*不可获取/,
        );
        await screen("audit-empty");
        await command("Emulation.setDeviceMetricsOverride", {
          width: 390,
          height: 844,
          deviceScaleFactor: 1,
          mobile: true,
        });
        await screen("audit-mobile");
        await command("Emulation.setDeviceMetricsOverride", {
          width: 1440,
          height: 1000,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await click("同步批次");
        await checkEmpty();
        for (const [n, count] of [
          [1, 1],
          [24, 25],
          [1, 26],
        ]) {
          await add(n);
          await reload();
          await has("共 " + count + " 批次");
          await has("1–" + Math.min(count, 25));
          await has("12:34:00");
          await has("当前状态无法确认");
          assert.equal(
            await evaluate("document.querySelector('.asa-ledger').querySelectorAll('tbody tr').length"),
            Math.min(count, 25),
          );
          assert.equal(
            await evaluate("document.querySelector('.asa-pagination button:last-child').disabled"),
            count <= 25,
          );
        }
        await until(
          live + "===window.originalAuditStatus && " + live + ".textContent.includes('共 26 批次')",
          "persistent status",
        );
        const first = "document.querySelector('.asa-ledger tbody button')";
        assert.match(await evaluate(first + ".ariaLabel"), /查看批次，第 1 批，成功，DEMO-670/);
        assert.match(
          await evaluate("document.querySelector('.asa-ledger table').ariaLabel"),
          /同步批次，共 26 批次/,
        );
        // Use populated results. An empty ledger cannot detect a clipped action or stale scroll offsets.
        const hit = (selector) =>
          evaluate(`(() => {
          const el = document.querySelector(${JSON.stringify(selector)});
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight &&
            el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        })()`);
        for (const [width, height, touch, mode] of [
          [260, 563, false, "mobile"],
          [390, 844, true, "mobile"],
          [768, 1024, true, "tablet"],
          [1280, 720, false, "primary"],
        ]) {
          await command("Emulation.setTouchEmulationEnabled", { enabled: touch });
          await command("Emulation.setDeviceMetricsOverride", {
            width,
            height,
            deviceScaleFactor: 1,
            mobile: touch,
          });
          await until(`document.querySelector('.ops-shell').dataset.responsiveMode === '${mode}'`, mode);
          assert.equal(
            await evaluate(`['body','.ops-workspace','.asa-filters','.asa-actions','.asa-pagination']
            .every(s => { const el = document.querySelector(s); return el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth + 1; })`),
            true,
            "page bounds " + width,
          );
          if (touch) {
            assert.ok(
              await evaluate(`[...document.querySelectorAll('.asa-filters input,.asa-filters select')].every(el =>
              parseFloat(getComputedStyle(el).fontSize) >= 16 && el.offsetHeight >= 44)`),
              "touch fields " + width,
            );
          }
          await evaluate("document.querySelector('.asa-actions').scrollIntoView({block:'center'})");
          for (const name of ["query", "failed", "refresh", "export"]) {
            assert.ok(await hit(`[data-audit="${name}"]`), name + " " + width);
          }
          await evaluate("document.querySelector('[data-audit=export]').focus()");
          await click("导出 Excel");
          await until("document.activeElement.matches('.asa-export header button')", "export focus");
          for (const sel of ["header button", "footer button:first-child", "footer button:last-child"]) {
            assert.ok(await hit(".asa-export " + sel), sel + " " + width);
          }
          await press("Escape");
          await until("document.activeElement.dataset.audit === 'export'", "dismiss export");
          for (const name of ["数据表记录", "同步批次"]) {
            await click(name);
            const list = "document.querySelector('.asa-list')";
            await until(list + ".ariaLabel===" + JSON.stringify(name), name);
            assert.equal(await evaluate(list + ".scrollLeft"), 0, "reset " + name);
            await evaluate(first + ".closest('tr').scrollIntoView({block:'center',inline:'nearest'})");
            assert.equal(await evaluate(list + ".scrollLeft"), 0, "first column " + name);
            assert.ok(await hit(".asa-list tbody button"), name + " first column " + width);
            const max = await evaluate(list + ".scrollWidth - " + list + ".clientWidth");
            if (width < 1000) assert.ok(max > 0, "scrollable " + width);
            await evaluate(list + ".scrollLeft=" + max);
            assert.ok(Math.abs((await evaluate(list + ".scrollLeft")) - max) <= 1);
            assert.ok(await hit(".asa-list tbody button"), name + " last column " + width);
          }
          await evaluate(first + ".click()");
          await until("document.activeElement.matches('.asa-drawer header button')", "drawer focus");
          assert.ok(await hit(".asa-drawer header button"), "close drawer " + width);
          assert.ok(
            await evaluate(`(() => {
            const body = document.querySelector('.asa-drawer .qc-drawer-body');
            const ledger = body.querySelector('.asa-ledger');
            ledger.scrollLeft = ledger.scrollWidth;
            return body.scrollWidth === body.clientWidth && (innerWidth >= 1000 || ledger.scrollLeft > 0);
          })()`),
            "drawer scroll " + width,
          );
          await press("Escape");
          await until("document.activeElement===" + first, "return to the same batch");
        }
        await command("Emulation.setDeviceMetricsOverride", {
          width: 1440,
          height: 1000,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await until("document.querySelector('.ops-shell').dataset.responsiveMode === 'wide'", "desktop restored");
        await evaluate("document.querySelector('.asa-view-switch button:last-of-type').focus()");
        await press("Tab");
        await until("document.activeElement.matches('.asa-skip-rows')", "skip long ledger");
        await press("Enter");
        await until("document.activeElement.dataset.audit==='next'", "focus available page");
        await press("Enter");
        await has("26–26");
        await until(live + ".textContent.includes('第 26 批')", "announce new page");
        assert.match(await evaluate("document.activeElement.ariaLabel"), /上一页，共 26 批次。当前第 26 批/);
        await screen("audit-page2");
        await click("上一页");
        await has("1–25");
        const field = "document.querySelector('.asa-filters label:last-of-type input')";
        const action = (label) =>
          `[...document.querySelectorAll('.asa-workspace button')].find(b=>b.textContent.trim()===${JSON.stringify(label)})`;
        const excel = action("导出 Excel");
        const before = await evaluate("window.observed.length");
        await evaluate(`${field}.focus()`);
        await command("Input.insertText", { text: "DEMO-670" });
        await has("筛选待应用");
        await until(live + ".textContent.includes('请查询后导出')", "announce pending filter");
        assert.equal(await evaluate(`${excel}.disabled`), true);
        await press("Enter");
        await until(
          `window.observed.length>${before} && !!document.querySelector('.asa-pagination') && !${excel}.disabled`,
          "native submit completed",
        );
        assert.equal(await evaluate("window.observed.length"), before + 1);
        assert.equal(await evaluate(`${action("查询")}.matches(':enabled:not([aria-disabled=true])')`), true);
        assert.equal(await evaluate(`document.activeElement===${field}`), true);
        await click("导出 Excel");
        await until(
          "document.querySelector('.asa-export footer button:last-of-type')?.ariaLabel?.includes('DEMO-670')",
          "read back filter on confirm",
        );
        await press("Escape");
        await until(`document.activeElement===${excel}`, "restore export button");
        await evaluate(`${field}.select()`);
        await command("Input.insertText", { text: "DEMO" });
        await has("筛选待应用");
        assert.equal(await evaluate(`${excel}.disabled`), true);
        await reload();
        await has("共 26 批次");
        await until(
          live + "===window.originalAuditStatus && " + live + ".matches('.asa-feedback:not([aria-hidden=true])') && " +
            live + ".textContent.includes('筛选待应用')",
          "pending filter stays visible and accessible after refresh",
        );
        assert.equal(await evaluate(`${excel}.disabled`), true);
        await click("仅失败");
        await checkEmpty();
        assert.equal(await evaluate(`${excel}.disabled`), true);
        assert.equal(await evaluate(`${action("仅失败")}.getAttribute("aria-pressed")`), "true");
        assert.equal(await evaluate(`${action("仅失败")}.ariaLabel`), "仅失败，共 0 批次");
        assert.equal(await evaluate(`${action("查询")}.ariaLabel`), "查询，共 0 批次");
        assert.equal(await evaluate("!!document.querySelector('.asa-skip-rows')"), false);
        await click("清除");
        await has("共 26 批次");
        await until(`document.activeElement===${field} && !${field}.value`, "clear and restore focus");

        await evaluate("window.exportCalls=0;window.demoLimit=10000");
        const openExport = async () => {
          await until(`!${excel}.disabled`, "export ready");
          await evaluate(`${excel}.focus()`);
          await press("Enter");
          await until(
            "document.activeElement.closest('[role=dialog]')?.innerText.includes('导出同步记录')",
            "export dialog",
          );
          const body = await evaluate("document.activeElement.closest('[role=dialog]').innerText");
          assert.match(body, /同批次/);
          assert.match(body, /26/);
          assert.match(
            await evaluate("document.querySelector('.asa-export footer button:last-of-type').ariaLabel"),
            /确认导出，.*26 批.*全部记录.*所有分页.*同批次的其他合同/,
          );
        };
        await openExport();
        await press("Escape");
        await until(`document.activeElement===${excel}`, "export cancel focus");
        assert.equal(await evaluate("window.exportCalls"), 0);
        for (const limit of [10000, 50000]) {
          await evaluate(`window.demoLimit=${limit}`);
          await openExport();
          await press("Tab", true);
          await until("document.activeElement.textContent.trim()==='确认导出'", "confirm action");
          await press("Enter");
          await until(
            `document.querySelector('.asa-workspace [role=alert]')?.innerText.replaceAll(',','').includes('${limit}')`,
            "limit " + limit,
          );
        }
        assert.equal(await evaluate("window.exportCalls"), 2);
        await evaluate("window.demoLimit=0");
        const setInput = (name, value) =>
          evaluate(`(() => {
            const input = document.querySelector('.asa-filters input[name="${name}"]');
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)});
            input.dispatchEvent(new Event('input', {bubbles:true}));
          })()`);
        for (const [name, value, message, button] of [
          ["end", "2026-12-01", "结束日期不能早于开始日期", "查询"],
          ["batch", "B".repeat(41), "最多 40", "仅失败"],
          ["report", "R".repeat(81), "最多 80", "查询"],
          ["contract", "C".repeat(81), "最多 80", "查询"],
        ]) {
          const requests = await evaluate("window.observed.length");
          if (name === "end") await setInput("start", "2026-12-02");
          await setInput(name, value);
          await click(button);
          await has(message);
          await until(
            `document.activeElement.matches('.asa-filters input[name="${name}"][aria-invalid="true"]') &&
             document.activeElement.getAttribute('aria-describedby') === ${live}.id`,
            `focus invalid ${name}`,
          );
          assert.equal(await evaluate("window.observed.length"), requests);
          assert.equal(await evaluate(`${excel}.disabled`), true);
          assert.match(await evaluate(first + ".ariaLabel"), /DEMO-670/);
          if (name === "contract") break; // Correct in place with the next query.
          await click("清除");
          await until(`!${excel}.disabled && !document.querySelector('.asa-filters [aria-invalid=true]')`, "reset filters");
        }
        const filter = async (value) => {
          await setInput("contract", value);
          await click("查询");
        };
        await filter("NO-MATCH");
        await checkEmpty();
        await has("12:34:00");
        await filter("");
        await has("1–25");
        for (const [control, label] of [
          [{ enabled: true, pausedReason: "验收暂停" }, "同步已暂停"],
          [{ enabled: true, pausedReason: null }, "同步已启用"],
          [{ enabled: false, pausedReason: null }, "管理员已停用"],
          [{ enabled: true }, "当前状态无法确认"],
        ]) {
          await evaluate("window.control=" + JSON.stringify(control));
          await reload();
          await has(label);
        }
        await evaluate("window.failedRead=true");
        await reload();
        await has("HTTP 503");
        assert.doesNotMatch(
          await evaluate("document.body.innerText"),
          /当前条件下无记录|DEMO-670|12:34:00|共 0 批次/,
        );
        await screen("audit-error");
        await evaluate("window.failedRead=false");
        await click("重新读取记录");
        await has("1–25");
        await f.pool.query(
          "DELETE FROM app_role_permissions WHERE role_id='drill-follow' AND permission_key='audit_log.view'",
        );
        await reload();
        await has("登录或权限已变更");
        assert.equal(
          await evaluate(
            "document.querySelectorAll('.asa-ledger,.asa-snapshots,.asa-control,.asa-pagination').length",
          ),
          0,
        );
        const calls = await evaluate("window.observed");
        assert.ok(calls.length >= 12);
        for (const call of calls) assert.deepEqual(call, ["GET", "/api/v1/ainuoke-sync-audit"]);
        await visit(route);
        await has("暂无查看同步审计记录的权限");
        assert.deepEqual(await evaluate("window.observed"), []);
        assert.deepEqual(errors, []);
      },
    );
    assert.deepEqual((await read("finance")).overview.controls, []);
    assert.equal((await read("finance")).total, 26);
  },
);
