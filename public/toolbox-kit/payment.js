"use strict";
// Only the dedicated payment page loads this file. No PP, files or receipt go to browser storage.
(() => {
  const byId = id => document.getElementById("payment" + id);
  const input = byId("Number"), button = byId("Action");
  const form = byId("Form"), result = byId("Result"), prompt = byId("Prompt");
  const transfer = byId("Downloads"), upload = byId("Upload");
  const initial = prompt.textContent;
  const readyText = "两份独立 PDF · 实票按 A5 每张两份，A4 为付款申请单及采购合同。";
  let verified, timer, pending;

  function element(tag, text) {
    const el = document.createElement(tag);
    el.textContent = text;
    return el;
  }
  function notice(text, tone = "") {
    prompt.dataset.tone = tone;
    prompt.textContent = text;
  }
  function reset(message = initial, tone = "") {
    pending?.abort();
    pending = verified = undefined;
    clearTimeout(timer);
    form.removeAttribute("aria-busy");
    input.removeAttribute("aria-invalid");
    button.disabled = input.disabled;
    button.textContent = "核对资料";
    for (const id of ["State", "Counts", "Issues", "Header", "Rows", "Total", "Downloads"])
      byId(id).replaceChildren();
    result.hidden = transfer.hidden = true;
    if (upload) upload.hidden = true;
    notice(message, tone);
  }

  // Do not round, parse identifiers as numbers or turn missing amounts into zero.
  function money(value) {
    if (!value) return "待核";
    const [whole, part = ""] = value.split(".");
    if (!/^\d+(?:,\d{3})*$/.test(whole) || !/^\d{0,2}0*$/.test(part)) return value;
    return whole.replaceAll(",", "").replace(/\B(?=(\d{3})+(?!\d))/g, ",") + "." + part.slice(0, 2).padEnd(2,"0");
  }
  function show(data) {
    const { header, issues, lines, complete } = data;
    const affected = new Set(issues.flatMap(i => i.lines));
    const state = byId("State");
    result.dataset.complete = String(complete);
    state.textContent = complete ? "资料齐全" : "资料待核";
    byId("Counts").textContent = complete
      ? lines.length + " 行明细 · " + data.contractCount + " 份合同 · " + data.invoiceCount + " 张实票"
      : issues.length + " 项需处理";
    const issuesList = byId("Issues");
    const labels = { payment:"付款申请", line:"付款明细", invoice:"增值税发票", declaration:"报关项", contract:"采购合同" };
    for (const issue of issues) {
      const li = document.createElement("li");
      const origin = issue.lines.length ? "第 " + issue.lines.join("、") + " 行 · " : "";
      li.append(element("b", origin + labels[issue.kind] + (issue.ref ? " " + issue.ref : "")),
        element("span", issue.reason));
      issuesList.append(li);
    }
    issuesList.hidden = !issues.length;
    const attachments = issues.some(i => ["invoice", "declaration", "contract"].includes(i.kind));
    if (upload) upload.hidden = complete || !attachments;
    for (const [label, value] of [
      ["供应商", header.supplier], ["付款主体", header.buyer], ["申请状态", header.status],
      ["申请金额（" + header.currency + "）", money(header.amount)],
    ]) {
      const group = document.createElement("div");
      group.append(element("dt", label), element("dd", value));
      byId("Header").append(group);
    }
    const columns = [...result.querySelectorAll("thead th")].map(th => th.textContent);
    const rows = document.createDocumentFragment();
    lines.forEach((line, index) => {
      const tr = document.createElement("tr");
      if (affected.has(index+1)) tr.dataset.issue = "true";
      const values = [
        String(index+1), line.contract, [line.declaration || "待核", line.item || "待核"].join(" / "),
        line.numbers.join("\n"), line.qty ? [line.qty, line.unit].filter(Boolean).join(" ") : "",
        money(line.amount), money(line.paid),
      ];
      values.forEach((value, i) => {
        const cell = element(i ? "td" : "th", value || "待核");
        if (!i) {
          cell.scope = "row";
          cell.append(element("small", "行 ID " + line.source));
        }
        if (i === 2 && line.name) cell.append(element("small", line.name));
        cell.dataset.label = columns[i];
        tr.append(cell);
      });
      rows.append(tr);
    });
    byId("Rows").append(rows);
    byId("Total").textContent = money(data.subtotal);
    result.hidden = false;
    if (complete) {
      verified = { pp:header.pp, snapshot:data.snapshot };
      timer = setTimeout(() => reset("本次核对已过期，请重新核对。", "error"), 600000);
      button.textContent = "下载付款资料";
      notice(readyText);
    } else {
      button.textContent = "重新核对";
      notice(attachments && upload ? "补传或修正后，返回此页重新核对。" : "请核实下列问题后重新核对。");
    }
  }

  async function documents(response, pp) {
    const invalid = () => Error("两份 PDF 未完整接收或校验失败，请重新核对。");
    if (response.headers.get("content-type") !== "application/octet-stream" || !window.crypto?.subtle)
      throw invalid();
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length < 5) throw invalid();
    const length = new DataView(bytes.buffer).getUint32(0);
    if (!length || length > 2048 || length+4 >= bytes.length) throw invalid();
    let offset = 4 + length;
    const decoder = new TextDecoder();
    const manifest = JSON.parse(decoder.decode(bytes.subarray(4, offset)));
    if (manifest.pp !== pp || manifest.parts?.length !== 2) throw invalid();
    const files = [];
    for (const [i, kind] of ["a5","a4"].entries()) {
      const part = manifest.parts[i];
      if (part.kind !== kind || !Number.isSafeInteger(part.bytes) || part.bytes < 10 ||
          !Number.isSafeInteger(part.pages) || part.pages < 1 || offset + part.bytes > bytes.length)
        throw invalid();
      const block = bytes.subarray(offset, offset += part.bytes);
      if (decoder.decode(block.subarray(0,5)) !== "%PDF-") throw invalid();
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", block));
      const hex = Array.from(digest, n => n.toString(16).padStart(2,"0")).join("");
      if (hex !== part.sha256) throw invalid();
      files.push({
        name: pp + (i ? "_付款申请单与采购合同_A4.pdf" : "_增值税发票_A5双份.pdf"),
        blob: new Blob([block], {type:"application/pdf"}),
      });
    }
    if (offset !== bytes.length) throw invalid();
    return files;
  }

  function save(files) {
    // A browser may silently block the second click. There is no reliable "saved" event.
    for (const file of files) {
      const anchor = document.createElement("a");
      anchor.href = URL.createObjectURL(file.blob);
      anchor.download = file.name;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(anchor.href), 60000);
    }
    reset("已请求浏览器下载两份 PDF，请在下载列表中核实。");
    transfer.append(element("b", "没有收到两份文件？"),
      "请允许本站自动下载多个文件，再重新核对并下载。", ...files.map(f => element("span", f.name)));
    transfer.hidden = false;
    button.textContent = "重新核对";
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (pending || input.disabled || !deskClient.active()) return;
    const pp = input.value.trim();
    const receipt = verified;
    if (!/^PP[0-9]+$/.test(pp) || pp.length > 80) {
      reset("请输入一个 PP 加数字的完整单号，保留前导零，最多 80 个字符。", "error");
      input.setAttribute("aria-invalid","true");
      input.focus();
      return;
    }
    if (receipt && receipt.pp !== pp) return reset("单号已变化，请重新核对。", "error");
    reset();
    input.value = pp;
    const operation = pending = new AbortController();
    const current = () => pending === operation && input.value === pp && deskClient.active();
    button.disabled = true;
    button.textContent = receipt ? "准备下载…" : "正在核对…";
    form.setAttribute("aria-busy", "true");
    notice(receipt ? "正在重核原件并校验两份 PDF…" : "正在读取付款申请、全部明细和关联原件…");
    try {
      const response = await deskClient.request(receipt ? "payment/download" : "payment/check", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify(receipt || {pp}),
        signal:AbortSignal.any([operation.signal, AbortSignal.timeout(600000)]),
      });
      if (!current()) return;
      if (!response.ok) {
        const payload = await response.json();
        if (current()) reset(payload.error || "读取失败，请重新核对。","error");
        return;
      }
      if (receipt) {
        const files = await documents(response, pp);
        if (current()) save(files);
      } else {
        const data = await response.json();
        if (!current()) return;
        if (data.header.pp !== pp || !data.lines.length || typeof data.complete !== "boolean" ||
            (data.complete && (data.issues.length || !/^[a-f0-9]{48}$/.test(data.snapshot)))) throw Error();
        show(data);
      }
    } catch {
      if (current()) reset(receipt ? "下载中断或双份校验失败，请重新核对后重试。" :
        "未能取得完整资料，请检查本人连接后重新核对。", "error");
    } finally {
      if (pending === operation) {
        pending = undefined;
        button.disabled = false;
        form.removeAttribute("aria-busy");
      }
    }
  });

  input.addEventListener("input", () => reset());
  window.addEventListener("paymentinvalid", () => reset("连接或权限已变化，请重新核对。", "error"));
  window.addEventListener("pagehide", () => reset());
  window.addEventListener("pageshow", e => { if (e.persisted) reset(); });
})();
