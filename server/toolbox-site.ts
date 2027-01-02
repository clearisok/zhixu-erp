import { createHash } from "node:crypto";
import { readFileSync, lstatSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { gzipSync } from "node:zlib";
import type { IncomingMessage, ServerResponse } from "node:http";
import { invoiceReviewPath, toolbox, type Tool } from "../features/toolbox/catalog.js";
import { taskPrefix } from "./personal-ainuoke/tool-port.js";
import { defaultPlanRule, type PlanRule } from "./toolbox-plan-rules.js";

// Read the local companion as a versioned UI dependency. Never fetch its live
// site, serve an arbitrary filesystem path, or run changed scripts on our origin.
const staticVersion = "3b89347bfacf8fb993a71ded4393e9166c4c65b88a2a14829b0a25847f2b0526";
const css = ["style.css", "batches.css", "plan.css", "billing.css", "review.css"];
const js = [
  "main.js",
  "invoice-groups.js",
  "invoice-review.js",
  "batches.js",
  "review.js",
  "plan.js",
];
const icons = ["mark.svg", "inbox.svg", "invoice.svg", "contract.svg"];
type Resource = (req: IncomingMessage, res: ServerResponse) => void;
export type ToolSite = {
  socket: string;
  writes: boolean;
  intranet: boolean;
  assets: Map<string, Resource>;
  render: (
    req: IncomingMessage,
    res: ServerResponse,
    actor: string,
    item: Tool,
    allowed: Tool["id"][],
    plan?: { rule: PlanRule; administrator: boolean; settings: boolean },
    edge?: { upload: boolean; review: boolean; autoUpload?: boolean },
  ) => void;
};

function reviewedAssets(directory: string) {
  const files = new Map<string, string>();
  const hash = createHash("sha256");
  for (const name of ["index.html", ...css, ...js, ...icons]) {
    const file = join(directory, "static", name);
    if (!lstatSync(file).isFile()) throw Error("tool_asset_missing");
    const data = readFileSync(file);
    hash.update(name + "\0" + data.length + "\0").update(data);
    files.set(name, data.toString("utf8"));
  }
  if (hash.digest("hex") !== staticVersion) throw Error("tool_asset_version");
  return (key: string) => files.get(key)!;
}

function resource(body: string, type: string): Resource {
  const bytes = Buffer.from(body);
  const compressed = gzipSync(bytes);
  return (req, res) => {
    const zip = /(^|[,\s])gzip([,\s]|$)/.test(req.headers["accept-encoding"] ?? "");
    res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
    res.setHeader("Vary", "Accept-Encoding");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Type", type);
    if (zip) res.setHeader("Content-Encoding", "gzip");
    res.end(zip ? compressed : bytes);
  };
}

export function siteUnavailable(res: ServerResponse, status: number) {
  const reason = status === 403 ? "当前账号没有此工具的使用权限" : "此入口暂不可用";
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "private, no-store",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  });
  res.end(
    `<!doctype html><html lang="zh-CN"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${reason} · WeaveOps</title><p>${reason}</p><a href="/toolbox">← 返回 WeaveOps</a></html>`,
  );
}

