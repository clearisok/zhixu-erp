"use client";
import { factoryDate } from "../line-board-display";
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { LiveProgress, QuantityCell, useFactoryDay } from "./line-production";
import { awaitingFinish } from "../line-board-display";
import { KitDrawer } from "./line-kits";
import { Button, Modal } from "@/components/foundation";
import { NextHeader } from "@/components/foundation/app-shell";
import {
  Clock3,
  Layers,
  CalendarDays,
  Check,
  ChevronRight,
  FileDown,
  GripVertical,
  List,
  Redo2,
  Star,
  Undo2,
  Plus,
  ArrowDown,
  ArrowUp,
  History,
  RefreshCw,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useServerSession } from "@/features/server-auth";
import { PlanningCalendar } from "./planning-calendar";
import { OrderPicker } from "./planning-picker";
import { PlanningMaterials } from "./planning-materials";
import { PlanningRegister } from "./planning-register";
import { Recommendations } from "./planning-recommendations";
import { LineReview } from "./line-review";
import { LineFeedback } from "./line-feedback";
import { LineSupply } from "./line-supply";
import { links, linkMaterial } from "../line-link";
import { choiceFor, LinkPanel, type Policy } from "./line-link-panel";
import { LineBatch } from "./line-batch";
import type { BatchPreview } from "../line-batch";
import { defaultPlace } from "../line-next";
import { capacityPlan } from "../line-risk";
import { PendingOrders } from "./line-orders";
import { LinePreview, previewBooking, selectSlot, type Choice } from "./line-preview";
import { type Seed, type Line, type Plan, type Release } from "../line-types";
import {
  groupDirty,
  checkPlan,
  archived,
  lines,
  lineRows,
  orderStock,
  pendingQty,
  pendingRow,
  applyEdit,
  conflict,
  type Workspace,
  type Action,
  type Edit,
} from "../line-plan";
import { countChanges } from "../line-diff";
import { amount, period, shortDate as md } from "../planning-options";
import { dueDay } from "../planning-ranking";
import { type Stock } from "../planning-stock";
import { late, tail, work } from "../planning-engine";
import "./planning-workspace.css";
import "./line-board.css";

const API = "/api/v1/production-scheduling/lines";
const tabs = { groups: "生产组", orders: "未排订单", warnings: "计划异常", materials: "动态齐套" };
type View = keyof typeof tabs;
type Props = { post: (body: import("../server/production-command").BoardBody) => Promise<Workspace>; onDetail: (oid: string, historyOnly?: boolean) => void; revision: number; nativeBlocked: boolean };
type Dialog = "discard" | "review" | "history" | "flow";
const valid = (key: string | null): View => (key === "orders" || key === "warnings" || key === "materials" ? key : "groups");
const message = (e: unknown) => (e instanceof Error ? e.message : "操作未完成");
async function request<T>(preview?: object, history = false): Promise<T> {
  const r = await fetch(API + (preview ? "/preview" : history ? "/history" : ""), {
    method: preview ? "POST" : "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Content-Type": "application/json", "X-Zhixu-Request": "1" },
    body: preview ? JSON.stringify(preview) : undefined,
  });
  const data = await r.json();
  if (!r.ok) {
    const code = String(data.error?.code || "");
    throw new Error(
      r.status === 401
        ? "请重新登录"
        : code === "board_stale"
          ? "其他窗口已经更新。请重新读取，再继续调整。"
          : code.startsWith("board_rule_")
            ? code.slice("board_rule_".length)
            : code === "board_native_inconsistent"
              ? "订单和计划记录不一致，操作已回滚。"
              : "操作未完成，请重新读取后核对。" + code,
    );
  }
  return data;
}
function diffDays(a: string, b: string) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
}
function queueStats(plan: Plan, active: Seed[]) {
  return plan.groups.map(({ groupNo: no, home: gid, name }) => {
    const list = active.filter((t) => t.gid === gid);
    const records = lines(plan, no);
    const future = records.filter((x) => x.state === "planned");
    return {
      no,
      gid,
      name,
      tail: tail(list, gid),
      late: list.filter((x) => !archived(records.find((s) => s.id === x.j)!) && late(x, x.end) > 0).length,
      count: future.length,
      clash: conflict(plan, no),
      first: future[0],
      online: records.find((s) => s.state === "online"),
    };
  });
}

