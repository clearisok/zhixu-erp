"use strict";
// Next's browser-to-toolbox transfer only. No ERP actions or write grants.
window.deskTransfer = (() => {
  const active = new Set();
  const stalledAfter = 8000;
  const interrupted = () => Error("连接中断，尚未确认接收位置。");

  function post(path, headers, body, onBytes) {
    const url = new URL(path, location.origin);
    if (url.origin !== location.origin || !(body instanceof Blob)) throw interrupted();
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", url.href);
      xhr.timeout = 120000;
      headers.forEach((value, name) => xhr.setRequestHeader(name, value));
      xhr.upload.onprogress = event => {
        if (event.lengthComputable && event.total === body.size && active.has(xhr)) onBytes(event.loaded);
      };
      // Some browsers only report the upload load event for small requests.
      xhr.upload.onload = () => { if (active.has(xhr)) onBytes(body.size); };
      xhr.onabort = xhr.onerror = xhr.ontimeout = () => reject(interrupted());
      xhr.onload = () => {
        if (xhr.responseURL !== url.href || !xhr.status) return reject(interrupted());
        resolve(new Response(xhr.responseText || null, { status: xhr.status }));
      };
      xhr.onloadend = () => active.delete(xhr);
      active.add(xhr);
      try {
        xhr.send(body);
      } catch (error) {
        active.delete(xhr);
        reject(error);
      }
    });
  }

  function begin(tx, data) {
    if ((tx.id && tx.id !== data.id) || !Number.isSafeInteger(data.chunk) || data.chunk < 1 ||
        !Array.isArray(data.files) || data.files.length !== tx.files.length ||
        data.files.some((item, i) => item.pos !== i || item.size !== tx.files[i].size ||
          !Number.isSafeInteger(item.received) || item.received < 0 || item.received > item.size))
      throw Error("接收清单已变化，请查看原批次。");
    tx.id = data.id;
    tx.chunk = data.chunk;
    tx.parts = new Map();
    // The manifest is authoritative on initial selection and manual resume.
    const accepted = data.files.filter(item => item.status !== "error" && item.status !== "skipped");
    tx.total = accepted.reduce((sum, item) => sum + item.size, 0);
    tx.done = accepted.reduce((sum, item) => sum + item.received, 0);
    tx.count = accepted.filter(item => item.received === item.size).length;
    tx.accepted = accepted.length;
  }

  function finish(tx) {
    clearTimeout(tx.timer);
    if (tx.done !== tx.total || tx.count !== tx.accepted) throw interrupted();
  }

  // A lost response may already have committed this part. Read the original
  // entry before sending more data. Never guess an offset on a failed lookup.
  async function receipt(tx, item, api, attempt) {
    for (let n = attempt; n <= 3 && deskClient.active(); n++) {
      await new Promise(resolve => setTimeout(resolve, 450 * n * n));
      let batch;
      try {
        batch = await api("batches/" + tx.id + "?files=1");
      } catch {
        continue;
      }
      const found = batch.entries?.find(row => row.id === item.id && !row.parent);
      if (batch.id === tx.id && found?.pos === item.pos && found.size === item.size) return found;
      break;
    }
    throw interrupted();
  }

  async function send(tx, item, file, api, render) {
    let attempts = 0;
    while (item.status === "open" && deskClient.active()) {
      const pos = item.received;
      const body = file.slice(pos, pos + tx.chunk);
      const part = { loaded: 0, length: body.size, checking: false };
      tx.parts.set(item.id, part);
      render(tx);
      let result;
      try {
        let response;
        try {
          response = await deskClient.request("batches/" + tx.id + "/files/" + item.id + "?offset=" + pos,
            { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body },
            loaded => {
              if (tx.parts.get(item.id) !== part || loaded <= part.loaded || loaded > part.length) return;
              part.loaded = loaded;
              render(tx);
            });
          result = await response.json();
          if (response.status >= 500) throw interrupted();
        } catch {
          if (!deskClient.active() || ++attempts > 3) throw interrupted();
          part.checking = true;
          render(tx);
          result = await receipt(tx, item, api, attempts);
          if (result.status === "open" && result.received === pos) continue;
          response = null;
        }
        if ((response && !response.ok) || result.error) throw Error(result.error || "传输失败");
        if (!result.status || !Number.isSafeInteger(result.received) || result.received <= pos ||
            result.received > pos + body.size || (result.status === "open") !== (result.received < item.size))
          throw Error(result.note || "接收进度异常，请查看文件清单。");
        tx.done += result.received - pos;
        item.received = result.received;
        item.status = result.status;
        if (item.received === item.size) tx.count++;
        attempts = 0;
      } finally {
        tx.parts.delete(item.id);
        render(tx);
      }
    }
  }

  function bytes(value) {
    if (value < 1024) return value + " B";
    if (value < 1048576) return Math.floor(value / 1024) + " KB";
    return (Math.floor(100 * value / 1048576) / 100).toFixed(2) + " MB";
  }

  function view(tx, esc, render, slow = false) {
    clearTimeout(tx.timer);
    if (tx.error) {
      return '<div class="transferHead"><strong>传输中断</strong><span>' + esc(tx.error) +
        '</span><div class="group"><button id="retryTransfer">继续传输</button>' +
        '<button class="sub" id="cancelTransfer">结束接收</button></div></div>';
    }
    if (!slow) tx.timer = setTimeout(() => render(tx, true), stalledAfter);
    const parts = [...(tx.parts?.values() || [])];
    const checking = parts.some(part => part.checking);
    const sent = tx.parts ? tx.done + parts.reduce((sum, part) => sum + part.loaded, 0) : 0;
    const waiting = parts.length && parts.every(part => part.loaded === part.length);
    const title = checking ? "正在核对接收位置" : !sent ? "正在准备上传" :
      waiting ? "等待 WeaveOps 确认接收" : "正在传到 WeaveOps";
    const head = '<div class="transferHead"><strong role="status">' + title + '</strong>';
    if (!sent) {
      const hint = checking ? "确认前不会重传" : !tx.parts ? "正在检查连接和准备批次" : "等待浏览器发送文件";
      return head + '<span>' + hint + (slow ? "，请检查网络，勿重复导入" : "") + "</span></div>";
    }
    const percent = Math.floor(sent * 100 / tx.total);
    const confirmed = tx.done ? "已确认接收 " + bytes(tx.done) : "尚未确认接收";
    const hint = slow ? (checking || waiting ? "仍在等待接收回执，请勿重复导入" : "发送暂无进展，请检查网络连接") : "传输期间请勿关闭本页";
    return head + '<span>浏览器已发送 ' + bytes(sent) + " / " + bytes(tx.total) + " · " + percent + "%</span></div>" +
      '<progress aria-label="浏览器已发送" max="' + tx.total + '" value="' + sent + '"></progress>' +
      '<div class="transferHead"><span>WeaveOps ' + confirmed + " · " + tx.count + " / " + tx.accepted +
      ' 个文件</span><span>' + hint + "</span></div>";
  }

  return { post, begin, send, view, finish, abort: () => active.forEach(xhr => xhr.abort()) };
})();
