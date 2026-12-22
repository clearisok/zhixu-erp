// Actual production-built routes and Node API; owned synthetic PG/profile only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { waitForChromiumEndpoint, stopOwnedChromium } from './chromium-endpoint.mjs';
import { startCommercialSecurityFixture } from './commercial-security-fixture.ts';
import { bootstrapAdmin } from '../auth/bootstrap.ts';

const wait = ms => new Promise(done => setTimeout(done, ms));
async function until(read, label) {
  for (let i = 0; i < 200; i++) {
    try { if (await read()) return; }
    catch (error) { if (!/Execution context was destroyed|Cannot find context with specified id|Inspected target navigated or closed/.test(String(error))) throw error; }
    await wait(100);
  }
  throw Error(`${label} timed out`);
}

test('built Server navigation keeps the workspace continuous without changing authority', { timeout: 240000 }, async t => {
  const observing = process.env.NAVIGATION_OBSERVE_ONLY === '1';
  const build = JSON.parse(readFileSync('dist/client/build-info.json', 'utf8'));
  assert.equal(build.quoteAuthority, 'server'); assert.equal(build.identityMode, 'session');
  const x = await startCommercialSecurityFixture(resolve('dist/client'),quote=>{
    for(const revision of quote.revisions){revision.garmentMedia=[];revision.quoteDocuments=[];
      for(const pv of revision.priceVersions)pv.trims=['brand','salesperson','library',undefined].map((origin,index)=>({id:`origin-${index}`,lineGroupId:`origin-group-${index}`,sourceLibraryItemId:'fixture-library',...(origin?{sourceOrigin:origin}:{}),name:`辅料来源-${origin??'历史'}`,specification:'',supplier:'',usage:null,unit:'个',lossRate:0,unitPrice:0}));
    }
  });
  t.after(x.close);
  const password = 'Synthetic-Navigation-Only-2026';
  await bootstrapAdmin(x.pool, { username: 'navigation.root', displayName: '合成导航管理员', password });
  const setupLogin=await x.request('/api/v1/auth/login',undefined,{username:'navigation.root',password},'POST');
  assert.equal(setupLogin.response.status,200);
  const setupCookie=setupLogin.response.headers.get('set-cookie').split(';')[0];
  const upload=await fetch(x.base+x.quotePath+'/revisions/'+x.record.quote.defaultRevisionId+'/attachments?name=synthetic.png&kind=image',{method:'POST',headers:{Cookie:setupCookie,Origin:x.base,'X-Zhixu-Request':'1','X-Quote-Version':String(x.record.version),'Idempotency-Key':'a349790b-a4d6-4e36-8d33-472bb0933490','Content-Type':'image/png'},body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jY9kAAAAASUVORK5CYII=','base64')});
  assert.equal(upload.status,201,await upload.text());
  await x.request('/api/v1/auth/logout',setupCookie,{},'POST');
  await x.user('navigation.second', ['quote.view', 'commercial.sale.view']);
  const evidence = resolve(process.env.NAVIGATION_EVIDENCE_DIR ?? 'outputs/server-navigation-continuity');
  await mkdir(evidence, { recursive: true });
  const records = { observingOnly: observing, build, rsc: [], transitions: [] };
  const requestJournal=[];
  x.server.on('request',(request,response)=>{
    const row={path:new URL(request.url,x.base).pathname,method:request.method,id:response.getHeader('X-Request-Id'),closed:false,finished:false};requestJournal.push(row);
    response.on('close',()=>{row.closed=true;row.finished=response.writableFinished;});
  });
  let failureSnapshot = async () => ({});
  const phase = async (name, run) => {
    if (observing) return;
    let failure;
    await t.test(name, async () => { try { await run(); } catch (error) { failure = error; throw error; } });
    if (failure) { await writeFile(join(evidence, 'failure.json'), JSON.stringify({ name, ...(await failureSnapshot()) }, null, 2)); throw new Error('Navigation prerequisite failed: ' + name, { cause: failure }); }
  };
  for (const path of ['/quote-center.rsc', '/order-center.rsc', '/system-settings/roles.rsc']) {
    const response = await fetch(x.base + path);
    records.rsc.push({ path, status: response.status, type: response.headers.get('content-type'), cache: response.headers.get('cache-control') });
  }
  await phase('compiled RSC responses use the component MIME and cannot retain stale route trees', () => {
    for (const row of records.rsc) {
      assert.equal(row.status, 200); assert.match(row.type, /^text\/x-component(?:;|$)/);
      assert.match(row.cache, /no-store/);
    }
  });
  const temp = await mkdtemp(join(tmpdir(), 'zhixu-navigation-ui-'));
  let browser, ws, session, closeBrowser, sequence = 0, acceptNativeDeparture = false;
  const pending = new Map(), exceptions = [], documents = [];
  try {
    const profile = join(temp, 'profile');
    browser = spawn(process.env.CHROME_PATH ?? (process.platform === 'win32' ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : 'google-chrome'),
      ['--headless=new', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'],
      { stdio: 'ignore', windowsHide: true });
    const [port, endpoint] = await waitForChromiumEndpoint(profile, { timeoutMs: 45000 });
    ws = new WebSocket(`ws://127.0.0.1:${port}${endpoint}`);
    await new Promise((done, reject) => { ws.addEventListener('open', done, { once: true }); ws.addEventListener('error', reject, { once: true }); });
    const command = (method, params = {}, sid = session) => new Promise((done, reject) => {
      const id = ++sequence, timer = setTimeout(() => { pending.delete(id); reject(Error('browser_command_timeout:' + method)); }, 30000);
      pending.set(id, { done: value => { clearTimeout(timer); done(value); }, reject: error => { clearTimeout(timer); reject(error); } });
      ws.send(JSON.stringify({ id, method, params, sessionId: sid }));
    });
    ws.addEventListener('message', ({ data }) => {
      const event = JSON.parse(String(data)), call = pending.get(event.id);
      if (call) { pending.delete(event.id); if (event.error) call.reject(Error(JSON.stringify(event.error))); else call.done(event.result); }
      if (event.method === 'Runtime.exceptionThrown') exceptions.push(event.params.exceptionDetails.text);
      if (event.method === 'Page.javascriptDialogOpening' && acceptNativeDeparture) void command('Page.handleJavaScriptDialog', { accept: true }).catch(error => exceptions.push(String(error)));
      if (event.method === 'Network.requestWillBeSent' && event.params.type === 'Document' && event.params.request.url.startsWith(x.base)) documents.push(new URL(event.params.request.url).pathname);
    });
    const target = await command('Target.createTarget', { url: 'about:blank' }, undefined);
    session = (await command('Target.attachToTarget', { targetId: target.targetId, flatten: true }, undefined)).sessionId;
    closeBrowser = () => command('Browser.close', {}, null);
    await command('Page.enable'); await command('Runtime.enable'); await command('Network.enable');
    await command('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    const evaluate = async expression => {
      const result = await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      assert.equal(result.exceptionDetails, undefined, JSON.stringify(result.exceptionDetails)); return result.result.value;
    };
    await command('Page.addScriptToEvaluateOnNewDocument', { source: `
      window.continuityDocument=crypto.randomUUID();
      // Exercise the public History fallback even in Chromium with Navigation API support.
      Object.defineProperty(window,'navigation',{configurable:true,value:undefined});
      window.navigationPopEvents=[];window.navigationListeners=[];
      const addListener=window.addEventListener.bind(window),removeListener=window.removeEventListener.bind(window),wrappedListeners=new Map();
      window.addEventListener=(type,fn,options)=>{
        if(type!=='popstate'&&type!=='beforeunload')return addListener(type,fn,options);
        const row={type,capture:options===true||Boolean(options?.capture),active:true,fn};window.navigationListeners.push(row);
        const wrapped=event=>{if(type==='popstate')window.navigationPopEvents.push({capture:row.capture,before:window.__zhixuWorkspaceHistory?.index,target:event.state?.__zhixuWorkspaceNavigation?.index,path:location.pathname});return fn(event);};
        wrappedListeners.set(fn,{wrapped,row});return addListener(type,wrapped,options);
      };
      window.removeEventListener=(type,fn,options)=>{const entry=wrappedListeners.get(fn);if(entry){entry.row.active=false;wrappedListeners.delete(fn);return removeListener(type,entry.wrapped,options);}return removeListener(type,fn,options);};
      window.continuityRestoreFail=new URLSearchParams(location.search).get('continuity')==='fail';
      const nativeFetch=fetch;
      const originalHistoryPush=history.pushState.bind(history);
      window.insertForeignHistory=path=>{originalHistoryPush({foreignSentinel:'preserve-me'},'',path);window.dispatchEvent(new PopStateEvent('popstate',{state:history.state}));};
      window.fetch=(...args)=>{
        const path=new URL(typeof args[0]==='string'?args[0]:args[0].url,location.origin).pathname;
        if(path==='/api/v1/quotes/creation-defaults')window.creationPosts=(window.creationPosts??0)+1;
        if(path==='/api/v1/quotes/creation-defaults'&&window.holdCreation){return nativeFetch(...args).then(response=>new Promise((done,reject)=>{window.releaseCreation=()=>done(response);window.loseCreationReceipt=()=>reject(Error('synthetic lost response'));}));}
        if(path.startsWith('/api/v1/quotes/creation-receipts/')&&window.holdCreationReceipt)return nativeFetch(...args).then(response=>new Promise(done=>window.releaseCreationReceipt=()=>done(response)));
        if(path==='/api/v1/auth/me'){
          if(window.continuityRestoreFail)return Promise.resolve(new Response('{}',{status:503}));
          if(new URLSearchParams(location.search).get('continuity')==='hold'&&!window.identityReleased)return new Promise((done,reject)=>window.releaseIdentity=()=>{window.identityReleased=true;nativeFetch(...args).then(done,reject);});
        }
        if(window.continuityOrderFail&&path==='/api/v1/sales-orders')return Promise.resolve(new Response(JSON.stringify({error:{code:'request_failed'}}),{status:503}));
        return nativeFetch(...args);
      };
      function frame(){const p=window.continuityProbe;if(p){p.samples++;const s=document.querySelector('.qc-app-shell'),h=document.querySelector('.ops-topbar');if(!s||!h||h.getBoundingClientRect().height<1)p.missing++;}requestAnimationFrame(frame);}requestAnimationFrame(frame);
    ` });
    const body = () => evaluate("document.body?.innerText??''");
    failureSnapshot = () => evaluate("({path:location.pathname+location.search,tracker:window.__zhixuWorkspaceHistory,historyState:history.state,confirmCalls:window.confirmCalls,pop:window.navigationPopEvents,listeners:window.navigationListeners.filter(r=>r.active).map(r=>({type:r.type,capture:r.capture,blocks:r.type==='beforeunload'?(()=>{const e=new Event('beforeunload',{cancelable:true});r.fn(e);return e.defaultPrevented;})():null})),body:document.body?.innerText?.slice(0,5000)})");
    const has = text => until(async () => (await body()).includes(text), text);
    const click = text => evaluate(`(()=>{const n=[...document.querySelectorAll('button')].find(n=>(n.getAttribute('aria-label')??n.textContent.trim())===${JSON.stringify(text)}&&!n.disabled&&n.getClientRects().length);if(!n)throw Error('missing visible button');n.click();})()`);
    const input = (name, value) => evaluate(`(()=>{const n=document.querySelector('input[name=${name}]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(n,${JSON.stringify(value)});n.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    const field = async (selector, value) => { await until(() => evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`), 'field mount'); await evaluate(`(()=>{const n=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(n,${JSON.stringify(value)});n.dispatchEvent(new Event('input',{bubbles:true}));})()`); await wait(50); };
    const full = async path => { const old = await evaluate('window.continuityDocument'); acceptNativeDeparture = true; try { await command('Page.navigate', { url: x.base + path }); await until(() => evaluate(`Boolean(window.continuityDocument)&&window.continuityDocument!==${JSON.stringify(old ?? null)}&&document.readyState==='complete'`), 'document readiness'); } finally { acceptNativeDeparture = false; } };
    const quoteReady = async () => { await has('新建报价'); await until(() => evaluate("Boolean(document.querySelector('.qc-app-shell'))"), 'quote workspace'); };
    const screenshot = async name => { const shot = await command('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }); await writeFile(join(evidence, name + '.png'), Buffer.from(shot.data, 'base64')); };
    const mark = () => evaluate("window.continuityProbe={samples:0,missing:0};window.continuityShell=document.querySelector('.qc-app-shell');window.continuitySidebar=document.querySelector('.ops-sidebar');window.continuityHeader=document.querySelector('.ops-topbar');window.markedDocument=continuityDocument;");
    const measure = async name => {
      await until(() => evaluate('(window.continuityProbe?.samples??0)>0'), 'continuity animation frame');
      const value = await evaluate("({sameDocument:window.markedDocument===continuityDocument,sameShell:window.continuityShell===document.querySelector('.qc-app-shell'),sameSidebar:window.continuitySidebar===document.querySelector('.ops-sidebar'),sameHeader:window.continuityHeader===document.querySelector('.ops-topbar'),samples:window.continuityProbe?.samples??0,missingFrames:window.continuityProbe?.missing??null,shellCount:document.querySelectorAll('.qc-app-shell').length,background:getComputedStyle(document.body).backgroundColor})");
      records.transitions.push({ name, value }); return value;
    };
    const stable = value => {
      assert.equal(value.sameDocument, true); assert.equal(value.sameShell, true); assert.equal(value.sameSidebar, true); assert.equal(value.sameHeader, true);
      assert.equal(value.shellCount, 1); assert.ok(value.samples > 0); assert.equal(value.missingFrames, 0);
    };
    await full('/quote-center'); await has('欢迎回来');
    await input('username', 'navigation.root'); await input('password', password); await click('登录织序'); await quoteReady();
    await phase('quote list does not load editor, attachments or optional command panels', async () => {
      await until(() => evaluate("Boolean(document.querySelector('[aria-label=\"报价列表\"]'))"), 'quote list data');
      const scripts=requestJournal.filter(row=>row.path.startsWith('/assets/')&&row.path.endsWith('.js')).map(row=>row.path);
      for(const name of ['production-quote-pages-','quote-editor-','attachment-panel-','quote-order-pricing-','processing-quote-push-']) {
        assert.equal(scripts.some(path=>path.split('/').at(-1).startsWith(name)),false,`${name} must not block the list`);
      }
    });
    await phase('rapid pointer, focus and click load one route request even on a slow connection', async () => {
      await click('系统设置');
      const before=requestJournal.length;
      await command('Network.emulateNetworkConditions',{offline:false,latency:300,downloadThroughput:2000000,uploadThroughput:2000000});
      try {
        await evaluate("(()=>{const b=[...document.querySelectorAll('[role=menuitem]')].find(n=>n.textContent==='进度设置');b.dispatchEvent(new PointerEvent('pointerover',{bubbles:true}));b.focus();b.click();})()");
        await has('辅料关键词优先级');
        const requests=requestJournal.slice(before).filter(row=>row.path==='/system-settings/progress-settings.rsc');
        assert.equal(requests.length,1,'in-flight intent must not issue an extra RSC request');
        assert.equal(requestJournal.slice(before).filter(row=>row.path==='/api/v1/auth/me').length,0);
      } finally { await command('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1}); }
      await click('报价中心'); await quoteReady();
    });
    await phase('an unavailable optional module leaves the list usable and sends no business command', async () => {
      const before=requestJournal.length;
      await command('Network.setBlockedURLs',{urls:['*quote-order-pricing-*.js']});
      try {
        await click('更多报价操作'); await click('批量调整订单成交价');
        await has('功能加载失败'); await click('取消打开');
        assert.equal((await body()).includes('功能加载失败'),false);
        assert.equal(requestJournal.slice(before).some(row=>row.method!=='GET'),false);
        assert.equal(await evaluate("Boolean(document.querySelector('[aria-label=\"报价列表\"]'))"),true);
      } finally { await command('Network.setBlockedURLs',{urls:[]}); }
      // A native failed module is retried by explicit refresh, never by replaying a command.
      await full('/quote-center'); await quoteReady();
    });
    await phase('expanded Foundation sidebars keep readable labels across the legacy 1180px breakpoint', async () => {
      const sidebars = [];
      const sidebar = () => evaluate(`(()=>{const shell=document.querySelector('.qc-app-shell'),side=shell.querySelector('.ops-sidebar'),button=side.querySelector('nav button'),label=button.querySelector('b');return {width:innerWidth,mode:shell.dataset.responsiveMode,state:shell.dataset.sidebarState,sidebarWidth:side.getBoundingClientRect().width,labelFont:parseFloat(getComputedStyle(label).fontSize),labelWidth:label.getBoundingClientRect().width,labelDisplay:getComputedStyle(label).display,brandDisplay:getComputedStyle(side.querySelector('.ops-brand-full')).display,organizationDisplay:getComputedStyle(side.querySelector('.organization div')).display,userDisplay:getComputedStyle(side.querySelector('.ops-user div')).display};})()`);
      for (const width of [1100, 1135, 1180, 1181, 1280, 1440, 1920]) {
        await command('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
        await until(() => evaluate(`document.querySelector('.qc-app-shell').dataset.responsiveMode===${JSON.stringify(width >= 1440 ? 'wide' : 'primary')}`), 'expanded responsive mode');
        const value = await sidebar(); sidebars.push(value);
        assert.equal(value.state, 'expanded'); assert.equal(value.sidebarWidth, 186);
        assert.ok(value.labelFont > 0, `navigation font at ${width}px`); assert.ok(value.labelWidth > 0, `navigation label at ${width}px`);
        for (const key of ['brandDisplay', 'organizationDisplay', 'userDisplay']) assert.notEqual(value[key], 'none', `${key} at ${width}px`);
      }
      await command('Emulation.setDeviceMetricsOverride', { width: 1135, height: 900, deviceScaleFactor: 1, mobile: false });
      await until(() => evaluate("document.querySelector('.qc-app-shell').dataset.responsiveMode==='primary'"), 'primary mode');
      await click('系统设置'); await has('角色权限');
      assert.equal(await evaluate("getComputedStyle(document.querySelector('.ops-subnav')).display"), 'grid');
      assert.ok(await evaluate("[...document.querySelectorAll('.ops-subnav button')].every(n=>parseFloat(getComputedStyle(n).fontSize)>0&&n.getBoundingClientRect().width>0)"));
      await screenshot('after-expanded-sidebar-1135'); await click('系统设置');
      await click('收起侧边栏'); await until(() => evaluate("document.querySelector('.qc-app-shell').dataset.sidebarState==='collapsed'"), 'collapsed sidebar');
      let value = await sidebar(); sidebars.push(value); assert.equal(value.sidebarWidth, 78); assert.equal(value.labelDisplay, 'none');
      await click('展开侧边栏'); await until(() => evaluate("document.querySelector('.qc-app-shell').dataset.sidebarState==='expanded'"), 'reexpanded sidebar');
      value = await sidebar(); sidebars.push(value); assert.equal(value.sidebarWidth, 186); assert.ok(value.labelFont > 0); assert.ok(value.labelWidth > 0);
      await command('Emulation.setDeviceMetricsOverride', { width: 1099, height: 900, deviceScaleFactor: 1, mobile: false });
      await until(() => evaluate("document.querySelector('.qc-app-shell').dataset.responsiveMode==='compact'"), 'compact boundary');
      value = await sidebar(); sidebars.push(value); assert.equal(value.sidebarWidth, 78); assert.equal(value.labelDisplay, 'none');
      await command('Emulation.setDeviceMetricsOverride', { width: 1135, height: 900, deviceScaleFactor: 1, mobile: false });
      await until(() => evaluate("document.querySelector('.qc-app-shell').dataset.responsiveMode==='primary'"), 'return from compact boundary');
      value = await sidebar(); sidebars.push(value); assert.equal(value.sidebarWidth, 186); assert.ok(value.labelFont > 0); assert.ok(value.labelWidth > 0);
      records.sidebars = sidebars;
      await command('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
      await until(() => evaluate("document.querySelector('.qc-app-shell').dataset.responsiveMode==='wide'"), 'restore navigation test viewport');
    });
    await phase('legacy fallback retains the original desktop and coarse-touch cascade', async () => {
      // Owned synthetic DOM exercises the old shell against the actual built stylesheet.
      // It has no Foundation mode attribute and is removed before the routing checks.
      // Disable transitions only on this probe so media changes measure settled cascade values.
      await evaluate(`(()=>{const shell=document.createElement('div');shell.id='legacy-sidebar-regression';shell.className='ops-shell';shell.innerHTML='<aside class="ops-sidebar"><header class="ops-brand"><span>织</span><div>品牌</div></header><div class="organization"><span>织</span><div>组织</div><i>组织详情</i></div><nav><button style="transition:none"><span>¥</span>报价中心<em>1</em></button><div class="ops-subnav">设置</div></nav><div class="ops-user"><span>人</span><div>用户</div></div></aside></div>';document.body.append(shell);})()`);
      const legacy = () => evaluate(`(()=>{const shell=document.querySelector('#legacy-sidebar-regression'),style=selector=>getComputedStyle(shell.querySelector(selector));return {width:innerWidth,coarse:matchMedia('(pointer: coarse)').matches,noHover:matchMedia('(hover: none)').matches,shellDisplay:getComputedStyle(shell).display,sidebarPosition:style('.ops-sidebar').position,sidebarHeight:style('.ops-sidebar').height,organizationDisplay:style('.organization').display,userDisplay:style('.ops-user').display,brandDisplay:style('.ops-brand').display,brandDetailsDisplay:style('.ops-brand div').display,subnavDisplay:style('.ops-subnav').display,buttonFont:parseFloat(style('nav button').fontSize),buttonHeight:style('nav button').height};})()`);
      try {
        await command('Emulation.setDeviceMetricsOverride', { width: 1135, height: 900, deviceScaleFactor: 1, mobile: false });
        await until(() => evaluate("innerWidth===1135&&document.querySelector('.qc-app-shell').dataset.responsiveMode==='primary'"), 'legacy desktop resize committed');
        const desktop = await legacy();
        await writeFile(join(evidence, 'legacy-sidebar-desktop.json'), JSON.stringify(desktop, null, 2));
        assert.equal(desktop.width, 1135); assert.equal(desktop.buttonFont, 0); assert.equal(desktop.organizationDisplay, 'flex'); assert.equal(desktop.userDisplay, 'flex');
        assert.equal(desktop.brandDetailsDisplay, 'none'); assert.equal(desktop.subnavDisplay, 'none');
        await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: true });
        await command('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
        await until(() => evaluate("innerWidth===390&&matchMedia('(max-width: 620px) and (hover: none) and (pointer: coarse)').matches"), 'legacy touch media');
        const touch = await legacy();
        await writeFile(join(evidence, 'legacy-sidebar-touch.json'), JSON.stringify(touch, null, 2));
        assert.equal(touch.width, 390); assert.equal(touch.coarse, true); assert.equal(touch.noHover, true);
        assert.equal(touch.shellDisplay, 'block'); assert.equal(touch.sidebarPosition, 'fixed'); assert.equal(touch.sidebarHeight, '62px');
        assert.equal(touch.organizationDisplay, 'none'); assert.equal(touch.userDisplay, 'none'); assert.equal(touch.brandDisplay, 'none');
        assert.equal(touch.buttonFont, 7); assert.equal(touch.buttonHeight, '52px'); assert.equal(touch.subnavDisplay, 'none');
        records.legacySidebar = { desktop, touch };
      } finally {
        await evaluate("document.querySelector('#legacy-sidebar-regression')?.remove()");
        await command('Emulation.setTouchEmulationEnabled', { enabled: false });
        await command('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
        await until(() => evaluate("document.querySelector('.qc-app-shell').dataset.responsiveMode==='wide'"), 'restore desktop after legacy probe');
      }
    });
    await phase('brand and account menu stay centered, reachable and unclipped on expanded, collapsed and mobile navigation', async () => {
      assert.equal(await evaluate("document.querySelectorAll('.ops-topbar .qc-user-menu').length"),0);
      assert.equal(await evaluate("document.querySelector('.ops-brand-full image').getAttribute('href')"),'/branding/weaveops-original.png');
      const centered=await evaluate("(()=>{const a=document.querySelector('.ops-sidebar').getBoundingClientRect(),b=document.querySelector('.ops-brand-full').getBoundingClientRect();return Math.abs((a.left+a.right)-(b.left+b.right))/2;})()");
      assert.ok(centered<2);
      const brand=await evaluate("(()=>{const n=document.querySelector('.ops-brand-full'),r=n.getBoundingClientRect();return {width:r.width,height:r.height,background:getComputedStyle(n).backgroundColor};})()");
      assert.ok(Math.abs(brand.width-102.2)<0.1&&Math.abs(brand.height-86.8)<0.1);
      assert.equal(brand.background,'rgba(0, 0, 0, 0)');
      await screenshot('brand-transparent-reduced');
      for(const collapsed of [false,true]){
        if(collapsed)await click('收起侧边栏');
        await click('用户菜单');
        await until(()=>evaluate("Boolean(document.querySelector('.qc-user-popover-portal'))&&getComputedStyle(document.querySelector('.qc-user-popover-portal')).visibility==='visible'"),'account menu positioning');
        const geometry=await evaluate("(()=>{const p=document.querySelector('.qc-user-popover-portal'),r=p.getBoundingClientRect(),b=p.querySelector('button').getBoundingClientRect(),hit=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);return {width:r.width,left:r.left,right:r.right,top:r.top,bottom:r.bottom,viewport:innerWidth,height:innerHeight,clickable:!!hit&&p.contains(hit),portal:p.parentElement===document.body};})()");
        assert.ok(geometry.width>=180&&geometry.left>=0&&geometry.right<=geometry.viewport&&geometry.top>=0&&geometry.bottom<=geometry.height);assert.equal(geometry.clickable,true);assert.equal(geometry.portal,true);
        await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await command('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape'});
        await until(()=>evaluate("!document.querySelector('.qc-user-popover')"),'account escape');
        assert.equal(await evaluate("document.activeElement?.getAttribute('aria-label')"),'用户菜单');
      }
      await screenshot('brand-account-collapsed');await click('展开侧边栏');
      await click('用户菜单');await until(()=>evaluate("Boolean(document.querySelector('.qc-user-popover-portal'))"),'account open before responsive change');
      await command('Emulation.setDeviceMetricsOverride',{width:390,height:900,deviceScaleFactor:1,mobile:true});
      await command('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
      await until(()=>evaluate("document.querySelector('.qc-app-shell').dataset.responsiveMode==='mobile'&&!document.querySelector('.qc-user-popover-portal')"),'mobile switch removes hidden sidebar account portal');
      await click('打开主导航');await has('业务导航');await click('用户菜单');await has('退出登录');
      assert.equal(await evaluate("Boolean(document.querySelector('.qc-user-menu-drawer .qc-user-popover button'))"),true);
      await evaluate("document.querySelector('.qc-user-menu-drawer').scrollIntoView({block:'end'})");
      assert.ok(await evaluate("(()=>{const b=document.querySelector('.qc-user-menu-drawer .qc-user-popover button').getBoundingClientRect();return b.top>=0&&b.bottom<=innerHeight;})()"));
      await screenshot('brand-account-mobile');await click('关闭业务导航');
      await command('Emulation.setTouchEmulationEnabled',{enabled:false});
      await command('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
      await until(()=>evaluate("document.querySelector('.qc-app-shell').dataset.responsiveMode==='wide'"),'account desktop restore');
    });
    await phase('recorded trim origins and attachment action anchors survive actual Server loading at desktop and mobile sizes',async()=>{
      await full('/quote-center/detail?id='+encodeURIComponent(x.record.quote.id));await has('款式报价明细');await until(()=>evaluate("[...document.querySelectorAll('input')].some(n=>n.value==='辅料来源-brand')"),'trim inputs rendered');
      const badgeTexts=await evaluate("[...document.querySelectorAll('.qc-source-badge')].filter(n=>n.getClientRects().length).map(n=>n.textContent)");
      for(const label of ['品牌','业务','库'])assert.ok(badgeTexts.includes(label),label);
      assert.equal(await evaluate("document.querySelectorAll('.qc-source-badge.is-brand').length"),3);
      await evaluate("document.querySelector('.qc-source-badge.is-brand').scrollIntoView({block:'center'})");await screenshot('trim-origin-badges');
      for(const width of [1440,390]){
        await command('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width===390});
        await command('Emulation.setTouchEmulationEnabled',{enabled:width===390,maxTouchPoints:1});
        await until(()=>evaluate(`innerWidth===${width}&&document.querySelector('.qc-app-shell').dataset.responsiveMode==='${width===390?'mobile':'wide'}'`),'attachment viewport');
        await until(()=>evaluate("Boolean(document.querySelector('.qc-attachment-image-item .qc-attachment-more button'))"),'attachment rendered');
        await evaluate("document.querySelector('.qc-attachment-image-item').scrollIntoView({block:'center'})");
        const g=await evaluate("(()=>{const card=document.querySelector('.qc-attachment-image-item').getBoundingClientRect(),a=document.querySelector('.qc-attachment-image-item .qc-attachment-more').getBoundingClientRect();return {inside:a.left>=card.left&&a.right<=card.right&&a.top>=card.top&&a.bottom<=card.bottom,right:card.right-a.right,bottom:card.bottom-a.bottom,width:a.width,height:a.height};})()");
        assert.equal(g.inside,true);assert.ok(g.right<=10&&g.bottom<=10);if(width===390){assert.ok(g.width>=44&&g.height>=44);}
        await click('synthetic.png 更多操作');await has('编辑名称');
        assert.ok(await evaluate("(()=>{const r=document.querySelector('.qc-attachment-action-menu').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight;})()"));
        await screenshot('attachment-actions-'+width);await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await command('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape'});
      }
      await command('Emulation.setTouchEmulationEnabled',{enabled:false});await command('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});await until(()=>evaluate("document.querySelector('.qc-app-shell').dataset.responsiveMode==='wide'"),'attachment desktop restore');await click('报价中心');await quoteReady();
    });
    await mark(); const documentStart = documents.length;
    await click('订单中心'); await until(() => evaluate("location.pathname==='/order-center'"), 'order navigation'); await has('导入加工订单'); await wait(100);
    const first = await measure('quote-to-order'); first.documentRequests = documents.slice(documentStart);
    await screenshot(observing ? 'before-order' : 'after-order');
    await phase('ordinary route transition retains the same Shell, header and sidebar without a Document reload', () => { stable(first); assert.deepEqual(first.documentRequests, []); });
    if (!observing) {
      await phase('sidebar state and normal settings/history transitions survive client routing', async () => {
        await click('收起侧边栏'); await mark(); await click('报价中心'); await quoteReady();
        assert.equal(await evaluate("document.querySelector('.qc-app-shell').dataset.sidebarState"), 'collapsed'); stable(await measure('collapsed-order-to-quote'));
        await click('展开侧边栏'); await click('系统设置'); await click('角色权限'); await has('新建角色'); stable(await measure('quote-to-roles'));
        await evaluate('history.back()'); await until(() => evaluate("location.pathname==='/quote-center'"), 'history back'); await quoteReady(); stable(await measure('history-back'));
        await evaluate('history.forward()'); await until(() => evaluate("location.pathname==='/system-settings/roles'"), 'history forward'); await has('新建角色'); stable(await measure('history-forward'));
      });
      await phase('network latency keeps global navigation painted while route content is pending', async () => {
        await mark(); await command('Network.emulateNetworkConditions', { offline: false, latency: 500, downloadThroughput: 2000000, uploadThroughput: 2000000 });
        try { await click('订单中心'); await wait(200); stable(await measure('delayed-route-pending')); await until(() => evaluate("location.pathname==='/order-center'"), 'delayed route'); await has('导入加工订单'); stable(await measure('delayed-route-complete')); }
        finally { await command('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); }
      });
      await phase('page data failures stay local, expose retry and never remount navigation', async () => {
        await click('报价中心'); await quoteReady(); await mark(); await evaluate('window.continuityOrderFail=true'); await click('订单中心');
        await has('重试'); stable(await measure('order-data-error')); await screenshot('after-local-error');
        await evaluate('window.continuityOrderFail=false'); await click('重试'); await has('导入加工订单'); stable(await measure('order-data-retry'));
      });
      await phase('early History indexing survives real RSC commits with Navigation API disabled', async () => {
        assert.equal(await evaluate('typeof window.navigation'), 'undefined');
        assert.equal(await evaluate("history.state.__zhixuWorkspaceNavigation.epoch===window.__zhixuWorkspaceHistory.epoch"), true);
        assert.equal(await evaluate("history.state.__zhixuWorkspaceNavigation.index===window.__zhixuWorkspaceHistory.index"), true);
        assert.equal(await evaluate("document.querySelectorAll('#zhixu-workspace-history').length"), 1);
      });
      await phase('dirty Back/Forward and multi-step traversal preserve input, location and the Forward stack on cancel', async () => {
        await click('报价中心'); await quoteReady(); await click('系统设置'); await click('角色权限'); await has('新建角色');
        await click('订单中心'); await has('导入加工订单'); await evaluate('history.back()'); await until(() => evaluate("location.pathname==='/system-settings/roles'"), 'prime forward stack'); await has('新建角色');
        await click('新建角色'); await field('.qc-permission-account-fields input', '尚未保存的角色'); await mark();
        const length = await evaluate('history.length');
        await evaluate('window.confirmCalls=0;window.confirmAllows=false;window.confirm=()=>{window.confirmCalls++;return window.confirmAllows;};history.go(-2)');
        await until(() => evaluate("window.confirmCalls===1&&location.pathname==='/system-settings/roles'"), 'cancel multi-step back');
        assert.equal(await evaluate("document.querySelector('.qc-permission-account-fields input').value"), '尚未保存的角色');
        assert.equal(await evaluate('history.length'), length);
        await evaluate('history.forward()'); await until(() => evaluate("window.confirmCalls===2&&location.pathname==='/system-settings/roles'"), 'cancel forward');
        assert.equal(await evaluate("document.querySelector('.qc-permission-account-fields input').value"), '尚未保存的角色');
        await evaluate('window.confirmAllows=true;history.forward()'); await until(() => evaluate("location.pathname==='/order-center'"), 'accept original forward'); await has('导入加工订单');
        assert.equal(await evaluate('history.length'), length); stable(await measure('dirty-history-restored-and-replayed'));
        await evaluate('history.back()'); await until(() => evaluate("location.pathname==='/system-settings/roles'"), 'return to role entry'); await has('新建角色');
        assert.equal(await evaluate("Boolean(document.querySelector('.qc-permission-account-fields input'))"), false);
      });
      await phase('in-flight creation blocks menu, internal links and Back; lost receipt recovers with the same request and one POST', async () => {
        await click('报价中心'); await quoteReady(); await evaluate('window.holdCreation=true;window.holdCreationReceipt=true');
        await click('＋ 新建报价'); await until(() => evaluate('Boolean(window.releaseCreation)'), 'held creation response');
        const requestId = await evaluate("new URLSearchParams(location.search).get('creationRequestId')"); assert.match(requestId, /^[0-9a-f-]{36}$/);
        assert.equal(await evaluate('history.state.__zhixuWorkspaceNavigation.index===window.__zhixuWorkspaceHistory.index'), true);
        await click('订单中心'); await has('请先完成当前操作'); assert.equal(await evaluate("new URLSearchParams(location.search).get('creationRequestId')"), requestId); await click('继续处理');
        await evaluate("const a=document.createElement('a');a.href='/order-center';a.id='guard-test-link';a.textContent='test';document.body.append(a);a.click();a.remove();"); await has('请先完成当前操作'); await click('继续处理');
        await evaluate('history.back()'); await has('请先完成当前操作'); assert.equal(await evaluate("new URLSearchParams(location.search).get('creationRequestId')"), requestId); await click('继续处理');
        await evaluate('loseCreationReceipt()'); await until(() => evaluate('Boolean(window.releaseCreationReceipt)'), 'held read-only recovery'); await has('核对创建结果');
        assert.equal(await evaluate("new URLSearchParams(location.search).get('creationRequestId')"), requestId);
        assert.equal(await evaluate('window.creationPosts'), 1);
        await evaluate('window.holdCreationReceipt=false;releaseCreationReceipt()'); await until(() => evaluate("location.pathname==='/quote-center/detail'"), 'confirmed receipt destination'); await has('款式报价明细');
        assert.equal(await evaluate('window.creationPosts'), 1);
        await click('订单中心'); await has('导入加工订单');
      });
      await phase('creation on the new page hands the same request to its mounted Recovery and automatically opens the saved draft', async () => {
        await full('/quote-center/new'); await has('使用 Server 报价设置的默认类型');
        await until(()=>evaluate("[...document.querySelectorAll('button')].some(n=>n.textContent.trim()==='＋ 新建报价'&&!n.disabled)"),'hydrated new-page create'); await mark();
        await click('＋ 新建报价');
        await until(() => evaluate("location.pathname === '/quote-center/detail' && !!new URLSearchParams(location.search).get('id') && document.body.innerText.includes('草稿') && document.body.innerText.includes('已最新')"), 'saved draft with persistent id');
        assert.equal(await evaluate('window.creationPosts'),1); await wait(100); stable(await measure('new-page-creation-handoff'));
        await click('订单中心'); await has('导入加工订单');
      });
      await phase('native hash history preserves the active draft and records distinct fragment entries', async () => {
        await click('系统设置'); await click('角色权限'); await has('新建角色'); await click('新建角色'); await field('.qc-permission-account-fields input', '片段导航草稿');
        await evaluate("window.confirm=()=>false;location.hash='navigation-fragment'"); await wait(200);
        assert.equal(await evaluate("document.querySelector('.qc-permission-account-fields input')?.value"), '片段导航草稿');
        const fragmentIndex = await evaluate('history.state.__zhixuWorkspaceNavigation.index');
        await evaluate('history.back()'); await until(() => evaluate("location.hash===''"), 'fragment back'); await wait(100);
        assert.equal(await evaluate("document.querySelector('.qc-permission-account-fields input')?.value"), '片段导航草稿');
        assert.notEqual(await evaluate('history.state.__zhixuWorkspaceNavigation.index'), fragmentIndex);
        await evaluate('history.forward()'); await until(() => evaluate("location.hash==='#navigation-fragment'"), 'fragment forward'); await wait(100);
        assert.equal(await evaluate("document.querySelector('.qc-permission-account-fields input')?.value"), '片段导航草稿');
        await click('取消'); await click('报价中心'); await quoteReady();
      });
    }
    await full('/quote-center?continuity=hold'); await until(() => evaluate('Boolean(window.releaseIdentity)'), 'held identity request');
    const held = await evaluate("({shells:document.querySelectorAll('.qc-app-shell').length,headerVisible:Boolean(document.querySelector('.ops-topbar')?.getBoundingClientRect().height),body:getComputedStyle(document.body).backgroundColor})");
    records.heldIdentity = held; await screenshot(observing ? 'before-identity-pending' : 'after-identity-pending');
    await phase('identity restoration uses a local loading state inside the existing workspace', () => { assert.equal(held.shells, 1); assert.equal(held.headerVisible, true); assert.equal(held.body, 'rgb(243, 242, 237)'); });
    await evaluate('releaseIdentity()'); await quoteReady();
    if (!observing) {
      await phase('identity failure exposes safe retry inside the Shell and recovers the actual session', async () => {
        await full('/quote-center?continuity=fail'); await has('Server 身份不可用');
        assert.equal(await evaluate("document.querySelectorAll('.qc-app-shell').length"), 1);
        await evaluate('window.continuityRestoreFail=false'); await click('重试'); await quoteReady();
      });
      await phase('foreign unindexed history is quarantined without overwriting another entry or losing the current draft', async () => {
        await click('系统设置'); await click('角色权限'); await has('新建角色'); await click('新建角色'); await field('.qc-permission-account-fields input', '外部历史仍保留草稿');
        await evaluate("window.confirm=()=>false;insertForeignHistory('/order-center')"); await has('浏览器历史已无法可靠核对');
        assert.equal(await evaluate("document.querySelector('.qc-permission-account-fields input').value"), '外部历史仍保留草稿');
        assert.equal(await evaluate('history.state.foreignSentinel'), 'preserve-me'); assert.equal(await evaluate('history.state.__zhixuWorkspaceNavigation'), undefined);
        assert.equal(await evaluate('location.pathname'), '/order-center'); await click('继续处理');
        const prior = await command('Page.getNavigationHistory'), foreign = prior.entries[prior.currentIndex], oldDocument = await evaluate('window.continuityDocument'), start = documents.length;
        acceptNativeDeparture = true;
        try {
          const confirmations = await evaluate("(()=>{window.foreignConfirmCount=0;window.confirm=()=>{window.foreignConfirmCount++;return true;};[...document.querySelectorAll('button')].find(n=>n.getAttribute('aria-label')==='报价中心').click();return window.foreignConfirmCount;})()");
          assert.equal(confirmations, 0, 'role departure uses the approved shared confirmation');
          await has('角色权限有未保存修改');
          assert.equal(await evaluate("document.querySelector('.qc-permission-account-fields input').value"), '外部历史仍保留草稿');
          await click('放弃修改'); await until(() => evaluate(`window.continuityDocument!==${JSON.stringify(oldDocument)}&&document.readyState==='complete'`), 'explicit foreign-history recovery'); await quoteReady();
        } finally { acceptNativeDeparture = false; }
        assert.deepEqual(documents.slice(start), ['/quote-center']);
        const after = await command('Page.getNavigationHistory'); assert.equal(after.entries.find(entry => entry.id === foreign.id)?.url, foreign.url);
      });
      await phase('refresh and responsive widths keep one workspace without document overflow', async () => {
        await full('/quote-center'); await quoteReady();
        for (const width of [1920, 1280, 900, 390]) {
          await command('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width === 390 }); await wait(200);
          assert.equal(await evaluate("document.querySelectorAll('.qc-app-shell').length"), 1);
          assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth+1'), false);
        }
      });
      for(const origin of ['/quote-center','/quote-center/new'])await phase('a late creation receipt from '+origin+' cannot navigate after a different user logs in', async () => {
        await command('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
        if(origin.endsWith('/new')){
          await evaluate("fetch('/api/v1/auth/logout',{method:'POST',headers:{'X-Zhixu-Request':'1'}})"); await full('/quote-center'); await has('欢迎回来');
          await input('username','navigation.root'); await input('password',password); await click('登录织序'); await quoteReady();
        }
        await full(origin); await quoteReady(); await evaluate('window.holdCreation=true;window.holdCreationReceipt=true'); await click('＋ 新建报价'); await until(() => evaluate('Boolean(window.releaseCreation)'), 'late creation response held');
        const documentId = await evaluate('window.continuityDocument');
        await evaluate("fetch('/api/v1/auth/logout',{method:'POST',headers:{'X-Zhixu-Request':'1'}})");
        if(origin.endsWith('/new')){await has('核对创建结果'); await evaluate('window.holdCreationReceipt=false'); await click('核对创建结果');}
        else await field('[aria-label="搜索报价"]', 'force-session-expiry');
        await has('欢迎回来');
        assert.equal(await evaluate("document.querySelectorAll('.qc-app-shell').length"), 0);
        await evaluate("history.replaceState(history.state,'','/login?returnTo=%2Fquote-center')"); await wait(100);
        await input('username', 'navigation.second'); await input('password', 'synthetic-only'); await click('登录织序');
        await until(() => evaluate("location.pathname==='/quote-center'&&document.body.innerText.includes('navigation.second')"), 'different user workspace');
        assert.equal(await evaluate('window.continuityDocument'), documentId);
        await evaluate('releaseCreation();if(window.releaseCreationReceipt)releaseCreationReceipt()'); await wait(250);
        assert.equal(await evaluate('location.pathname'), '/quote-center'); assert.equal(await evaluate("document.body.innerText.includes('navigation.second')"), true);
        assert.equal(await evaluate("document.querySelectorAll('[role=dialog]').length"), 0); assert.equal(await evaluate('window.creationPosts'), 1);
      });
      await phase('expired authentication returns to login without Browser fallback or protected workspace', async () => {
        await evaluate("fetch('/api/v1/auth/logout',{method:'POST',headers:{'X-Zhixu-Request':'1'}})"); await full('/quote-center'); await has('欢迎回来');
        assert.equal(await evaluate('location.pathname'), '/login'); assert.equal(await evaluate("document.querySelectorAll('.qc-app-shell').length"), 0);
        assert.equal(await evaluate("Object.keys(localStorage).some(k=>k.includes('zhixu.erp.local.'))"), false);
      });
      await writeFile(join(evidence,'request-errors.json'),JSON.stringify(x.errors.map(error=>({...error,request:requestJournal.find(row=>row.id===error.requestId)})),null,2));
      assert.deepEqual(exceptions, []); assert.deepEqual(x.errors, []);
    }
    records.documents = documents;
    await writeFile(join(evidence, observing ? 'before-observations.json' : 'after-observations.json'), JSON.stringify(records, null, 2) + '\n');
    if (observing) t.diagnostic('OBSERVATION ONLY: no navigation acceptance assertions were executed; see before-observations.json.');
  } finally {
    try { await stopOwnedChromium(browser, { gracefulClose: closeBrowser }); }
    finally { ws?.close(); for (const call of pending.values()) call.reject(Error('owned_browser_closed')); pending.clear(); }
    const distance = relative(resolve(tmpdir()), resolve(temp)); assert.ok(distance && !distance.startsWith('..') && !isAbsolute(distance) && temp.includes('zhixu-navigation-ui-'));
    await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
