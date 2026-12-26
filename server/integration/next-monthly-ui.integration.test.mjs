import assert from "node:assert/strict";
import test from "node:test";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { monthlyFixture } from "./next-monthly-fixture.mjs";

test("N2 Next desktop and touch workshop ledger only reads, filters, keeps corrections and isolates changes of role", { timeout:120000 }, async t => {
  const f = await monthlyFixture(t, true);
  const writes = [];
  f.server.on("request", request => {
    if (request.url.startsWith("/api/v1/production-scheduling") && request.method!=="GET") writes.push(request.method);
  });
  await withDeskBrowser(t,{origin:f.base, login: async name => f[name].cookie},async ({command,login,visit,evaluate,until,has,screen,errors})=>{
    const resize = async (width,height) => {
      await command("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:width<700});
      await until("innerWidth==="+width,"viewport");
    };
    const open = async () => {
      await has("月度加工记录");
      const bounds = await evaluate('(()=>{const e=[...document.querySelectorAll("button")].find(b=>b.innerText==="月度加工记录" && b.offsetWidth>0);const r=e.getBoundingClientRect();return {visible:r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,phone:innerWidth<700}})()');
      await screen(bounds.phone ? "n2-entry-phone" : "n2-entry");
      assert.ok(bounds.visible);
      await evaluate('[...document.querySelectorAll("button")].find(b=>b.innerText==="月度加工记录" && b.offsetWidth>0).click()');
      await has("共 4 条排单");
    };
    const contents = () => evaluate('document.querySelector(".wn-workshop-review").innerText');
    const set = async (selector,value) => evaluate('(()=>{const input=document.querySelector('+JSON.stringify(".wmr-tools "+selector)+');Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input),"value").set.call(input,'+JSON.stringify(value)+');input.dispatchEvent(new Event(input.tagName==="SELECT"?"change":"input",{bubbles:true}));})()');
    const width = async label => {
      const failed = await evaluate('Array.from(document.querySelectorAll(".wn-workshop-review, .wn-workshop-review .qc-modal-body,.wn-workshop-review table,.wn-workshop-review td,.wmr-tools")).filter(e=>e.offsetWidth&&e.scrollWidth>e.clientWidth+1).map(e=>[e.tagName,e.className,e.scrollWidth,e.clientWidth])');
      assert.deepEqual(failed,[],label);
    };
    const close = async () => {
      await command("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
      await until('!document.querySelector(".wn-workshop-review")',"escape");
    };
    const expand = () => evaluate('document.querySelector("[aria-controls=workshop-'+f.completed.assignmentId+']").click()');
    await resize(1440,950);
    await login("reader");
    await visit("/production-scheduling");
    await open();
    const text = await contents();
    for (const part of ["22 件","3 次登记","1 次更正","缺上月底累计","已取消","一组","未登记","9.75"]) assert.ok(text.includes(part),part+text);
    assert.doesNotMatch(text,/外部工厂|后改名称|35 件|58 件|¥|USD/u);
    assert.equal(await evaluate('document.querySelectorAll(".wn-workshop-review a").length'),4);
    await width("desktop");
    await screen("n2-workshop");
    await expand();
    await has("复核成品，扣回重复登记 2 件");
    assert.match(await contents(),/累计 12 件[\s\S]*累计 24 件[\s\S]*累计 22 件/u);
    await screen("n2-history");
    await set("select",f.one.id);
    await has("共 2 条排单");
    assert.equal(await evaluate('document.querySelectorAll(".wn-workshop-review a").length'),2);
    await set('input[type=search]', "White");
    await has("共 1 条排单");
    assert.doesNotMatch(await contents(),/22 件|扣回/u);
    await set('input[type=search]', "NO-SUCH-COLOR");
    await has("当前范围内没有内制加工记录");
    await set('input[type=search]',"");
    await has("共 2 条排单");
    await set("input[type=month]",f.previous.slice(0,7));
    await has("共 1 条排单");
    assert.doesNotMatch(await contents(),/22 件|35 件/u);
    await close();
    await resize(390,844);
    await visit("/production-scheduling");
    await open();
    await width("mobile");
    await screen("n2-phone");
    await expand();
    await has("复核成品，扣回重复登记 2 件");
    await width("mobile history");
    await close();
    await resize(1366,900);
    for (let i=0;i<17;i++) {
      const added = await f.create(f.two);
      await f.record(added,String(10+i),f.first,f.today);
    }
    await evaluate('[...document.querySelectorAll("button")].find(b=>b.innerText==="月度加工记录" && b.offsetWidth>0).click()');
    await has("1–20 / 共 21 条排单");
    const ids = 'Array.from(document.querySelectorAll(".wn-workshop-review [aria-controls]"),b=>b.getAttribute("aria-controls"))';
    const first = await evaluate(ids);
    assert.equal(first.length,20);
    await evaluate('[...document.querySelectorAll(".wn-workshop-review footer button")].find(b=>b.innerText==="下一页").click()');
    await has("21–21 / 共 21 条排单");
    assert.equal(new Set([...first,...await evaluate(ids)]).size,21);
    await set("select",f.one.id);
    await has("共 2 条排单");
    assert.equal((await evaluate(ids)).length,2);
    await close();
    await login("denied");
    await visit("/production-scheduling");
    await has("暂无生产排单权限");
    assert.doesNotMatch(await evaluate("document.body.innerText"),/月度加工记录|复核成品|22 件/u);
    assert.deepEqual(errors,[]);
  });
  assert.deepEqual(writes,[]);
  assert.deepEqual(f.errors,[]);
});
