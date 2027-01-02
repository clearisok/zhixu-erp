"use client";
import { DualCompare } from "./dual";
import { StyleSearch } from "./style-search";
import { validRate } from "../../server/cost/summary";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import {
  ChevronDown,
  ChevronRight,
  Download,
  History,
  TriangleAlert,
} from "lucide-react";
import { Drawer } from "../../components/foundation/drawer";
import { WeaveOpsBrand } from "../../components/foundation/weaveops-brand";
import {
  byFactory,
  summarize,
  type Report,
  type HistoryItem,
  type CostMatch,
  type Contract,
} from "../../server/cost/model";
import {
  amount,
  columns,
  date,
  Details,
  format,
  type Panel,
  type MakeDecision,
} from "./details";

import { CostHttp, follow, recalled, remember, type Progress, type ResponseData, type Task } from "./receipt";

export type CostFrameProps = {
  actions: ReactNode;
  children: ReactNode;
  views: ReactNode;
  blocked: boolean;
};

function createClient(userId?: string, denied?: (reason: string) => void) {
  async function send(path: string, input?: unknown, signal?: AbortSignal, receipt?: string) {
    const response = await fetch((userId ? "/api/v1/costing" : "") + path, {
      signal,
      headers: {
        "content-type": "application/json",
        ...(receipt ? { "x-costing-request": receipt } : {}),
        ...(userId
          ? { "x-zhixu-request": "1", "x-costing-user": userId }
          : { "x-weaveops-cost": "1" }),
      },
      ...(input ? { method: "POST", body: JSON.stringify(input) } : {}),
    });
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        if (userId) remember();
        denied?.("登录或核算权限已变更，请刷新页面");
      }
      const data = await response.json().catch(() => null);
      if (data?.error?.code === "costing_unavailable")
        denied?.(data.error.message);
      throw new CostHttp(response, data?.error?.code,
        data?.error?.message ||
          (typeof data?.error === "string" ? data.error : "核算服务暂不可用"),
      );
    }
    return response;
  }
  async function request(path: string, input?: unknown, signal?: AbortSignal, receipt?: string): Promise<ResponseData> {
    const timed = userId && (!input || (typeof input === "object" && "requestId" in input));
    const timeout = timed ? AbortSignal.timeout(20_000) : undefined;
    const combined = timeout && signal ? AbortSignal.any([timeout, signal]) : timeout ?? signal;
    const response = await send(path, input, combined, receipt);
    try {
      return await response.json();
    } catch (error) {
      if (error instanceof SyntaxError) throw new Error("核算服务响应异常，请稍后重试");
      throw error;
    }
  }
  async function lookup(text: string, signal: AbortSignal): Promise<CostMatch[]> {
    const response = await send("/search?q=" + encodeURIComponent(text), undefined, signal);
    return (await response.json()).matches;
  }
  return { request, send, lookup };
}
function message(error: unknown) {
  return error instanceof Error && !(error instanceof TypeError)
    ? error.message
    : "本机服务连接中断，请检查后重新打开";
}
const normalize = (s: string) => s.normalize("NFKC").trim().toUpperCase();

