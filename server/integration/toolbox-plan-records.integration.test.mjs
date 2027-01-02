import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, writeFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { syntheticEdition } from "./gps-fixture.mjs";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { isolatedTools, missing, source, writeExamples } from "./toolbox-personal-fixture.mjs";
import { createToolSite } from "../toolbox-site.ts";
import { nextToolbox } from "../toolbox.ts";

const options = { skip: missing, timeout: 100000 };
const base = "/api/v1/toolbox/plan-records";

async function preflight(user, body, changes = {}) {
  const { checkedAt, ...result } = await user.api("/check", body);
  assert.equal(new Date(checkedAt).toISOString(), checkedAt);
  assert.deepEqual(result, {
    available: 3, occupied: 0, missing: 0, changed: 0, extra: false,
    payables: "checked", sameAmount: "clear", permission: "allowed", reasons: [], ...changes,
  });
}

async function readback(f, user, record, changes = {}) {
  const path = "/" + record.id;
  const evidence = async () => ({
    detail: await user.api(path),
    events: (await f.pool.query(
      "SELECT * FROM toolbox_plan_events WHERE record_id=$1 ORDER BY attempt,receipt", [record.id],
    )).rows,
    writes: await user.events(),
  });
  const before = await evidence();
  const { checkedAt, ...result } = await user.api(path + "/readback", {});
  assert.equal(new Date(checkedAt).toISOString(), checkedAt);
  assert.deepEqual(result, {
    pp: "PP9900001", draft: true, rows: 3, linked: 3, mismatched: 0, payment: "wire",
    header: "29.99", total: "29.99", adjustment: "-0.01", matches: true, ...changes,
  });
  assert.deepEqual(await evidence(), before);
}

async function setup(t, mode = "simulation") {
  const f = await startFulfillment(t);
  const tools = await isolatedTools(t, { planDrafts: true });
  writeExamples(tools.base);
  const policy = {
    site: createToolSite(source, "public", tools.socket, mode),
    audience: { upload: new Set(), reconcile: new Set() },
    enabled: new Set(["plan", "review"]),
    planDraftUsers: new Set(),
  };
  const origin = await f.serve(
    "enabled",
    { ...(await syntheticEdition(f.pool)), personalAccount: tools.port },
    policy,
  );
  async function employee(role, name) {
    const id = (await f.request(role, "auth/me")).user.id;
    const cookie = await f.login(role, origin);
    policy.audience.reconcile.add(id);
    policy.planDraftUsers.add(id);
    const bind = async (username) => {
      tools.advance();
      const view = await tools.port(id, { action: "view" });
      const status = await tools.port(id, {
        action: "save",
        username,
        password: randomUUID(),
        consent: true,
        revision: view.revision,
      });
      assert.ok(status.connected);
      return status.revision;
    };
    let revision = await bind(name);
    async function api(path = "", body, expected = 200, extra = {}) {
      const form = body instanceof FormData;
      const r = await fetch(origin + (path.startsWith("/api/") ? path : base + path), {
        method: body ? "POST" : "GET",
        headers: {
          Cookie: cookie,
          Origin: origin,
          "X-Zhixu-Request": "1",
          "X-Zhixu-Current-User": id,
          "X-Tool-Revision": revision,
          ...(!form && body ? { "Content-Type": "application/json" } : {}),
          ...extra,
        },
        body: form ? body : body && JSON.stringify(body),
      });
      const raw = await r.text();
      assert.doesNotMatch(
        raw,
        /"_plan"|"scope"|"application"|"stamp"|test-sample|sample-one|sample-two|jwtToken|sessionId/,
      );
      const value = JSON.parse(raw);
      if (Array.isArray(expected)) {
        assert.ok(expected.includes(r.status), String(r.status) + JSON.stringify(value.error));
        return { value, status: r.status };
      }
      assert.equal(r.status, expected, path + " " + JSON.stringify(value.error));
      return value;
    }
    async function calculate(target = "30", choices, file = "plan-draft.xlsx") {
      const body = new FormData();
      body.set("file", new Blob([await readFile(join(tools.base, file))]), "sample.xlsx");
      body.set("target", target);
      if (choices) body.set("choices", JSON.stringify(choices));
      return api("/api/v1/toolbox/tasks/instructions", body, 200, { "X-Plan-Version": "0" });
    }
    const dir = join(tools.storage, id);
    const fault = (mode) =>
      mode ? writeFile(join(dir, "offline-scenario"), mode) : unlink(join(dir, "offline-scenario"));
    async function events() {
      const log = await readFile(join(dir, "offline-events"), "utf8").catch((e) => {
        if (e.code === "ENOENT") return "";
        throw e;
      });
      return log.split("\n").filter((l) => l.includes("draft-"));
    }
    const confirm = async (record) => (await api("/" + record.id + "/confirm", {})).confirmation;
    const send = (record, confirmation, expected = 200) =>
      api("/" + record.id + "/draft", { confirm: true, confirmation }, expected);
    return {
      id,
      api,
      calculate,
      fault,
      events,
      confirm,
      send,
      change: async (user) => {
        revision = await bind(user);
      },
    };
  }
  return { f, tools, origin, employee, policy };
}

