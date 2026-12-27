import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  ArrowLeft,
  MessageSquareText,
  TriangleAlert,
  CheckCheck,
  ChevronUp,
  Search,
  FileText,
} from "lucide-react";
import { Drawer } from "@/components/foundation";
import { useServerSession } from "@/features/server-auth";
import { json } from "./data";
import { GpsPager, GpsPending, useGpsQuery } from "./gps-client";
import { scopeParams, type MaterialScope } from "./order-group-selection";
import { fmt } from "./material-settings";
import {
  changeFields,
  type ChangeGroup,
  type ChangeEvent,
  type ChangePage,
  type ChangeStep,
  type MaterialNotes,
} from "../../server/cargo/change-contract";
import "./material-changes.css";

type Filters = { q: string; batch: string; review: boolean; overseas: boolean };
type Mode = "supplier" | "material" | "start" | "changes";
type Context = { scope: MaterialScope; owner: string; revoke: () => void };
function params(scope: MaterialScope, filters?: Filters) {
  const p = new URLSearchParams();
  scopeParams(p, scope);
  if (filters)
    for (const [k, v] of Object.entries(filters))
      if (v && ["q", "batch", "review", "overseas"].includes(k))
        p.set(k, v === true ? "1" : String(v));
  return p;
}
const time = (at: string) =>
  new Date(Date.parse(at) + 8 * 3600000).toISOString().slice(11, 16);
const stamp = (at: string) =>
  new Date(Date.parse(at) + 8 * 3600000)
    .toISOString()
    .slice(0, 16)
    .replace("T", " ");
const label = (at: string) => stamp(at).slice(5).replace("-", "/");
function useHistory<T extends { ownerId: string }>(
  path: string | null,
  ctx: Context,
  notes = false,
  delay = 0,
) {
  const state = useGpsQuery<T>(
    path,
    delay,
    ctx.revoke,
    false,
    notes ? "material-notes" : "material-changes",
  );
  const changed = state.data && state.data.ownerId !== ctx.owner;
  const { revoke } = ctx;
  useEffect(() => {
    if (changed) revoke();
  }, [changed, revoke]);
  return { ...state, data: changed ? undefined : state.data };
}
async function post(path: string, body: unknown) {
  return json("cargo/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Zhixu-Request": "1" },
    body: JSON.stringify(body),
  });
}

export function FollowModes({
  mode,
  select,
  ctx,
  filters,
  unread,
}: {
  mode: Mode;
  select: (k: Mode) => void;
  ctx?: Context;
  filters: Filters;
  unread?: number;
}) {
  const canPlan = useServerSession().hasPermission("schedule.view");
  return (
    <div className="wn-tabs cb-switch" role="group" aria-label="跟进分组">
      {(["supplier", "material", "start", "changes"] as const).map((k) =>
        (k === "changes" && !ctx) || (k === "start" && !canPlan) ? null : (
          <button
            type="button"
            key={k}
            aria-pressed={mode === k}
            onClick={() => {
              if (k !== mode) select(k);
            }}
          >
            {k === "supplier"
              ? "按供应商"
              : k === "material"
                ? "按物料"
                : k === "start"
                  ? "按开工"
                  : "变更"}
            {k === "changes" &&
              ctx &&
              (mode === "changes" ? (
                <Count n={unread} />
              ) : (
                <Unread {...{ ctx, filters }} />
              ))}
          </button>
        ),
      )}
    </div>
  );
}
function Count({ n }: { n?: number }) {
  return n ? (
    <span aria-label={n + " 条未读"} className="cb-number">
      {n}
    </span>
  ) : null;
}
function Unread({ ctx, filters }: { ctx: Context; filters: Filters }) {
  const p = params(ctx.scope, filters);
  p.set("badge", "1");
  const state = useHistory<Pick<ChangePage, "ownerId" | "unread">>(
    "?" + p,
    ctx,
    false,
    180,
  );
  return <Count n={state.data?.unread} />;
}

