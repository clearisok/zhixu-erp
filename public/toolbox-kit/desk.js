"use strict";
// Loaded before the pinned document UI on authenticated Next tool pages only.
window.deskClient = (() => {
  const data = document.documentElement.dataset;
  const actor = data.actor;
  const limited = data.limited === "true";
  const intranet = data.intranet === "true";
  const payment = data.payment === "true";
  const uploadWrites = data.uploadWrites === "true";
  const autoUploads = uploadWrites && data.autoUploads === "true";
  const reviewWrites = data.reviewWrites === "true";
  const reviewLimit = intranet ? "仅核对 · 生成草稿已暂停" : "本机验收 · 仅核对";
  const settings = "/system-settings/ainuoke-account";
  const account = "/api/v1/me/ainuoke-account";
  const endpoints = "/api/v1/toolbox/tasks/";
  const byId = (name) => document.getElementById(name);
  // The document engine reserves data-task for rows that open a job.
  let current = data.toolboxPage;
  let identityLost = false;
  let dirty = false;
  let checking;
  let connecting;
  let profile;
  // A settings change must not silently rebind an open confirmation dialog.
  let operationRevision;
  const notice = (message) => {
    if (identityLost) return;
    const node = byId("woNotice");
    node.hidden = !message;
    node.textContent = message;
  };
  const headers = { "X-Zhixu-Request": "1", "X-Zhixu-Current-User": actor };
  const options = { cache: "no-store", redirect: "error", credentials: "same-origin" };
  let planRule = data.planRule && JSON.parse(data.planRule);
  function showRule(rule = planRule) {
    const { version, exchangeRate, taxFactor, upliftFactor } = rule;
    byId("planFormula").textContent =
      `每项上限 = 同一报关项金额合计 × ${exchangeRate} × ${taxFactor} × ${upliftFactor}（向下取到分） · 规则版本 ${version}`;
  }
  function invalidatePlan() {
    window.deskPlan.clear();
    // Preserve edits and the settlement scope. Old caps and verdicts are no longer valid.
    for (const cap of byId("planGroups").querySelectorAll("[data-cap]")) cap.textContent = "待重算";
    if (!byId("planResult").hidden)
      byId("planNote").textContent = "上限规则已更新。已保留所选组和金额，请重新试算或核算。";
  }
  async function checkPlan() {
    if (!planRule || identityLost) return false;
    try {
      const r = await fetch("/api/v1/toolbox/plan-rule", { ...options, headers });
      if (identityLost) return false;
      if ([401, 403, 409].includes(r.status)) {
        clearIdentity();
        return false;
      }
      if (!r.ok) throw Error();
      const currentRule = await r.json();
      if (identityLost) return false;
      if (currentRule.version === planRule.version) {
        notice("");
        return true;
      }
      if (currentRule.version > planRule.version) {
        planRule = currentRule;
        if (!window.deskRecords.editing()) {
          window.deskRecords.ruleChanged(currentRule.version);
          return true;
        }
        showRule();
        invalidatePlan();
      }
    } catch {
      notice("无法核实开票上限，请重试。");
    }
    return false;
  }
  function acceptPlan(result) {
    if (identityLost) return false;
    if (result.ruleVersion !== planRule.version) {
      invalidatePlan();
      throw Error("核算结果的规则版本不一致，请刷新页面。");
    }
    return true;
  }
  function planDelta(line) {
    const cents = (s) => BigInt(s.replace(".", ""));
    const delta = cents(line.value) - cents(line.original);
    if (!delta) return "";
    const n = delta < 0n ? -delta : delta;
    return `<small data-verdict>调整 ${delta < 0n ? "−" : "+"}${n / 100n}.${String(n % 100n).padStart(2, "0")}</small>`;
  }

  function clearIdentity(reason = "账号或权限已变更，请返回工具箱重新打开。") {
    if (identityLost) return;
    identityLost = true;
    // The read-only PP page owns an AbortController and loads no upload runtime.
    if (payment) window.dispatchEvent(new Event("paymentinvalid"));
    else deskTransfer.abort();
    dirty = false;
    if (byId("planPayment")?.open) byId("planPayment").close();
    const home = document.createElement("a");
    home.href = "/toolbox";
    home.textContent = "← 返回 WeaveOps";
    const text = document.createElement("p");
    text.textContent = reason;
    document.body.replaceChildren(home, text);
    document.body.className = "wo-stale";
  }
  async function verify() {
    if (identityLost || document.hidden) return;
    try {
      const r = await fetch("/api/v1/toolbox", { ...options, headers });
      if (!r.ok || r.status === 204) return clearIdentity();
      const directory = await r.json();
      if (
        directory.userId !== actor ||
        !directory.entries.some((t) => t.id === current && t.site && t.state === "available")
      )
        return clearIdentity();
      if (current === "plan") await checkPlan();
      else await statusOnly();
    } catch {
      if (payment) window.dispatchEvent(new Event("paymentinvalid"));
      notice("暂时无法检查权限，请刷新页面。");
    }
  }
  function reflect(value) {
    if (identityLost) return value;
    // Keep the old revision pinned while the same enabled account is idle.
    // Its replacement must invalidate the form before any confirmation leaves.
    const idle = intranet && value?.state === "enabled" && value.revision === operationRevision;
    if (payment && operationRevision && (!value?.connected || value.revision !== operationRevision)) {
      operationRevision = undefined;
      window.dispatchEvent(new Event("paymentinvalid"));
    }
    if (operationRevision && ((!value?.connected && !idle) || value.revision !== operationRevision)) {
      clearIdentity("本人艾诺科连接已变化。请返回工具箱重新核对，已提交的单据请先回查。");
      return value;
    }
    const link = byId("woAccount");
    profile = value;
    const connected = !!value?.connected && value.state === "enabled";
    link.dataset.connected = String(connected);
    link.textContent = connected
      ? "艾诺科已连接"
      : {
          paused: "连接已暂停",
          blocked: "检查账号配置",
          empty: "配置艾诺科账号",
          enabled: "按需连接艾诺科",
        }[value?.state] || "艾诺科账号配置";
    link.title = "系统设置 · 艾诺科账号配置（新标签页）";
    if (!payment && status.connected !== connected) {
      status.connected = connected;
      window.dispatchEvent(new Event("deskstatus"));
    }
    return value;
  }
  async function readAccount(change) {
    const r = await fetch(account, {
      ...options,
      method: change ? "POST" : "GET",
      headers: { ...headers, "Content-Type": "application/json" },
      body: change ? JSON.stringify({ action: "connect", revision: change }) : undefined,
      signal: AbortSignal.timeout(21000),
    });
    const result = await r.json();
    if (r.status === 401 || result?.error?.code === "account_changed") clearIdentity();
    if (identityLost) throw Error("账号已切换");
    if (!r.ok) throw Error(result.error?.message || "暂时无法确认本人连接");
    return reflect(result);
  }
  function statusOnly() {
    if (!checking)
      checking = readAccount().finally(() => {
        checking = undefined;
      });
    return checking;
  }
  async function requireConnection(allowLogin = true) {
    if (identityLost) throw Error("账号已切换");
    const before = profile?.revision;
    let value = await statusOnly();
    if (identityLost) throw Error("本人连接已变化，请重新核对。");
    if (value.state !== "enabled")
      throw Error(
        value.state === "paused"
          ? "本人连接已暂停，请到系统设置中恢复。"
          : value.state === "blocked"
            ? "连接被拒绝，请到系统设置中检查账号。"
            : "请先在系统设置中配置本人的艾诺科账号。",
      );
    if (before && before !== value.revision) throw Error("账号配置已变化，请确认账号后重新操作。");
    if (!value.connected) {
      if (!allowLogin && (payment || !intranet)) throw Error("请先连接本人的艾诺科账号，再检查。");
      notice("正在连接本人的艾诺科账号…");
      if (connecting && connecting.revision !== value.revision)
        throw Error("账号配置已变化，请确认账号后重新操作。");
      connecting ??= {
        revision: value.revision,
        result: readAccount(value.revision).finally(() => { connecting = undefined; }),
      };
      value = await connecting.result;
    }
    if (!value.connected || identityLost) throw Error("本人连接未就绪，请到系统设置中检查账号。");
    if (payment || !limited || (current === "upload" && uploadWrites) || (current === "review" && reviewWrites))
      operationRevision = value.revision;
    notice("");
    return value.revision;
  }
  function connectionError(message) {
    if (identityLost) return;
    notice(message);
    const link = document.createElement("a");
    link.href = settings;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "去账号配置";
    byId("woNotice").append(" ", link);
  }
  async function records(suffix = "", body, revision) {
    if (identityLost) throw Error("账号已切换");
    const res = await fetch("/api/v1/toolbox/plan-records" + suffix, {
      ...options,
      method: body ? "POST" : "GET",
      headers: {
        ...headers,
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(revision ? { "X-Tool-Revision": revision } : {}),
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(["/draft", "/update"].some(s => suffix.endsWith(s)) ? 255000 : ["/check", "/existing"].includes(suffix) ? 200000 : 30000),
    });
    if (res.status === 401) clearIdentity();
    const value = await res.json();
    const code = value.error?.code;
    if (code === "toolbox_changed" || code === "toolbox_denied") clearIdentity();
    if (identityLost) throw Error("账号已切换");
    if (code === "plan_rule_conflict") await checkPlan();
    if (!res.ok) {
      const error = Error(value.error?.message || "无法读取开票记录，请稍后重试。");
      error.code = code;
      error.httpStatus = res.status;
      throw error;
    }
    return value;
  }
  async function request(path, init = {}, onBytes) {
    if (identityLost) throw Error("账号已切换");
    const h = new Headers(init.headers);
    for (const [key, value] of Object.entries(headers)) h.set(key, value);
    h.delete("X-Junto");
    if (path === "instructions") h.set("X-Plan-Version", String(planRule.version));
    const post = init.method === "POST";
    const personal =
      post && !/^(instructions|pause|batches\/[a-f0-9]{32}\/(abandon|stop|files\/))/.test(path);
    if (personal) {
      try {
        h.set("X-Tool-Revision", await requireConnection(path !== "payment/download"));
      } catch (e) {
        connectionError(e.message);
        throw e;
      }
    }
    const res = !payment && onBytes && post && /^batches\/[a-f0-9]{32}\/files\/[a-f0-9]{32}\?offset=\d{1,10}$/.test(path)
      ? await deskTransfer.post(endpoints + path, h, init.body, onBytes)
      : await fetch(endpoints + path, { ...options, ...init, headers: h });
    if (res.status === 401) clearIdentity();
    if (!res.ok) {
      const info = await res.json().catch(() => ({}));
      if (info.error?.code === "plan_rule_conflict") await checkPlan();
      if (info.error?.code === "toolbox_changed" || info.error?.code === "toolbox_denied")
        clearIdentity();
      const error = info.error?.message || info.error;
      const message = typeof error === "string" ? error : "操作未完成，请核对结果。";
      if (message.includes("本人连接")) connectionError(message);
      return Response.json({ error: message }, { status: res.status });
    }
    return res;
  }
  function pane() {
    return current === "upload" ? "" : current;
  }
  function route(showView, selectBatch, reset) {
    if (pane()) return showView(false, pane());
    if (location.hash === "#history") return reset();
    const batch = /^#batch-([a-f0-9]{32})$/.exec(location.hash);
    if (batch) return selectBatch(batch[1]);
    showView(false);
  }
  function show(all, section, batch) {
    if (section === "billing") return;
    if (section === "plan") return window.deskRecords.route();
    const hash = all ? "#history" : batch ? "#batch-" + batch : "";
    if (location.hash !== hash) history.replaceState(null, "", location.pathname + hash);
    if (!section && !all) byId("subtitle").textContent = intranet && !uploadWrites ? "站内上传已暂停，可继续导入和核对。" : "导入后先核对单据信息，仅显示本人的批次。";
    if (!reviewWrites && section === "review") byId("subtitle").textContent = "按实票核对跨月待应付。";
    if (all) byId("pageTitle").textContent = "我的单据";
    byId("pause").hidden = !all && !batch;
  }
  function switchTool(page) {
    if (identityLost || data.upload !== "true") return false;
    if (page === "review" && !byId("reviewUploaded")) return false;
    current = page;
    data.toolboxPage = page;
    history.replaceState(null, "", page === "upload" ? "/toolbox/upload" : data.invoicePath);
    for (const a of document.querySelectorAll(".wo-bar nav a")) {
      if (a.pathname === location.pathname) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
    document.title = (page === "upload" ? "发票与合同上传" : "收票对账") + " · WeaveOps";
    dirty = page === "review";
    return true;
  }
  // A recheck never reuses a previous upload confirmation. Ignore late responses
  // if the user navigated away, switched batches or signed out.
  const rechecking = new Set();
  function reportStatus(batch) {
    const button = byId("recheckBatch");
    const pending = rechecking.has(batch.id);
    button.disabled = pending || !batch.planned || !!batch.busy;
    button.textContent = pending ? "正在核对…" : "重新核对本批";
    if (pending) byId("uploadSelection").disabled = true;
  }
  function bindRecheck(selected, reload) {
    byId("recheckBatch").onclick = async () => {
      const batch = selected();
      if (identityLost || !batch?.planned || batch.busy || rechecking.has(batch.id)) return;
      const currentBatch = () => !identityLost && selected()?.id === batch.id;
      rechecking.add(batch.id);
      reportStatus(batch);
      try {
        const result = await api("batches/" + batch.id + "/recheck", {});
        if (currentBatch()) toast(result.queued
          ? "已加入 " + result.queued + " 份只读核对任务"
          : "本批暂无需要重新核对的单据");
      } catch (error) {
        if (currentBatch()) toast(error.message);
      } finally {
        rechecking.delete(batch.id);
        if (currentBatch()) {
          reportStatus(selected());
          await reload();
        }
      }
    };
  }

  function supplierComparison(job, escape) {
    const name = job.info.scan.suppliers?.join("、");
    const scan = "<div>扫描供方　" + (escape(name) || "待核实") + "</div>";
    const gap = job.supplier_gap;
    if (!gap) return scan;
    const master = Array.from(job.info.api.records[0]["供应商"]);
    const before = escape(master.slice(0, gap.index).join(""));
    const after = escape(master.slice(gap.index + 1).join(""));
    return '<div class="wo-supplier">' + scan + "<div>主单供方　" +
      before + "<mark>" + escape(master[gap.index]) + "</mark>" + after + "</div></div>";
  }

  function amounts(job, escape) {
    const values = job.amounts;
    if (job.kind !== "contract" || !values) return "";
    const unit = values.currency && !["RMB", "CNY"].includes(values.currency) ? " " + escape(values.currency) : "";
    const value = (number, missing) => number == null ? missing : escape(number) + unit;
    const different = values.delta != null && values.delta !== "0.00";
    return '<div class="wo-amounts">' +
      '<span>扫描件</span><b>' + value(values.scan, "未识别") + '</b>' +
      '<span>艾诺科</span><b>' + value(values.master, "未取得") + '</b>' +
      '<span title="扫描件减艾诺科">差额</span><b' + (different ? ' class="wo-difference"' : '') + '>' +
      value(values.delta, "无法比较") + '</b></div>';
  }

  function reviewBox(job, action, escape) {
    if (!uploadWrites) return "";
    if (job.batch_ready) return '<div id="reviewBox" class="note">核对通过，已在本批待上传清单中。</div>';
    if (job.reviewId) {
      return '<div id="reviewBox" class="note"><strong>已复核，等待本批统一确认</strong><p>' +
        escape(job.batch_reason) + '</p>' + action("contract-review", "撤销复核", "sub") + "</div>";
    }
    return '<div id="reviewBox" class="warning"><strong>' + escape(job.batch_reason) +
      '</strong><p>请核对合同编号、供方、金额、页码和签章。加入后需在本批确认上传。</p>' +
      action("contract-review", "复核通过，加入待上传", "primary") + "</div>";
  }

  async function stageContract(job, button) {
    if (identityLost || button.disabled || !uploadWrites) return;
    button.disabled = true;
    try {
      const result = await api("batches/" + job.batch_id + "/contract-review", {
        action: job.reviewId ? "remove" : "add",
        id: job.id, revision: job.revision, number: job.number, reviewId: job.reviewId,
      });
      if (identityLost || !button.isConnected) return;
      byId("modal").close();
      toast(result.pending ? "已加入待上传，尚未发送" : "已撤销复核");
    } catch (error) {
      if (button.isConnected) {
        byId("modal").querySelector(".err").textContent = error.message;
        button.disabled = false;
      }
    }
  }

  function ready() {
    if (payment) {
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden) void verify();
      });
      window.addEventListener("pageshow", e => {
        if (e.persisted) void verify();
      });
      void statusOnly().catch(() => reflect(null));
      return;
    }
    status.batch_enabled = true;
    if (planRule) showRule();
    if (!autoUploads || !reviewWrites) {
      if (!autoUploads) byId("autoSwitch").disabled = true;
      const limit = () => {
        if (uploadWrites && !autoUploads) byId("modeNote").textContent = "合同复核后加入待上传，由本人统一确认。";
        if (!uploadWrites) byId("modeNote").textContent = intranet ? "站内上传已暂停，原有记录保留。" : "本机验收不向艾诺科写入。";
        if (!reviewWrites) byId("reviewMode").textContent = reviewLimit;
      };
      limit();
      window.addEventListener("deskstatus", limit);
    }
    for (const name of ["planForm", "reviewForm"]) {
      for (const event of ["input", "change"])
        byId(name)?.addEventListener(event, () => {
          dirty = true;
        });
    }
    byId("reviewClear")?.addEventListener("click", () => {
      dirty = false;
    });
    window.addEventListener("drop", () => {
      if (pane() && (pane() !== "plan" || window.deskRecords.canEdit())) dirty = true;
    });
    window.addEventListener("beforeunload", (e) => {
      if (dirty && !identityLost) {
        e.preventDefault();
        e.returnValue = true;
      }
    });
    window.addEventListener("pageshow", (e) => {
      if (e.persisted) void verify();
    });
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) void verify();
    });
    if (current !== "plan")
      requestAnimationFrame(() => void statusOnly().catch(() => reflect(null)));
  }
  return {
    active: () => !identityLost,
    manualUpload: uploadWrites && !autoUploads,
    bindRecheck,
    reportStatus,
    supplierComparison,
    amounts,
    contractQueue: (job) => intranet && job.kind === "contract" && job.batch_review,
    reviewBox,
    stageContract,
    autoUploads,
    reviewWrites,
    reviewLimit,
    // The edge channel only accepts normal batch confirmations. Retain
    // history and verification, omitting the independent assistant's legacy actions.
    limitActions: (job) => {
      if (!intranet) return;
      job.repair_method = "";
      job.replacement_step = "";
      job.can_upload = false;
      job.single_trial = false;
    },
    checkPlan,
    acceptPlan,
    ruleVersion: () => planRule.version,
    showRule,
    records,
    planConnection: async (allowLogin = true) => {
      try {
        return await requireConnection(allowLogin);
      } catch (e) {
        connectionError(e.message);
        throw e;
      }
    },
    leavePlan: () => {
      if (dirty && !confirm("尚未保存开票需求，确定离开吗？")) return false;
      dirty = false;
      return true;
    },
    savedPlan: () => { dirty = false; },
    planDelta,
    request,
    pane,
    route,
    show,
    toUpload: () => switchTool("upload"),
    toReview: () => switchTool("review"),
    ready,
    queueVisible: () =>
      !identityLost &&
      current === "upload" &&
      (!byId("pause").hidden || location.hash === "#history"),
    connect: async (next) => {
      try {
        await requireConnection();
        if (next) await next();
      } catch (e) {
        connectionError(e.message);
      }
    },
  };
})();