test("separate PP permission requires intranet-only mode without general writes", () => {
  const env = {
    WEAVEOPS_NEXT_TOOLBOX: "1",
    WEAVEOPS_EDGE_ONLY: "1",
    WEAVEOPS_TOOLBOX_WRITES: "0",
    WEAVEOPS_PLAN_DRAFTS: "1",
    WEAVEOPS_PLAN_DRAFT_USERS: "a",
  };
  const site = { intranet: true, writes: false };
  assert.equal(nextToolbox(env, site).allPlanUsers, true);
  assert.equal(nextToolbox(env, { ...site, intranet: false }).allPlanUsers, undefined);
  for (const key of ["WEAVEOPS_EDGE_ONLY", "WEAVEOPS_TOOLBOX_WRITES", "WEAVEOPS_PLAN_DRAFTS"])
    assert.equal(nextToolbox({ ...env, [key]: undefined }, site).allPlanUsers, undefined);
  assert.equal(nextToolbox(env, { ...site, writes: true }).allPlanUsers, undefined);
});

test(
  "invoice plans · save only a balanced owned snapshot, map the original keys and issue one PP",
  options,
  async (t) => {
    const { f, employee, policy } = await setup(t);
    const a = await employee("finance", "sample-one"),
      b = await employee("buyer", "sample-two");
    assert.deepEqual((await a.api()).items, []);
    const first = await a.calculate();
    assert.equal(first.reason, "");
    assert.ok(first.preview);
    assert.equal(first.sourceCount, 3);
    const preview = { preview: first.preview };
    await b.api("/check", preview, 409);
    await a.api("/check", { ...preview, id: first.preview }, 400);
    await a.api("/check", { ...preview, plan: {} }, 400);
    await a.api("/check", preview, 400, { "X-Tool-Revision": "" });
    await a.api("/check", preview, 409, { "X-Tool-Revision": "0".repeat(64) });
    await a.api("/api/v1/toolbox/tasks/plan-check", { plan: {} }, 404, { "X-Plan-Check": "1" });
    await preflight(a, preview);
    assert.deepEqual((await a.api()).items, []);
    assert.deepEqual(await a.events(), []);
    await b.api("", { preview: first.preview }, 409);
    await a.api("", { preview: first.preview, supplier: "fake" }, 400);
    const settled = await a.calculate(
      "29.99",
      Object.fromEntries(
        first.groups.map((g) => [
          g.id,
          Object.fromEntries(g.lines.map((line, i) => [line.id, i ? "20.00" : "9.99"])),
        ]),
      ),
    );
    assert.equal(settled.reason, "");
    assert.equal(settled.difference, "0.00");
    await a.api("", { preview: first.preview }, 409);
    await a.api("/check", preview, 409);
    const detail = await a.api("", { preview: settled.preview });
    assert.equal(detail.state, "saved");
    assert.equal(detail.target, "29.99");
    assert.equal(detail.data.text, settled.text);
    assert.equal(detail.confirmation, "");
    assert.equal((await a.api("", { preview: settled.preview })).id, detail.id);
    assert.equal((await a.api()).items.length, 1);
    assert.deepEqual((await b.api()).items, []);
    await b.api("/" + detail.id, undefined, 404);
    await b.api("/check", { id: detail.id }, 404);
    await preflight(a, { id: detail.id });
    await a.api("/" + detail.id + "/readback", {}, 409);
    assert.equal((await f.pool.query("SELECT count(*)::int AS n FROM toolbox_plan_events")).rows[0].n, 0);
    await b.api("/" + detail.id + "/confirm", {}, 404);
    await a.api("/api/v1/toolbox/tasks/plan-draft", { plan: {} }, 404, { "X-Plan-Drafts": "1" });
    const c = await a.confirm(detail);
    policy.planDraftUsers.delete(a.id);
    await a.send(detail, c, 403);
    policy.planDraftUsers.add(a.id);
    await a.change("sample-two");
    await a.send(detail, c, 409);
    await a.change("sample-one");
    assert.deepEqual(await a.events(), []);
    const old = await a.confirm(detail);
    await a.calculate();
    await a.send(detail, old, 409);
    await a.fault("filtered statuses");
    await preflight(a, { id: detail.id });
    const key = await a.confirm(detail);
    const attempts = await Promise.all([1, 2].map(() => a.send(detail, key, [200, 409])));
    assert.deepEqual(attempts.map((x) => x.status).sort(), [200, 409]);
    const result = attempts.find((x) => x.status === 200).value;
    assert.equal(result.state, "draft", result.message);
    assert.equal(result.pp, "PP9900001");
    assert.equal((await a.api("/" + detail.id)).pp, result.pp);
    assert.equal((await a.api()).items[0].state, "draft");
    const checkOriginal = "/" + detail.id + "/readback";
    await b.api(checkOriginal, {}, 404);
    await a.api(checkOriginal, undefined, 405);
    for (const input of [{ pp: "PP9900002" }, { plan: {} }, { confirm: true }])
      await a.api(checkOriginal, input, 400);
    await a.api(checkOriginal, {}, 400, { "X-Tool-Revision": "" });
    await a.api(checkOriginal, {}, 409, { "X-Tool-Revision": "0".repeat(64) });
    await a.api("/api/v1/toolbox/tasks/plan-readback", {}, 404, { "X-Plan-Readback": "1" });
    policy.planDraftUsers.delete(a.id);
    await a.api(checkOriginal, {}, 403, { "X-Plan-Readback": "1" });
    policy.planDraftUsers.add(a.id);
    await readback(f, a, detail);
    await a.fault("readback shifted payment");
    await readback(f, a, detail, { mismatched: 2, matches: false });
    await a.fault("readback other bill");
    await a.api(checkOriginal, {}, 503);
    await a.fault("");
    await a.api("/" + detail.id + "/confirm", {}, 409);
    const other = await b.api("", { preview: (await b.calculate()).preview });
    await b.api("/check", { id: other.id }, 409);
    await b.send(other, await b.confirm(other), 409);
    assert.deepEqual(await b.events(), []);
    assert.deepEqual(await a.events(), ["1 draft-create", "1 draft-save", "1 draft-after-save"]);
    const snapshot = (
      await f.pool.query("SELECT application FROM toolbox_plan_records WHERE id=$1", [detail.id])
    ).rows[0].application;
    assert.equal(snapshot.scope[1].declared, "25.004999");
    assert.deepEqual(
      snapshot.scope.map((row) => [row.id, row.pay]),
      [
        ["41", "5.00"],
        ["42", "4.99"],
        ["43", "20.00"],
      ],
    );
    await f.pool.query(
      "INSERT INTO toolbox_plan_rules(version,exchange_rate,tax_factor,uplift_factor,actor_id) SELECT 1,7,1,1,id FROM app_users LIMIT 1",
    );
    await b.api("/" + other.id + "/confirm", {}, 409);
    assert.equal((await a.api("/" + detail.id)).rule.version, 0);
    // A new pricing rule cannot retroactively change the old application's evidence.
    await readback(f, a, detail);
    policy.audience.reconcile.delete(a.id);
    await a.api(checkOriginal, {}, 403);
    await a.api("/" + detail.id, undefined, 403);
  },
);