// Adapt the fixed version's standalone navigation and transport hooks at startup.
// Keep the independent application unchanged. Next stages contracts before batch confirmation.
function adapt(get: (key: string) => string, planView: string) {
  const main = get("main.js")
    .replace(
      '<div>供方　${esc(info.scan.suppliers?.join(\'、\'))||\'待核实\'}</div>',
      '${deskClient.supplierComparison(r,esc)}',
    )
    .replace("const inv=r.kind==='invoice',info=r.info", "deskClient.limitActions(r);const inv=r.kind==='invoice',info=r.info")
    .replace("${!inv&&info.scan&&r.kind", "${deskClient.amounts(r,esc)}${!inv&&info.scan&&r.kind")
    .replace("<div>合计　${esc(info.scan.amount)||'待核实'}</div>",
      "${r.amounts?'':'<div>合计　'+(esc(info.scan.amount)||'待核实')+'</div>'}")
    .replace("${r.batch_review&&!info.api?.selection?",
      "${deskClient.contractQueue(r)?deskClient.reviewBox(r,act,esc):r.batch_review&&!info.api?.selection?")
    .replace("if(op==='deliver')", "if(op==='contract-review')return deskClient.stageContract(r,button);if(op==='deliver')")
    .replace("act('check','加入核对队列','primary')",
      "deskClient.contractQueue(r)?act('check','重新核对本份','sub'):act('check','加入核对队列','primary')")
    .replace(
      /\$\('#guide'\)\.onclick=[\s\S]*?(?=async function detail\()/,
      "function connection(next){deskClient.connect(next)}\n",
    )
    .replace("这会同时", "即将")
    .replace("function toast(text){", "function toast(text){if(!deskClient.active())return;")
    .replace("()=>$('#toast').hidden=true", "()=>{if(deskClient.active())$('#toast').hidden=true}")
    .replace(" 10443 与 11443 共用的上传队列", "本人的上传队列")
    .replace("if(!status.connected){connection(()=>openLookup(query));return}", "")
    .replaceAll("status.connected?'查询记录':'连接艾诺科后查询'", "'查询记录'")
    .replace(
      "async function refresh(){",
      "async function refresh(){if(!deskClient.queueVisible())return;",
    )
    .replace(
      "setInterval(()=>{if(!document.hidden&&!modal.open)refresh()},4000);",
      "setInterval(()=>{if(!document.hidden&&!modal.open&&status.counts?.busy)refresh()},4000);",
    );
  const batches = get("batches.js")
    .replace("<small>${amount}</small>", "${deskClient.amounts(d,esc)||'<small>'+amount+'</small>'}")
    .replace("({id,revision,number,info})=>({id,revision,number,",
      "({id,revision,number,info,reviewId})=>({id,revision,number,...(reviewId?{reviewId}:{}),")
    .replace("controls.map(x=>esc(x.number))",
      "controls.map(x=>esc(x.number)+(x.reviewId?'（人工复核）':''))")
    .replace("el('uploadSelection').textContent='上传已通过'",
      "el('uploadSelection').textContent=(b.kinds?.面料合同||b.kinds?.辅料合同?'确认上传':'上传已通过')")
    // Keep the engine's batch ID, current view and reload function together.
    // The direct action only calls the read-only recheck route.
    .replace(/ +<button id="recheck"[^\n]*\n +<p>重新查询异常[^\n]*\n/, "")
    .replace(/ +el\('recheck'\)\.onclick=[\s\S]*?(?=    if\(el\('stopUpload'\)\))/, "")
    .replace("el('moreBatch').onclick=", "deskClient.bindRecheck(()=>last,reload);el('moreBatch').onclick=")
    .replace("el('uploadSelection').textContent=", "deskClient.reportStatus(b);el('uploadSelection').textContent=")
    .replace("'导入时仅核对'", "(deskClient.manualUpload?'导入时未自动上传':'导入时仅核对')")
    .replace("window.openHistory=", "deskUploaded.bindPage(()=>showView(false,'review'),()=>!!transfer);window.openHistory=")
    .replace('<div class="resultName">${kindIcon(d.kind)}', '<div class="resultName">${deskUploaded.checkbox(d)}${kindIcon(d.kind)}')
    .replace("if(task)return detail(task.dataset.task);", "if(e.target.closest('[data-pick-invoice]'))return;if(task)return detail(task.dataset.task);")
    .replace(
      /if\(juntoCompanion\)history\.replaceState.*[\s\S]*?(?=window\.dispatchEvent\(new CustomEvent\('billingview')/,
      "deskClient.show(all,pane,bid);\n    ",
    )
    .replace(
      / const currentPane=[\s\S]*?(?= function mode\()/,
      " function route(){deskClient.route(showView,selectBatch,reset)}\n window.addEventListener('hashchange',route);\n",
    )
    .replace("review?'发票对账'", "review?'收票对账'")
    .replaceAll("!currentPane()", "!deskClient.pane()")
    .replace("function mode(value){", "function mode(value){if(!deskClient.autoUploads)return;")
    // Keep the pinned file limits, request ID, three workers, retry and
    // abandon controls. Only a server receipt can advance the file offset.
    .replace("function renderTransfer(tx){", "function renderTransfer(tx,slow){")
    .replace(
      /   const pct=tx\.total[\s\S]*?(?=   if\(tx\.error\)\{)/,
      "   if(!deskClient.active())return;\n   hide('transferStatus',false);\n   sync('transferStatus',deskTransfer.view(tx,esc,renderTransfer,slow));\n",
    )
    .replace(
      / async function uploadChunk\(tx,item,file\)\{[\s\S]*?(?= async function pump\(tx\)\{)/,
      " const uploadChunk=(tx,item,file)=>deskTransfer.send(tx,item,file,api,renderTransfer);\n",
    )
    .replace("tx.error='';renderTransfer(tx);",
      "if(el('toast').textContent.startsWith('WeaveOps 已接收'))el('toast').hidden=true;\n   tx.error='';tx.parts=null;renderTransfer(tx);")
    .replace(
      /     tx\.chunk=data\.chunk;tx\.id=data\.id;[\s\S]*?(?=     if\(el\('desk'\)\.hidden\))/,
      "     deskTransfer.begin(tx,data);\n",
    )
    .replace("if(failure)throw Error(failure);", "if(failure)throw Error(failure);deskTransfer.finish(tx);")
    .replace("'接收完成，可关闭页面。Junto 将继续处理。'",
      "(last?.id===tx.id&&!last.busy?'WeaveOps 已接收，请查看批次结果。':'WeaveOps 已接收，后台识别、核对中。')")
    .replace("receiving?'等待文件传输':!b.planned?'正在展开和识别'",
      "receiving?(transfer?.id===b.id?'接收中':'等待文件传输'):!b.planned?'后台识别、核对中'")
    .replace("if(!document.hidden)reload()", "if(!document.hidden&&deskClient.active())reload()")
    .replace(
      "!modal.open&&!el('desk').hidden",
      "deskClient.active()&&!modal.open&&!el('desk').hidden",
    )
    .replace(
      "bid='';if(!deskClient.pane())history.replaceState(null,'',location.pathname);return reload()",
      "bid='';showView(false);render(null);el('pickBatch').disabled=false;return toast(err.message)",
    )
    .replace("if(juntoCompanion&&el('desk').hidden)return;", "if(!bid||el('desk').hidden)return;")
    .replace("if(!status.batch_enabled)return toast('上传仅限 Junto 工作台');", "")
    .replace("if(!status.connected)return connection(next);", "return connection(next);")
    .replace("return connection(next);\n   return next();", "return connection(next);")
    .replace(
      "mode(false);filesIn(e.detail);",
      "if(deskClient.toUpload()) {mode(false);filesIn(e.detail)}",
    );
  // Losing the account removes the private DOM. Late handlers must finish
  // without restoring the old document, confirmation or receipt.
  const review = get("review.js")
    .replace("function add(input){", "function add(input){if(files[0]?.job)return error('请先清除已选发票，再添加本地文件。');")
    .replace("submit.disabled=locked", "deskUploaded.controls(locked,files);submit.disabled=locked")
    .replace("pick.onclick=", "deskUploaded.bindSelection(list=>{selection(list);el('Form').requestSubmit()});pick.onclick=")
    .replace("files.forEach(f=>data.append('files',f));", "if(!files[0].job)files.forEach(f=>data.append('files',f));")
    .replace("const r=await fetch('/api/review',", "const r=files[0].job?await deskUploaded.preview(files,data):await fetch('/api/review',")
    .replace("juntoCompanion&&history&&r.complete", "!files[0]?.job&&juntoCompanion&&history&&r.complete")
    .replace("function eligible(r){", "function eligible(r){if(!deskClient.reviewWrites)return false;")
    .replace("function actionHint(r){", "function actionHint(r){if(!deskClient.reviewWrites)return r.draft?.reason||deskClient.reviewLimit;")
    .replace("function controls(){", "function controls(){if(!deskClient.active())return;")
    .replace("showReceipt(r,result);", "if(deskClient.active())showReceipt(r,result);")
    .replace(
      "}catch(e){\n     el('Status')",
      "}catch(e){\n     if(!deskClient.active())return;el('Status')",
    )
    .replace("}catch(err){el('State')", "}catch(err){if(!deskClient.active())return;el('State')")
    .replace("与 10443 共用的上传队列", "本人的上传队列")
    .replace("const {mode}=await api('billing/status');", "const mode='api';");
  // Keep the pinned file handling, exact-cent choices, line editor and request
  // lifecycle. Delegate the result and the two export actions to our view.
  const plan = get("plan.js")
    .replace("!count||!ok||sum===target", "!count||!ok")
    .replace("if(busy||!files.length)", "if(!deskRecords.canEdit()||deskRecords.isPP()||busy||!files.length)")
    .replace("if(busy)return;", "if(busy||!deskRecords.editing())return;")
    .replace("if(!file){", "if(deskRecords.isPP())return deskRecords.lookup(clean(el('Target').value),auto?null:current(),trial,display,auto);if(!file){")
    .replace("el('Result').hidden=true;", "el('Result').hidden=true;deskPlan.resetFile();")
    .replace(/ function stale\(\)\{[\s\S]*?(?= function choose\()/, " function stale(){deskPlan.clear()}\n")
    .replace(
      / function edit\(\)\{[\s\S]*?(?= el\('Target'\).oninput)/,
      " function edit(){stale();if(!el('Result').hidden)current()}\n",
    )
    .replace(/    <div class="planBar">[\s\S]*?(?=    <div class="planScroll">)/,
      '    ${deskPlan.groupHeading(g,title,status,open)}\n')
    .replace(/ function display\(data,auto\)\{[\s\S]*?(?= async function run\()/,
      " function display(data,auto){if(deskClient.acceptPlan(data)){deskPlan.render(data,rowHTML,auto);current()}}\n")
    .replace(/ el\('Jump'\).onclick=[\s\S]*$/, ` deskRecords.bind({
      rowHTML, recalculate:()=>run(false), calculating:()=>busy,
      reset:()=>{file=null;el('Form').reset();el('Pick').textContent='选择或拖入待应付账款 Excel'}
    });
})();`)
    .replace(/将按所选商品原额比例分摊[^']+/, "按上限和原额比例重新分摊所选商品，将覆盖已填金额。费用和其他内销组保留原额。继续试算吗？")
    .replace("<td>${esc(l.cap", "<td data-cap>${esc(l.cap")
    .replace("<td>${esc(l.original)}</td>", "<td>${esc(l.original)}${deskClient.planDelta(l)}</td>");
  const code = [
    main,
    get("invoice-review.js"),
    get("invoice-groups.js"),
    review,
    planView,
    plan,
    batches,
  ].join("\n;\n");
  const adapted = code
    .replaceAll("fetch('/api/", "deskClient.request('")
    .replaceAll("/api/", taskPrefix)
    .replaceAll("Junto", "WeaveOps")
    .replaceAll("W0007", "原助手")
    .replaceAll("X-WeaveOps", "X-Junto");
  if (
    adapted.includes("forgetAccount") ||
    adapted.includes("10443") ||
    adapted.includes("11443") ||
    adapted.includes("fetch(") ||
    adapted.includes("tx.done+=result.received-pos") ||
    !["view", "send", "begin", "finish"].every((fn) => adapted.includes("deskTransfer." + fn + "(")) ||
    !adapted.includes("deskClient.limitActions(r)") ||
    !adapted.includes("deskClient.amounts(d,esc)") ||
    !adapted.includes("deskClient.amounts(r,esc)") ||
    !adapted.includes("deskClient.reviewBox(") ||
    !adapted.includes("deskClient.stageContract(") ||
    !adapted.includes("...(reviewId?{reviewId}:{})") ||
    !adapted.includes("deskClient.supplierComparison(") ||
    !adapted.includes("deskClient.bindRecheck(") ||
    !adapted.includes("deskClient.reportStatus(") ||
    adapted.includes("el('recheck')") ||
    !adapted.includes("deskClient.autoUploads") ||
    !adapted.includes("deskClient.reviewWrites") ||
    !adapted.includes("deskUploaded.preview(files,data)") ||
    !adapted.includes("deskUploaded.checkbox(d)") ||
    !adapted.includes("deskUploaded.bindPage(") ||
    !adapted.includes("deskClient.route(") ||
    !adapted.includes("deskRecords.lookup(") ||
    !adapted.includes("deskRecords.bind(") ||
    !adapted.includes("deskClient.acceptPlan(") ||
    !adapted.includes("deskClient.checkPlan(")
  )
    throw Error("tool_adapter_version");
  return adapted;
}

function paymentPage(intranet: boolean, canUpload: boolean) {
  return `<main class="wrap" id="payment">
    <div class="intro">
      <h1 id="pageTitle">付款资料核对</h1>
      <a class="pp-alt" href="${invoiceReviewPath}">收票对账 <span aria-hidden="true">›</span></a>
    </div>
    <div id="woNotice" role="alert" hidden></div>
    <section class="pp-sheet" aria-label="按单号核对">
      <form id="paymentForm" novalidate>
        <label for="paymentNumber">付款申请单号</label>
        <div class="pp-entry">
          <input id="paymentNumber" placeholder="输入 PP 开头的完整单号" autocomplete="off" autocapitalize="characters"
            spellcheck="false" aria-describedby="paymentPrompt" required ${intranet ? "" : "disabled"}>
          <button id="paymentAction" type="submit" class="primary" ${intranet ? "" : "disabled"}>核对资料</button>
        </div>
      </form>
      <p id="paymentPrompt" role="status" aria-live="polite">${intranet
        ? "只读核对本人有权查看的付款申请、采购合同和增值税发票。"
        : "付款资料核对仅在已接入固定内网的站点可用。"}</p>
      <section id="paymentResult" aria-label="核对结果" hidden>
        <div class="pp-verdict">
          <h2 id="paymentState"></h2>
          <span id="paymentCounts"></span>
          ${canUpload ? '<a href="/toolbox/upload" target="_blank" rel="noopener noreferrer" id="paymentUpload" hidden>前往发票与合同上传 ↗</a>' : ""}
        </div>
        <ul id="paymentIssues" hidden></ul>
        <dl id="paymentHeader"></dl>
        <table aria-label="付款明细">
          <thead><tr><th>明细行</th><th>采购合同</th><th>报关发票 / 项号</th>
            <th>增值税发票</th><th>数量</th><th>开票分配</th><th>本次付款</th></tr></thead>
          <tbody id="paymentRows"></tbody>
          <tfoot><tr><th colspan="6" scope="row">本次付款合计</th><td id="paymentTotal"></td></tr></tfoot>
        </table>
      </section>
    </section>
    <p id="paymentDownloads" role="status" hidden></p>
  </main></body></html>`;
}

function planHistory() {
  return `<section class="billPanel" id="planHistory" aria-label="开票记录">
      <table aria-label="我的开票记录" hidden>
        <thead><tr><th>创建时间</th><th>供应商</th><th>应付金额（元）</th><th>票数</th><th>付款单状态</th><th>艾诺科单号</th></tr></thead>
        <tbody id="planRecords"></tbody>
      </table>
      <p id="planEmpty" role="status">正在读取开票记录…</p>
      <button type="button" id="planMore" class="sub link" hidden>加载更多</button>
    </section>
    <p id="planStatus" role="status" hidden></p>
    <div id="planRecordError" class="err" role="alert"></div>
    <dialog id="planPayment" aria-labelledby="planPayTitle" aria-describedby="planConsequence">
      <div class="paneltitle"><h2 id="planPayTitle">确认生成付款单</h2></div>
      <div class="content">
        <dl id="planPayDetails"></dl>
        <p id="planConsequence"></p>
      </div>
      <div class="foot">
        <button id="planCancel" autofocus>取消</button>
        <button id="planConfirm" class="primary">确认生成草稿</button>
      </div>
    </dialog>
    <form id="planForm" class="billPanel" hidden>
      <div id="planInputs" class="group planViews" role="group" aria-label="明细来源">
        <button type="button" id="planSheet" aria-pressed="true">待应付表格</button>
        <button type="button" id="planExisting" aria-pressed="false">已有付款单</button>
      </div>
      <label id="planPPField" hidden>付款单号
        <input id="planPP" autocomplete="off" placeholder="输入 PP 号" maxlength="9" disabled>
      </label>`;
}

function planResult() {
  return `<section class="billPanel" id="planResult" aria-label="核算结果" hidden>
    <div class="billFlex planActions">
      <div class="group planModes">
        <div class="group planViews" role="group" aria-label="开票视图">
          <button id="planSupplierTab" aria-controls="planPreview">供应商版</button>
          <button id="planReviewTab" aria-controls="planAdjust">核对与调整</button>
        </div>
        <span id="planState" role="status"></span>
      </div>
      <div class="group planActions">
        <button id="planUpdate" class="primary">重新核算</button>
        <div id="planOutput" class="group" hidden>
          <button id="planPrint">打印 / 存为 PDF</button>
          <button id="planCopy">复制开票需求</button>
        </div>
        <button id="planSave" hidden>仅保存开票需求</button>
        <button type="button" id="planPrecheck" aria-controls="planCheckResult" hidden>建单前检查</button>
        <button id="planDraft" class="primary" hidden>确认并生成付款单</button>
      </div>
    </div>
    <div id="planPPInfo" hidden></div>
    <div id="planCheckResult" role="status" aria-live="polite" aria-atomic="true" hidden></div>
    <p id="planNote" role="status"></p>
    <p id="planReason" hidden></p>
    <textarea id="planText" aria-label="开票需求文字" readonly rows="8" hidden></textarea>
    <section id="planPreview" aria-label="供应商开票需求" hidden></section>
    <section id="planAdjust" aria-label="核对与调整" hidden>
      <div class="billFlex"><h2 id="planSupplier"></h2>
        <details id="planRules"><summary>原表与计算规则</summary>
          <p id="planSource"></p><p id="planFormula"></p>
        </details>
      </div>
      <div class="billFlex" id="planCheck">
        <label id="planToggle"><input type="checkbox" id="planAll">全选</label>
        <strong id="planBalance" aria-live="polite"></strong>
        <button id="planTrial">按上限分摊试算</button>
      </div>
      <p id="planDetails"></p>
      <div id="planGroups"></div>
    </section>
  </section>
</div>\n`;
}

function planSettings(rule: PlanRule) {
  const field = (key: Exclude<keyof PlanRule, "version">, label: string, hint: string) =>
    `<label>${label}<input name="${key}" inputmode="decimal" autocomplete="off" required maxlength="10"
      value="${rule[key]}" data-default="${defaultPlanRule[key]}" aria-describedby="${key}Hint"><small id="${key}Hint">${hint}</small></label>`;
  return `<main class="wrap wo-rules">
    <div class="intro"><h1>开票上限设置</h1><a href="/toolbox/plan">返回开票需求</a></div>
    <form id="planSettings" class="billPanel">
      <div class="billFlex"><h2>报关项开票上限</h2><span id="ruleVersion">当前版本 ${rule.version}</span></div>
      <div class="wo-factors">
        ${field("exchangeRate", "折算汇率", "大于 0，小于 1000")}
        ${field("taxFactor", "含税系数", "1 至 2，含税 13% 填 1.13")}
        ${field("upliftFactor", "上浮系数", "1 至 2，上浮 2% 填 1.02")}
      </div>
      <div class="wo-example"><strong id="ruleFormula"></strong>
        <p>同一报关号、同一项号先合计报关金额，乘以上述系数后向下取到分。</p>
        <output id="ruleExample"></output>
      </div>
      <p>保存后，所有员工的开票需求将使用新规则，已打开的试算需重新核算。发票对账不变。</p>
      <div class="billFlex"><button type="button" id="ruleDefaults">填入默认值</button>
        <button class="primary" type="submit" disabled>保存并应用</button></div>
      <p class="err" role="alert" id="ruleError"></p><p role="status" id="ruleSaved"></p>
    </form></main></body></html>`;
}

export function createToolSite(
  directory: string,
  client: string,
  socket: string,
  mode: "readonly" | "write" | "simulation" | "intranet" | "intranet-simulation" = "readonly",
): ToolSite {
  // Only the disconnected test harness can select the simulation label.
  const intranet = mode === "intranet" || mode === "intranet-simulation";
  const simulation = mode === "simulation" || mode === "intranet-simulation";
  const readOnly = mode !== "write" && mode !== "simulation";
  if (!isAbsolute(directory) || !isAbsolute(socket)) throw Error("tool_paths");
  const get = reviewedAssets(directory);
  const files = new Map<string, [string, string]>();
  const local = (name: string) => readFileSync(join(client, "toolbox-kit", name), "utf8");
  const engine = adapt(get, local("plan-view.js") + "\n;\n" + local("plan-records.js"));
  const script =
    local("transfer.js") +
    "\n;\n" +
    local("desk.js") +
    "\n;\n" +
    local("uploaded-invoices.js") +
    "\n;\n" +
    (simulation
      ? engine
          .replace("这会在艾诺科写入真实附件。", "本机模拟上传，不写入真实艾诺科。")
          .replace(
            "确认后将在艾诺科合并生成一张申请单，立即占用所选待应付。",
            "本机模拟生成申请单，不占用真实待应付。",
          )
      : engine) +
    "\n;\ndeskClient.ready();";
  const styles = [...css.map(get), local("desk.css"), local("plan-view.css")].join("\n");
  const settingsScript = local("plan-settings.js");
  // The payment route shares account/navigation helpers but loads no upload or draft engine.
  const paymentScript = [local("desk.js"), local("payment.js"), "deskClient.ready();"].join("\n;\n");
  const paymentStyles = [get("style.css"), local("desk.css"), local("payment.css")].join("\n");
  const version = createHash("sha256")
    .update(staticVersion)
    .update(styles)
    .update(script)
    .update(settingsScript)
    .update(paymentScript)
    .update(paymentStyles)
    .digest("hex")
    .slice(0, 22);
  const base = "/api/v1/toolbox/ui/" + version + "/";
  const paths = (v: string) => v.replaceAll("/static/", base);
  files.set("desk.js", [paths(script), "text/javascript; charset=utf-8"]);
  files.set("plan-settings.js", [settingsScript, "text/javascript; charset=utf-8"]);
  files.set("payment.js", [paymentScript, "text/javascript; charset=utf-8"]);
  files.set("payment.css", [paths(paymentStyles), "text/css; charset=utf-8"]);
  files.set("desk.css", [paths(styles), "text/css; charset=utf-8"]);
  for (const name of icons) files.set(name, [get(name), "image/svg+xml"]);
  const assets = new Map(
    [...files].map(([name, [body, type]]) => [base + name, resource(body, type)]),
  );
  const main = paths(
    get("index.html")
      .split('<main class="wrap">')[1]
      .replace(
        /<div id="billing" hidden>[\s\S]*?(?=<div id="desk">)/,
        '<div id="billing" hidden></div>',
      )
      .replace('id="reportBlank" class="batchBlank" hidden', 'id="reportBlank" class="batchBlank"')
      .replace('<button class="sub" id="moreBatch"',
        '<button type="button" id="recheckBatch" disabled title="只查询异常和未上传的单据，不发送附件">重新核对本批</button><button class="sub" id="moreBatch"')
      .replace("还没有导入批次", "请导入文件或选择批次")
      .replace("查看以前的单据", "查看本人记录")
      .replace('id="pause"', 'id="pause" hidden')
      .replace('<div class="group" id="deskTools">', `<button id="planNew" class="primary" hidden>新建开票需求</button>
        <button id="planBack" hidden>返回开票记录</button>
        <div class="group" id="deskTools">`)
      .replace('<form id="planForm" class="billPanel">', planHistory())
      .replace(/<section class="billPanel" id="planResult"[\s\S]*?(?=<div id="review" hidden>)/, planResult())
      .replaceAll("Junto", "WeaveOps"),
  );
  return {
    socket,
    writes: !readOnly,
    intranet,
    assets,
    render(req, res, actor, item, allowed, plan, edge) {
      // The selected page is a route, never a capability on the employee's grant.
      const invoices = item.id === "review" && req.url === invoiceReviewPath;
      const payment = item.id === "review" && !invoices;
      const title = invoices ? "收票对账" : item.title;
      const uploadWrites = !payment && (!readOnly || (intranet && !!edge?.upload));
      const reviewWrites = !payment && (!readOnly || (intranet && !!edge?.review));
      const autoUploads = uploadWrites && (!intranet || !!edge?.autoUpload);
      const canPick = intranet && allowed.includes("upload") && allowed.includes("review");
      const withPicker = canPick ? main
        .replace('<button id="pickBatch"', '<button type="button" id="pickUploaded">已上传发票对账</button><button id="pickBatch"')
        .replace('<h2>供应商发票</h2>', '<h2>供应商发票</h2><button type="button" id="reviewUploaded">选择已上传发票</button>') : main;
      const markup = autoUploads ? withPicker : withPicker.replace(
        '<b id="modeTitle">仅核对</b>',
        uploadWrites ? '<b id="modeTitle">手动确认上传</b>' : '<b id="modeTitle">仅核对</b>',
      ).replace(
        "打开自动上传，或核对后批量提交。",
        uploadWrites ? "合同复核后加入待上传，由本人统一确认。" : intranet ? "站内上传已暂停，原有记录保留。" : "本机验收不向艾诺科写入。",
      );
      const tabs = toolbox
        .filter((t) => allowed.includes(t.id))
        .map(
          (t) =>
            `<a href="${t.path}"${item.id === t.id ? ' aria-current="page"' : ""}>${t.title}</a>`,
        )
        .join("");
      const hidden = ["planNav", "deskNav", "reviewNav", "billingNav", "guide", "historyNav"]
        .map((id) => `<button id="${id}"></button>`)
        .join("");
      const content = payment ? paymentPage(intranet, canPick && !!edge?.upload) :
        plan?.settings ? planSettings(plan.rule) :
        `<div hidden>${hidden}<span id="host"></span><button id="connect"><span></span></button></div>
<main class="wrap"><div id="woNotice" role="alert" hidden></div>${markup.replace('id="pageTitle">发票与合同<', 'id="pageTitle">' + title + "<").replace("将文件交给 WeaveOps 处理，随时查看核对和上传结果。", item.detail)}`;
      const doc = `<!doctype html><html lang="zh-CN" data-junto data-actor="${actor}" data-toolbox-page="${item.id}" data-invoice-path="${invoiceReviewPath}" data-payment="${payment}" data-limited="${readOnly}" data-intranet="${intranet}" data-simulation="${simulation}" data-upload="${allowed.includes("upload")}" data-upload-writes="${uploadWrites}" data-review-writes="${reviewWrites}" data-auto-uploads="${autoUploads}"${plan ? ` data-plan-rule='${JSON.stringify(plan.rule)}'` : ""}>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${plan?.settings ? "开票上限设置" : title} · WeaveOps</title><link rel="icon" href="/branding/jingwei.svg" type="image/svg+xml" sizes="any">
<link rel="stylesheet" href="${base}${payment ? "payment" : "desk"}.css"><script defer src="${base}${payment ? "payment" : plan?.settings ? "plan-settings" : "desk"}.js"></script></head>
<body><header><div class="wrap wo-bar">
<a class="wo-home" href="/toolbox"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20 12H4m7-7-7 7 7 7"/></svg>返回 WeaveOps</a>
<nav aria-label="工具">${tabs}</nav>
${plan?.administrator && !plan.settings ? '<a class="wo-account" id="planSettingsLink" href="/toolbox/plan/settings" target="_blank" rel="noopener noreferrer">开票上限设置</a>' : ""}
<a class="wo-account" id="woAccount" href="/system-settings/ainuoke-account" target="_blank" rel="noopener noreferrer" ${item.id === "plan" ? "hidden" : ""}>艾诺科账号配置</a>
</div></header>
${simulation && !plan?.settings ? '<div class="wrap wo-simulation" role="status">本机验收 · 模拟艾诺科，仅使用测试文件</div>' : ""}
${content}`;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      );
      if (req.headers["accept-encoding"]?.includes("gzip")) {
        res.setHeader("Content-Encoding", "gzip");
        res.end(gzipSync(doc));
      } else res.end(doc);
    },
  };
}

export function configuredToolSite(env: NodeJS.ProcessEnv) {
  if (env.WEAVEOPS_NEXT_TOOLBOX !== "1" || env.WEAVEOPS_TOOLBOX_SITE !== "1") return undefined;
  if (env.WEAVEOPS_PERSONAL_ACCOUNTS !== "1") return null;
  try {
    return createToolSite(
      env.WEAVEOPS_TOOLBOX_SOURCE ?? "",
      "dist/client",
      "/personal-channel/accounts.sock",
      env.WEAVEOPS_EDGE_ONLY === "1" ? "intranet" : env.WEAVEOPS_TOOLBOX_WRITES === "1" ? "write" : "readonly",
    );
  } catch {
    return null;
  }
}
