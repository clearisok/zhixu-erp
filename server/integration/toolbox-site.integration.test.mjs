import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { syntheticEdition } from "./gps-fixture.mjs";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { isolatedTools, missing, source, runtime } from "./toolbox-personal-fixture.mjs";
import { createToolSite } from "../toolbox-site.ts";

test(
  "Next site tools · real routes, private accounts, navigation and offline first view",
  { skip: missing, timeout: 150000 },
  async (t) => {
    const f = await startFulfillment(t, { withUi: true });
    const tools = await isolatedTools(t);
    // Use only the synthetic generators shipped in the optional test installation.
    execFileSync(
      runtime,
      [
        "-B",
        "-c",
        `
import sys, pathlib
sys.path.insert(0, "tests")
from test_invoice_plan import sheet, row
from test_review_invoices import vat
dest = pathlib.Path(sys.argv[1])
(dest / "sample.xlsx").write_bytes(sheet(row()))
(dest / "sample.pdf").write_bytes(vat("00123456789012345678"))
`,
        tools.base,
      ],
      { cwd: source, env: { PATH: process.env.PATH, DATA_DIR: tools.base } },
    );
    const who = async (job) => (await f.request(job, "auth/me")).user.id;
    const finance = await who("finance"),
      buyer = await who("buyer"),
      planner = await who("planner");
    const pass = randomUUID();
    const direct = (
      await f.pool.query(
        "INSERT INTO app_users(username,password_hash,display_name,role) VALUES ('drill-direct',crypt($1,gen_salt('bf',10)),'Direct','viewer') RETURNING public_id::text",
        [pass],
      )
    ).rows[0].public_id;
    const policy = {
      site: createToolSite(source, "public", tools.socket),
      audience: {
        upload: new Set([finance, buyer, direct]),
        reconcile: new Set([finance, planner]),
      },
      enabled: new Set(["upload", "plan", "review"]),
    };
    const origin = await f.serve(
      "enabled",
      { ...(await syntheticEdition(f.pool)), personalAccount: tools.port },
      policy,
    );
    const cookie = await f.login("finance", origin);
    const get = (route, c = cookie) =>
      fetch(origin + route, { redirect: "manual", headers: { Cookie: c } });
    const page = "/toolbox/upload";
    const unauth = await get(page, "");
    assert.equal(unauth.status, 303);
    assert.equal(
      new URL(unauth.headers.get("location"), origin).searchParams.get("returnTo"),
      page,
    );
    assert.equal((await get(page + "?next=other")).status, 404);
    assert.equal((await get("/api/v1/toolbox/open/upload")).headers.get("location"), page);
    assert.equal((await get(page, await f.login("planner", origin))).status, 403);
    const header = await get(page);
    assert.equal(header.status, 200);
    assert.match(header.headers.get("cache-control"), /no-store/);
    assert.match(header.headers.get("content-security-policy"), /frame-ancestors 'none'/);
    const html = await header.text();
    assert.ok(html.includes('<link rel="icon" href="/branding/jingwei.svg"'));
    assert.ok(html.includes("返回 WeaveOps"));
    assert.ok(!html.includes("example.invalid") && !html.includes('type="password"'));
    const prefix = "/api/v1/toolbox/tasks/";
    const post = async (path, actor, body, from = origin) =>
      fetch(origin + prefix + path, {
        method: "POST",
        headers: {
          Origin: from,
          Cookie: cookie,
          "X-Zhixu-Request": "1",
          "X-Zhixu-Current-User": actor,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
    assert.equal((await post("review", buyer, {})).status, 409);
    assert.equal(
      (await post("instructions", finance, {}, "https://bad.example.invalid")).status,
      403,
    );
    assert.equal((await post("account", finance, {})).status, 404);
    assert.equal((await post("review", finance, {})).status, 409);
    policy.enabled.delete("upload");
    assert.equal((await get(page)).status, 503);
    assert.equal((await post("lookup", finance, {})).status, 503);
    policy.enabled.add("upload");
    await withDeskBrowser(
      t,
      { ...f, origin },
      async ({ command, evaluate, until, login, visit, has, errors, screen }) => {
        const size = (width) =>
          command("Emulation.setDeviceMetricsOverride", {
            width,
            height: width < 600 ? 844 : 960,
            deviceScaleFactor: 1,
            mobile: width < 600,
          });
        await size(1440);
        const select = async (selector, name) => {
          const { root } = await command("DOM.getDocument");
          const { nodeId } = await command("DOM.querySelector", { nodeId: root.nodeId, selector });
          await command("DOM.setFileInputFiles", { nodeId, files: [join(tools.base, name)] });
        };
        await visit(page);
        await until(
          "location.pathname==='/login' && !!document.getElementById('login-username')",
          "sign in to WeaveOps",
        );
        await evaluate(
          `(()=>{const put=(id,value)=>{const el=document.getElementById(id); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}))};put('login-username','drill-direct');put('login-password',${JSON.stringify(pass)})})()`,
        );
        await until("!document.querySelector('.zx-login-submit').disabled", "login form");
        await evaluate("document.querySelector('.zx-login-submit').click()");
        await until(
          "location.pathname==='/toolbox/upload' && !!window.deskClient",
          "return to deep link",
        );
        await has("配置艾诺科账号");
        await evaluate("window.oldDocument=true");
        await command("Page.reload");
        await until(
          "!window.oldDocument && document.readyState==='complete'",
          "reload direct page",
        );
        await has("配置艾诺科账号");
        assert.equal(await evaluate("location.pathname"), page);
        await login("finance");
        await visit("/toolbox");
        await until(
          "!!document.querySelector('#tool-upload[href=\"/toolbox/upload\"]')",
          "site URL",
        );
        const pages = [
          ["upload", "desk", "发票与合同上传"],
          ["plan", "plan", "开票需求"],
          ["reconcile", "payment", "付款资料核对"],
        ];
        for (const [slug, section, title] of pages) {
          await visit("/toolbox/" + slug);
          assert.deepEqual(errors, []);
          await until(
            "document.querySelector('#pageTitle')?.innerText===" + JSON.stringify(title),
            "title " + slug,
          );
          assert.equal(
            await evaluate("document.getElementById(" + JSON.stringify(section) + ").hidden"),
            false,
          );
          assert.equal(await evaluate("document.querySelector('a.wo-home').pathname"), "/toolbox");
          assert.equal(
            await evaluate(
              "document.querySelector('.wo-bar a[aria-current]').pathname===location.pathname",
            ),
            true,
          );
          assert.equal(await evaluate("location.search+location.hash"), "");
          assert.equal(await evaluate("!!document.querySelector('[type=password]')"), false);
          if (slug !== "plan") await has("配置艾诺科账号");
          else
            assert.equal(
              await evaluate(
                "performance.getEntriesByType('resource').some(r=>r.name.endsWith('ainuoke-account'))",
              ),
              false,
            );
          assert.equal(
            await evaluate(
              "performance.getEntriesByType('resource').some(r=>r.name.includes('/toolbox/tasks/'))",
            ),
            false,
          );
          if (slug === "upload") await has("本机验收");
          if (slug === "reconcile") {
            await has("仅在已接入固定内网的站点可用");
            assert.equal(await evaluate("document.querySelector('#paymentAction').disabled"), true);
            assert.equal(await evaluate("!!document.querySelector('#reviewForm')"), false);
          }
          await screen("desk-" + slug);
        }
        await evaluate("document.querySelector('.wo-home').click()");
        await until(
          "location.pathname==='/toolbox' && !!document.querySelector('#tool-upload')",
          "return to WeaveOps",
        );
        const revision = (await tools.port(finance, { action: "view" })).revision;
        const bind = await tools.port(finance, {
          action: "save",
          username: "sample-one",
          password: randomUUID(),
          revision,
          consent: true,
        });
        assert.ok(bind.connected);
        await visit(page);
        await has("艾诺科已连接");
        await tools.owner.drop(finance);
        tools.advance();
        await visit(page);
        await has("按需连接艾诺科");
        const lookup = () =>
          evaluate(
            `deskClient.request('lookup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'contract',number:'M0000001'})}).then(r=>r.json()).catch(e=>({error:e.message}))`,
          );
        assert.deepEqual(await lookup(), { fixture: 1 });
        await has("艾诺科已连接");
        await select("#files", "sample.pdf");
        await until(
          "location.hash.startsWith('#batch-') && !document.querySelector('#batchView').hidden && document.querySelector('#transferStatus').hidden",
          "personal PDF upload",
        );
        const batch = await evaluate("location.hash.slice(7)");
        assert.match(batch, /^[a-f0-9]{32}$/);
        await until(
          `deskClient.request('batches/${batch}?files=1').then(r=>r.json()).then(b=>b.closed && b.planned && b.entries?.length===1 && b.entries[0].name==='sample.pdf' && !!b.entries[0].job)`,
          "received PDF",
        );
        const job = await evaluate(
          `deskClient.request('batches/${batch}?files=1').then(r=>r.json()).then(b=>b.entries[0].job)`,
        );
        assert.match(job, /^[a-f0-9]{32}$/);
        const other = await f.login("buyer", origin);
        for (const [part, signature] of [
          [`batches/${batch}/report.xlsx`, "PK"],
          [`jobs/${job}/original`, "%PDF-"],
        ]) {
          const file = await get(prefix + part);
          assert.equal(file.status, 200);
          assert.match(file.headers.get("cache-control"), /no-store/);
          assert.match(file.headers.get("content-disposition"), /^attachment/);
          const bytes = Buffer.from(await file.arrayBuffer());
          assert.equal(bytes.subarray(0, signature.length).toString(), signature);
          assert.notEqual((await get(prefix + part, other)).status, 200);
        }
        await evaluate("location.hash='#history'");
        await has("我的单据");
        await visit("/toolbox/reconcile/invoices");
        await select("#reviewFiles", "sample.pdf");
        await evaluate("document.querySelector('#reviewSubmit').click()");
        await until(
          "!document.querySelector('#reviewResults').hidden || !!document.querySelector('#reviewError').innerText",
          "offline review",
        );
        assert.equal(await evaluate("document.querySelector('#reviewError').innerText"), "");
        await has("00123456789012345678");
        await evaluate("document.querySelector('#reviewClear').click()");
        await visit(page);
        await has("艾诺科已连接");
        const view = await tools.port(finance, { action: "view" });
        await tools.port(finance, { action: "pause", revision: view.revision });
        assert.ok((await lookup()).error.includes("暂停"));
        await has("去账号配置");
        await visit("/toolbox/plan");
        await evaluate("document.querySelector('#planNew').click()");
        await until("!!document.querySelector('#planForm').getClientRects().length", "new invoice plan");
        await select("#planFile", "sample.xlsx");
        await evaluate(
          "document.querySelector('#planTarget').value='7';document.querySelector('#planRun').click()",
        );
        await until("!document.querySelector('#planOutput').hidden", "offline spreadsheet");
        // An exact original match goes directly to the supplier document.
        await until(
          "!document.querySelector('#planPreview').hidden && document.querySelector('#planPreview').getClientRects().length",
          "matched supplier document",
        );
        const preview = await evaluate("document.querySelector('#planPreview').innerText");
        assert.match(preview, /开票需求/);
        assert.match(preview, /测试纺织/);
        assert.equal(await evaluate("document.querySelectorAll('#planPreview tbody').length"), 1);
        const instructions = await evaluate("document.querySelector('#planText').value");
        for (const content of [preview, instructions]) {
          assert.match(content, /棉布/);
          assert.match(content, /7\.00/);
          assert.doesNotMatch(content, /退税候选|开票上限|原额|规则版本/);
        }
        for (const id of ["planCopy", "planPrint"])
          assert.ok(await evaluate(`document.getElementById('${id}').getClientRects().length`));
        assert.equal(
          await evaluate(
            "performance.getEntriesByType('resource').some(r=>r.name.includes('ainuoke-account'))",
          ),
          false,
        );
        assert.equal(
          await evaluate("window.dispatchEvent(new Event('beforeunload',{cancelable:true}))"),
          false,
        );
        await login("buyer");
        await visit("/toolbox/reconcile");
        await has("当前账号没有此工具");
        await visit(page);
        assert.equal(await evaluate("document.querySelectorAll('.wo-bar nav a').length"), 1);
        await login("planner");
        await evaluate("document.dispatchEvent(new Event('visibilitychange'))");
        await has("账号或权限已变更");
        await login("finance");
        for (const width of [390, 320]) {
          await size(width);
          for (const [slug, , title] of pages) {
            await visit("/toolbox/" + slug);
            await until(
              "document.querySelector('#pageTitle')?.innerText===" + JSON.stringify(title),
              "mobile " + slug,
            );
            await screen("desk-" + slug + "-" + width);
          }
        }
        assert.deepEqual(errors, []);
      },
    );
  },
);

test("intranet cutover · retains local tools, clearly pauses both types of real writes", { skip:missing,timeout:90000 }, async t=>{
  const f=await startFulfillment(t,{withUi:true});
  const tools=await isolatedTools(t);
  const actor=(await f.request("finance","auth/me")).user.id;
  const site=createToolSite(source,"public",tools.socket,"intranet");
  assert.equal(site.writes,false);
  const origin=await f.serve("enabled",{...(await syntheticEdition(f.pool)),personalAccount:tools.port},{
    site,audience:{upload:new Set([actor]),reconcile:new Set([actor])},enabled:new Set(["upload","plan","review"]),
  });
  await withDeskBrowser(t,{...f,origin},async ({login,command,visit,has,screen,evaluate,errors})=>{
    await login("finance");
    for (const width of [1440,390]){
      await command("Emulation.setDeviceMetricsOverride",{width,height:900,deviceScaleFactor:1,mobile:width===390});
      for (const [tool,message] of [["upload","站内上传已暂停"],["reconcile/invoices","草稿已暂停"]]){
        await visit("/toolbox/"+tool);
        await has(message);
        if (tool === "upload")
          assert.equal(await evaluate("document.getElementById('modeTitle').textContent"), "仅核对");
        assert.equal(await evaluate("document.body.innerText.includes('本机验收')"),false);
        assert(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"));
        assert(await evaluate("document.getElementById('autoSwitch').disabled"));
        await screen("edge-"+tool.replace("/", "-")+"-"+width);
      }
    }
    assert.deepEqual(errors,[]);
  });
});