test(
  "invoice plans · rejection may be rechecked, unknown outcome permanently reserves sources",
  options,
  async (t) => {
    const { f, employee } = await setup(t);
    const a = await employee("finance", "sample-one");
    const record = await a.api("", { preview: (await a.calculate()).preview });
    const body = { id: record.id };
    for (const [fault, expected] of [
      ["already claimed", { available: 2, occupied: 1 }],
      ["absent payable", { available: 2, missing: 1 }],
      ["changed payable", { available: 2, changed: 1, reasons: [{ label: "开票金额不符", count: 1 }] }],
      ["filtered statuses", {}],
      ["filtered claimed", { available: 2, occupied: 1 }],
      ["multiple differences", { available: 2, changed: 1, reasons: [
        { label: "已关联发票", count: 1 }, { label: "开票金额不符", count: 1 },
      ] }],
      ["same total", { sameAmount: "found", permission: "unknown" }],
      ["no grant", { permission: "denied" }],
    ]) {
      await a.fault(fault);
      await preflight(a, body, expected);
    }
    await a.fault("");
    await preflight(a, body);
    assert.equal((await a.api("/" + record.id)).state, "saved");
    assert.equal((await f.pool.query("SELECT count(*)::int AS n FROM toolbox_plan_events")).rows[0].n, 0);
    assert.deepEqual(await a.events(), []);
    // A successful read cannot authorize a claim that has since become occupied.
    await a.fault("filtered statuses");
    await preflight(a, body);
    const recheck = await a.confirm(record);
    await a.fault("filtered claimed");
    assert.equal((await a.send(record, recheck)).state, "rejected");
    assert.deepEqual(await a.events(), []);
    // A later confirmation must still query the current permission.
    await a.fault("no grant");
    const before = await a.confirm(record);
    const r = await a.send(record, await a.confirm(record));
    assert.equal(r.state, "rejected", r.message);
    await a.api("/" + record.id + "/readback", {}, 409);
    await a.send(record, before, 409);
    assert.deepEqual(await a.events(), []);
    await a.fault("generation timeout");
    const uncertain = await a.send(record, await a.confirm(record));
    assert.equal(uncertain.state, "uncertain", uncertain.message);
    assert.equal(uncertain.pp, "PP9900001");
    // The linked rows exist, but generation stopped before header save.
    await readback(f, a, record, {
      payment: "empty", header: null, total: "30.00", adjustment: "0.00", matches: false,
    });
    await a.api("/" + record.id + "/confirm", {}, 409);
    await a.fault("");
    const again = await a.api("", { preview: (await a.calculate()).preview });
    await a.api("/check", { id: again.id }, 409);
    await a.send(again, await a.confirm(again), 409);
    assert.deepEqual(await a.events(), ["1 draft-create"]);
  },
);

