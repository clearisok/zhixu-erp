"use strict";
// Loaded before the pinned document UI on authenticated Next tool pages only.
window.deskClient = (() => {
  const data = document.documentElement.dataset;
  const actor = data.actor;
  const limited = data.limited === "true";
  const intranet = data.intranet === "true";
  const settings = "/system-settings/ainuoke-account";
  const account = "/api/v1/me/ainuoke-account";
  const endpoints = "/api/v1/toolbox/tasks/";
  const byId = (name) => document.getElementById(name);
  // The document engine reserves data-task for rows that open a job.
  let current = data.toolboxPage;
  let identityLost = false;
  let dirty = false;
  let checking;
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

  function clearIdentity(reason = "账号或权限已变更，请返回工具箱重新打开。") {
    if (identityLost) return;
    identityLost = true;
    dirty = false;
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
      if (current !== "plan") await statusOnly();
    } catch {
      notice("暂时无法检查权限，请刷新页面。");
    }
  }
  function reflect(value) {
    if (identityLost) return value;
    if (operationRevision && (!value?.connected || value.revision !== operationRevision)) {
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
    if (status.connected !== connected) {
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
  async function requireConnection() {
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
      notice("正在连接本人的艾诺科账号…");
      value = await readAccount(value.revision);
    }
    if (!value.connected || identityLost) throw Error("本人连接未就绪，请到系统设置中检查账号。");
    if (!limited) operationRevision = value.revision;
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
  async function request(path, init = {}) {
    if (identityLost) throw Error("账号已切换");
    const h = new Headers(init.headers);
    for (const [key, value] of Object.entries(headers)) h.set(key, value);
    h.delete("X-Junto");
    const post = init.method === "POST";
    const personal =
      post && !/^(instructions|pause|batches\/[a-f0-9]{32}\/(abandon|stop|files\/))/.test(path);
    if (personal) {
      try {
        h.set("X-Tool-Revision", await requireConnection());
      } catch (e) {
        connectionError(e.message);
        throw e;
      }
    }
    const res = await fetch(endpoints + path, { ...options, ...init, headers: h });
    if (res.status === 401) clearIdentity();
    if (!res.ok) {
      const info = await res.json().catch(() => ({}));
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
    const hash = all ? "#history" : batch ? "#batch-" + batch : "";
    if (location.hash !== hash) history.replaceState(null, "", location.pathname + hash);
    if (!section && !all) byId("subtitle").textContent = intranet ? "站内上传已暂停，可继续导入和核对。" : "导入后先核对单据信息，仅显示本人的批次。";
    if (limited && section === "review") byId("subtitle").textContent = "按实票核对跨月待应付。";
    if (all) byId("pageTitle").textContent = "我的单据";
    byId("pause").hidden = !all && !batch;
  }
  function toUpload() {
    if (data.upload !== "true") return false;
    current = "upload";
    data.toolboxPage = "upload";
    history.replaceState(null, "", "/toolbox/upload");
    for (const a of document.querySelectorAll(".wo-bar nav a")) {
      if (a.pathname === location.pathname) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
    document.title = "发票与合同上传 · WeaveOps";
    dirty = false;
    return true;
  }
  function ready() {
    status.batch_enabled = true;
    if (limited) {
      byId("autoSwitch").disabled = true;
      const limit = () => {
        byId("modeNote").textContent = intranet ? "站内上传已暂停，原有记录保留。" : "本机验收不向艾诺科写入。";
        byId("reviewMode").textContent = intranet ? "仅核对 · 生成草稿已暂停" : "本机验收 · 仅核对";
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
      if (pane()) dirty = true;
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
    request,
    pane,
    route,
    show,
    toUpload,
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