export default function PlanningWorkspace({ onDetail, nativeBlocked, revision, post: submitBoard }: Props) {
  const today = useFactoryDay();
  const params = useSearchParams(),
    session = useServerSession();
  const initial = useRef(new URLSearchParams(params.toString()));
  const [view, setView] = useState<View>(() =>
    valid(params.get("view") === "materials" && !session.hasPermission("style_progress.read") ? null : params.get("view")),
  );
  const [state, set] = useState<Workspace>(),
    [busy, loading] = useState(false),
    [err, fail] = useState(""),
    [info, say] = useState("");
  const [chosen, choose] = useState(1),
    [calendar, toggle] = useState(false),
    [sort, orderBy] = useState<"number" | "tail" | "late" | "count">("number");
  const [choice, select] = useState<Choice>(),
    [dialog, modal] = useState<Dialog>(),
    [versions, history] = useState<Release[]>([]);
  const [feed, feedback] = useState<number>(),
    [material, inspect] = useState<{ r: Seed; slot?: Line }>(),
    [stock, assume] = useState<Stock>({ qty: "", next: "" });
  const [focus, mark] = useState<number>(),
    [showPast, show] = useState(false),
    [moving, drag] = useState(0),
    [over, hover] = useState<string>();
  const [pane, setPane] = useState<"queue" | "pending">("queue"),
    [recent, record] = useState(0);
  const [batch, setBatch] = useState<"pending">();
  const [tailPick, tailShow] = useState(false);
  const [policy, setPolicy] = useState<Policy>("smart");
  const workarea = useRef<HTMLDivElement>(null),
    lock = useRef(false);
  const readOnly =
    nativeBlocked ||
    !(["schedule.view", "schedule.edit", "schedule.create", "schedule.complete"] as const).every((k) =>
      session.hasPermission(k),
    );
  function switchView(v: View) {
    setView(v);
    setPane("queue");
    window.history.replaceState(window.history.state, "", "/production-scheduling" + (v === "groups" ? "" : "?view=" + v));
  }
  function close() {
    if (!lock.current) {
      if (material && new URLSearchParams(window.location.search).has("kit")) {
        const url = new URL(window.location.href);
        url.searchParams.delete("kit");
        window.history.replaceState(window.history.state, "", url.pathname + url.search);
      }
      modal(undefined);
      setBatch(undefined);
      feedback(undefined);
      inspect(undefined);
      fail("");
    }
  }
  function resetUI() {
    select(undefined);
    mark(undefined);
    drag(0);
    hover(undefined);
    show(false);
    modal(undefined);
    setBatch(undefined);
    feedback(undefined);
    inspect(undefined);
    fail("");
  }
  async function read() {
    if (lock.current) return;
    lock.current = true;
    loading(true);
    try {
      const next = await request<Workspace>();
      set(next);
      resetUI();
      say("已读取最新计划");
    } catch (e) {
      fail(message(e));
    } finally {
      loading(false);
      lock.current = false;
    }
  }
  useEffect(() => {
    let live = true;
    request<Workspace>()
      .then((w) => {
        if (!live) return;
        set(w);
        const url = initial.current;
        initial.current = new URLSearchParams();
        const group = url.get("group")?.replace(/\s*组$/, "");
        const oid = url.get("order") || url.get("orderId");
        const kit = Number(url.get("kit"));
        const order = kit ? w.rows.find((t) => t.j === kit) : oid && w.rows.find((t) => t.oid === oid);
        const target = order && w.plan.slots.find((t) => t.order === order.j && !archived(t));
        const g =
          !url.has("daily") && target
            ? target.group
            : w.plan.groups.find((t) => t.home === group || String(t.groupNo) === group)?.groupNo;
        if (g) {
          choose(g);
          if (target) mark(target.id);
        }
        if (order && g && url.has("daily") && pendingQty(w.plan, order) > 0) {
          select({
            ...defaultPlace(w.plan, order, g),
            strategy: "manual",
            daily: Number(url.get("daily")),
            earliest: url.get("start") || factoryDate(),
          });
          setView("groups");
          toggle(true);
        } else if (order && !target) setView("orders");
        if (order && kit) {
          assume(orderStock(w.plan, order));
          const trial =
            !target && w.plan.groups.length && pendingQty(w.plan, order) > 0
              ? previewBooking(w.plan, w.rows, {
                  ...defaultPlace(w.plan, order, w.plan.groups.find((g) => !g.disabled)?.groupNo ?? 0),
                  strategy: "auto",
                }).data?.main
              : undefined;
          inspect({ r: order, slot: target || trial });
        }
      })
      .catch((e) => {
        if (live) fail(message(e));
      });
    return () => {
      live = false;
    };
  }, [revision]);
  useEffect(() => {
    if (!info) return;
    const timer = setTimeout(() => say(""), 3600);
    return () => clearTimeout(timer);
  }, [info]);
  const packed = useMemo(() => {
    if (!state) return;
    const { rows, plan } = state;
    const ranked = lineRows(plan, rows);
    const pending = rows.filter((r) => pendingQty(plan, r) > 0).map((r) => pendingRow(plan, r, -r.j, pendingQty(plan, r)));
    const visible = ranked
      .filter((r) => plan.slots.some((s) => s.id === r.j && !archived(s)))
      .map((r) => ({
        ...r,
        home: r.gid,
        groupNo: plan.groups.find((t) => t.home === r.gid)!.groupNo,
      }));
    const capacity = new Map(capacityPlan(plan).slots.map((s) => [s.id, s.end]));
    return {
      ranked,
      pending,
      capacity,
      all: [...visible, ...pending],
      stats: queueStats(plan, ranked),
      count: countChanges(state.base.plan, plan),
    };
  }, [state]);
  const trial = useMemo(() => (choice && state ? previewBooking(state.plan, state.rows, choice) : undefined), [choice, state]);
  const t = trial?.data,
    group =
      t?.edit.group ?? (state?.plan.groups.some((g) => g.groupNo === chosen) ? chosen : (state?.plan.groups[0]?.groupNo ?? 0));
  const id = t?.main.id ?? focus;
  useEffect(() => {
    const list = workarea.current;
    if (!list) return;
    const block = list.querySelector<HTMLElement>('[data-slot-id="' + id + '"]');
    if (!block) {
      list.scrollTop = 0;
      return;
    }
    const d = block.getBoundingClientRect().top - list.getBoundingClientRect().top;
    if (d < 40 || d + block.offsetHeight > list.clientHeight) list.scrollTop += d - 56;
  }, [id, group, t?.edit.before, view, calendar, showPast]);
  if (!state || !packed)
    return (
      <div className="fl-load">
        {err || "正在读取排单…"}
        {err && <Button onClick={read}>重新读取</Button>}
      </div>
    );
  const w = state,
    { rows, plan, base, editing } = w;
  const { pending, stats, all, count } = packed;
  const g = stats.find((s) => s.no === group);

  if (state.conflict)
    return (
      <div className="fl-load">
        正式排单已更新，原草稿无法继续使用。
        {!readOnly && (
          <Button
            disabled={busy}
            onClick={() =>
              void submitBoard({
                mode: "discard",
                revision: w.revision,
                source: w.source,
                requestId: crypto.randomUUID(),
              })
                .then(set)
                .catch((e) => fail(message(e)))
            }
          >
            放弃冲突草稿
          </Button>
        )}
        {err}
      </div>
    );
  if (!g)
    return (
      <div className="fl-load">
        暂无启用的生产组<Button onClick={read}>重新读取</Button>
        {rows.map((r) => (
          <div key={r.j}>
            {r.d} · {r.c}　{amount(pendingQty(plan, r))} 件{" "}
            <Button variant="text" onClick={() => onDetail(r.oid)}>
              查看订单排单
            </Button>
          </div>
        ))}
      </div>
    );
  const held = readOnly || busy;
  const seed = (j: number) => rows.find((r) => r.j === j)!;
  const byId = (j: number) => plan.slots.find((s) => s.id === j);
  const selected = choice ? seed(choice.order) : null;
  const projected = t?.updated || plan;
  const queue = lines(projected, group);
  const future = queue.filter((s) => s.state === "planned"),
    past = queue.filter(archived);
  const online = g.online,
    source = online ? seed(online.order) : null;
  const dueToFinish = online && awaitingFinish(online, today);
  const ranked = t ? lineRows(projected, rows) : packed.ranked;
  const activeRows = ranked.filter((r) => queue.some((s) => !archived(s) && s.id === r.j));
  const end = tail(ranked, g.gid);
  const sorted = [...stats].sort((a, b) =>
    sort === "tail"
      ? a.tail.localeCompare(b.tail)
      : sort === "late"
        ? b.late - a.late
        : sort === "count"
          ? b.count - a.count
          : a.no - b.no,
  );
  const feedLine = w.live.slots.find((s) => s.id === feed);
  const previewRelease: Release = { v: base.v + 1, name: "排单草稿", note: "", plan, time: new Date().toISOString() };
  const hasDialog = dialog || material || feedLine || batch;
  async function send(a: Action, notice?: string) {
    if (held || lock.current) return;
    lock.current = true;
    loading(true);
    fail("");
    say("");
    let old = w;
    try {
      const post = (action: Action) =>
        submitBoard({ ...action, revision: old.revision, source: old.source, requestId: crypto.randomUUID() });
      if (a.mode === "edit" && !old.editing) {
        old = await post({ mode: "start" });
        set(old);
      }
      const next = await post(a);
      set(next);
      modal(undefined);
      setBatch(undefined);
      feedback(undefined);
      inspect(undefined);
      if (a.mode === "edit" && (a.edit.kind === "stock" || a.edit.kind === "supply")) {
        if (
          choice &&
          !choice.id &&
          choice.order === a.edit.order &&
          choice.earliest === defaultPlace(old.plan, seed(choice.order), group).earliest
        )
          select({ ...choice, earliest: defaultPlace(next.plan, seed(choice.order), group).earliest });
      } else if (a.mode === "start" || (a.mode === "edit" && a.edit.kind === "urgent")) {
        /* keep the current preview */
      } else {
        select(undefined);
        mark(undefined);
        choose(group);
      }
      if (a.mode === "edit" && a.edit.kind === "place") {
        choose(a.edit.group);
        mark(a.edit.id || old.plan.next);
        record(0);
      }
      if (a.mode === "feedback") {
        const line = next.live.slots.find((x) => x.id === a.input.id)!;
        choose(line.group);
        record(!a.choice && line.end !== old.live.slots.find((l) => l.id === line.id)?.end ? line.group : 0);
        notice = line.endDifference ? "已下线 · 实产 " + amount(line.completed) + " · 结束差额 " + amount(line.endDifference) : line.shortClose
          ? "已结单 · 实产 " + amount(line.completed) + " · 短装 " + amount(line.shortClose.quantity)
          : line.state === "paused"
            ? amount((line.original || 0) - line.completed) + " 已退回待排区"
            : next.last + "已记录";
      }
      if (a.mode === "link" || (a.mode === "feedback" && a.choice)) {
        record(0);
        notice = a.mode === "link" ? "后单已放入草稿" : "反馈已记录 · 后单已放入草稿";
      }
      if (a.mode === "batch") {
        switchView("groups");
        toggle(false);
        record(0);
        notice = "批量试排已放入草稿，可整批撤销";
      }
      if (a.mode === "discard") record(0);
      if (a.mode === "save") {
        notice = "已保存 V" + next.base.v + " · 可在版本中导出 PDF";
        record(0);
      }
      if (a.mode === "start") switchView("groups");
      say(notice || "");
    } catch (e) {
      fail(message(e));
    } finally {
      lock.current = false;
      loading(false);
    }
  }
  function add(edit: Edit) {
    try {
      applyEdit(plan, rows, edit);
      void send(
        { mode: "edit", edit },
        edit.kind === "return"
          ? "已退回待排区 · 草稿已暂存"
          : edit.kind === "stock"
            ? "物料假设已暂存"
            : edit.kind === "supply"
              ? "物料日期已更新，已排时段保留原日期"
              : "",
      );
    } catch (e) {
      fail(message(e));
    }
  }
  function start(order: number, at?: number | null, no = group) {
    if (held) return;
    const r = seed(order);
    if (!r || !pendingQty(plan, r)) return;
    const item = defaultPlace(plan, r, no);
    select({ ...item, strategy: at === undefined ? "auto" : "manual", before: at ?? null });
    choose(no);
    mark(undefined);
    fail("");
    switchView("groups");
  }
  function adjust(s: Line, at?: number | null, no = s.group) {
    if (held || s.state !== "planned") return;
    const items = lines(plan, s.group),
      next = items[items.indexOf(s) + 1];
    select({
      kind: "place",
      id: s.id,
      order: s.order,
      group: no,
      before: at === undefined ? (next?.id ?? null) : at,
      strategy: "manual",
      daily: s.daily,
      q: s.q,
      earliest: s.earliest || factoryDate(),
      wait: true,
      capacity: true,
      details: s.details || "",
    });
    choose(no);
    mark(undefined);
    fail("");
    switchView("groups");
  }
  function patch(changes: Partial<Choice>) {
    choose(changes.group ?? group);
    select((x) => x && { ...x, ...changes });
    fail("");
  }
  function pickGroup(no: number) {
    choose(no);
    mark(undefined);
    show(false);
    fail("");
    setPane("queue");
    if (choice) patch({ group: no, strategy: choice.id ? "manual" : "group", before: null });
  }
  function placeAt(before: number | null) {
    if (choice) patch({ strategy: "manual", before, group });
    else setPane("pending");
  }
  function drop(no: number, before: number | null) {
    const key = moving;
    drag(0);
    hover(undefined);
    if (key < 0) start(-key, before, no);
    if (key > 0 && before !== key) {
      const s = byId(key);
      if (s) adjust(s, before, no);
    }
  }
  function zone(no: number, before: number | null) {
    const field = no + "-" + before;
    return {
      onDragOver: (e: DragEvent) => {
        if (moving && moving !== before) {
          e.preventDefault();
          hover(field);
        }
      },
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        drop(no, before);
      },
      "data-drop": !!moving && over === field,
    };
  }
  function open(j: number, slot?: Line) {
    const r = seed(j);
    fail("");
    assume(orderStock(plan, r));
    const suggested =
      !slot && pendingQty(plan, r) > 0
        ? previewBooking(plan, rows, { ...defaultPlace(plan, r, group), strategy: "auto" }).data?.main
        : undefined;
    inspect({ r, slot: slot ?? suggested });
  }
  function stage(s: Line) {
    feedback(s.id);
    fail("");
  }
  function popup(d: Dialog) {
    fail("");
    modal(d);
  }
  async function showVersions() {
    if (lock.current) return;
    lock.current = true;
    loading(true);
    fail("");
    try {
      const list = await request<Release[]>(undefined, true);
      history(list);
      popup("history");
    } catch (e) {
      fail(message(e));
    } finally {
      lock.current = false;
      loading(false);
    }
  }
  function review() {
    try {
      checkPlan(plan, rows, true);
      popup("review");
    } catch (e) {
      const first = stats.find((t) => t.clash);
      if (first) {
        choose(first.no);
        switchView("groups");
        select(undefined);
      }
      fail(message(e));
    }
  }
  function flow() {
    setPolicy("smart");
    popup("flow");
  }
  function locate(j: number) {
    const s = byId(j);
    if (!s) return;
    select(undefined);
    choose(s.group);
    mark(j);
    switchView("groups");
  }
  const multi = material && projected.slots.some((s) => s.order === material.r.j && s.id !== material.slot?.id && !archived(s));
  const alert = err && (
    <div className="fl-err" role="alert">
      {err} <button onClick={read}>重新读取</button>
    </div>
  );
  const preferred = t?.decision && t.decision.tone !== "good" ? undefined : t?.ranking.all[0];
  const lineMaterial = (s: Line, r: Seed) => linkMaterial(projected, r, s);
  const materials = new Map(future.map((s) => [s.id, lineMaterial(s, seed(s.order))]));
  const splitOrders = new Set<number>(),
    seen = new Set<number>();
  for (const s of projected.slots.filter((v) => !archived(v))) {
    if (seen.has(s.order)) splitOrders.add(s.order);
    seen.add(s.order);
  }
  const toCheck = future.filter(
    (s) => materials.get(s.id)?.label === "物料待核" && s.id !== t?.main.id && !splitOrders.has(s.order),
  );
  const allPending = toCheck.length > 0 && toCheck.length === future.length - (t ? 1 : 0);
  const conflictGroups = stats.filter((s) => s.clash);
  const flowResult = dialog === "flow" ? links(plan, rows, group, policy === "smart", today) : null;
  const linkChoice = choiceFor(flowResult, policy);
  const forecast = online?.forecastEnd && online.forecastEnd !== online.end ? online.forecastEnd : "";
  return (
    <div className="fl-planning lb-board">
      <NextHeader slot="views">
        <div className="ps-view-tabs fl-native-tabs" role="group" aria-label="生产计划视图">
          {(Object.keys(tabs) as View[])
            .filter((v) => v !== "materials" || session.hasPermission("style_progress.read"))
            .map((v) => (
              <button key={v} aria-pressed={view === v} className={view === v ? "active" : ""} onClick={() => switchView(v)}>
                {tabs[v]}
              </button>
            ))}
        </div>
      </NextHeader>
      <NextHeader>
        {view === "materials" && session.hasPermission("style_progress.read") && (
          <Button variant="secondary" onClick={() => window.location.assign("/production-scheduling?plan=1&view=0")}>
            出运试算
          </Button>
        )}
        <Button variant="secondary" disabled={busy} onClick={showVersions}>
          <FileDown />
          版本与导出
        </Button>
      </NextHeader>
      <header className="lb-toolbar">
        <div className="lb-title">
          <h2>{editing ? "排单中" : "生产计划"}</h2>
          <span>
            {editing
              ? busy
                ? "暂存中…"
                : w.undo
                  ? "草稿已暂存"
                  : "V" + base.v + " · 编辑中"
              : "V" + base.v + "　" + today.replaceAll("-", "/")}
          </span>
          {!!w.reports && (
            <button className="lb-text" onClick={review} disabled={!!choice}>
              {w.reports} 次生产反馈
            </button>
          )}
        </div>
        <div className="lb-buttons">
          {!choice && !!pending.length && (
            <Button
              variant="secondary"
              disabled={held}
              onClick={() => {
                fail("");
                setBatch("pending");
              }}
            >
              <Layers />
              批量试排
            </Button>
          )}
          {editing ? (
            <>
              <Button
                variant="secondary"
                onClick={() => send({ mode: "undo" })}
                disabled={!w.undo || held}
                aria-label="撤销"
                title="撤销上一步"
              >
                <Undo2 />
                撤销
              </Button>
              <Button
                variant="secondary"
                onClick={() => send({ mode: "redo" })}
                disabled={!w.redo || held}
                aria-label="重做"
                title="重做"
              >
                <Redo2 />
              </Button>
              <Button variant="secondary" onClick={() => popup("discard")} disabled={held}>
                放弃修改
              </Button>
              <Button
                disabled={!count || held || !!choice}
                onClick={review}
                title={choice ? "请先排入或取消试排" : "核对全部变更"}
              >
                保存计划{count ? "（" + count + "）" : ""}
              </Button>
            </>
          ) : (
            <>
              <button className="lb-extra" title="重新读取" onClick={read} disabled={busy} aria-label="重新读取">
                <RefreshCw />
              </button>
              {count > 0 && (
                <Button variant="secondary" disabled={held || !!choice} onClick={review}>
                  保存计划（{count}）
                </Button>
              )}
              <Button disabled={held} onClick={() => send({ mode: "start" })}>
                开始排单
              </Button>
            </>
          )}
        </div>
      </header>
      {!hasDialog && alert}
      {!!conflictGroups.length && !g.clash && (
        <p className="lb-alert">
          <button
            onClick={() => {
              pickGroup(conflictGroups[0].no);
              switchView("groups");
            }}
          >
            {conflictGroups.map((t) => t.no).join("、")} 组有排期冲突，查看后单 <ChevronRight />
          </button>
        </p>
      )}
      {info && (
        <div className="fl-flash" role="status">
          <Check />
          {info}
        </div>
      )}
      {view !== "groups" ? (
        <PlanningRegister
          plan={plan}
          seeds={rows}
          key={view}
          rows={all}
          view={view}
          details={(oid) => onDetail(oid)}
          start={(j) => start(-j)}
          locate={locate}
          open={(j) => (j < 0 ? open(-j) : open(byId(j)!.order, byId(j)))}
        />
      ) : (
        <>
          <div className="lb-mobile">
            <button aria-pressed={pane === "queue"} onClick={() => setPane("queue")}>
              生产队列
            </button>
            <button aria-pressed={pane === "pending"} onClick={() => setPane("pending")}>
              待排订单 · {pending.length}
            </button>
          </div>
          <div className="lb-grid" data-pane={pane}>
            <aside className="lb-panel lb-groups">
              <header className="lb-caption">
                <h2>
                  生产组 <span>{stats.length}</span>
                </h2>
              </header>
              <div className="lb-group-table">
                <div className="lb-group-row lb-label">
                  <button onClick={() => orderBy("number")}>组别{sort === "number" && <ArrowUp />}</button>
                  <button title="按待产排单行数排序，不含在线款" onClick={() => orderBy(sort === "count" ? "number" : "count")}>
                    排数{sort === "count" && <ArrowDown />}
                  </button>
                  <button onClick={() => orderBy(sort === "late" ? "number" : "late")}>
                    晚交{sort === "late" && <ArrowDown />}
                  </button>
                  <button title="按队尾可上线日期排序" onClick={() => orderBy(sort === "tail" ? "number" : "tail")}>
                    队尾{sort === "tail" && <ArrowUp />}
                  </button>
                </div>
                <div role="group" aria-label="生产组队列" className="lb-group-body">
                  {sorted.map((x) => (
                    <button
                      key={x.no}
                      data-group={x.no}
                      aria-pressed={x.no === group}
                      className="lb-group-row"
                      disabled={busy}
                      aria-label={
                        x.name +
                        "，队尾 " +
                        md(x.tail) +
                        "，" +
                        x.count +
                        " 段待产，晚交 " +
                        x.late +
                        " 段" +
                        (preferred?.no === x.no ? "，推荐组" : "")
                      }
                      onClick={() => pickGroup(x.no)}
                      {...zone(x.no, null)}
                    >
                      <b title={x.name}>
                        {x.no} 组{preferred?.no === x.no && <Star fill="currentColor" />}
                      </b>
                      <span>{x.count}</span>
                      <span className={x.clash ? "fl-bad" : x.late ? "fl-shift" : "lb-dash"}>
                        {x.clash ? "冲突" : x.late || "—"}
                      </span>
                      <strong>{md(x.tail)}</strong>
                    </button>
                  ))}
                </div>
              </div>
            </aside>
            <main className="lb-panel lb-middle">
              <header className="lb-caption lb-group-title">
                <h2 title={g.name}>{g.name.replace(/\s/g, "") === group + "组" ? g.name : group + " 组 · " + g.name}</h2>
                <select aria-label="选择生产组" value={group} onChange={(e) => pickGroup(Number(e.target.value))}>
                  {stats.map((n) => (
                    <option key={n.no} value={n.no}>
                      {n.name}
                    </option>
                  ))}
                </select>
                <div className="lb-tail">
                  队尾上线 <b>{md(g.tail)}</b>
                  {end !== g.tail && <b className="fl-shift"> → {md(end)}</b>}
                </div>
                {t?.current && choice && (
                  <Recommendations
                    key={choice.order}
                    all={t.ranking.all}
                    skipped={t.ranking.skipped}
                    current={t.current}
                    rows={t.directory}
                    source={{ ...t.r, q: choice.q }}
                    choose={(s) => patch(selectSlot(s))}
                    auto={choice.strategy === "auto"}
                    follow={() => patch({ strategy: "auto" })}
                  />
                )}
                <div className="fu-modes" role="group" aria-label="排单显示方式">
                  <button aria-pressed={!calendar} onClick={() => toggle(false)}>
                    <List />
                    列表
                  </button>
                  <button aria-pressed={calendar} onClick={() => toggle(true)}>
                    <CalendarDays />
                    日历
                  </button>
                </div>
              </header>
              {choice && selected && (
                <LinePreview
                  key={choice.order + "-" + choice.id}
                  input={choice}
                  source={selected}
                  p={plan}
                  trial={t ?? null}
                  err={trial?.error || ""}
                  busy={held}
                  patch={patch}
                  apply={add}
                  cancel={() => {
                    select(undefined);
                    choose(group);
                    fail("");
                  }}
                  materials={() => open(selected.j, t?.main)}
                />
              )}
              {!choice && (
                <section className="lb-live" aria-label="在线生产">
                  {online && source ? (
                    <>
                      <div className="lb-live-name">
                        <span className="lb-online" data-ready={!!dueToFinish}>
                          <i />
                          {dueToFinish ? "待确认下线" : "当前在线"}
                        </span>
                        <button onClick={() => open(source.j, online)}>
                          <b>{source.d}</b> <span>{source.c}</span>
                        </button>
                      </div>
                      <LiveProgress slot={online} today={today} />
                      <div className="lb-est">
                        <span>上线日期</span>
                        <b>{md(online.actualStart || online.start)}</b>
                      </div>
                      <div className="lb-est">
                        <span>计划下线{forecast ? " / 推算" : ""}</span>
                        <b className={late(source, online.end) ? "fl-bad" : ""}>
                          {md(online.end)}
                          {forecast && (
                            <small className={forecast > online.end ? "fl-bad" : "fl-shift"}> / {md(forecast)}</small>
                          )}
                        </b>
                      </div>
                      <Button variant="secondary" size="compact" disabled={held} onClick={() => stage(online)}>
                        生产反馈
                      </Button>
                    </>
                  ) : (
                    <>
                      <div className="lb-live-name">
                        <span>当前空闲</span>
                        <b>{g.first ? "下一款 " + seed(g.first.order).d : "暂无后单"}</b>
                      </div>
                      {g.first &&
                        (groupDirty(w.live, w.plan, group) ? (
                          <span className="lb-confirm">请先保存本组排期</span>
                        ) : (
                          <Button variant="secondary" disabled={held} onClick={() => stage(g.first!)}>
                            确认上线
                          </Button>
                        ))}
                    </>
                  )}
                </section>
              )}
              {g.clash && !choice && (
                <p className="lb-alert">
                  后单排期重叠
                  <button onClick={flow}>
                    智能衔接
                    <ChevronRight />
                  </button>
                </p>
              )}
              {!g.clash && !choice && recent === group && !!future.length && (
                <p className="lb-alert">
                  后单仍按原日期生产<button onClick={flow}>智能衔接</button>
                  <button onClick={() => record(0)}>保留原日期</button>
                </p>
              )}
              {calendar && activeRows.length ? (
                <PlanningCalendar
                  rows={activeRows}
                  baseDate={factoryDate()}
                  active={id}
                  trial={t?.main.id}
                  open={(key) => {
                    const s = queue.find((x) => x.id === key)!;
                    open(s.order, s);
                  }}
                  move={(key, slot) => adjust(byId(key)!, slot)}
                  insert={placeAt}
                />
              ) : (
                <section className="lb-sequence" ref={workarea} aria-label={g.name + "排单"}>
                  <div className="lb-seq-head">
                    <h3>
                      后续排单 <span>{future.length}</span>
                    </h3>
                    {toCheck.length > 0 && (
                      <span className="lb-pending-key">
                        <Clock3 />
                        {allPending ? (t ? "其余物料均待核" : "物料均待核") : "物料待核 " + toCheck.length}
                      </span>
                    )}
                    {choice
                      ? null
                      : !!future.length &&
                        !g.clash &&
                        recent !== group && (
                          <button className="lb-text" disabled={held} onClick={flow}>
                            智能衔接
                          </button>
                        )}
                  </div>
                  {future.length > 0 && (
                    <div className="lb-line lb-line-label">
                      <span>款号 / 客户</span>
                      <span>排量 / 日产</span>
                      <span>上线 → 下线</span>
                      <span>离厂日</span>
                      <span>{choice ? "插入位置" : "操作"}</span>
                    </div>
                  )}
                  {future.map((s, i) => {
                    const r = seed(s.order),
                      orig = byId(s.id),
                      was = base.plan.slots.find((o) => o.id === s.id);
                    const own = s.id === t?.main.id;
                    if (own)
                      return (
                        <button
                          key={s.id}
                          data-slot-id={s.id}
                          className="lb-selected lb-position"
                          onClick={() => open(s.order, s)}
                          aria-label={r.d + " 试排位置，查看物料"}
                        >
                          <span>试排位置</span>
                          <b>{r.d}</b>
                        </button>
                      );
                    const prev = choice ? orig : was;
                    const limit = !choice && packed.capacity.get(s.id);
                    const moved = prev && (prev.start !== s.start || prev.end !== s.end);
                    const delta = prev ? diffDays(prev.end, s.end) : 0;
                    const due = dueDay(r),
                      estimatedLate = !!(limit && limit > s.end && due && limit > due);
                    const left = due ? diffDays(limit && limit > s.end ? limit : s.end, due) : null;
                    const split = splitOrders.has(s.order);
                    const stockOK = materials.get(s.id)!;
                    const pendingKit = stockOK.label === "物料待核" && !split;
                    return (
                      <div
                        key={s.id}
                        data-slot-id={s.id}
                        className={"lb-line lb-item" + (moved ? " lb-moved" : focus === s.id ? " lb-marked" : "")}
                        {...zone(group, s.id)}
                      >
                        <div className="lb-code">
                          <span
                            draggable={!held}
                            onDragStart={(e) => {
                              drag(s.id);
                              e.dataTransfer.setData("text/plain", String(s.id));
                            }}
                            onDragEnd={() => {
                              drag(0);
                              hover(undefined);
                            }}
                          >
                            <GripVertical />
                          </span>
                          <button
                            title={[r.c, r.contract, stockOK.label, "查看物料与明细"].filter(Boolean).join(" · ")}
                            onClick={() => open(s.order, s)}
                          >
                            <span className="lb-name">
                              {plan.urgent.includes(s.order) && <i>急</i>}
                              <b>{r.d}</b>
                              {pendingKit && !allPending ? (
                                <Clock3 className="lb-pending-icon" role="img" aria-label="物料待核" />
                              ) : stockOK.tone === "bad" ? (
                                <span className="lb-short fl-bad">{stockOK.label}</span>
                              ) : null}
                            </span>
                            <small>
                              {[split ? "分段待核" : stockOK.tone === "muted" && !pendingKit ? stockOK.label : "", r.c]
                                .filter(Boolean)
                                .join(" · ")}
                            </small>
                          </button>
                        </div>
                        <QuantityCell row={r} slot={s} split={split} />
                        <div>
                          <b>{period(s.start, s.end)}</b>
                          <small
                            className={moved || (limit && limit > s.end) ? "fl-shift" : ""}
                            title={limit && limit > s.end ? "按日产与前款推算，实际排期未变" : undefined}
                          >
                            {limit && limit > s.end
                              ? "推算至 " + md(limit)
                              : moved
                                ? md(prev!.end) + " 下线 " + (delta > 0 ? "+" : "") + delta + " 天"
                                : !was
                                  ? "草稿新增"
                                  : was.group !== s.group
                                    ? "原 " + was.group + " 组"
                                    : s.details || ""}
                          </small>
                        </div>
                        <div>
                          <b>{md(due)}</b>
                          <small className={left === null || left === 0 ? "fl-shift" : left < 0 ? "fl-bad" : ""}>
                            {left === null
                              ? "待核"
                              : left === 0
                                ? "当天离厂"
                                : left < 0
                                  ? (estimatedLate ? "预计晚 " : "晚 ") + -left + " 天"
                                  : "余 " + left + " 天"}
                          </small>
                        </div>
                        <div className="lb-row-actions">
                          {choice ? (
                            <button className="lb-text" onClick={() => placeAt(s.id)}>
                              插在前面
                            </button>
                          ) : (
                            <>
                              <button className="lb-text" disabled={held} onClick={() => adjust(s)}>
                                调整
                              </button>
                              <button
                                className="lb-text"
                                disabled={held}
                                onClick={() => add({ kind: "return", id: s.id })}
                                title="整段退回待排区"
                              >
                                退回
                              </button>
                            </>
                          )}
                        </div>
                        {i === 0 && g.clash && !choice && <span className="lb-clash">排期冲突</span>}
                      </div>
                    );
                  })}
                  <button
                    className="lb-add"
                    disabled={held || (!choice && !pending.length)}
                    {...zone(group, null)}
                    onClick={() => (choice ? placeAt(null) : tailShow(true))}
                  >
                    <Plus />
                    {choice ? "排在队尾" : pending.length ? "选单排在队尾" : "暂无待排订单"}
                    {choice && tail(packed.ranked, g.gid, choice.id) !== g.tail && (
                      <> · {md(tail(packed.ranked, g.gid, choice.id))} 可上线</>
                    )}
                  </button>
                  {!!past.length && (
                    <div className="lb-past">
                      <button className="lb-extra" onClick={() => show(!showPast)} aria-expanded={showPast}>
                        <History />
                        已下线与暂停 · {past.length} 段<ChevronRight />
                      </button>
                      {showPast &&
                        past.map((s) => (
                          <button key={s.id} onClick={() => stage(s)}>
                            <b>{seed(s.order).d}</b>
                            <span>
                              {md(s.actualEnd)} {s.state === "paused" ? "暂停" : "下线"} · 完成 {amount(s.completed)}
                            </span>
                            <span>
                              {s.state === "paused"
                                ? "当时返排 " + amount((s.original || s.q) - s.q) + " · " + s.reason
                                : s.shortClose
                                  ? "短装结单 " + amount(s.shortClose.quantity)
                                  : s.endDifference ? "结束差额 " + amount(s.endDifference) : "已完成"}
                            </span>
                          </button>
                        ))}
                    </div>
                  )}
                </section>
              )}
              <footer className="lb-bottom">
                <span>首个整天 {md(work(end, 1))}</span>
                <span>
                  {choice
                    ? t?.decision && t.decision.tone !== "good"
                      ? "仅预留产能，开工前需核料"
                      : choice.strategy === "auto"
                        ? "自动推荐"
                        : choice.strategy === "group"
                          ? "本组推荐"
                          : "手动试排"
                    : "周日休 · 换款日各半产"}
                </span>
              </footer>
            </main>
            <PendingOrders
              rows={rows}
              plan={plan}
              pending={pending}
              active={choice?.order}
              revision={w.revision}
              busy={held}
              release={(id) => add({ kind: "clearHold", id, day: today })}
              pick={(j) => start(j)}
              urgent={(j) => add({ kind: "urgent", order: j })}
              drag={drag}
              onAll={() => switchView("orders")}
            />
          </div>
        </>
      )}
      {batch && (
        <LineBatch
          w={w}
          basis={batch}
          busy={held}
          error={err}
          close={close}
          preview={(spec) => request<BatchPreview>({ spec, revision: w.revision, source: w.source })}
          apply={(spec, digest) => send({ mode: "batch", spec, digest })}
        />
      )}
      {tailPick && (
        <OrderPicker
          orders={pending}
          group={group}
          tail
          close={() => tailShow(false)}
          select={(r) => {
            tailShow(false);
            start(-r.j, null);
          }}
        />
      )}
      {material && (
        <KitDrawer
          key={material.r.j}
          row={material.r}
          slot={material.slot}
          split={!!multi}
          trial={!!material.slot && !byId(material.slot.id)}
          qty={material.slot?.q ?? (pendingQty(plan, material.r) || material.r.q)}
          locked={held}
          busy={busy}
          close={close}
          history={() => {
            close();
            onDetail(material.r.oid);
          }}
          alert={alert}
          dirty={
            stock.qty !== orderStock(plan, material.r).qty ||
            stock.next !== orderStock(plan, material.r).next ||
            (stock.nextQty || "") !== (orderStock(plan, material.r).nextQty || "")
          }
          save={() => add({ kind: "stock", order: material.r.j, stock })}
          manual={
            <>
              <LineSupply
                plan={plan}
                row={{
                  ...material.r,
                  j: material.slot && byId(material.slot.id) ? material.r.j : -material.r.j,
                  q: material.slot?.q ?? (pendingQty(plan, material.r) || material.r.q),
                  p: material.slot?.daily || material.r.p,
                }}
                busy={held}
                apply={(date, note) => add({ kind: "supply", order: material.r.j, date, note })}
              />
              <PlanningMaterials
                panel="supply"
                row={{
                  ...material.r,
                  q: material.slot?.q ?? (pendingQty(plan, material.r) || material.r.q),
                  start: material.slot?.start,
                  end: material.slot?.end,
                }}
                daily={material.slot?.daily || material.r.p}
                start={material.slot?.start || ""}
                stock={stock}
                onStock={assume}
              />
            </>
          }
          basis={
            <>
              <section className="lb-amounts">
                <b>
                  整单 {amount(material.r.q)} · 待排 {amount(pendingQty(plan, material.r))}
                </b>
                {plan.slots
                  .filter((x) => x.order === material.r.j)
                  .map((s) => (
                    <div key={s.id}>
                      {s.group} 组 ·{" "}
                      {s.state === "planned"
                        ? "待产"
                        : s.state === "online"
                          ? "在线"
                          : s.state === "paused"
                            ? "暂停"
                            : s.shortClose
                              ? "短装结单"
                              : "下线"}{" "}
                      · {amount(s.q)}
                      {s.completed ? " · 完成 " + amount(s.completed) : ""}
                      {s.endDifference ? " · 结束差额 " + amount(s.endDifference) : ""}
                      {s.details ? " · " + s.details : ""}
                    </div>
                  ))}
                {multi ? (
                  <p>同单有其他排段。下方仅试算本段需求，现料按整单记录。建议与其他排段核对后再领料。</p>
                ) : (
                  material.slot &&
                  material.slot.q !== material.r.q && <p>按本段测算用料。颜色和分批离厂信息沿用整单，请核对剩余明细。</p>
                )}
              </section>
              {material.slot?.initialAdvice && (
                <div className="lb-amounts">
                  <b>批量试排时的依据</b>
                  <p>{material.slot.initialAdvice}</p>
                </div>
              )}
              <PlanningMaterials
                panel="facts"
                row={{
                  ...material.r,
                  q: material.slot?.q ?? (pendingQty(plan, material.r) || material.r.q),
                  start: material.slot?.start,
                  end: material.slot?.end,
                }}
                daily={material.slot?.daily || material.r.p}
                start={material.slot?.start || ""}
                stock={stock}
                onStock={assume}
              />
            </>
          }
        />
      )}
      {feedLine && (
        <LineFeedback
          plan={w.live}
          draft={plan}
          rows={rows}
          slot={feedLine}
          busy={held}
          error={err}
          clearError={() => fail("")}
          close={close}
          save={(input, choice) => send({ mode: "feedback", input, choice })}
        />
      )}
      {(dialog === "review" || dialog === "history") && (
        <LineReview
          rows={rows}
          from={dialog === "review" ? base : (versions.at(-2) ?? base)}
          to={dialog === "review" ? previewRelease : (versions.at(-1) ?? base)}
          history={dialog === "review" ? [] : versions}
          draft={dialog === "review"}
          busy={held}
          error={err}
          close={close}
          save={(note) => send({ mode: "save", note })}
        />
      )}
      <Modal
        open={dialog === "discard" || dialog === "flow"}
        className="fl-modal"
        onClose={close}
        closeDisabled={busy}
        title={dialog === "discard" ? "放弃本次排单？" : g.name + " · 智能衔接"}
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={close}>
              取消
            </Button>
            {dialog === "discard" && (
              <Button disabled={held} onClick={() => send({ mode: "discard" }, "已放弃排单草稿")}>
                放弃草稿
              </Button>
            )}
            {dialog === "flow" && (
              <Button
                disabled={held || !linkChoice}
                onClick={() => linkChoice && send({ mode: "link", group, choice: linkChoice })}
              >
                放入草稿
              </Button>
            )}
          </>
        }
      >
        <div className="lb-explain">
          {alert}
          {dialog === "discard" && <p>撤销未保存的排单和物料修改。已登记的生产反馈、完成数量和暂停返排仍然保留。</p>}
          {flowResult && <LinkPanel view={flowResult} policy={policy} choose={setPolicy} busy={held} standalone />}
        </div>
      </Modal>
    </div>
  );
}