test("linked correction · revoke stale confirmations and support a v1 replacement", options, async (t) => {
  const { f, employee } = await setup(t);
  const a = await employee("finance", "sample-one");
  const b = await employee("buyer", "sample-two");
  const previous = await a.api("", { preview: (await a.calculate()).preview });
  const stale = await a.confirm(previous);
  const id = randomUUID();
  await f.pool.query(
    `INSERT INTO toolbox_plan_records(id,owner_id,supplier,target,invoice_count,calculation,rule,application)
     SELECT $2,owner_id,supplier,target,invoice_count,calculation || jsonb_build_object('corrects',id),
            rule,application-'purposes' FROM toolbox_plan_records WHERE id=$1`, [previous.id, id],
  );
  const corrected = await a.api("/" + id);
  assert.equal(corrected.corrects, previous.id);
  assert.equal(corrected.reason, "");
  assert.equal((await a.api("/" + previous.id)).correctedBy, id);
  assert.equal((await a.api()).items[0].corrects, previous.id);
  await b.api("/" + id, undefined, 404);
  await a.send(previous, stale, 409);
  await a.api("/check", { id: previous.id }, 409);
  await preflight(a, { id });
  await a.api("/" + previous.id + "/confirm", {}, 409);
  assert.deepEqual(await a.events(), []);
  assert.equal((await a.send(corrected, await a.confirm(corrected))).state, "draft");
});

test("mixed tickets · reopen, match saved rows and reject a swapped use", options, async (t) => {
  const { f, employee } = await setup(t);
  const a = await employee("finance", "sample-one");
  const mixed = await a.calculate("30", undefined, "plan-mixed.xlsx");
  assert.equal(mixed.reason, "");
  const saved = await a.api("", { preview: mixed.preview });
  const record = await a.api("/" + saved.id);
  assert.deepEqual(record.data.groups.map(g => g.purpose), ["退税候选", "内销"]);
  const snapshot = (await f.pool.query("SELECT application FROM toolbox_plan_records WHERE id=$1", [record.id])).rows[0].application;
  assert.deepEqual(snapshot.purposes, ["退税候选", "内销"]);
  assert.deepEqual(snapshot.scope.map(s => [s.id, s.ticket]), [["41", 1], ["42", 1], ["43", 2]]);
  const bad = randomUUID();
  await f.pool.query(
    `INSERT INTO toolbox_plan_records(id,owner_id,supplier,target,invoice_count,calculation,rule,application)
     SELECT $2,owner_id,supplier,target,invoice_count,calculation,rule,
            jsonb_set(application,'{purposes}','["内销","退税候选"]') FROM toolbox_plan_records WHERE id=$1`,
    [record.id, bad],
  );
  await a.api("/" + bad + "/confirm", {}, 409);
  for (const field of ["declaration", "item", "qty", "contract", "unit", "name"]) {
    const changed = randomUUID();
    await f.pool.query(
      `INSERT INTO toolbox_plan_records(id,owner_id,supplier,target,invoice_count,calculation,rule,application)
       SELECT $2,owner_id,supplier,target,invoice_count,calculation,rule,
              jsonb_set(application,ARRAY['scope','0',$3::text],'"99"') FROM toolbox_plan_records WHERE id=$1`,
      [record.id, changed, field],
    );
    await a.api("/" + changed + "/confirm", {}, 409);
  }
  assert.deepEqual(await a.events(), []);
  await a.fault("mixed");
  await preflight(a, { id: record.id });
  const response = await a.send(record, await a.confirm(record));
  assert.equal(response.state, "draft", response.message);
  assert.deepEqual(await a.events(), ["1 draft-create", "1 draft-save", "1 draft-after-save"]);
});

