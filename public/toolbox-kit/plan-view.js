"use strict";
// Loaded between the reviewed desk helpers and the plan controller.
window.deskPlan = (() => {
  const el = (key) => document.getElementById("plan" + key);
  const money = (value) => value.replace(/\B(?=(\d{3})+\.)/g, ",");
  const preview = el("Preview");
  const text = el("Text");
  const initialAction = el("Run").innerHTML;

  function selectView(supplier) {
    preview.hidden = !supplier;
    el("Adjust").hidden = supplier;
    el("SupplierTab").setAttribute("aria-pressed", String(supplier));
    el("ReviewTab").setAttribute("aria-pressed", String(!supplier));
    el("Output").hidden = !supplier || !text.value;
    if (!supplier) text.hidden = true;
  }

  function clear() {
    deskRecords.clear();
    preview.replaceChildren();
    delete preview.dataset.confirmed;
    text.value = "";
    text.hidden = true;
    el("Error").textContent = el("Note").textContent = el("State").textContent = "";
    el("Details").textContent = "";
    el("SupplierTab").disabled = true;
    el("Update").hidden = false;
    el("Update").classList.add("primary");
    el("Update").textContent = "重新核算";
    el("Source").textContent = el("Source").dataset.original || "";
    for (const tag of el("Groups").querySelectorAll("[data-verdict]")) tag.hidden = true;
    selectView(false);
  }

  function groupHeading(g, title, status, open) {
    const verdict = g.issue ? "" : "data-verdict";
    return `<input type="checkbox" aria-label="选择 ${esc(title)}" ${g.selected ? "checked" : ""} ${g.issue ? "disabled" : ""}>
      <details ${open ? "open" : ""}><summary>
        <span>${esc(title)}</span><small>${g.lines.length} 项</small>
        <span class="badge ${status}" ${verdict}>${esc(g.purpose)}</span>
        <strong>${esc(money(g.sum))} 元</strong>
        ${g.reason ? `<span class="planWhy" ${verdict}>${esc(g.reason)}</span>` : ""}
      </summary>`;
  }

  // Use an explicit allowlist of supplier-visible fields. No source rows,
  // adjustments, contracts, limits or internal verdicts enter the document.
  function invoice(g, index) {
    const span = g.lines.length;
    const purpose = g.purpose === "内销" ? "内销" : "出口";
    const reference = g.invoice ? `<small>Invoice Number ${esc(g.invoice)}</small>` : "";
    const rows = g.lines.map((line, i) => {
      const declaration = g.declaration.includes("、") ? `<small>${esc(line.declaration)}</small>` : "";
      return `<tr>
        ${i === 0 ? `<th scope="rowgroup" rowspan="${span}"><span>第 ${index + 1} 张 · ${purpose}</span>
          <b>${esc(g.declaration)}</b>${reference}</th>` : ""}
        <td class="planItem">${declaration}${line.fee || !line.item ? "" : esc(line.item)}</td>
        <td class="planName">${esc(line.name)}</td>
        <td class="planQty">${line.fee ? "计入金额，不列数量" : esc(line.qty + " " + line.unit)}</td>
        <td class="planAmount">${esc(money(line.value))}</td>
        ${i === 0 ? `<td class="planSubtotal" rowspan="${span}">${esc(money(g.sum))}</td>` : ""}
      </tr>`;
    });
    return `<tbody>${rows.join("")}</tbody>`;
  }

  function documentHTML(data, selected) {
    return `<div class="planHeading">
        <h2>开票需求</h2><div>共 ${selected.length} 张　价税合计 <strong>¥${esc(money(data.target))}</strong></div>
      </div>
      <div class="planParties">
        <div><span>销方</span>${esc(data.supplier)}</div>
        <div><span>购方</span>${esc(data.buyer)}</div>
      </div>
      <p>请按下表分票开具，同一张内的明细请勿拆分。金额均为人民币含税金额。</p>
      <table aria-label="分票明细">
        <thead><tr><th>票次 / 报关发票号</th><th>项号</th><th>品名</th><th>数量 / 单位</th><th>含税金额（元）</th><th>本票合计（元）</th></tr></thead>
        ${selected.map(invoice).join("")}
      </table>`;
  }

  function render(data, rowHTML, auto, record) {
    const open = new Set([...el("Groups").querySelectorAll("details[open]")].map(d => d.parentElement.dataset.group));
    const selected = data.groups.filter(g => g.selected && !g.issue);
    const balanced = selected.length > 0 && data.difference === "0.00" && (data.trial || !!data.text);
    const original = `${data.originalPP ? "原单" : "原表"} ${data.count} 行 · ${money(data.original)} 元`;
    el("Supplier").textContent = data.supplier;
    el("Source").dataset.original = original;
    el("Source").textContent = `${original} · 已选净调整 ${money(data.net)} 元`;
    const groups = record ? selected : data.groups;
    el("Groups").innerHTML = groups.map(g => rowHTML(g, !auto && open.has(g.id))).join("");
    el("Check").hidden = !!record;
    const pp = data.originalPP;
    if (pp) {
      for (const box of el("Groups").querySelectorAll("input[type=checkbox]")) box.disabled = true;
      const info = el("PPInfo");
      const checked = record?.state === "draft";
      info.replaceChildren(...[
        !record && pp.pp, data.count + " 行", "原额 " + money(data.original),
        (checked ? "更新前已调整 " : "已调整 ") + money(pp.adjusted),
        (checked ? "本次调整 " : "本次需调整 ") + money(pp.delta),
        (checked ? "已核实 " : "目标 ") + money(data.target) + " 元",
      ].filter(Boolean).map(item => {
        const field = document.createElement("span");
        field.textContent = item;
        return field;
      }));
      info.hidden = false;
    }
    if (record) {
      for (const field of el("Groups").querySelectorAll("input[data-line]"))
        field.replaceWith(document.createTextNode(money(field.value)));
      for (const box of el("Groups").querySelectorAll("input[type=checkbox]")) box.remove();
      deskClient.showRule(record.rule);
    }
    el("Result").hidden = false;
    el("Run").textContent = pp ? "读取并核算" : "按原表重新匹配";
    el("State").textContent = record ? "" : data.trial ? "试算待确认" : balanced ? "已核平" : "";
    el("State").className = data.trial ? "badge review" : balanced ? "badge done" : "";
    const warnings = [];
    if (data.blocked) warnings.push(`${data.blocked} 组待核，未计入。`);
    const omitted = data.groups.length - selected.length - data.blocked;
    if (balanced && omitted > 0) warnings.push(`${omitted} 组未选，请核对结算范围。`);
    if (!balanced) warnings.push(data.note);
    const candidates = selected.some(g => g.purpose === "退税候选");
    if (data.trial) {
      el("Details").textContent = data.note.split("。")[0];
      warnings.push(candidates ? "确认前请核实返利或补差、历史额度与实票。" : "确认前请核实返利或补差。");
    } else if (candidates) {
      warnings.push("退税候选需另核历史额度与实票。");
    }
    el("Note").textContent = record ? "" : warnings.join(" ");
    el("Update").hidden = !!record || !!data.text || (data.trial && data.drafts);
    el("Update").classList.toggle("primary", !data.trial);
    el("Update").textContent = data.trial ? "确认金额" : "重新核算";
    el("SupplierTab").disabled = !balanced;
    if (balanced) {
      preview.innerHTML = documentHTML(data, selected);
      if (data.text) {
        preview.dataset.confirmed = "true";
        text.value = `${data.supplier}：\n${data.text}`;
      }
    }
    selectView(balanced);
    if (balanced) deskRecords.actions(data, record);
  }

  function resetFile() {
    el("Run").innerHTML = initialAction;
  }

  el("SupplierTab").onclick = () => selectView(true);
  el("ReviewTab").onclick = () => selectView(false);

  async function exportPlan(print) {
    const content = text.value;
    if (!content || el("Output").hidden || !await deskClient.checkPlan()) return;
    if (el("Output").hidden || text.value !== content) return;
    if (print) {
      window.print();
      return;
    }
    try {
      await navigator.clipboard.writeText(content);
      toast("已复制开票需求");
    } catch {
      if (!deskClient.active() || text.value !== content || el("Output").hidden) return;
      text.hidden = false;
      text.focus();
      text.select();
      toast("已选中文字，请手动复制");
    }
  }
  el("Copy").onclick = () => exportPlan(false);
  el("Print").onclick = () => exportPlan(true);
  return { render, groupHeading, clear, resetFile };
})();