function Compare({
  report,
  open,
}: {
  report: Report;
  open: (cs: Contract[], panel: Panel) => void;
}) {
  const [unit, setUnit] = useState(true);
  const [expanded, setExpanded] = useState(true);
  const groups = byFactory(report.contracts),
    all = summarize(report.contracts);
  function row(cs: Contract[], master = false) {
    const s = master ? all : summarize(cs),
      name = cs[0].factory;
    const sub = name.search(/[(（]/);
    return (
      <tr key={cs[0].id} className={master ? "cost-master" : ""}>
        <th scope="row">
          {master ? (
            <button
              aria-expanded={expanded}
              aria-label={(expanded ? "收起" : "展开") + "工厂款号"}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? <ChevronDown /> : <ChevronRight />}
              {report.style}
              <small>合计</small>
            </button>
          ) : (
            <button
              onClick={() => open(cs, "自购面料")}
              aria-label={"查看 " + name}
            >
              <span>{sub < 0 ? name : name.slice(0, sub)}</span>
              {sub >= 0 && <small>{name.slice(sub)}</small>}
              <ChevronRight />
            </button>
          )}
        </th>
        <td>{format(s.ordered)}</td>
        <td>{format(s.shipped)}</td>
        <td>{format(s.quantity)}</td>
        <td>
          {master ? (
            s.basis
          ) : (
            <button
              className="cost-basis"
              data-kind={s.basis}
              onClick={() => open(cs, "成衣出运")}
              aria-label={name + " 出运依据"}
            >
              {s.basis}
            </button>
          )}
        </td>
        {columns.map((m) => (
          <td key={m} className={m === "自购合计" ? "cost-focus" : ""}>
            {master ? (
              amount(s, m, unit)
            ) : (
              <button
                className="cost-value"
                aria-label={name + " " + m + " " + amount(s, m, unit)}
                onClick={() =>
                  open(
                    cs,
                    m === "自购合计"
                      ? "自购面料"
                      : m === "含客供合计"
                        ? "客供辅料"
                        : m,
                  )
                }
              >
                {amount(s, m, unit)}
              </button>
            )}
          </td>
        ))}
        <td>
          {master ? (
            s.warnings
          ) : s.warnings ? (
            <button
              className="cost-warnings"
              onClick={() => open(cs, "待核")}
              aria-label={name + " 待核 " + s.warnings + " 项"}
            >
              <TriangleAlert />
              {s.warnings}
            </button>
          ) : (
            "—"
          )}
        </td>
      </tr>
    );
  }
  return (
    <section className="cost-sheet">
      <header className="cost-head">
        <div>
          <h2>款号明细</h2>
          <span>
            {groups.length} 个工厂款 · {report.contracts.length} 份合同
          </span>
        </div>
        <div className="cost-switch" role="group" aria-label="金额口径">
          <button aria-pressed={unit} onClick={() => setUnit(true)}>
            单件成本 (元/件)
          </button>
          <button aria-pressed={!unit} onClick={() => setUnit(false)}>
            总金额 (元)
          </button>
        </div>
      </header>
      {all.missing > 0 && (
        <div className="cost-alert">
          <TriangleAlert /> {all.missing} 条需求缺采购明细，合计仅含已知金额
        </div>
      )}
      <div
        className="cost-scroll cost-scroll-main"
        tabIndex={0}
        role="region"
        aria-label="工厂款成本对比"
      >
        <table className="cost-grid cost-compare">
          <thead>
            <tr>
              {[
                "业务 / 工厂款号",
                "订单 (件)",
                "实出 (件)",
                "核算 (件)",
                "取数依据",
                ...columns,
                "待核",
              ].map((x) => (
                <th scope="col" key={x}>
                  {x}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{row(report.contracts, true)}</tbody>
          <tbody>{expanded && groups.map((g) => row(g))}</tbody>
        </table>
      </div>
    </section>
  );
}

export function CostWorkspace({
  Frame,
  userId,
  denied,
}: {
  Frame?: ComponentType<CostFrameProps>;
  userId?: string;
  denied?: (reason: string) => void;
}) {
  const desk = !!Frame;
  const { request, send, lookup } = useMemo(
    () => createClient(userId, denied),
    [userId, denied],
  );
  const [unit, setUnit] = useState(true);
  const [rate, setRate] = useState("");
  const [style, setStyle] = useState("");
  const [selection, select] = useState<Pick<CostMatch, "style" | "factory">>();
  const [focusContractId, focus] = useState<string>();
  const [report, setReport] = useState<Report>();
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [list, setList] = useState(false);
  const [view, setView] = useState<{ cs: Contract[]; panel: Panel }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [scope, setScope] = useState<string>();
  const [reload, setReload] = useState(0);
  const [unavailable, setUnavailable] = useState(false);
  const [receipts, setReceipts] = useState<ResponseData["receipts"]>();
  const [task, setTask] = useState<Task>();
  const [notice, setNotice] = useState("");
  const [retry, setRetry] = useState(false);
  const readingHistory = useRef(false);
  const latest =
    history.find(
      (h) => report && normalize(h.style) === normalize(report.style),
    )?.id === report?.id;

  function display(result: ResponseData, query = "", contractId?: string, selectedFactory?: string) {
    setHistory(result.history);
    const r = result.report;
    if (!r) return;
    setStyle(selectedFactory || r.style);
    select(selectedFactory ? {style: r.style, factory: selectedFactory} : undefined);
    setRate(r.exchangeRate || "");
    setReport(r);
    setError("");
    setList(false);
    const factory = byFactory(r.contracts).find((g) =>
      g.some((c) => {
        const name = normalize(c.factory);
        if (selectedFactory) return name === normalize(selectedFactory);
        return contractId
          ? c.id === contractId
          : query &&
              query !== normalize(r.style) &&
              (name === query || name.split("(")[0].trim() === query);
      }),
    );
    focus(factory?.[0]?.id);
    setView(
      factory && !selectedFactory
        ? {
            cs: factory,
            panel:
              r.version === 2
                ? "成本构成"
                : contractId
                  ? "成衣出运"
                  : "自购面料",
          }
        : undefined,
    );
  }
  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const state = await request("/history");
        if (!active) return;
        setScope(state.scope);
        setReceipts(state.receipts);
        setHistory(state.history);
        if (state.scope) {
          const pending = state.progress;
          const id = recalled(state.scope) || pending?.jobId;
          if (id) {
            const live = id === pending?.jobId ? pending : null;
            if (live?.query) setStyle(live.query);
            setProgress(live);
            setTask({ id, action: live?.action, query: live?.query, factory: live?.factory });
            return;
          }
        }
        const result = state.history.length
          ? await request("/report/" + state.history[0].id)
          : state;
        if (active) {
          display(result);
          setProgress(result.progress);
          if (result.progress?.jobId)
            setTask({ id: result.progress.jobId, action: result.progress.action, query: result.progress.query });
        }
      } catch (e) {
        if (active) {
          if (userId) setUnavailable(true);
          setError(userId ? "暂时无法读取核算历史和任务进度" : message(e));
        }
      } finally {
        if (active) setBusy(false);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, [request, userId, reload]);
  const syncing = !!task || progress !== null;
  useEffect(() => {
    if (!task || task.paused) return;
    const controller = new AbortController();
    const { signal } = controller;
    void follow(task, signal, (path, abort, id) => request(path, undefined, abort, id),
      (p, text) => { setProgress(p); setNotice(text); },
    ).then(({ result, ...next }) => {
      if (signal.aborted) return;
      setProgress(null);
      setNotice("");
      if (!result) {
        setTask(next);
        return;
      }
      setHistory(result.history);
      if (readingHistory.current) {
        setTask({ ...next, paused: "ready" });
        return;
      }
      remember();
      setTask(undefined);
      display(result, next.query, undefined, next.factory);
    }).catch(e => {
      if (signal.aborted) return;
      setProgress(null);
      setNotice("");
      if (e instanceof CostHttp && e.code === "costing_failed") {
        remember();
        setTask(undefined);
        setError(e.message);
        setRetry(task.action === "sync");
      } else setTask({ ...task, paused: "offline" });
    });
    return () => controller.abort();
  }, [task, request]);

  // Standalone and synchronous editions don't have hosted receipts.
  useEffect(() => {
    if (task || !syncing) return;
    let active = true;
    let polling = false;
    const id = setInterval(async () => {
      if (polling) return;
      polling = true;
      try {
        const result = await request("/progress");
        if (!active) return;
        if (result.progress) setProgress(result.progress);
        else if (!busy) {
          const state = await request("/history");
          if (active) {
            setProgress(null);
            if (state.history[0]?.id !== report?.id && state.history.length)
              display(await request("/report/" + state.history[0].id));
            else setError("同步已结束，未保存新记录，请重试");
          }
        }
      } catch (e) {
        if (!busy && active) {
          setProgress(null);
          setError(message(e));
        }
      } finally { polling = false; }
    }, 1200);
    return () => { active = false; clearInterval(id); };
  }, [syncing, busy, report?.id, request, task]);

  async function run(work: () => Promise<void>, browse = false) {
    if (busy || unavailable || (syncing && !browse)) return;
    if (task && browse) readingHistory.current = true;
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setProgress(null);
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function submit(action: "sync" | "rate", input: Record<string, unknown>) {
    setRetry(false);
    if (!scope) {
      if (action === "sync") setProgress({ done: 0, total: 0 });
      const result = await request("/" + action, input);
      setProgress(null);
      display(result, action === "sync" ? normalize(style) : "", undefined, action === "sync" ? selection?.factory : undefined);
      return;
    }
    const id = crypto.randomUUID();
    const next = { id, action, query: action === "sync" ? normalize(style) : "", factory: selection?.factory };
    readingHistory.current = false;
    remember(scope, id);
    setNotice(action === "rate" ? "正在保存汇率" : "正在提交核算");
    try {
      const result = await request("/" + action, { ...input, requestId: id });
      setProgress(result.jobId === id ? result.progress : null);
      setNotice("");
    } catch (e) {
      if (e instanceof CostHttp && ["costing_busy", "costing_maintenance", "costing_request_required",
        "invalid_costing", "costing_failed"].includes(e.code)) {
        remember();
        setNotice("");
        setRetry(action === "sync");
        throw e;
      }
      setNotice("正在核对本次结果，请勿重复同步");
    }
    setTask(next);
  }

  async function resume(current: Task) {
    if (busy) return;
    readingHistory.current = false;
    setError("");
    setList(false);
    if (current.paused === "unknown") {
      setBusy(true);
      try {
        await request("/resolve", { requestId: current.id });
      } catch (e) {
        if (e instanceof CostHttp && e.code === "costing_failed") {
          remember();
          setTask(undefined);
          setRetry(current.action === "sync");
          setError(e.message);
          return;
        }
        setTask({ ...current, paused: "offline" });
        return;
      } finally { setBusy(false); }
    }
    remember(scope, current.id);
    setNotice(current.reportId ? "正在打开本次结果" : "正在核对本次结果");
    setTask({ ...current, paused: undefined });
  }
  const decide: MakeDecision = (contractId, confirmed, reason) =>
    void run(async () => {
      display(
        await request("/decision", {
          id: report?.id,
          contractId,
          confirmed,
          reason,
        }),
        "",
        contractId,
      );
    });
  const download = () =>
    void run(async () => {
      if (!report) return;
      const response = await send("/export/" + report.id);
      const link = document.createElement("a");
      link.download =
        report.style.replace(/[^\p{L}\p{N}._-]/gu, "-") +
        "-成本核算-" +
        date(report.at).replace(/\D/g, "") +
        ".xlsx";
      link.href = URL.createObjectURL(await response.blob());
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    });
  const blocked = busy || unavailable || syncing;
  const dual = report?.version === 2;
  const dirty = dual && rate !== (report.exchangeRate || "");
  const badRate = rate !== "" && !validRate(rate);
  const saveRate = () =>
    void run(() => submit("rate", { id: report?.id, exchangeRate: rate }));
  const open = (cs: Contract[], panel: Panel) => {
    if (task) readingHistory.current = true;
    setError("");
    setView({ cs, panel });
  };
  const actions = (
    <>
      <button
        className={desk ? "wn-btn" : "qc-button qc-button-text"}
        aria-label="历史记录"
        disabled={busy || unavailable || (syncing && !task)}
        onClick={() =>
          void run(async () => {
            const state = await request("/history");
            setHistory(state.history);
            setReceipts(state.receipts);
            setList(true);
          }, true)
        }
      >
        <History />
        <span>历史记录</span>
      </button>
      <button
        className={desk ? "wn-btn" : "qc-button qc-button-secondary"}
        aria-label="导出 Excel"
        disabled={blocked || !report || dirty}
        onClick={download}
      >
        <Download />
        <span>导出 Excel</span>
      </button>
    </>
  );
  const content = (
    <>
      <div className="cost-tools">
        <StyleSearch
          desk={desk}
          picked={!!selection}
          value={style}
          lookup={lookup}
          disabled={blocked}
          syncing={syncing && !task?.paused && task?.action !== "rate"}
          retry={retry}
          badRate={badRate}
          change={(text, match) => {
            setRetry(false);
            setStyle(text);
            select(match);
            if (match && report && normalize(match.style) === normalize(report.style)) {
              focus(report.contracts.find(c => match.factory && normalize(c.factory) === normalize(match.factory))?.id);
            }
          }}
          sync={() => void run(() => submit("sync", {
            style: selection?.style ?? style,
            ...(selection?.factory ? { factory: selection.factory } : {}),
            exchangeRate: rate,
          }))}
        />
        <form
          className="cost-fx"
          onSubmit={(e) => {
            e.preventDefault();
            if (dirty && latest && validRate(rate)) saveRate();
          }}
        >
          <label>
            汇率 (元/美元)
            <input
              aria-label="汇率 (元/美元)"
              inputMode="decimal"
              value={rate}
              disabled={blocked || !!(dual && !latest)}
              aria-invalid={badRate}
              placeholder="手动输入"
              onChange={(e) => setRate(e.target.value.trim())}
            />
          </label>
          {dual && latest && (
            <button
              type="submit"
              className={desk ? "wn-btn" : "qc-button qc-button-secondary"}
              disabled={blocked || !dirty || !validRate(rate)}
            >
              保存汇率
            </button>
          )}
        </form>
        {report && (
          <span>
            {!latest && <b>历史版本 · </b>}
            {desk ? "艾诺科" : "艾诺科只读"} · {date(report.syncedAt)} 同步
            {scope && report.at !== report.syncedAt && " · " + date(report.at) + " 调整汇率"}
          </span>
        )}
      </div>
      {badRate ? (
        <p role="alert" className="cost-error">
          请填写大于 0 的汇率，整数和小数各最多六位。
        </p>
      ) : dual && latest && (!rate || dirty) ? (
        <p className="cost-note" role="status">
          {!rate
            ? "请填写汇率以计算综合成本。"
            : "汇率试算中，保存汇率后可导出新结果。"}
        </p>
      ) : report && !dual ? (
        <p className="cost-note">
          旧版采购记录 · 同步核算后生成双口径记录，保留原版本。
        </p>
      ) : null}
      {task?.paused || notice ? (
        <p role="status" className="cost-note">
          {task?.paused === "unavailable" ? "已保存，暂时无法打开"
            : task?.paused === "ready" ? "本次结果已保存"
            : task?.paused === "unknown" ? "尚未查到回执，请核对是否受理"
            : task?.paused === "offline" ? "暂时无法核对本次结果，请勿重复同步"
            : notice}
          {report && "，下方为原核算结果"}{" "}
          {task?.paused && (
            <button className="wn-btn" disabled={busy} onClick={() => void resume(task)}>
              {task.paused === "unknown" ? "核对是否受理" : task.reportId ? "查看本次结果" : "继续查询"}
            </button>
          )}
        </p>
      ) : progress && (
        <p role="status" className="cost-note">
          {progress.action === "rate" ? "正在保存汇率" : !progress.total
            ? "正在读取订单目录"
            : progress.done === progress.total
              ? "正在核对采购、出库、工价、运费和合同目录"
              : "正在核对合同 " + progress.done + " / " + progress.total}
          {report && "，下方为上次结果"}
        </p>
      )}
      {error && !list && !view && (
        <p className="cost-error" role="alert">
          {error}
          {report && "。下方保留原核算结果"}
          {unavailable && (
            <button className="wn-btn" onClick={() => {
              setBusy(true);
              setUnavailable(false);
              setError("");
              setReload(n => n + 1);
            }}>重新查询</button>
          )}
        </p>
      )}
      {report ? (
        dual ? (
          <DualCompare
            key={report.syncedAt + ":" + (focusContractId ?? "")}
            focusContractId={focusContractId}
            deskUnit={desk ? unit : undefined}
            report={report}
            rate={rate}
            open={open}
          />
        ) : (
          <Compare key={report.id} report={report} open={open} />
        )
      ) : (
        !blocked &&
        !error && (
          <p className="cost-empty">输入业务款号或工厂款号，同步艾诺科数据</p>
        )
      )}
    </>
  );
  return (
    <>
      {Frame ? (
        <Frame
          actions={actions}
          views={
            dual ? (
              <div className="wn-tabs" role="group" aria-label="金额口径">
                <button aria-pressed={unit} onClick={() => setUnit(true)}>
                  单件成本
                </button>
                <button aria-pressed={!unit} onClick={() => setUnit(false)}>
                  总金额
                </button>
              </div>
            ) : null
          }
          blocked={blocked}
        >
          {content}
        </Frame>
      ) : (
        <div className="ops-shell cost-app" data-next-desk="yes">
          <header className="cost-bar">
            <div>
              <WeaveOpsBrand />
              <h1>成本核算</h1>
              <span>本机版</span>
            </div>
            <nav>{actions}</nav>
          </header>
          <main>{content}</main>
        </div>
      )}
      <Drawer
        title="核算历史"
        open={list}
        className="wn-drawer cost-history"
        onClose={() => setList(false)}
      >
        {error && (
          <p role="alert" className="cost-error">
            {error}
          </p>
        )}
        {!!receipts?.length && (
          <details>
            <summary>最近核算任务</summary>
            {receipts.map(r => (
              <button key={r.id} className="cost-record" disabled={busy || !!task}
                onClick={() => void resume({ id: r.id, action: r.action })}>
                <div>
                  <b>{r.action === "sync" ? "同步核算" : "保存汇率"}</b>
                  <small>{r.status === "saved" ? "已保存" : r.status === "failed" ? "未保存" : "核对中"}</small>
                </div>
                <span>{date(new Date(r.started).toISOString())}</span>
                <ChevronRight />
              </button>
            ))}
          </details>
        )}
        {!history.length && <p className="cost-empty">暂无核算记录</p>}
        {history.map((h) => (
          <button
            className="cost-record"
            aria-current={h.id === report?.id}
            key={h.id}
            disabled={busy || unavailable || (syncing && !task)}
            onClick={() =>
              void run(async () => display(await request("/report/" + h.id)), true)
            }
          >
            <div>
              <b>{h.style}</b>
              <small>{h.event}</small>
            </div>
            <span>{date(h.at)}</span>
            <ChevronRight />
          </button>
        ))}
      </Drawer>
      {view && (
        <Details
          key={report?.id}
          contracts={view.cs}
          rate={rate}
          initial={view.panel}
          error={error}
          busy={blocked}
          onClose={() => {
            setView(undefined);
            setError("");
          }}
          decide={!dual && latest && !syncing ? decide : undefined}
        />
      )}
    </>
  );
}
