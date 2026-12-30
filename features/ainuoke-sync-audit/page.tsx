"use client";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AppShell, PageContainer, PageHeader, Card, Button, Drawer, Modal } from "@/components/foundation";
import { useServerSession } from "@/features/server-auth";
import { auditStatus, auditTypes, type AuditResult, type AuditBatch, type AuditTable } from "./model";
import "./sync-audit.css";
const time = (s: string | null | undefined) =>
  s && Number.isFinite(Date.parse(s))
    ? new Date(s).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })
    : "不可获取";
const num = (n: number | null) => (n === null ? "未知" : n.toLocaleString("zh-CN"));
const duration = (b: AuditBatch) =>
  b.started_at && b.finished_at
    ? ((Date.parse(b.finished_at) - Date.parse(b.started_at)) / 1000).toFixed(1) + " 秒"
    : b.status === "running"
      ? "执行中"
      : "不可获取";
const empty = { start: "", end: "", report: "", status: "", type: "", batch: "", contract: "" };
const fieldNames = {
  start: "开始日期",
  end: "结束日期",
  report: "数据表",
  status: "状态",
  type: "类型",
  batch: "批次 ID",
  contract: "合同号 / 工厂款号",
};
type Filters = typeof empty;
const filterKeys = Object.keys(fieldNames) as (keyof Filters)[];
// Match parseAuditQuery. In particular, contract substrings are case sensitive.
const normalize = (values: Filters) => ({
  ...values,
  report: values.report.trim(),
  batch: values.batch.trim(),
  contract: values.contract.trim(),
});
function filterProblem(values: Filters) {
  for (const field of ["start", "end"] as const) {
    if (values[field] && !/^\d{4}-\d{2}-\d{2}$/.test(values[field]))
      return { field, message: fieldNames[field] + "请使用四位年份。" };
  }
  if (values.start && values.end && values.start > values.end)
    return { field: "end" as const, message: "结束日期不能早于开始日期。" };
  for (const field of ["report", "batch", "contract"] as const) {
    const max = field === "batch" ? 40 : 80;
    if (values[field].length > max)
      return { field, message: fieldNames[field] + "最多 " + max + " 个字符。" };
    if (Array.from(values[field]).some((ch) => ch.charCodeAt(0) < 32))
      return { field, message: "请移除" + fieldNames[field] + "中的制表符或其他控制字符。" };
  }
}
function describe(values: Filters) {
  return (
    filterKeys
      .filter((key) => values[key])
      .map((key) => {
        const value = values[key];
        return (
          fieldNames[key] +
          " " +
          (key === "type" ? auditTypes[value] : key === "status" ? auditStatus[value] : value)
        );
      })
      .join("、") || "全部记录"
  );
}
async function exportFailure(response: Response) {
  if (response.status !== 413) return "导出失败（HTTP " + response.status + "）";
  const body = await response.json().catch(() => null);
  const message = String(body?.error?.message ?? "");
  if (message.includes("50000")) return "明细超过 50000 条表记录，请缩小日期或报表范围后再导出。";
  if (message.includes("10000")) return "匹配批次超过 10000 批，请缩小日期或报表范围后再导出。";
  return "导出范围过大，请缩小条件后重试（最多 10000 批次、50000 条表记录）。";
}