export function NoteButton({
  ctx,
  demandKey,
  eventId,
}: {
  ctx: Context;
  demandKey?: string;
  eventId?: string;
}) {
  const [show, toggle] = useState(false);
  const [draft, edit] = useState("");
  const [message, report] = useState("");
  const [busy, saving] = useState(false);
  const request = useRef("");
  const input = useRef<HTMLTextAreaElement>(null);
  const p = params(ctx.scope);
  if (eventId) p.set("eventId", eventId);
  else if (demandKey) p.set("key", demandKey);
  const query = "?" + p;
  const state = useHistory<MaterialNotes>(show ? query : null, ctx, true);
  const data = state.data;
  const length = [...draft].length;
  const { hasPermission } = useServerSession();
  const canWrite =
    data?.canWrite && hasPermission("style_progress.note.append");
  const valid = !!draft.trim() && length <= 240;
  const change = (value: string) => {
    edit(value);
    request.current = "";
    report("");
  };
  async function save() {
    if (!valid || !canWrite || busy) return;
    saving(true);
    report("");
    try {
      request.current ||= crypto.randomUUID();
      await post("material-notes" + query, {
        ownerId: ctx.owner,
        anchor: data.anchor,
        requestId: request.current,
        body: draft,
      });
      change("");
      state.refresh();
      report("备注已追加");
      requestAnimationFrame(() => input.current?.focus());
    } catch (e) {
      const failure = e as Error & { status?: number };
      if ([401, 403].includes(failure.status ?? 0)) {
        change("");
        ctx.revoke();
        return;
      }
      report(failure.message || "追加失败，请重试");
    } finally {
      saving(false);
    }
  }
  return (
    <div className={"cb-notes" + (eventId ? " inline" : "")}>
      <button
        type="button"
        className="cb-link"
        aria-expanded={show}
        onClick={() => {
          toggle(!show);
          report("");
        }}
      >
        <MessageSquareText size={14} />
        跟进备注{data?.notes.length ? " " + data.notes.length : ""}
        {show ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
      </button>
      {show && (
        <div className="cb-noteform">
          {!data ? (
            <GpsPending {...state} />
          ) : (
            <>
              {!!data.notes.length && (
                <div className="cb-history">
                  {data.notes.map((n) => (
                    <div className="cb-note" key={n.id}>
                      <small>
                        {n.by} · {label(n.at)}
                      </small>
                      <span>{n.body}</span>
                    </div>
                  ))}
                </div>
              )}
              {canWrite ? (
                <>
                  <textarea
                    rows={2}
                    aria-label="内部跟进备注"
                    aria-invalid={length > 240}
                    placeholder="内部备注，不进入催料清单"
                    ref={input}
                    value={draft}
                    disabled={busy}
                    onChange={(e) => change(e.target.value)}
                  />
                  <div className="cb-save">
                    <small>{length}/240 · 仅可追加</small>
                    {message && (
                      <span
                        role={message === "备注已追加" ? "status" : "alert"}
                      >
                        {message}
                      </span>
                    )}
                    {!!draft && (
                      <button
                        className="cb-link"
                        disabled={busy}
                        onClick={() => {
                          change("");
                          input.current?.focus();
                        }}
                      >
                        取消
                      </button>
                    )}
                    <button
                      className="wn-btn solid"
                      disabled={busy || !valid}
                      onClick={save}
                    >
                      {busy ? "正在追加…" : "追加备注"}
                    </button>
                  </div>
                </>
              ) : (
                <div className="cb-quiet">
                  {!data.notes.length ? "暂无备注。" : ""}当前账号仅可查看备注
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Evidence({
  filters,
  ctx,
  id,
  back,
}: {
  filters: Filters;
  ctx: Context;
  id: string;
  back: () => void;
}) {
  const state = useHistory<{ ownerId: string; event: ChangeEvent }>(
    "/" + id + "?" + params(ctx.scope, filters),
    ctx,
  );
  const event = state.data?.event;
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  const v = event?.evidence;
  const manual = v?.field === "人工确认";
  const lines =
    event && v
      ? [
          ["销售合同", event.contract],
          ["款号", v.style],
          ["物料", v.name + " · " + v.color],
          ["规格", v.spec],
          ["供应商", v.supplier],
          ...(manual
            ? [
                ["操作人", v.author],
                ["确认依据", v.basis],
              ]
            : [
                ["明细编号", v.line],
                ["采购单", v.buy],
                ["单据日期", v.date],
              ]),
          ...(v.before && v.before.doc !== v.doc && !manual
            ? [["上次单号", v.before.doc]]
            : []),
          [
            "变更前",
            v.old === null
              ? manual
                ? "未确认"
                : "无上次记录"
              : fmt(v.old) + " " + (v.before?.unit ?? v.unit),
          ],
          [
            "变更后",
            v.after === null
              ? manual
                ? "撤销确认"
                : "缺行，待核对"
              : fmt(v.after) + " " + v.unit,
          ],
          ...(v.flag === "缺行" && v.previousAt
            ? [["上次采集", stamp(v.previousAt) + "（上海）"]]
            : []),
          ["记录时间", stamp(event.at) + "（上海）"],
        ]
      : [];
  return (
    <div className="cb-doc">
      <button className="wn-btn" ref={ref} onClick={back}>
        <ArrowLeft size={15} />
        返回变更
      </button>
      {!v ? (
        <GpsPending {...state} />
      ) : (
        <>
          <h3>
            {manual ? "需求确认" : v.field + "明细"} · {v.doc}
          </h3>
          <div className="cb-quiet">
            {manual
              ? "织序人工记录"
              : v.after === null
                ? "上一次完整来源记录"
                : "艾诺科 · 本次变更的来源记录"}
          </div>
          <dl>
            {lines.map(([k, x]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{x || "—"}</dd>
              </div>
            ))}
          </dl>
          {manual && (
            <div className="cb-hint">
              人工确认仅影响生效需求，来源单据保留原值。
            </div>
          )}
          {v.flag === "缺行" && (
            <div className="cb-hint">本轮缺行，无法判定退库或删除。</div>
          )}
        </>
      )}
    </div>
  );
}
function amount(s: ChangeStep) {
  const before =
    s.old === null
      ? ""
      : fmt(s.old) + (s.unit === s.previousUnit ? "" : " " + s.previousUnit);
  if (s.after === null) return "上次 " + before + " " + s.previousUnit;
  return (before ? before + " → " : "") + fmt(s.after) + " " + s.unit;
}
function ChangeRow({
  g,
  ctx,
  today,
  open,
  expand,
  drill,
  mark,
  busy,
}: {
  g: ChangeGroup;
  ctx: Context;
  today: boolean;
  open: boolean;
  expand: () => void;
  drill: (id: string, button: HTMLButtonElement) => void;
  mark: (ids: string[]) => void;
  busy: boolean;
}) {
  const last = g.steps.at(-1)!,
    first = g.steps[0];
  const rollback = g.steps.find((s) => s.flag === "回退");
  const recovered =
    rollback &&
    last.after !== null &&
    rollback.old !== null &&
    last.after >= rollback.old;
  const title =
    last.flag === "缺行"
      ? "来源缺行"
      : rollback
        ? recovered
          ? "回退后恢复"
          : "数量回退"
        : g.field === "人工确认"
          ? last.flag
          : first.flag === "新增"
            ? "新增"
            : g.field === "申购"
              ? "申购修订"
              : "";
  const path =
    g.steps.length === 1
      ? amount(last)
      : [first.old, ...g.steps.map((s) => s.after)]
          .filter((n) => n !== null)
          .map(fmt)
          .join(" → ") +
        " " +
        g.unit;
  return (
    <div
      role="group"
      className={"cb-row" + (open ? " open" : "")}
      aria-label={g.contract + " " + g.name + " " + g.field}
    >
      <button className="cb-line" aria-expanded={open} onClick={expand}>
        {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        <span className="cb-label">
          <span className="cb-name">
            {!!g.unread.length && <i className="cb-dot" aria-label="未读" />}
            <strong>{g.name}</strong>
            <span>{g.color}</span>
          </span>
          <small>
            {g.style} · {g.contract} · {g.supplier}
          </small>
        </span>
        <span className="cb-numberarea">
          <span className="cb-path">
            <span>{g.field}</span>
            <b>{path}</b>
          </span>
          <small>
            {today ? time(last.at) : label(last.at)} · {g.steps.length} 次
          </small>
        </span>
        <span className="cb-result">
          {title && <span className={g.alert ? "cb-flag" : ""}>{title}</span>}
          {g.net === null ? (
            last.flag === "缺行" && <small>待核对</small>
          ) : (
            <span
              className={
                (title ? "cb-sub " : "") + (g.net && g.alert ? "cb-flag" : "")
              }
            >
              {(g.steps.length > 1 ? "净变 " : "") +
                (g.net > 0 ? "+" : "") +
                fmt(g.net) +
                " " +
                g.unit}
            </span>
          )}
        </span>
      </button>
      {open && (
        <div className="cb-open">
          {g.steps.map((s) => (
            <div className="cb-step" key={s.id}>
              <time dateTime={s.at} className="cb-ts">
                {time(s.at)}
              </time>
              <span>{s.flag || g.field + "调整"}</span>
              <span className="cb-amount">{amount(s)}</span>
              <button
                className="cb-link"
                data-event={s.id}
                onClick={(e) => drill(s.id, e.currentTarget)}
                aria-label={"查看" + s.doc + " " + time(s.at) + " 凭证"}
              >
                <FileText size={14} />
                {s.doc}
                <ChevronRight size={13} />
              </button>
            </div>
          ))}
          {last.flag === "缺行" && (
            <div className="cb-hint">
              本轮未找到该明细。保留上次凭证，数量不记为 0。
            </div>
          )}
          <div className="cb-ops">
            <NoteButton ctx={ctx} eventId={last.id} />
            {g.unread.length ? (
              <button
                className="cb-link cb-mark"
                disabled={busy}
                onClick={() => mark(g.unread)}
              >
                <Check size={15} />
                标为已读
                {g.unread.length > 1 ? "（" + g.unread.length + "）" : ""}
              </button>
            ) : (
              <small className="cb-mark">已读</small>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
type Selection = Filters & {
  range: "unread" | "today";
  supplier: string;
  field: string;
  risk: boolean;
  page: number;
  version: string;
};
export function Changes({
  ctx,
  filters,
  select,
  close,
  reloadGroups,
}: {
  ctx: Context;
  filters: Filters;
  select: (m: Mode) => void;
  close: () => void;
  reloadGroups: () => void;
}) {
  const [q, set] = useState<Selection>({
    ...filters,
    range: "unread",
    supplier: "",
    field: "",
    risk: false,
    page: 0,
    version: "",
  });
  const [open, expand] = useState(""),
    [doc, view] = useState(""),
    [confirmation, ask] = useState("");
  const [busy, pending] = useState(false),
    [reply, report] = useState(""),
    [error, fail] = useState("");
  const body = useRef<HTMLDivElement>(null),
    position = useRef(0);
  const p = params(ctx.scope, q);
  p.set("range", q.range);
  if (q.supplier) p.set("supplier", q.supplier);
  if (q.field) p.set("field", q.field);
  if (q.risk) p.set("risk", "1");
  if (q.page) {
    p.set("page", String(q.page));
    p.set("version", q.version);
  }
  const query = "?" + p;
  const state = useHistory<ChangePage>(query, ctx, false, 160);
  const data = state.data,
    h = data?.health;
  const names = new Set([...(data?.suppliers ?? []), q.supplier]);
  const filtered = !!(
    q.q ||
    q.supplier ||
    q.field ||
    q.risk ||
    q.batch ||
    q.review
  );
  function update(delta: Partial<Selection>) {
    if (busy) return;
    expand("");
    ask("");
    report("");
    fail("");
    set((v) => ({ ...v, page: 0, version: "", ...delta }));
  }
  const stampToken = data?.token;
  async function mark(ids: string[]) {
    if (!data || !ids.length || busy) return;
    pending(true);
    ask("");
    report("");
    fail("");
    try {
      await post("material-changes/read" + query, {
        ownerId: ctx.owner,
        token: data.token,
        pageIds: data.ids,
        ids,
      });
      report("已标记 " + ids.length + " 条");
      if (q.page) set((v) => ({ ...v, page: 0, version: "" }));
      state.retry();
    } catch (e) {
      const f = e as Error & { status?: number };
      if (f.status === 401 || f.status === 403) ctx.revoke();
      else {
        fail(f.message || "标记失败，请重试");
        state.retry();
      }
    } finally {
      pending(false);
    }
  }
  function drill(id: string, button: HTMLButtonElement) {
    position.current = button.closest(".qc-drawer-body")?.scrollTop ?? 0;
    ask("");
    view(id);
  }
  function back() {
    view("");
    requestAnimationFrame(() => {
      const box = body.current?.closest(".qc-drawer-body");
      if (!box) return;
      box
        .querySelector<HTMLButtonElement>('[data-event="' + doc + '"]')
        ?.focus({ preventScroll: true });
      box.scrollTop = position.current;
    });
  }
  function retry() {
    if (ctx.scope.orderGroupId) reloadGroups();
    update({});
    state.retry();
  }
  return (
    <Drawer
      open
      title="物料跟进"
      className="wn-drawer wg-drawer"
      onClose={doc ? back : close}
    >
      <div ref={body} className="wn wg-detail mt-follow cb-main">
        {doc ? (
          <Evidence ctx={ctx} id={doc} back={back} filters={q} />
        ) : (
          <>
            <div className="cb-tools">
              <FollowModes
                mode="changes"
                ctx={ctx}
                filters={q}
                select={select}
                unread={data?.unread}
              />
              <div className="cb-pair" role="group" aria-label="查看范围">
                {(["unread", "today"] as const).map((range) => (
                  <button
                    key={range}
                    aria-pressed={q.range === range}
                    onClick={() => update({ range })}
                  >
                    {range === "unread" ? "上次查看后" : "今日变化"}
                  </button>
                ))}
              </div>
            </div>
            <div className="cb-filter">
              <select
                aria-label="筛选供应商"
                value={q.supplier}
                onChange={(e) => update({ supplier: e.target.value })}
              >
                <option value="">全部供应商</option>
                {[...names].filter(Boolean).map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              <select
                aria-label="筛选字段"
                value={q.field}
                onChange={(e) => update({ field: e.target.value })}
              >
                <option value="">全部字段</option>
                {changeFields.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
              <div className="cb-search">
                <Search size={15} />
                <input
                  type="search"
                  aria-label="搜索变更"
                  placeholder="合同、款号、物料、单号"
                  value={q.q}
                  maxLength={160}
                  onChange={(e) => update({ q: e.target.value })}
                />
              </div>
              <label className="mt-check">
                <input
                  type="checkbox"
                  checked={q.risk}
                  onChange={(e) => update({ risk: e.target.checked })}
                />
                仅异常
              </label>
            </div>
            {(q.batch || q.review) && (
              <div className="cb-conditions">
                {q.batch && (
                  <button
                    className="cb-link"
                    onClick={() => update({ batch: "" })}
                  >
                    已批量查款 ×
                  </button>
                )}
                {q.review && (
                  <button
                    className="cb-link"
                    onClick={() => update({ review: false })}
                  >
                    仅看待确认 ×
                  </button>
                )}
              </div>
            )}
            {error && (
              <p className="cb-warning" role="alert">
                {error}
              </p>
            )}
            {!data || !h ? (
              <GpsPending error={state.error} retry={retry} />
            ) : (
              <>
                {h.interrupted ? (
                  <p role="status" className="cb-warning">
                    <TriangleAlert size={16} />
                    同步中断，保留 {label(h.at)} 的记录，本轮未比较。
                  </p>
                ) : (
                  h.gapFrom &&
                  h.gapTo && (
                    <p className="cb-warning" role="status">
                      <TriangleAlert size={16} />
                      {label(h.gapFrom)} 至 {label(h.gapTo)}{" "}
                      同步不连续，已重新建立基准。
                    </p>
                  )
                )}
                <div className="cb-info">
                  <span>
                    {ctx.scope.orderId
                      ? "当前合同"
                      : ctx.scope.orderGroupId === "ungrouped"
                        ? "未分组"
                        : ctx.scope.orderGroupId
                          ? "所选订单组"
                          : "全部订单"}{" "}
                    · {q.range === "unread" ? "仅未读 · " : ""}
                    {label(h.at)}
                  </span>
                  {data.ids.length > 0 ? (
                    confirmation === stampToken ? (
                      <div className="cb-confirm">
                        <span>仅标记本页 {data.ids.length} 条？</span>
                        <button className="cb-link" onClick={() => ask("")}>
                          取消
                        </button>
                        <button
                          className="wn-btn solid"
                          disabled={busy}
                          onClick={() => mark(data.ids)}
                        >
                          确认
                        </button>
                      </div>
                    ) : (
                      <button
                        className="cb-link"
                        disabled={busy}
                        onClick={() => ask(data.token)}
                      >
                        <CheckCheck size={15} />
                        标记本页已读（{data.ids.length}）
                      </button>
                    )
                  ) : (
                    !!data.groups.length && <span>本页已读</span>
                  )}
                </div>
                {reply && (
                  <p role="status" className="cb-confirmed">
                    <Check size={15} />
                    {reply}
                  </p>
                )}
                {data.groups.length ? (
                  data.groups.map((g) => (
                    <ChangeRow
                      key={g.id}
                      g={g}
                      ctx={ctx}
                      today={q.range === "today"}
                      open={open === g.id}
                      expand={() => expand(open === g.id ? "" : g.id)}
                      drill={drill}
                      mark={mark}
                      busy={busy}
                    />
                  ))
                ) : (
                  <div className="cb-empty" role="status">
                    {filtered
                      ? "当前筛选没有匹配的变更"
                      : h.initial && !h.gapFrom
                        ? "首轮已建立基准，等待下一次完整同步。"
                        : q.range === "today"
                          ? "当前范围今日没有变更"
                          : "当前范围没有未读变更"}
                    {filtered ? (
                      <button
                        className="cb-link"
                        onClick={() =>
                          update({
                            q: "",
                            field: "",
                            supplier: "",
                            risk: false,
                            batch: "",
                            review: false,
                          })
                        }
                      >
                        清除筛选
                      </button>
                    ) : !h.initial && q.range === "unread" ? (
                      <button
                        className="cb-link"
                        onClick={() => update({ range: "today" })}
                      >
                        查看今日变化
                      </button>
                    ) : null}
                  </div>
                )}
                <GpsPager
                  total={data.total}
                  start={data.page * data.size}
                  size={data.size}
                  label="变更翻页"
                  set={(start) => {
                    update({
                      page: Math.floor(start / data.size),
                      version: data.version,
                    });
                    body.current?.closest(".qc-drawer-body")?.scrollTo(0, 0);
                  }}
                />
              </>
            )}
          </>
        )}
      </div>
    </Drawer>
  );
}
