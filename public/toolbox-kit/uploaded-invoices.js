"use strict";
// Keep references in this tab only. The account service resolves each receipt
// in its own queue. Never send a path, a browser PDF or a payment permission.
window.deskUploaded = (() => {
  const byId = id => document.getElementById(id);
  const pick = byId("pickUploaded"), fromReview = byId("reviewUploaded");
  const selected = new Map(), visible = new Map();
  const normalize = text => text.normalize("NFKC").replace(/\s/g, "").toLowerCase();
  let applySelection, showReview, transferring, dialog, launch, feedback;
  const compatible = row => !selected.size || selected.has(row.id) ||
    (selected.size < 30 && [...selected.values()].every(other =>
      other.supplierKey === row.supplierKey && other.number !== row.number));

  function checkbox(doc) {
    if (!pick || doc.kind !== "invoice" || doc.state !== "done" || !doc.supplier ||
        !/^[a-f0-9]{32}$/.test(doc.id) || !/^\d{8}(?:\d{12})?$/.test(doc.number)) return "";
    visible.set(doc.id, { id: doc.id, revision: doc.revision, number: doc.number,
      supplier: doc.supplier, supplierKey: normalize(doc.supplier) });
    return '<input type="checkbox" data-pick-invoice="' + doc.id + '" aria-label="选择发票 ' + doc.number +
      '" ' + (selected.has(doc.id) ? "checked" : compatible(visible.get(doc.id)) ? "" : "disabled") + ">";
  }
  function update() {
    const n = selected.size;
    for (const box of document.querySelectorAll("[data-pick-invoice]")) {
      const id = box.dataset.pickInvoice;
      box.checked = selected.has(id);
      box.disabled = !compatible(visible.get(id));
    }
    launch.hidden = !n;
    launch.textContent = "发起对账（" + n + "）";
    byId("sendUploaded").disabled = !n;
    byId("clearUploaded").disabled = !n;
    feedback.textContent = n ? "已选 " + n + " 张 · " + selected.values().next().value.supplier :
      "请选择同一供应商的发票，最多 30 张";
  }
  function start() {
    if (!deskClient.active() || !selected.size) return;
    if (transferring()) return toast("请等待当前批次接收完成。");
    if (deskClient.pane() === "review" && fromReview.disabled) return;
    const refs = [...selected.values()].map(({id, revision, number}) => ({
      name: number + ".pdf", job: {id, revision},
    }));
    if (!deskClient.toReview()) return;
    // A fading upload toast must not obscure the sticky confirmation controls.
    byId("toast").hidden = true;
    dialog.close();
    selected.clear();
    update();
    showReview();
    applySelection(refs);
    byId("reviewForm").scrollIntoView({block: "start"});
  }
  function element(tag, text) {
    const el = document.createElement(tag);
    el.textContent = text;
    return el;
  }
  function addRow(row) {
    visible.set(row.id, row);
    const label = element("label", "");
    const box = element("input", "");
    box.type = "checkbox";
    box.dataset.pickInvoice = row.id;
    const desc = element("span", "");
    desc.append(element("strong", row.number), element("small", row.supplier));
    const amount = element("span", row.total ? "¥" + row.total : "—");
    amount.append(element("small", new Date(row.updated).toLocaleDateString("zh-CN")));
    label.append(box, desc, amount);
    byId("uploadedRows").append(label);
  }
  let requestId = 0;
  async function load(before = "") {
    const token = ++requestId;
    const more = byId("moreUploaded"), status = byId("uploadedStatus");
    more.hidden = true;
    status.textContent = "正在读取上传回执…";
    try {
      const res = await deskClient.request("review/uploaded" + (before ? "?before=" + before : ""));
      const data = await res.json();
      if (!deskClient.active() || token !== requestId || !dialog.open) return;
      if (!res.ok) throw Error(data.error);
      for (const row of data.items) addRow(row);
      status.textContent = byId("uploadedRows").childElementCount ? "" : "暂无已上传并回查通过的发票";
      more.hidden = !data.before;
      more.onclick = () => load(data.before);
      update();
    } catch (error) {
      if (deskClient.active() && token === requestId) status.textContent = error.message || "读取失败，请重试。";
    }
  }
  function open() {
    byId("uploadedRows").replaceChildren();
    update();
    dialog.showModal();
    void load();
  }
  function bindPage(show, busy) {
    if (!pick) return;
    showReview = show;
    transferring = busy;
    launch = element("button", "");
    launch.type = "button";
    launch.hidden = true;
    launch.id = "reviewChecked";
    launch.className = "primary";
    pick.after(launch);
    dialog = element("dialog", "");
    dialog.id = "uploadedPicker";
    dialog.setAttribute("aria-labelledby", "uploadedTitle");
    dialog.innerHTML = '<header><h2 id="uploadedTitle">已上传发票</h2><button type="button" id="closeUploaded">关闭</button></header>' +
      '<p role="status" id="uploadedSummary"></p><div class="uploadedScroll"><div id="uploadedRows"></div>' +
      '<p id="uploadedStatus" role="status"></p><button id="moreUploaded" hidden>加载更多</button></div>' +
      '<footer><button id="clearUploaded">清空选择</button><button class="primary" id="sendUploaded">发起对账</button></footer>';
    document.body.append(dialog);
    feedback = byId("uploadedSummary");
    byId("closeUploaded").onclick = () => dialog.close();
    byId("clearUploaded").onclick = () => { selected.clear(); update(); };
    pick.onclick = fromReview.onclick = open;
    launch.onclick = byId("sendUploaded").onclick = start;
    document.addEventListener("change", e => {
      const id = e.target.dataset?.pickInvoice;
      if (!id || !deskClient.active()) return;
      const row = visible.get(id);
      if (e.target.checked && row && compatible(row)) selected.set(id, row);
      else selected.delete(id);
      update();
    });
  }
  function controls(locked, files) {
    if (!fromReview) return;
    fromReview.disabled = locked || !!files.length;
    byId("reviewDrop").hidden = !!files[0]?.job;
    if (files[0]?.job) byId("reviewCount").textContent = "已选 " + files.length + " 张已上传发票";
  }
  function preview(files, fields) {
    return deskClient.request("review/uploaded", {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({...Object.fromEntries(fields), jobs: files.map(f => f.job)}),
      signal: AbortSignal.timeout(780000),
    });
  }
  return { bindPage, bindSelection(fn) { applySelection = fn; }, checkbox, controls, preview };
})();