// Only visible, overflowing tables need an extra keyboard stop. Recheck when
// a disclosure opens, including inside the shared drawer's focus loop.
function Ledger({
  name,
  children,
  className = "",
}: {
  name: string;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const disclosure = el.closest("details");
    const update = () => {
      el.tabIndex =
        (!disclosure || disclosure.open) &&
        (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
          ? 0
          : -1;
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    disclosure?.addEventListener("toggle", update);
    return () => {
      observer.disconnect();
      disclosure?.removeEventListener("toggle", update);
    };
  }, []);
  return (
    <div className={"asa-ledger " + className} ref={ref} role="region" aria-label={name}>
      {children}
    </div>
  );
}
type Control = AuditResult["overview"]["controls"][number];
function controlLabel(control: Control) {
  if (control.enabled === false) return "管理员已停用";
  if (control.enabled === true) {
    if (control.pausedReason === null) return "同步已启用";
    if (typeof control.pausedReason === "string" && control.pausedReason.trim()) return "同步已暂停";
  }
  return "当前状态无法确认";
}
function ControlStatus({ controls }: { controls: Control[] }) {
  if (!Array.isArray(controls) || !controls.length)
    return (
      <div className="asa-control" role="status">
        同步设置 · 当前状态无法确认
      </div>
    );
  return (
    <>
      {controls.map((c) => (
        <div key={c.sourceKey} className={c.pausedReason ? "asa-notice" : "asa-control"}>
          <strong>同步设置 · {controlLabel(c)}</strong>
          {controls.length > 1 && <span>{c.sourceKey}</span>}
          {c.pausedReason && <span>{c.pausedReason}</span>}
          <span>最近心跳 {time(c.heartbeatAt)}</span>
          {c.retryAt && <span>计划重试 {time(c.retryAt)}</span>}
        </div>
      ))}
    </>
  );
}
export function AinuokeSyncAuditPage() {
  const session = useServerSession(),
    allowed = session.hasPermission("ainuoke.view") && session.hasPermission("audit_log.view");
  return (
    <AppShell title="艾诺科同步记录">
      <PageContainer>
        <div className="asa-workspace">
          <PageHeader title="艾诺科同步记录" />
          {allowed ? <AuditLedger /> : <Card>暂无查看同步审计记录的权限。</Card>}
        </div>
      </PageContainer>
    </AppShell>
  );
}
// Safari skips plain buttons in reverse Tab order with its default settings.
// Opt in only the close controls belonging to this page's two portals.
function includeCloseButton(node: HTMLElement | null) {
  const close = node?.closest('[role="dialog"]')?.querySelector<HTMLButtonElement>("header > button");
  if (close) close.tabIndex = 0;
}
function AuditLedger() {
  const feedbackId = useId();
  const pager = useRef<HTMLDivElement>(null);
  const [filters, setFilters] = useState(empty),
    [applied, setApplied] = useState(empty),
    [offset, setOffset] = useState(0),
    [loaded, setResult] = useState<AuditResult | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(true),
    [selection, setSelection] = useState<string | null>(null),
    [refresh, setRefresh] = useState(0),
    [view, setView] = useState<"tables" | "batches">("tables");
  const result = busy ? null : loaded;
  const selected = result?.rows.find((row) => row.id === selection);
  const form = useRef<HTMLFormElement>(null);
  const focusAfter = useRef<{ selector: string; origin: Element | null } | null>(null);
  const download = useRef<AbortController | null>(null);
  const composing = useRef(false);
  const [exporting, setExporting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [downloadNote, setDownloadNote] = useState("");
  const draft = normalize(filters);
  const dirty = filterKeys.some((key) => draft[key] !== applied[key]);
  const problem = filterProblem(draft);
  function fieldFeedback(field: keyof Filters) {
    const invalid = problem?.field === field;
    return {
      "aria-invalid": invalid || undefined,
      "aria-describedby": invalid || (field === "contract" && dirty) ? feedbackId : undefined,
    };
  }
  const canExport = !!result && result.total > 0 && !dirty && !exporting;
  const count = result ? `共 ${result.total} 批次` : "";
  const range = !result
    ? ""
    : !result.total
      ? "当前条件下无记录，共 0 批次。"
      : count +
        "。" +
        (result.rows.length === 0
          ? "本页无记录。"
          : result.rows.length === 1
            ? `当前第 ${offset + 1} 批。`
            : `当前第 ${offset + 1} 至 ${offset + result.rows.length} 批。`);
  const feedback = dirty
    ? (problem?.message ?? "筛选待应用，请查询后导出。") + (result ? "当前结果按「" + describe(applied) + "」显示。" : "")
    : downloadNote;
  const exportScope = `共 ${result?.total ?? 0} 批，${describe(applied)}，包含所有分页，可能包含同批次的其他合同。`;
  const stopDownload = useCallback(() => {
    download.current?.abort();
    download.current = null;
    setExporting(false);
    setDownloadNote("");
    setConfirmOpen(false);
  }, []);
  useEffect(() => () => download.current?.abort(), []);
  function edit(next: Filters) {
    stopDownload();
    setFilters(next);
    if (result) setError("");
  }
  function begin(selector: string) {
    focusAfter.current = { selector, origin: document.activeElement };
    stopDownload();
    setBusy(true);
    setError("");
  }
  function apply(next: Filters, selector: string) {
    if (busy) return;
    const normalized = normalize(next);
    const invalid = filterProblem(normalized);
    if (invalid) {
      form.current?.querySelector<HTMLInputElement>(`input[name="${invalid.field}"]`)?.focus();
      return;
    }
    begin(selector);
    setFilters(next);
    setOffset(0);
    setApplied(normalized);
  }
  function refreshRecords() {
    begin('[data-audit="refresh"]');
    setRefresh((n) => n + 1);
  }
  function turnPage(delta: number) {
    begin(delta > 0 ? '[data-audit="next"]' : '[data-audit="prev"]');
    setOffset((n) => Math.max(0, n + delta));
  }
  useLayoutEffect(() => {
    if (busy || exporting || !focusAfter.current) return;
    const { selector, origin } = focusAfter.current;
    focusAfter.current = null;
    if (document.activeElement !== document.body && document.activeElement !== origin) return;
    const root = form.current?.closest(".asa-workspace");
    const target =
      root?.querySelector<HTMLElement>(selector + ":not(:disabled)") ??
      root?.querySelector<HTMLElement>('[data-audit="retry"]') ??
      (selector.includes("prev") || selector.includes("next")
        ? root?.querySelector<HTMLElement>(".asa-pagination button:enabled")
        : null) ??
      form.current?.querySelector<HTMLElement>('[data-audit="query"]');
    if (target && document.activeElement !== target) target.focus();
  }, [busy, exporting]);

  const query = useCallback(
    () => new URLSearchParams({ ...applied, offset: String(offset), limit: "25" }).toString(),
    [applied, offset],
  );
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/v1/ainuoke-sync-audit?" + query(), {
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (response.status === 401 || response.status === 403)
          throw Error("登录或权限已变更，无法查看同步记录");
        if (!response.ok) throw Error("同步记录读取失败（HTTP " + response.status + "）");
        return (await response.json()) as AuditResult;
      })
      .then((value) => {
        if (controller.signal.aborted) return;
        setResult(value);
        setSelection(null);
        setError("");
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        setResult(null);
        setSelection(null);
        setError(e instanceof Error ? e.message : "读取失败");
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [query, refresh]);
  async function exportExcel() {
    if (!canExport || !confirmOpen || download.current) return;
    const request = new AbortController();
    download.current = request;
    setConfirmOpen(false);
    focusAfter.current = { selector: '[data-audit="export"]', origin: document.activeElement };
    setExporting(true);
    setDownloadNote("");
    setError("");
    try {
      const response = await fetch("/api/v1/ainuoke-sync-audit/export?" + query(), {
        credentials: "same-origin",
        signal: request.signal,
      });
      if (request.signal.aborted) return;
      if (response.status === 401 || response.status === 403) {
        setResult(null);
        setSelection(null);
        throw Error("登录或权限已变更，无法查看同步记录");
      }
      if (!response.ok) throw Error(await exportFailure(response));
      const file = await response.blob();
      if (request.signal.aborted) return;
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = "艾诺科同步记录.xlsx";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDownloadNote("已发起下载");
    } catch (e) {
      if (!request.signal.aborted) setError(e instanceof Error ? e.message : "导出失败");
    } finally {
      if (download.current === request) {
        download.current = null;
        setExporting(false);
      }
    }
  }

  const tableRows = (tables: AuditTable[]) =>
    tables.map((t) => (
      <tr key={t.id}>
        <td>
          <strong>{t.source_name}</strong>
          <small>
            {t.report_id}
            {t.contract_no ? " · " + t.contract_no : ""}
          </small>
        </td>
        <td>{num(t.fetched_count)}</td>
        <td>{num(t.inserted_count)}</td>
        <td>{num(t.updated_count)}</td>
        <td>{num(t.unchanged_count)}</td>
        <td>{num(t.failed_count)}</td>
        <td>
          <span className={"asa-state asa-" + t.status}>{auditStatus[t.status] ?? t.status}</span>
        </td>
        <td>{time(t.read_started_at)}</td>
        <td>{time(t.read_completed_at)}</td>
        <td>{time(t.write_completed_at)}</td>
        <td>{t.error_code ?? "—"}</td>
      </tr>
    ));
  const visibleTables =
    result?.rows.flatMap((batch) =>
      batch.tables
        .filter(
          (t) =>
            (!applied.report ||
              t.report_id.includes(applied.report) ||
              t.source_name.includes(applied.report)) &&
            (!applied.status ||
              t.status === applied.status ||
              (applied.status === "running" && ["reading", "acquired", "write_pending"].includes(t.status)) ||
              (applied.status === "interrupted" && batch.status === "interrupted")),
        )
        .map((table) => ({ batch, table })),
    ) ?? [];
  return (
    <>
      {result && <ControlStatus controls={result.overview.controls} />}
      {result && (
        <div className="asa-snapshots">
          <span>
            业务副本时间 <strong>{time(result.edition?.weaveopsAt)}</strong>
          </span>
          <span>
            GPS 快照时间 <strong>{time(result.edition?.gpsAt)}</strong>
          </span>
          <span>
            最近成功提交 <strong>{time(result.overview.lastSuccessAt)}</strong>
          </span>
        </div>
      )}
      <div className="asa-summary">
        {result &&
          [
            ["最近同步尝试", time(result.overview.lastAttemptAt)],
            ["今日批次", result.overview.todayBatches],
            ["今日成功表记录", result.overview.todaySuccessTables],
            ["今日失败表记录", result.overview.todayFailedTables],
            ["待重试任务", result.overview.retryTasks],
            [
              "待补齐记录",
              result.overview.pendingRecords === null ? "未取得完整数量" : result.overview.pendingRecords,
            ],
            ["待处理任务", result.overview.pendingTasks],
          ].map(([label, value]) => (
            <Card key={label}>
              <small>{label}</small>
              <strong>{value}</strong>
            </Card>
          ))}
      </div>
      <Card>
        <form
          ref={form}
          className="asa-filters"
          aria-label="筛选同步记录"
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onSubmit={(e) => {
            e.preventDefault();
            if (composing.current) return;
            const input = document.activeElement;
            apply(
              filters,
              input instanceof HTMLInputElement && input.name
                ? 'input[name="' + input.name + '"]'
                : '[data-audit="query"]',
            );
          }}
        >
          <label>
            同步开始日期（北京时间）
            <input
              name="start"
              tabIndex={0}
              type="date"
              {...fieldFeedback("start")}
              value={filters.start}
              onChange={(e) => edit({ ...filters, start: e.target.value })}
            />
          </label>
          <label>
            结束日期
            <input
              name="end"
              tabIndex={0}
              type="date"
              {...fieldFeedback("end")}
              value={filters.end}
              onChange={(e) => edit({ ...filters, end: e.target.value })}
            />
          </label>
          <label>
            数据表
            <input
              name="report"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="search"
              aria-label="数据表名称或报表ID"
              placeholder="名称或报表ID"
              {...fieldFeedback("report")}
              value={filters.report}
              onChange={(e) => edit({ ...filters, report: e.target.value })}
            />
          </label>
          <label>
            状态
            <select
              tabIndex={0}
              value={filters.status}
              onChange={(e) => edit({ ...filters, status: e.target.value })}
            >
              <option value="">全部状态</option>
              {["running", "success", "partial", "failed", "interrupted", "replayed"].map((k) => (
                <option key={k} value={k}>
                  {auditStatus[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="asa-type-filter">
            类型
            <select
              tabIndex={0}
              value={filters.type}
              onChange={(e) => edit({ ...filters, type: e.target.value })}
            >
              <option value="">全部类型</option>
              {Object.entries(auditTypes).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            批次 ID
            <input
              name="batch"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="search"
              {...fieldFeedback("batch")}
              value={filters.batch}
              onChange={(e) => edit({ ...filters, batch: e.target.value })}
            />
          </label>
          <label>
            合同号 / 工厂款号
            <input
              name="contract"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="search"
              {...fieldFeedback("contract")}
              value={filters.contract}
              onChange={(e) => edit({ ...filters, contract: e.target.value })}
            />
          </label>
          <div className="asa-actions">
            {/* Safari caches the disabled AX state of the implicit submit button after Enter. */}
            <Button
              key={busy ? "reading" : "ready"}
              tabIndex={0}
              type="submit"
              data-audit="query"
              disabled={busy}
              aria-label={result && !dirty ? "查询，" + count : undefined}
            >
              查询
            </Button>
            <Button
              tabIndex={0}
              variant="secondary"
              disabled={busy}
              onClick={() => apply(empty, 'input[name="contract"]')}
            >
              清除
            </Button>
            <Button
              tabIndex={0}
              data-audit="failed"
              variant="secondary"
              disabled={busy}
              aria-pressed={applied.status === "failed"}
              aria-label={result && applied.status === "failed" ? "仅失败，" + count : undefined}
              onClick={() =>
                apply(
                  { ...filters, status: applied.status === "failed" ? "" : "failed" },
                  '[data-audit="failed"]',
                )
              }
            >
              仅失败
            </Button>
            <Button
              tabIndex={0}
              variant="secondary"
              data-audit="refresh"
              onClick={refreshRecords}
              disabled={busy}
            >
              更新记录
            </Button>
            <Button
              tabIndex={0}
              variant="secondary"
              data-audit="export"
              aria-haspopup="dialog"
              onClick={(e) => {
                e.currentTarget.focus();
                setConfirmOpen(true);
              }}
              disabled={!canExport}
            >
              {exporting ? "正在导出…" : "导出 Excel"}
            </Button>
          </div>
          <div
            id={feedbackId}
            className={feedback ? "asa-feedback" : "sr-only"}
            role="status"
            aria-live="polite"
            aria-atomic="true"
            aria-busy={busy}
          >
            {feedback || (busy ? "正在读取同步记录…" : error ? "" : range)}
          </div>
        </form>
      </Card>
      <Modal
        open={confirmOpen && canExport}
        className="asa-export"
        title="导出同步记录"
        onClose={() => setConfirmOpen(false)}
        description={"将导出全部匹配批次的完整明细，可能包含同批次的其他合同。"}
        footer={
          <>
            <Button tabIndex={0} variant="secondary" onClick={() => setConfirmOpen(false)}>
              取消
            </Button>
            <Button tabIndex={0} aria-label={"确认导出，" + exportScope} onClick={() => void exportExcel()}>
              确认导出
            </Button>
          </>
        }
      >
        <dl ref={includeCloseButton}>
          <dt>已应用条件</dt>
          <dd>{describe(applied)}</dd>
          <dt>本次查询</dt>
          <dd>共 {result?.total} 个批次，包含所有分页</dd>
        </dl>
      </Modal>
      {error && (
        <div role="alert" className="asa-notice">
          {error}
          {!result && !busy && (
            <Button tabIndex={0} data-audit="retry" onClick={refreshRecords}>
              重新读取记录
            </Button>
          )}
        </div>
      )}
      {busy && (
        <Card>
          <p className="asa-empty">正在读取同步记录…</p>
        </Card>
      )}
      {result && (
        <>
          <div className="asa-view-switch" role="group" aria-label="同步记录视图">
            <Button
              tabIndex={0}
              variant="secondary"
              aria-pressed={view === "tables"}
              onClick={() => setView("tables")}
            >
              数据表记录
            </Button>
            <Button
              tabIndex={0}
              variant="secondary"
              aria-pressed={view === "batches"}
              onClick={() => setView("batches")}
            >
              同步批次
            </Button>
            <small>概览为当前及今日统计，列表按任务开始时间筛选，按批次分页。</small>
          </div>
          <Card>
            {(offset > 0 || offset + 25 < result.total) && (
              <Button
                type="button"
                tabIndex={0}
                variant="secondary"
                className="asa-skip-rows"
                aria-label={"跳到分页，" + range}
                onClick={() => pager.current?.querySelector<HTMLButtonElement>("button:enabled")?.focus()}
              >
                跳到分页
              </Button>
            )}
            {result.rows.length === 0 ? (
              <p className="asa-empty">当前条件下无记录</p>
            ) : view === "tables" ? (
              <Ledger key="reports" className="asa-list asa-table-view" name="数据表记录">
                <table className="asa-report-table" aria-label={"数据表记录，" + range}>
                  <thead>
                    <tr>
                      <th>数据表 / 报表ID</th>
                      <th>同步批次 / 类型</th>
                      <th>开始读取</th>
                      <th>获取完成</th>
                      <th>提交确认</th>
                      <th>获取记录</th>
                      <th>新增</th>
                      <th>更新</th>
                      <th>未变化</th>
                      <th>失败</th>
                      <th>状态</th>
                      <th>错误码</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleTables.map(({ batch: b, table: t }, index) => (
                      <tr key={t.id}>
                        <td>
                          <strong>{t.source_name}</strong>
                          <small>{t.report_id}</small>
                        </td>
                        <td>
                          <strong>{b.id}</strong>
                          <small>{auditTypes[b.sync_type] ?? b.sync_type}</small>
                        </td>
                        <td>{time(t.read_started_at)}</td>
                        <td>{time(t.read_completed_at)}</td>
                        <td>{time(t.write_completed_at)}</td>
                        <td>{num(t.fetched_count)}</td>
                        <td>{num(t.inserted_count)}</td>
                        <td>{num(t.updated_count)}</td>
                        <td>{num(t.unchanged_count)}</td>
                        <td>{num(t.failed_count)}</td>
                        <td>
                          <span className={"asa-state asa-" + t.status}>
                            {auditStatus[t.status] ?? t.status}
                          </span>
                        </td>
                        <td>{t.error_code ?? "—"}</td>
                        <td>
                          <Button
                            tabIndex={0}
                            variant="text"
                            aria-haspopup="dialog"
                            aria-label={[
                              "查看批次",
                              t.source_name,
                              auditStatus[t.status] ?? t.status,
                              "本页第 " + (index + 1) + " 行",
                              t.report_id,
                            ].join("，")}
                            onClick={(e) => {
                              e.currentTarget.focus();
                              setSelection(b.id);
                            }}
                          >
                            查看批次
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!busy && !visibleTables.length && <p className="asa-empty">当前范围没有数据表同步记录。</p>}
              </Ledger>
            ) : (
              <Ledger key="batches" className="asa-list" name="同步批次">
                <table aria-label={"同步批次，" + range}>
                  <thead>
                    <tr>
                      <th>同步批次 / 范围</th>
                      <th>同步类型</th>
                      <th>开始时间</th>
                      <th>结束时间</th>
                      <th>数据表</th>
                      <th>状态</th>
                      <th>耗时</th>
                      <th>错误码</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result?.rows.map((b, index) => (
                      <tr key={b.id}>
                        <td>
                          <strong>{b.id}</strong>
                          <small>
                            {b.contracts.length
                              ? b.contracts.slice(0, 3).join("、") +
                                (b.contracts.length > 3 ? "…（共" + b.contracts.length + "张）" : "")
                              : "合同目录 / 见批次详情"}
                          </small>
                        </td>
                        <td>
                          {auditTypes[b.sync_type] ?? b.sync_type}
                          {b.origin !== "live" && <small>历史资料，非本次源站刷新</small>}
                        </td>
                        <td>{time(b.started_at)}</td>
                        <td>{time(b.finished_at)}</td>
                        <td>{b.tables.length}</td>
                        <td>
                          <span className={"asa-state asa-" + b.status}>{auditStatus[b.status]}</span>
                        </td>
                        <td>{duration(b)}</td>
                        <td>{b.error_code ?? "—"}</td>
                        <td>
                          <Button
                            tabIndex={0}
                            variant="text"
                            aria-haspopup="dialog"
                            aria-label={[
                              "查看批次",
                              "第 " + (offset + index + 1) + " 批",
                              auditStatus[b.status] ?? b.status,
                              b.contracts.slice(0, 3).join("、") || "合同目录",
                              time(b.started_at),
                            ].join("，")}
                            onClick={(e) => {
                              e.currentTarget.focus();
                              setSelection(b.id);
                            }}
                          >
                            查看批次
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Ledger>
            )}
            <div className="asa-pagination" ref={pager}>
              <span>共 {result.total} 批次</span>
              {(result.total > 0 || offset > 0) && (
                <>
                  <Button
                    tabIndex={0}
                    data-audit="prev"
                    aria-label={"上一页，" + range}
                    variant="secondary"
                    disabled={offset === 0}
                    onClick={() => turnPage(-25)}
                  >
                    上一页
                  </Button>
                  {result.rows.length > 0 && (
                    <span>
                      {offset + 1}–{offset + result.rows.length}
                    </span>
                  )}
                  <Button
                    tabIndex={0}
                    data-audit="next"
                    aria-label={"下一页，" + range}
                    variant="secondary"
                    disabled={offset + 25 >= result.total}
                    onClick={() => turnPage(25)}
                  >
                    下一页
                  </Button>
                </>
              )}
            </div>
          </Card>
          <details className="asa-details">
            <summary tabIndex={0}>最近50条暂停、恢复及重试事件（当前记录）</summary>
            <Ledger name="暂停、恢复及重试事件">
              <table aria-label="最近 50 条暂停、恢复及重试事件">
                <thead>
                  <tr>
                    <th>时间</th>
                    <th>事件</th>
                    <th>原因</th>
                    <th>批次</th>
                  </tr>
                </thead>
                <tbody>
                  {result?.events.map((e, i) => (
                    <tr key={i}>
                      <td>{time(e.occurred_at)}</td>
                      <td>
                        {{
                          paused: "暂停",
                          resumed: "恢复",
                          retry: "重试",
                          failed: "失败",
                          interrupted: "中断",
                          disabled: "停用",
                          enabled: "启用",
                          authentication: "认证",
                        }[e.event_type] ?? e.event_type}
                      </td>
                      <td>{e.code ?? "—"}</td>
                      <td>{e.batch_id ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Ledger>
          </details>
          <details className="asa-details">
            <summary tabIndex={0}>已接入数据源与目标表</summary>
            {Object.entries(result?.sources ?? {}).map(([id, s]) => (
              <p key={id}>
                <strong>
                  {s.name}（{id}）
                </strong>{" "}
                → {s.targets.join("、")}{" "}
                <Button
                  tabIndex={0}
                  variant="text"
                  aria-label={"查看本表历史，" + s.name + "，" + id}
                  onClick={() => apply({ ...filters, report: id }, 'input[name="report"]')}
                >
                  查看本表历史
                </Button>
              </p>
            ))}
          </details>
          <Drawer
            className="asa-drawer"
            open={Boolean(selected)}
            title="同步批次详情"
            description={selected?.id ?? ""}
            onClose={() => setSelection(null)}
          >
            {selected && (
              <div ref={includeCloseButton} className="asa-workspace">
                <p>
                  {auditTypes[selected.sync_type] ?? selected.sync_type} · {time(selected.started_at)} —{" "}
                  {time(selected.finished_at)} · 耗时 {duration(selected)}
                </p>
                <p>
                  调度档位：
                  {selected.frequencies
                    ?.map((k) => (k === "catalog" ? "30分钟目录检查" : (auditTypes[k] ?? k)))
                    .join("、") || "不适用"}
                </p>
                <p>
                  API 请求 {num(selected.api_requests)} · 登录请求 {num(selected.login_requests)} · 自动重试{" "}
                  {selected.retry_count} 次
                </p>
                <Ledger name="批次数据表">
                  <table aria-label="批次数据表">
                    <thead>
                      <tr>
                        <th>数据表 / 合同</th>
                        <th>获取</th>
                        <th>新增</th>
                        <th>更新</th>
                        <th>未变化</th>
                        <th>失败</th>
                        <th>状态</th>
                        <th>开始读取</th>
                        <th>获取完成</th>
                        <th>提交确认</th>
                        <th>错误码</th>
                      </tr>
                    </thead>
                    <tbody>{tableRows(selected.tables)}</tbody>
                  </table>
                </Ledger>
                {selected.contract_tables?.length > 0 && (
                  <details className="asa-details">
                    <summary tabIndex={0}>逐合同处理明细（{selected.contract_tables.length}条）</summary>
                    <Ledger name="逐合同处理明细">
                      <table aria-label="逐合同处理明细">
                        <thead>
                          <tr>
                            <th>数据表 / 合同</th>
                            <th>获取</th>
                            <th>新增</th>
                            <th>更新</th>
                            <th>未变化</th>
                            <th>失败</th>
                            <th>状态</th>
                            <th>开始读取</th>
                            <th>获取完成</th>
                            <th>提交确认</th>
                            <th>错误码</th>
                          </tr>
                        </thead>
                        <tbody>{tableRows(selected.contract_tables)}</tbody>
                      </table>
                    </Ledger>
                  </details>
                )}
                {selected.requests?.length > 0 && (
                  <details className="asa-details">
                    <summary tabIndex={0}>安全请求回执（{selected.requests.length}次）</summary>
                    <pre>{JSON.stringify(selected.requests, null, 2)}</pre>
                  </details>
                )}
                {[...selected.tables, ...selected.contract_tables].map((t) => (
                  <details key={t.id} className="asa-details">
                    <summary tabIndex={0}>
                      {t.source_name}
                      {t.contract_no ? " · " + t.contract_no : ""} · 来源与完整性
                    </summary>
                    <p>源端创建／更新时间：{time(t.source_updated_at)}。未提供时不推算。</p>
                    <p>目标表：{t.target_tables.join("、")}</p>
                    <p>
                      读取时间依据：{t.read_time_basis}；API {num(t.api_requests)} 次；分页{" "}
                      {num(t.page_count)} 页；重复来源行 {num(t.duplicate_count)}。
                    </p>
                    <p>
                      新增／更新／未变化按稳定来源记录身份比较，不是快照版本或交易金额累计。身份不足时保持未知。
                    </p>
                    <p>提交时间为业务 COMMIT 确认后记录；不可获取的历史或中断时点不补造。</p>
                    <pre>{JSON.stringify(t.cursor_info, null, 2)}</pre>
                    <p>发布关联：{t.publication_ids.join("、") || "尚未发布"}</p>
                  </details>
                ))}
              </div>
            )}
          </Drawer>
        </>
      )}
    </>
  );
}