test(
  "invoice plan browser · history, cancel, save, reopen, authorize once, verify receipt and print",
  options,
  async (t) => {
    const { f, origin, tools, employee } = await setup(t);
    const a = await employee("finance", "sample-one");
    await withDeskBrowser(
      t,
      { ...f, origin },
      async ({ command, login, visit, evaluate, screen, has, until, errors }) => {
        const size = (width) =>
          command("Emulation.setDeviceMetricsOverride", {
            width,
            height: width < 600 ? 844 : 920,
            deviceScaleFactor: 1,
            mobile: width < 600,
          });
        const click = async (selector) => {
          const s = JSON.stringify(selector);
          await until(
            "(()=>{const e=document.querySelector(" +
              s +
              ");return !!e?.getClientRects().length && !e.disabled && !e.closest('[inert]')})()",
            selector,
          );
          await evaluate("document.querySelector(" + s + ").click()");
        };
        await size(1440);
        await login("finance");
        await visit("/toolbox/plan");
        await until(
          "!document.querySelector('#planHistory').hidden && !!document.querySelector('#planNew')?.offsetHeight",
          "records",
        );
        assert.equal(await evaluate("document.querySelector('#planForm').getClientRects().length"), 0);
        assert.equal(
          await evaluate(
            "performance.getEntriesByType('resource').some(r=>r.name.includes('ainuoke-account'))",
          ),
          false,
        );
        await click("#planNew");
        await until("!!document.querySelector('#planForm').offsetHeight", "editor");
        const { root } = await command("DOM.getDocument");
        const { nodeId } = await command("DOM.querySelector", {
          nodeId: root.nodeId,
          selector: "#planFile",
        });
        await command("DOM.setFileInputFiles", {
          nodeId,
          files: [join(tools.base, "plan-draft.xlsx")],
        });
        await evaluate("document.querySelector('#planTarget').value='29.99'");
        await click("#planRun");
        await until(
          "!!document.querySelector('#planTrial').offsetHeight && !document.querySelector('#planTrial').disabled",
          "trial",
        );
        await evaluate("setTimeout(()=>document.querySelector('#planTrial').click(),0);true");
        await new Promise((resolve) => setTimeout(resolve, 100));
        await command("Page.handleJavaScriptDialog", { accept: true });
        await has("试算待确认");
        const inspect = async () => {
          await click("#planPrecheck");
          await until("document.querySelector('#planCheckResult').innerText.includes('3/3')", "read-only check");
          const report = await evaluate("document.querySelector('#planCheckResult').innerText");
          assert.match(report, /同额付款单/);
          assert.match(report, /建单权限/);
          assert.equal(await evaluate("document.querySelector('#planPayment').open"), false);
          assert.equal(await evaluate("performance.getEntriesByType('resource').some(r=>r.name.endsWith('/confirm')||r.name.endsWith('/draft'))"), false);
          assert.deepEqual(await a.events(), []);
        };
        await inspect();
        assert.equal((await a.api()).items.length, 0);
        await screen("plan-check-preview");
        await command("Emulation.setEmulatedMedia", { media: "print" });
        assert.doesNotMatch(await evaluate("document.body.innerText"), /建单前检查|同额付款单|建单权限|3\/3/);
        await command("Emulation.setEmulatedMedia", { media: "screen" });
        await click("#planDraft");
        await until("document.querySelector('#planPayment').open", "payment details");
        await has("29.99");
        await has("3 行");
        await has("不送审、不付款");
        await click("#planCancel");
        assert.equal((await a.api()).items.length, 0);
        assert.deepEqual(await a.events(), []);
        await click("#planSave");
        await until(
          "location.hash.startsWith('#record-') && document.querySelector('#planStatus').innerText.includes('未生成')",
          "saved only",
        );
        assert.deepEqual(await a.events(), []);
        await click("#planBack");
        await click("#planRecords a");
        await size(390);
        await until("!!document.querySelector('#planPrecheck').offsetHeight", "history check");
        assert.equal(await evaluate("document.querySelector('#planCheckResult').getClientRects().length"), 0);
        await inspect();
        await screen("plan-check-history-mobile");
        await a.fault("multiple differences");
        await click("#planPrecheck");
        await until("document.querySelector('#planCheckResult').innerText.includes('开票金额不符 1 行')", "field diagnostics");
        const reasons = await evaluate("document.querySelector('#planCheckResult').innerText");
        assert.match(reasons, /2\/3/);
        assert.match(reasons, /开票金额不符 1 行/);
        assert.match(reasons, /已关联发票 1 行/);
        assert.doesNotMatch(reasons, /限制状态|对账状态|SYN-DO-NOT-RETURN|99\.00/);
        await screen("plan-check-reasons-mobile");
        await command("Emulation.setEmulatedMedia", { media: "print" });
        assert.doesNotMatch(await evaluate("document.body.innerText"), /限制状态为空|已关联发票|开票金额不符/);
        await command("Emulation.setEmulatedMedia", { media: "screen" });
        await a.fault("");
        await inspect();
        assert.doesNotMatch(await evaluate("document.body.innerText"), /限制状态为空|已关联发票|开票金额不符/);
        assert.equal((await a.api()).items[0].state, "saved");
        await size(1440);
        await click("#planDraft");
        await until("document.querySelector('#planPayment').open", "confirm saved");
        await screen("plan-draft-confirm");
        await size(390);
        await screen("plan-draft-confirm-mobile");
        await click("#planConfirm");
        await has("PP9900001");
        await has("已生成（草拟）");
        await screen("plan-record-mobile");
        await size(1440);
        await screen("plan-record");
        assert.equal(await evaluate("document.querySelector('#planDraft').getClientRects().length"), 0);
        await command("Emulation.setEmulatedMedia", { media: "print" });
        const print = await evaluate("document.body.innerText");
        assert.match(print, /29\.99/);
        assert.doesNotMatch(print, /PP9900001|电汇|草拟|净调整|模拟|上限/);
        await command("Emulation.setEmulatedMedia", { media: "screen" });
        await visit("/toolbox/plan");
        await has("PP9900001");
        for (const width of [1440, 900, 390, 320]) {
          await size(width);
          await screen("plan-history-" + width);
        }
        await click("#planRecords a");
        await has("PP9900001");
        assert.deepEqual(await a.events(), ["1 draft-create", "1 draft-save", "1 draft-after-save"]);
        const mixed = await a.calculate("30", undefined, "plan-mixed.xlsx");
        const saved = await a.api("", { preview: mixed.preview });
        // This is a hash-only transition within the already loaded editor.
        await evaluate("location.hash=" + JSON.stringify("#record-" + saved.id));
        await until("document.querySelector('#planStatus').innerText.includes('未生成')", "mixed record");
        await click("#planDraft");
        await until("document.querySelector('#planPayment').open", "mixed details");
        const amounts = await evaluate("document.querySelector('#planPayDetails').innerText");
        assert.match(amounts, /退税候选\s*10\.00 元/);
        assert.match(amounts, /内销\s*20\.00 元/);
        await screen("plan-mixed-mobile");
        await size(1440);
        await screen("plan-mixed");
        await click("#planCancel");
        assert.equal((await a.api("/" + saved.id)).state, "saved");
        assert.deepEqual(errors, []);
      },
    );
  },
);

