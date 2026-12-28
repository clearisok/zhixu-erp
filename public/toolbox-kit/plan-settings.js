"use strict";
(() => {
  const form = document.getElementById("planSettings");
  const fields = [...form.querySelectorAll("input")];
  const save = form.querySelector('[type="submit"]');
  const defaults = document.getElementById("ruleDefaults");
  const feedback = document.getElementById("ruleSaved");
  const error = document.getElementById("ruleError");
  const formula = document.getElementById("ruleFormula");
  const example = document.getElementById("ruleExample");
  const actor = document.documentElement.dataset.actor;
  let saved = JSON.parse(document.documentElement.dataset.planRule);
  let pending = false;
  const dirty = () => fields.some((f) => saved[f.name] !== f.value);
  function refresh() {
    feedback.textContent = error.textContent = "";
    for (const f of fields) {
      const amount = Number(f.value);
      const valid = /^(0|[1-9]\d{0,2})(\.\d{1,6})?$/.test(f.value) &&
        (f.name === "exchangeRate" ? amount > 0 : amount >= 1 && amount <= 2);
      f.setCustomValidity(valid ? "" : "请在标注范围内输入数字，最多六位小数。");
    }
    const valid = form.checkValidity();
    save.disabled = pending || !dirty() || !valid;
    if (!valid) {
      error.textContent = "请在标注范围内输入数字，最多六位小数。";
      formula.textContent = "每项上限 = 报关金额合计 × 折算汇率 × 含税系数 × 上浮系数";
      example.textContent = "";
      return;
    }
    formula.textContent = "每项上限 = 报关金额合计 × " + fields.map((f) => f.value).join(" × ");
    // Sample amount of 100, converted to cents. Truncate only the final product.
    const product = fields.reduce((n, f) => {
      const [whole, decimals = ""] = f.value.split(".");
      return n * BigInt(whole + decimals.padEnd(6, "0"));
    }, 10000n);
    const cap = product / (10n ** 18n);
    example.textContent = "报关金额合计为 100 时，上限为 " + (cap / 100n).toLocaleString("zh-CN") +
      "." + String(cap % 100n).padStart(2, "0") + " 元";
  }
  form.addEventListener("input", refresh);
  defaults.onclick = () => {
    for (const f of fields) f.value = f.dataset.default;
    refresh();
  };
  window.addEventListener("beforeunload", (e) => {
    if (dirty()) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (pending || !dirty() || !form.reportValidity()) return;
    const input = Object.fromEntries(fields.map((f) => [f.name, f.value]));
    pending = true;
    save.disabled = true;
    form.inert = true;
    feedback.textContent = "保存中…";
    error.textContent = "";
    try {
      const response = await fetch("/api/v1/toolbox/plan-rule", {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-Zhixu-Request": "1",
          "X-Zhixu-Current-User": actor,
        },
        body: JSON.stringify({ version: saved.version, ...input }),
      });
      const result = await response.json();
      if (!response.ok) {
        feedback.textContent = "";
        error.textContent = result.error?.message || "未能保存，请刷新后核对。";
        return;
      }
      saved = result;
      for (const f of fields) f.value = saved[f.name];
      document.getElementById("ruleVersion").textContent = "当前版本 " + saved.version;
      feedback.textContent = "已保存，新规则已生效。";
    } catch {
      feedback.textContent = "";
      error.textContent = "无法确认是否保存成功，请刷新核对当前版本。";
    } finally {
      pending = false;
      form.inert = false;
      save.disabled = !dirty();
    }
  });
  refresh();
})();
