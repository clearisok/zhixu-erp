"use strict";
// Only the authenticated site loads this file, after plan-view and before
// the pinned editor. The server owns the calculation and all payable IDs.
window.deskRecords = (() => {
  const el = (key) => document.getElementById("plan" + key);
  const money = (amount) => amount.replace(/\B(?=(\d{3})+\.)/g, ",");
  const dates = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  });
  const stamp = (time) => dates.format(new Date(time));
  const statuses = {
    saved: ["未生成", ""],
    processing: ["处理中", "busy"],
    draft: ["已生成（草拟）", "done"],
    rejected: ["未生成 · 需重核", "review"],
    uncertain: ["待核实", "review"],
  };
  const badge = (state, fromPP) => {
    const [label, color] = statuses[state] || statuses.uncertain;
    const sourceLabel = fromPP && { saved: "待更新", draft: "已核实（草拟）", rejected: "需重核" }[state];
    return `<span class="badge ${color}">${sourceLabel || label}</span>`;
  };
  const simulated = document.documentElement.dataset.simulation === "true";
  const dialog = el("Payment");
  let editor, current, saved, pending, view;
  let generation = 0, working = false;
  const editing = () => view === "#new";
  const canEdit = () => editing() && !working && !dialog.open;
  const isCurrent = (token) => deskClient.active() && token === generation;
  const error = (msg) => { el("RecordError").textContent = msg; };

  let checkEpoch = 0;
  function clearCheck() {
    ++checkEpoch;
    el("CheckResult").replaceChildren();
    el("CheckResult").hidden = true;
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && deskClient.active()) clearCheck();
  });
  function showCheck(data, count) {
    const issues = [];
    if (data.payables !== "checked") issues.push("未能核实待应付明细");
    if (data.occupied) issues.push("已占用 " + data.occupied + " 行");
    if (data.missing) issues.push("未返回 " + data.missing + " 行，请核对可用范围");
    if (data.changed) {
      const details = (data.reasons || []).map(({ label, count }) => label + " " + count + " 行");
      issues.push(details.length ? details.join("、") : "未通过明细校验 " + data.changed + " 行");
    }
    if (data.extra) issues.push("请核实整组范围、采购类别及币种");
    if (data.sameAmount === "found") issues.push("已有同额付款单，请先回查原单");
    if (data.sameAmount === "unknown") issues.push("未能核实同额付款单");
    if (data.permission === "denied") issues.push("生成付款单权限或表单校验未通过");
    if (data.permission === "unknown") issues.push("未能核实建单权限");
    const fields = [
      ["待应付", data.payables === "checked" ? data.available + "/" + count + " 行可用" : "待核实"],
      ["同额付款单", { clear: "未发现", found: "已发现", unknown: "待核实" }[data.sameAmount]],
      ["建单权限", { allowed: "已核实", denied: "未通过", unknown: "待核实" }[data.permission]],
    ];
    const output = el("CheckResult");
    for (const [name, value] of fields) {
      const field = document.createElement("span");
      const result = document.createElement("strong");
      result.textContent = value;
      field.append(name, result);
      output.append(field);
    }
    const time = document.createElement("time");
    time.dateTime = data.checkedAt;
    time.textContent = "检查于 " + stamp(data.checkedAt);
    output.append(time);
    if (issues.length) {
      const reasons = document.createElement("div");
      reasons.className = "planWhy";
      reasons.textContent = issues.join("。");
      output.append(reasons);
    }
    output.hidden = false;
  }

  function clear() {
    clearCheck();
    el("PPInfo").hidden = true;
    el("Precheck").hidden = true;
    current = pending = undefined;
    if (dialog.open) dialog.close();
    el("Save").hidden = el("Draft").hidden = el("Reason").hidden = true;
    error("");
  }
  function actions(data, record) {
    current = data;
    const info = record || data;
    const available = !record || (!record.correctedBy && ["saved", "rejected"].includes(record.state));
    el("Save").hidden = !!record;
    el("Save").classList.toggle("primary", !info.drafts || !!info.reason);
    el("Draft").hidden = !available || !info.drafts;
    el("Draft").disabled = !!info.reason;
    el("Draft").textContent = data.originalPP ? "确认并更新原草稿" : "确认并生成付款单";
    el("Precheck").hidden = !!data.originalPP || el("Draft").hidden || el("Draft").disabled;
    if (el("Precheck").hidden) clearCheck();
    const reason = info.reason || (!info.drafts ? "艾诺科建单未开放。" : "");
    el("Reason").hidden = !available || !reason || reason === record?.message;
    el("Reason").textContent = reason || "";
    el("Copy").classList.toggle("primary", !!record && (el("Draft").hidden || el("Draft").disabled));
  }
  function ruleChanged(version) {
    if (!saved || saved.rule.version === version) return;
    saved.reason = "上限规则已更新，请重新核算。";
    pending = undefined;
    if (dialog.open) dialog.close();
    actions(saved.data, saved);
  }

  function row(item) {
    return `<tr>
      <td>${esc(stamp(item.createdAt))}</td>
      <td><a href="#record-${esc(item.id)}">${esc(item.supplier)}</a></td>
      <td>${esc(money(item.target))}</td>
      <td>${esc(item.count)} 张</td>
      <td>${item.correctedBy ? "已更正" : (item.corrects ? "更正 · " : "") + badge(item.state, item.fromPP)}</td>
      <td>${esc(item.pp || "—")}</td>
    </tr>`;
  }
  async function list(token, before) {
    const more = el("More");
    more.disabled = true;
    error("");
    try {
      const result = await deskClient.records(before ? "?before=" + encodeURIComponent(before) : "");
      if (!isCurrent(token)) return;
      const rows = el("Records");
      rows.insertAdjacentHTML("beforeend", result.items.map(row).join(""));
      rows.closest("table").hidden = !rows.children.length;
      el("Empty").textContent = "还没有开票记录";
      el("Empty").hidden = !!rows.children.length;
      more.hidden = !result.more;
      more.textContent = "加载更多";
      more.onclick = () => list(token, result.items.at(-1)?.id);
    } catch {
      if (!isCurrent(token)) return;
      el("Empty").hidden = true;
      error("开票记录读取失败，请重试。");
      more.hidden = false;
      more.textContent = "重新加载";
      more.onclick = () => list(token, before);
    } finally {
      if (isCurrent(token)) more.disabled = false;
    }
  }

  function display(record) {
    saved = record;
    deskClient.savedPlan();
    const target = "#record-" + record.id;
    if (view !== target) {
      history.replaceState(null, "", target);
      view = target;
      reset();
    }
    const status = el("Status");
    const message = record.message || (record.state === "uncertain" ? "请先回查原单，勿重复生成。" : "");
    status.hidden = false;
    const related = record.correctedBy || record.corrects;
    status.innerHTML = `${record.correctedBy ? "已更正" : badge(record.state, record.fromPP)}
      ${related ? `<a href="#record-${esc(related)}">${record.correctedBy ? "查看更正记录" : "查看原记录"}</a>` : ""}
      ${record.pp ? `<strong>艾诺科单号 ${esc(record.pp)}</strong>` : ""}
      <span>${esc(stamp(record.createdAt))}</span>
      ${message ? `<span>${esc(message)}</span>` : ""}`;
    deskPlan.render(record.data, editor.rowHTML, true, record);
  }
  async function detail(token, id) {
    el("Status").hidden = false;
    el("Status").textContent = "正在读取开票记录…";
    try {
      const record = await deskClient.records("/" + id);
      if (isCurrent(token)) display(record);
    } catch (e) {
      if (!isCurrent(token)) return;
      el("Status").hidden = true;
      error(e.code ? e.message : "开票记录暂时不可用，请返回列表重试。");
    }
  }
  const isPP = () => !el("PPField").hidden;
  function source(pp) {
    el("Sheet").setAttribute("aria-pressed", String(!pp));
    el("Existing").setAttribute("aria-pressed", String(pp));
    el("PPField").hidden = el("PP").disabled = !pp;
    el("Drop").hidden = el("File").disabled = pp;
    el("PP").required = pp;
    if (pp) el("Run").textContent = "读取并核算";
    else deskPlan.resetFile();
  }
  function switchSource(pp) {
    if (!canEdit() || editor.calculating() || isPP() === pp || !deskClient.leavePlan()) return;
    reset();
    source(pp);
    if (pp) el("PP").focus();
  }
  el("Sheet").onclick = () => switchSource(false);
  el("Existing").onclick = () => switchSource(true);
  function invalidatePP() {
    if (!isPP()) return;
    deskPlan.clear();
    el("Groups").replaceChildren();
    el("Result").hidden = true;
  }
  el("PP").oninput = invalidatePP;
  el("Target").addEventListener("input", invalidatePP);

  async function lookup(target, choices, trial, displayResult, auto) {
    if (!canEdit() || !isPP()) return;
    const pp = el("PP").value.normalize("NFKC").trim().toUpperCase();
    if (!/^PP[0-9]{7}$/.test(pp)) return error("请填写 PP 和七位数字。");
    if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(target) || Number(target) <= 0 || (!auto && !choices))
      return error("请填写正数金额，最多两位小数。");
    el("PP").value = pp;
    lock(true, "正在读取本人草稿…");
    try {
      const revision = await deskClient.planConnection();
      if (!deskClient.active()) return;
      const result = await deskClient.records("/existing", {
        pp, target, choices, trial, version: deskClient.ruleVersion(),
      }, revision);
      if (!deskClient.active()) return;
      if (result.related) {
        deskClient.savedPlan();
        location.hash = "#record-" + result.related;
        return;
      }
      displayResult(result, auto);
    } catch (e) {
      if (deskClient.active()) error(e.message || "原单核算未完成。");
    } finally {
      if (deskClient.active()) lock(false);
    }
  }
  function reset() {
    source(false);
    deskPlan.clear();
    deskPlan.resetFile();
    editor.reset();
    deskClient.showRule();
    el("Groups").replaceChildren();
    el("Records").replaceChildren();
    el("Records").closest("table").hidden = true;
    el("Rules").open = false;
    el("Result").hidden = el("More").hidden = el("Status").hidden = true;
    el("Form").hidden = !editing();
    el("History").hidden = el("New").hidden = !!view;
    el("Back").hidden = !view;
    document.getElementById("pageTitle").textContent = !view ? "开票需求" : editing() ? "新建开票需求" : "开票详情";
    window.scrollTo(0, 0);
  }
  function route() {
    if (!deskClient.active()) return;
    const locationId = /^#record-([a-f0-9-]{36})$/.exec(location.hash)?.[1];
    const target = locationId || location.hash === "#new" ? location.hash : "";
    const url = (hash) => location.pathname + hash;
    if (target === view) return;
    if (working || editor.calculating() || (editing() && !deskClient.leavePlan())) {
      history.replaceState(null, "", url(view));
      return;
    }
    if (location.hash !== target) history.replaceState(null, "", url(target));
    view = target;
    saved = undefined;
    const token = ++generation;
    reset();
    if (locationId) return void detail(token, locationId);
    if (!editing()) {
      el("Empty").hidden = false;
      el("Empty").textContent = "正在读取开票记录…";
      void list(token);
    }
  }
  el("New").onclick = () => { location.hash = "#new"; };
  el("Back").onclick = () => {
    history.replaceState(null, "", location.pathname);
    route();
  };

  function lock(on, label) {
    if (on) clearCheck();
    working = on;
    el("Form").inert = el("Result").inert = on;
    el("Back").disabled = on;
    if (on) {
      error("");
      el("Status").hidden = false;
      el("Status").textContent = label;
    } else if (saved) {
      display(saved);
    } else {
      el("Status").hidden = true;
    }
  }

  // A trial has no confirmation token. Reuse the same file and cent amounts
  // to obtain a server-checked final preview before showing the payment dialog.
  const selection = (data) => JSON.stringify([
    data.supplier, data.buyer, data.ruleVersion, data.target, data.net, data.originalPP?.pp, data.originalPP?.current,
    data.groups.filter(g => g.selected).map(g => [
      g.id, g.purpose, g.lines.map(l => [l.id, l.value]),
    ]),
  ]);
  async function prepare(mode) {
    if (working || !current || dialog.open || (mode === "save" && saved)) return;
    const checking = mode === "check";
    if (checking && el("Precheck").hidden) return;
    lock(true, checking ? "正在检查待应付、同额付款单和建单权限…" : mode === "draft" ? "正在核对本人连接…" : "正在保存开票需求…");
    try {
      if (current.trial) {
        const trial = selection(current);
        await editor.recalculate();
        if (!deskClient.active() || !current) return;
        el("Result").inert = true;
        if (selection(current) !== trial) {
          error("重算结果有变化，请核对后重新确认。");
          return;
        }
      }
      if (!saved && !current.preview) {
        error("核算结果已失效，请重新核算。");
        return;
      }
      const snapshot = current;
      if (mode === "save") {
        saved = await deskClient.records("", { preview: snapshot.preview });
        return;
      }
      const info = saved || snapshot;
      if (!info.drafts || info.reason) return;
      if (checking) {
        const epoch = checkEpoch;
        const revision = await deskClient.planConnection(false);
        const valid = () => deskClient.active() && current === snapshot && epoch === checkEpoch && !info.reason;
        if (!valid()) return;
        const body = saved ? { id: saved.id } : { preview: snapshot.preview };
        const result = await deskClient.records("/check", body, revision);
        if (valid()) showCheck(result, info.sourceCount);
        return;
      }
      const revision = await deskClient.planConnection();
      if (!deskClient.active() || current !== snapshot || info.reason) return;
      pending = { snapshot, revision };
      const totals = new Map();
      for (const g of snapshot.groups.filter(g => g.selected)) {
        totals.set(g.purpose, (totals.get(g.purpose) || 0) + Number(g.sum.replace(".", "")));
      }
      const pp = snapshot.originalPP;
      el("PayTitle").textContent = pp ? "确认更新原草稿" : "确认生成付款单";
      el("Confirm").textContent = pp ? "确认更新原草稿" : "确认生成草稿";
      const fields = [
        ...(pp ? [["原付款单", pp.pp]] : []),
        ["付款主体", snapshot.buyer], ["收款供应商", snapshot.supplier],
        ...Array.from(totals, ([purpose, cents]) => [purpose, money((cents / 100).toFixed(2)) + " 元"]),
        ["待应付明细", info.sourceCount + " 行"],
        ...(pp ? [["原单金额", money(pp.current) + " 元"], ["已有调整", money(pp.adjusted) + " 元"],
          ["本次调整", money(pp.delta) + " 元"]] : []),
        ["净调整", money(snapshot.net) + " 元"],
        ["付款方式", pp && !pp.payment ? "未选择 → 电汇" : "电汇"], ["本次应付", money(snapshot.target) + " 元"],
      ];
      el("PayDetails").innerHTML = fields.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("");
      el("Consequence").textContent = pp
        ? (simulated ? "本机模拟更新。" : "") + "仅更新这张草稿的付款方式和分摊金额，保存后回查。不新建、不送审、不付款。"
        : simulated
        ? "本机模拟生成一张付款申请草稿，不占用真实待应付明细，不送审、不付款。"
        : "将在艾诺科合并生成一张付款申请草稿并占用所选待应付明细。仅保存草稿，不送审、不付款。";
      dialog.showModal();
    } catch (e) {
      if (!deskClient.active()) return;
      if (checking) error(e.code ? e.message : "建单前检查未完成，请核实连接后重试。");
      if (mode === "save") error(typeof e.code === "string" ? e.message : "保存结果不明，请先返回开票记录查看。");
    } finally {
      if (deskClient.active()) lock(false);
    }
  }
  el("Save").onclick = () => prepare("save");
  el("Precheck").onclick = () => prepare("check");
  el("Draft").onclick = () => prepare("draft");
  el("Cancel").onclick = () => dialog.close();
  dialog.onclose = () => { pending = undefined; };
  el("Confirm").onclick = async () => {
    if (!deskClient.active() || !pending || !dialog.open || working || pending.snapshot !== current) return;
    const { snapshot, revision } = pending;
    dialog.close();
    let failure = "", sent = false;
    const updating = !!snapshot.originalPP;
    lock(true, updating ? "正在保存并回查原草稿…" : "正在保存开票需求并生成付款单，请勿重复操作…");
    try {
      if (!saved) saved = await deskClient.records("", { preview: snapshot.preview });
      if (!deskClient.active() || current !== snapshot) return;
      if (saved.reason || !saved.drafts || !["saved", "rejected"].includes(saved.state)) return;
      if (selection(saved.data) !== selection(snapshot)) {
        failure = "记录与确认金额不一致，请重新核对。";
        return;
      }
      // Claim a single-use confirmation on the exact connection that opened
      // the dialog. Never reconnect or silently switch accounts during save.
      saved = await deskClient.records("/" + saved.id + "/confirm", {}, revision);
      if (!deskClient.active() || current !== snapshot || !saved.confirmation) return;
      sent = true;
      saved = await deskClient.records("/" + saved.id + (updating ? "/update" : "/draft"), {
        confirm: true, confirmation: saved.confirmation,
      }, revision);
    } catch (e) {
      if (!deskClient.active()) return;
      if (sent) {
        // Only consult the durable status after a lost response. Never
        // repeat the command or trust a potentially stale pre-dispatch view.
        const rejected = [400, 403, 404, 409].includes(e.httpStatus);
        const latest = await deskClient.records("/" + saved.id).catch(() => null);
        if (latest && (rejected || !["saved", "rejected"].includes(latest.state))) {
          saved = latest;
          if (rejected && ["saved", "rejected"].includes(latest.state)) failure = e.message;
        } else {
          saved = { ...saved, state: "uncertain", message: updating ? "未收到更新结果，请先回查原单。" : "未收到建单结果，请先回查原单。" };
        }
      } else if (typeof e.code === "string") failure = e.message;
      else failure = saved ? "无法核对建单权限，请稍后重试。" : "保存结果不明，请先返回开票记录查看。";
    } finally {
      if (deskClient.active()) {
        lock(false);
        if (failure) error(failure);
      }
    }
  };
  return { route, editing, canEdit, isPP, lookup, actions, clear, ruleChanged, bind: hooks => { editor = hooks; } };
})();