test(
  "invoice plan history · disabled writes still permit private snapshots, stable pagination and reload",
  options,
  async (t) => {
    const { f, employee, policy } = await setup(t);
    const a = await employee("finance", "sample-one");
    policy.planDraftUsers.clear();
    const result = await a.calculate();
    assert.equal(result.drafts, false);
    await a.api("/check", { preview: result.preview }, 403, { "X-Plan-Check": "1" });
    const saved = await a.api("", { preview: result.preview });
    await a.api("/" + saved.id + "/confirm", {}, 403, { "X-Plan-Drafts": "1" });
    await a.api("/check", { id: saved.id }, 403, { "X-Plan-Check": "1" });
    assert.deepEqual(await a.events(), []);
    await f.pool.query(
      `INSERT INTO toolbox_plan_records(id,owner_id,supplier,target,invoice_count,calculation,rule,application)
      SELECT gen_random_uuid(), owner_id,supplier,target,invoice_count,calculation,rule,application
      FROM toolbox_plan_records CROSS JOIN generate_series(1,31) WHERE id=$1`,
      [saved.id],
    );
    const first = await a.api();
    assert.equal(first.items.length, 30);
    assert.equal(first.more, true);
    const second = await a.api("?before=" + first.items.at(-1).id);
    assert.equal(second.more, false);
    assert.equal(second.items.at(-1).id, saved.id);
    assert.equal(new Set([...first.items, ...second.items].map((x) => x.id)).size, 32);
    assert.ok(!first.items.some((item) => item.data || item.plan || item.rule));
    assert.equal((await a.api("/" + saved.id)).data.text, result.text);
    policy.planDraftUsers.add(a.id);
    await f.pool.query(
      "INSERT INTO toolbox_plan_rules(version,exchange_rate,tax_factor,uplift_factor,actor_id) SELECT 1,7,1,1,id FROM app_users LIMIT 1",
    );
    await a.api("/check", { id: saved.id }, 409);
    await a.api("/check", { preview: result.preview }, 409);
  },
);

test(
  "invoice plan browser · original amount creates one draft directly without a prior manual save",
  options,
  async (t) => {
    const { f, origin, employee, tools } = await setup(t);
    const a = await employee("finance", "sample-one");
    await withDeskBrowser(
      t,
      { ...f, origin },
      async ({ command, login, visit, evaluate, has, until, errors }) => {
        await login("finance");
        await visit("/toolbox/plan#new");
        const { root } = await command("DOM.getDocument");
        const { nodeId } = await command("DOM.querySelector", {
          nodeId: root.nodeId,
          selector: "#planFile",
        });
        await command("DOM.setFileInputFiles", {
          nodeId,
          files: [join(tools.base, "plan-draft.xlsx")],
        });
        await evaluate(
          "document.querySelector('#planTarget').value='30';document.querySelector('#planRun').click()",
        );
        await until("!!document.querySelector('#planDraft').offsetHeight", "PP action");
        await evaluate("document.querySelector('#planDraft').click()");
        await until("document.querySelector('#planPayment').open", "payment details");
        await evaluate(
          "document.querySelector('#planConfirm').click();document.querySelector('#planConfirm').click()",
        );
        await has("PP9900001");
        assert.equal((await a.api()).items.length, 1);
        assert.deepEqual(await a.events(), ["1 draft-create", "1 draft-save", "1 draft-after-save"]);
        assert.deepEqual(errors, []);
      },
    );
  },
);

const manual = { pp: "PP9900001", target: "29.99", version: 0 };
test("existing PP · user-owned whole document, single update, immutable linkage and no generation", options, async t => {
  const { f, employee, policy } = await setup(t);
  const a = await employee("finance", "sample-one");
  const b = await employee("buyer", "sample-two");
  await a.fault("manual");
  await a.api("/existing", { ...manual, pp: "PP99" }, 400);
  await a.api("/existing", { ...manual, ids: ["42"] }, 400);
  await a.api("/existing", { ...manual, choices: {} }, 409);
  const initial = await a.api("/existing", manual);
  const edits = Object.fromEntries(initial.groups.map(group =>
    [group.id, Object.fromEntries(group.lines.map(line => [line.id, line.value]))]));
  const result = await a.api("/existing", { ...manual, choices: edits });
  assert.notEqual(initial.preview, result.preview);
  assert.equal(result.originalPP.current, "30.00");
  assert.equal(result.originalPP.delta, "-0.01");
  assert.equal(result.sourceCount, 3);
  assert.equal(result.difference, "0.00");
  assert.ok(result.text && result.preview);
  await b.api("", { preview: result.preview }, 409);
  const record = await a.api("", { preview: result.preview });
  assert.equal(record.pp, manual.pp);
  assert.equal(record.state, "saved");
  assert.deepEqual(await a.api("/existing", manual), { related: record.id });
  await b.api("/" + record.id, undefined, 404);
  await b.fault("manual");
  await b.api("/existing", manual, 409);
  const token = await a.confirm(record);
  await a.send(record, token, 409);
  await a.api("/check", { id: record.id }, 409);
  const update = "/" + record.id + "/update";
  const send = { confirm: true, confirmation: token };
  assert.deepEqual(await a.events(), []);
  policy.planDraftUsers.delete(a.id);
  await a.api(update, send, 403);
  policy.planDraftUsers.add(a.id);
  const receipt = await a.api(update, send);
  assert.equal(receipt.state, "draft", JSON.stringify(receipt.message));
  assert.equal(receipt.pp, manual.pp);
  await a.api(update, send, 409);
  await readback(f, a, receipt);
  assert.deepEqual(await a.events(), ["1 draft-save", "1 draft-after-save"]);
});

test("existing PP · refuse other owners, conflicting payment and changed source", options, async t => {
  const { employee } = await setup(t);
  const a = await employee("buyer", "sample-two");
  await a.fault("manual");
  const result = await a.api("/existing", { ...manual, target: "31.01" });
  const record = await a.api("", { preview: result.preview });
  await a.fault("manual changed");
  const rejected = await a.api("/" + record.id + "/update", { confirm: true, confirmation: await a.confirm(record) });
  assert.equal(rejected.state, "rejected");
  assert.deepEqual(await a.events(), []);
  const b = await employee("finance", "sample-one");
  await b.fault("manual method");
  await b.api("/existing", manual, 409);
  await b.fault("manual other");
  await b.api("/existing", manual, 409);
  assert.deepEqual(await b.events(), []);
});

test("existing PP browser · switch, preview, cancel, save in Next, reopen and update only original", options, async t => {
  const { f, origin, employee } = await setup(t);
  const a = await employee("finance", "sample-one");
  await a.fault("manual");
  await withDeskBrowser(t, { ...f, origin }, async ({ command, login, visit, evaluate, screen, has, until, errors }) => {
    const size = width => command("Emulation.setDeviceMetricsOverride",
      { width, height: 880, deviceScaleFactor: 1, mobile: width < 600 });
    const click = id => evaluate("document.getElementById('plan" + id + "').click()");
    await size(1320);
    await login("finance");
    await visit("/toolbox/plan#new");
    await has("已有付款单");
    await click("Existing");
    await has("读取并核算");
    assert.equal(await evaluate("planDrop.hidden && planFile.disabled"), true);
    await click("Sheet");
    await has("生成开票需求");
    await click("Existing");
    await evaluate("planPP.value='pp9900001';planTarget.value='29.99';planRun.click()");
    await has("确认并更新原草稿");
    assert.equal(await evaluate("planPrecheck.hidden && !planPreview.innerText.includes('PP9900001')"), true);
    assert.equal(await evaluate("planGroups.querySelector('input[type=checkbox]').disabled"), true);
    await screen("existing-pp");
    await size(390);
    await screen("existing-pp-mobile");
    await click("Draft");
    await until("planPayment.open", "original PP confirmation");
    await screen("existing-pp-confirm");
    assert.match(await evaluate("planPayment.innerText"), /PP9900001/);
    await click("Cancel");
    assert.deepEqual(await a.events(), []);
    await click("Save");
    await until("planStatus.innerText.includes('待更新')", "saved PP");
    assert.deepEqual(await a.events(), []);
    await click("Back");
    await until("!!planRecords.querySelector('a')", "saved history");
    await evaluate("planRecords.querySelector('a').click()");
    await has("确认并更新原草稿");
    await click("Draft");
    await until("planPayment.open", "original PP confirmation from history");
    await evaluate("planConfirm.click();planConfirm.click()");
    await until("planStatus.innerText.includes('已核实')", "verified");
    assert.deepEqual(await a.events(), ["1 draft-save", "1 draft-after-save"]);
    assert.deepEqual(errors, []);
  });
});

test("all authenticated users can access the two plan sources, never another user's history or rule control", options, async t => {
  const { employee, policy } = await setup(t);
  const a = await employee("finance", "sample-one");
  const b = await employee("buyer", "sample-two");
  policy.audience.reconcile.clear();
  policy.planDraftUsers.clear();
  policy.allPlanUsers = true;
  for (const user of [a, b]) {
    assert.equal((await user.api()).drafts, true);
    await user.api("/api/v1/toolbox/plan-rule", { version: 0 }, 403);
    const entries = (await user.api("/api/v1/toolbox")).entries.map(t => t.id);
    assert.deepEqual(entries, ["plan"]);
  }
  await b.fault("manual mixed");
  const result = await b.api("/existing", { ...manual, target: "30.01" });
  assert.deepEqual(result.groups.map(g => g.purpose), ["退税候选", "内销"]);
  assert.equal(result.originalPP.delta, "0.01");
  const record = await b.api("", { preview: result.preview });
  assert.deepEqual((await a.api()).items, []);
  await a.api("/" + record.id + "/confirm", {}, 404);
  assert.equal((await a.calculate()).sourceCount, 3);
  const confirmation = await b.confirm(record);
  const updated = await b.api("/" + record.id + "/update", { confirm: true, confirmation });
  assert.equal(updated.state, "draft", updated.message);
  assert.deepEqual(await b.events(), ["2 draft-save", "2 draft-after-save"]);
});

test("existing PP · 67 reversed detail rows, seven groups, concurrent confirmations and lost response", options, async t => {
  const { f, employee } = await setup(t);
  const a = await employee("finance", "sample-one");
  await a.fault("manual large");
  const result = await a.api("/existing", { ...manual, target: "332.41" });
  assert.equal(result.count, 67);
  assert.equal(result.groups.length, 7);
  assert.equal(result.originalPP.delta, "-2.59");
  const record = await a.api("", { preview: result.preview });
  const tokens = [await a.confirm(record), await a.confirm(record)];
  await a.fault("lost response");
  const replies = await Promise.all(tokens.map(confirmation =>
    a.api("/" + record.id + "/update", { confirm: true, confirmation }, [200,409])));
  assert.deepEqual(replies.map(r => r.status).sort(), [200,409]);
  assert.equal(replies.find(r => r.status === 200).value.state, "uncertain");
  await a.api("/" + record.id + "/confirm", {}, 409);
  await readback(f, a, record, {
    header: "332.41", total: "332.41", adjustment: "-2.59", rows: 67, linked: 67,
  });
  assert.deepEqual(await a.events(), ["1 draft-save"]);
});

test("existing PP · keep balanced, non-proportional manual allocation without a save", options, async t => {
  const { f, employee } = await setup(t);
  const a = await employee("finance", "sample-one");
  await a.fault("manual adjusted");
  const result = await a.api("/existing", { ...manual, target: "30" });
  const record = await a.api("", { preview: result.preview });
  const updated = await a.api("/" + record.id + "/update", { confirm: true, confirmation: await a.confirm(record) });
  assert.equal(updated.state, "draft", updated.message);
  await readback(f, a, record, { header: "30.00", total: "30.00", adjustment: "0.00" });
  assert.deepEqual(await a.events(), []);
});

test("intranet plan · expired login recovers for an explicit check, never on browsing history", options, async t => {
  const { f, origin, employee, tools } = await setup(t, "intranet-simulation");
  const a = await employee("finance", "sample-one");
  const saved = await a.api("", { preview: (await a.calculate()).preview });
  const status = () => tools.port(a.id, { action: "view" });
  await withDeskBrowser(t, { ...f, origin }, async ({ login, visit, until, evaluate, errors }) => {
    await login("finance");
    await visit("/toolbox/plan");
    await until("!!document.querySelector('#planRecords a')", "saved plan");
    const old = (await status()).revision;
    tools.advance();
    await tools.owner.drop(a.id);
    await evaluate("document.querySelector('#planRecords a').click()");
    await until("!!document.querySelector('#planPrecheck').offsetHeight", "check available");
    assert.equal((await status()).connected, false);
    await evaluate("document.querySelector('#planPrecheck').click()");
    await until("document.querySelector('#planCheckResult').innerText.includes('3/3')", "reconnected for precheck");
    const current = await status();
    assert.ok(current.connected);
    assert.notEqual(current.revision, old);
    assert.deepEqual(await a.events(), []);
    assert.equal((await f.pool.query("SELECT count(*)::int n FROM toolbox_plan_events WHERE record_id=$1", [saved.id])).rows[0].n, 0);
    assert.deepEqual(errors, []);
  });
});
