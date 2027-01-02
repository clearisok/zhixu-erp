"use client";
import { boardCommand, type BoardBody } from "../server/production-command";
import { MonthlyWorkshopReview } from "./monthly-workshop-review";
import { lazy, Suspense } from "react";
import { browserIdentityMode } from "@/features/server-auth/identity-mode";
const PlanningWorkspace=lazy(()=>import("./planning-workspace"));
const DynamicPlanning=lazy(()=>import("./dynamic-planning"));
import { NextHeader } from "@/components/foundation/app-shell";
import {useSearchParams} from "next/navigation";
import {nextDeskEnabled} from "@/features/quote-center/authority/quote-authority";
import {Timeline,PreviewReadiness} from "@/features/next-desk/timeline";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AppShell, Button, Card, Drawer, EmptyState, FloatingMenu, FormItem, MasterDetail, Modal, PageContainer, PageHeader, SearchField, Toolbar, UnsavedDraftDialog } from "@/components/foundation";
import { isDraftChanged } from "@/components/foundation/draft-state";
import { useProtectedRouter, useServerNavigationProtection } from "@/components/foundation/server-navigation-protection";
import { PermissionAuthorityProvider } from "@/features/permissions/components/permission-authority";
import { useServerSession } from "@/features/server-auth";
import { canonicalPlanJson } from "@/server/production-scheduling/canonical-json";
import { acknowledgeProductionPlanPending, readProductionPlanPending, saveProductionPlanPending } from "../server/production-plan-outbox";
import { editPlanForm, newPlanForm, planFormIntent, type PlanForm } from "../server/production-plan-form";
import { canonicalProductionCommand, productionPlanClient, ProductionPlanError, type Assignment, type ProductionCommand, type PlanGroupDirectory, type PlanHistoryRead, type PlanIntent, type PlanOrderDirectory, type PlanOrderRead, type PlanOrderSummary, type PlanPreview, type PlanQueueRead, type PlanResources, type VerifiedProductionOutcome, type ExecutionScope, type ExecutionPreview, type ExecutionHistoryRead, type OrderTrackingRead, type OrderTrackingPreview, type OrderTrackingHistoryRead } from "../server/production-plan-client";
import { executionFormIntent, newExecutionForm, type ExecutionForm } from "../server/production-execution-form";
import { ServerProductionPlanFields } from "./server-production-plan-fields";
import { ServerProductionExecutionFields } from "./server-production-execution-fields";
import { ServerProductionTrackingFields, type TrackingForm } from "./server-production-tracking-fields";

type Lease = { session: ReturnType<typeof useServerSession> };
type Editor = { order: PlanOrderRead; form: PlanForm; initial: PlanForm };
type ExecutionEditor = { scope: ExecutionScope; form: ExecutionForm; initial: ExecutionForm };
type TrackingEditor = { scope: OrderTrackingRead; form: TrackingForm; initial: TrackingForm; label: string };
type Action = { kind: "cancel"; order: PlanOrderRead; row: Assignment; reason: string }
  | { kind: "replan"; queue: PlanQueueRead; anchorDate: string; orderedIds: string[] | null };
type State = { lease: Lease; view: "groups" | "orders" | "warnings"; search: string; offset: number; allocation: "remaining" | "unassigned" | "partial" | "all";
  revision: number; groups?: PlanGroupDirectory; orders?: PlanOrderDirectory; queue?: PlanQueueRead; selectedGroupId: string;
  error: string; listError: string; notice: string; busy: boolean; pending: ProductionCommand | null; corrupt: boolean; receipt: "unchecked" | "pending" | "unknown";
  editor: Editor | null; action: Action | null; preview: PlanPreview | null; executionEditor: ExecutionEditor | null; executionPreview: ExecutionPreview | null;
  executionHistory: { read: ExecutionHistoryRead; executor: string } | null; confirmClose: boolean; history: PlanHistoryRead | null; detail: PlanOrderRead | null;
  trackingEditor: TrackingEditor | null; trackingPreview: OrderTrackingPreview | null; trackingHistory: { read: OrderTrackingHistoryRead; label: string } | null;
  detailTracking: OrderTrackingRead | null; detailTrackingError: string };
const safeError = (error: unknown) => error instanceof ProductionPlanError ? error.message : "操作未能安全完成，请重新读取或核对原请求。";
const resourceName = (resources: PlanResources, hash: string) => { const item = resources[hash]; return item?.executionType === "internal" ? item.group.name : item?.factory.name ?? "资料待核对"; };
const title = (order?: PlanOrderSummary) => order?.factoryStyleNo || order?.styleNo || order?.orderNo || "订单资料待核对";
const warningText: Record<string, string> = { production_over_completed: "实际完成超过本条计划，保留真实数量。", protected_overlap: "固定或已执行记录与前条排期重叠，保持原日期。", protected_end_missing: "受保护计划缺少结束日期", queue_replan_available: "后续队列可另行预览重排", historical_color_needs_review: "历史颜色需要核对", order_over_assigned: "完成与待执行计划占用超过当前订单需求", color_over_assigned: "此颜色完成与待执行计划占用超过来源需求" };

function Workspace() {
  const workParams=useSearchParams();
  const board=nextDeskEnabled() && browserIdentityMode()==="session";
  const [workshop, setWorkshop] = useState(false);
  const initialGroup=nextDeskEnabled()?workParams.get("group")||"":"";
  const session = useServerSession(), router = useProtectedRouter();
  const lease = useMemo(() => ({ session }), [session]), committed = useRef<Lease | null>(null), busyOwner = useRef<Lease | null>(null);
  // A manual retry requires a successful unknown lookup for these exact bytes in this session.
  const retryProof = useRef<{ lease: Lease; command: string } | null>(null);
  useLayoutEffect(() => { committed.current = lease; return () => { committed.current = null; }; }, [lease]);
  const isCurrent = useCallback(() => committed.current === lease && session.status === "authenticated", [lease, session]);
  const [owned, setOwned] = useState<State>(); const state = owned?.lease === lease ? owned : undefined;
  const change = useCallback((update: (value: State) => State) => { if (isCurrent()) setOwned(previous => previous?.lease === lease ? update(previous) : previous); }, [isCurrent, lease]);
  const fail = useCallback((error: unknown, list = false) => { if (!isCurrent()) return; if (error instanceof ProductionPlanError && error.status === 401) session.invalidate();
    else change(value => ({ ...value, [list ? "listError" : "error"]: safeError(error) })); }, [change, isCurrent, session]);
  const dirty = Boolean(state?.editor && isDraftChanged(state.editor.initial, state.editor.form) || state?.executionEditor && isDraftChanged(state.executionEditor.initial, state.executionEditor.form)
    || state?.trackingEditor && isDraftChanged(state.trackingEditor.initial, state.trackingEditor.form) || state?.action?.kind === "cancel" && state.action.reason
    || state?.action?.kind === "replan" && (state.action.orderedIds || state.action.anchorDate !== (state.action.queue.assignments[0]?.plannedStartDate ?? "")));
  const blocked = Boolean(state?.busy || state?.pending || state?.corrupt);
  useServerNavigationProtection({ dirty, blocked, message: "有生产操作结果待核对，请先核对原请求。" });
  useEffect(() => {
    let active = true; void Promise.resolve().then(() => {
      if (!active || !isCurrent() || !session.user) return;
      let pending: ProductionCommand | null = null, corrupt = false; retryProof.current = null;
      try { pending = readProductionPlanPending(window.sessionStorage, { userId: session.user.id }); } catch { corrupt = true; }
      if (!active || !isCurrent()) return;
      setOwned({ lease, view: "groups", search: "", offset: 0, allocation: "remaining", revision: 0, selectedGroupId: initialGroup, error: "", listError: "", notice: "", busy: false,
        pending, corrupt, receipt: "unchecked", editor: null, action: null, preview: null, executionEditor: null, executionPreview: null, executionHistory: null, confirmClose: false, history: null, detail: null,
        trackingEditor: null, trackingPreview: null, trackingHistory: null, detailTracking: null, detailTrackingError: "" });
    }); return () => { active = false; };
  }, [isCurrent, lease, session,initialGroup]);
  const view = state?.view, search = state?.search, offset = state?.offset, allocation = state?.allocation, revision = state?.revision;
  useEffect(() => {
    if (board || !view || !isCurrent() || search === undefined || offset === undefined || !allocation) return;
    let active = true;
    if (view === "groups") void productionPlanClient.groups({ search, offset, limit: 20, status: "relevant" }, isCurrent).then(groups => {
      if (active && isCurrent()) change(value => ({ ...value, groups, listError: "", selectedGroupId: groups.items.some(item => item.id === value.selectedGroupId) ? value.selectedGroupId : groups.items[0]?.id ?? "" }));
    }).catch(error => { if (active) fail(error, true); });
    else void productionPlanClient.orders({ search, offset, limit: 20, allocation: view === "warnings" ? "overassigned" : allocation }, isCurrent).then(orders => {
      if (active && isCurrent()) change(value => ({ ...value, orders, listError: "" }));
    }).catch(error => { if (active) fail(error, true); });
    return () => { active = false; };
  }, [board, view, search, offset, allocation, revision, isCurrent, change, fail]);
  const groupId = state?.selectedGroupId;
  useEffect(() => {
    if (board || !groupId || view !== "groups" || !isCurrent()) return;
    let active = true; void productionPlanClient.queue(groupId, isCurrent).then(queue => { if (active && isCurrent()) change(value => ({ ...value, queue, error: "" })); }).catch(error => { if (active) fail(error); });
    return () => { active = false; };
  }, [board, groupId, view, revision, isCurrent, change, fail]);
  const detailRead = state?.detail;
  const detailOwner = useRef<PlanOrderRead | null>(null);
  useLayoutEffect(() => { detailOwner.current = detailRead ?? null; return () => { detailOwner.current = null; }; }, [detailRead, lease]);
  useEffect(() => {
    if (!detailRead || !isCurrent()) return;
    let active = true;
    // Optional follow-up data never delays the existing order plan drawer.
    // The exact drawer instance and lease own every late response, including 401.
    const ownsDrawer = () => active && isCurrent() && detailOwner.current === detailRead;
    void productionPlanClient.orderTracking(detailRead.order.id, ownsDrawer).then(tracking => {
      if (ownsDrawer()) change(value => value.detail === detailRead ? { ...value, detailTracking: tracking, detailTrackingError: "" } : value);
    }).catch(error => {
      if (!ownsDrawer()) return;
      if (error instanceof ProductionPlanError && error.status === 401) fail(error);
      else change(value => value.detail === detailRead ? { ...value, detailTracking: null, detailTrackingError: safeError(error) } : value);
    });
    return () => { active = false; };
  }, [detailRead, isCurrent, change, fail]);
  const refresh = () => change(value => ({ ...value, revision: value.revision + 1, groups: undefined, orders: undefined, queue: undefined, listError: "" }));
  const start = () => { if (!state || busyOwner.current === lease || !isCurrent()) return false; busyOwner.current = lease; change(value => ({ ...value, busy: true, error: "", notice: "" })); return true; };
  const finish = () => { if (busyOwner.current === lease) { busyOwner.current = null; change(value => ({ ...value, busy: false })); } };
  async function openEditor(orderId: string, assignmentId?: string, cancel = false, retain = false, preset?:Partial<PlanForm>) {
    if (blocked || !start()) return;
    try {
      const order = await productionPlanClient.order(orderId, isCurrent); if (!isCurrent()) return;
      const row = assignmentId ? order.assignments.find(item => item.id === assignmentId && item.status === "planned") : undefined;
      if (assignmentId && !row) throw new ProductionPlanError(409, "production_assignment_version_conflict");
      if (cancel && !order.canEdit) throw new ProductionPlanError(409, "production_order_frozen");
      if (cancel && row) change(value => ({ ...value, action: { kind: "cancel", order, row, reason: "" }, editor: null, preview: null, executionEditor: null, executionPreview: null, detail: null, trackingEditor: null, trackingPreview: null, trackingHistory: null }));
      else {
        const initial = row ? editPlanForm(order, row) : newPlanForm(order);
        change(value => ({ ...value, editor: { order, initial, form: retain && value.editor?.form.orderId === orderId ? { ...value.editor.form, expectedPlanVersion: order.order.planVersion, expectedVersion: row?.version ?? 0 } : {...initial,...preset} }, action: null, preview: null,
          detail: null, executionEditor: null, executionPreview: null, trackingEditor: null, trackingPreview: null, trackingHistory: null, notice: retain ? "订单版本已重新读取，输入已保留，请重新预览差异。" : "" }));
      }
    } catch (error) { fail(error); } finally { finish(); }
  }
  async function preview(intent: PlanIntent) {
    if (blocked || !start()) return;
    try { const result = await productionPlanClient.preview(intent, isCurrent); if (isCurrent()) change(value => ({ ...value, preview: result })); }
    catch (error) { fail(error); } finally { finish(); }
  }
  const previewEditor = () => { if (!state?.editor) return; try { void preview(planFormIntent(state.editor.form)); } catch (error) { fail(error); } };
  async function openExecution(orderId: string, assignmentId: string, end = false, retain = false) {
    if (blocked || !start()) return;
    try {
      const order = await productionPlanClient.order(orderId, isCurrent), row = order.assignments.find(item => item.id === assignmentId);
      if (!row) throw new ProductionPlanError(409, "production_assignment_version_conflict");
      if (!order.canComplete || !session.hasPermission("schedule.complete")) throw new ProductionPlanError(403, "permission_denied");
      if (row.status === "cancelled" && !order.executions[row.id]) throw new ProductionPlanError(409, "production_cancelled_assignment_has_no_execution");
      if (!isCurrent()) return;
      const scope = { order, assignment: row, queue: null }, initial = newExecutionForm(scope, end);
      change(value => ({ ...value, executionEditor: { scope, initial, form: retain && value.executionEditor?.scope.assignment.id === row.id ? value.executionEditor.form : initial },
        executionPreview: null, editor: null, action: null, preview: null, detail: null, history: null, executionHistory: null, trackingEditor: null, trackingPreview: null, trackingHistory: null,
        notice: retain ? "实际记录和版本已重新读取，输入已保留，请重新预览差异。" : "" }));
    } catch (error) { fail(error); } finally { finish(); }
  }
  async function previewExecution(replan = false) {
    if (!state?.executionEditor || blocked || !start()) return;
    try {
      const { form } = state.executionEditor; let { scope } = state.executionEditor;
      // Recording this assignment must not depend on an unrelated full-queue read.
      // Read/freeze the queue only after the user explicitly chooses linked replanning.
      if (replan) {
        if (!scope.assignment.productionGroupId || !session.hasPermission("schedule.edit")) throw new ProductionPlanError(403, "permission_denied");
        scope = { ...scope, queue: await productionPlanClient.queue(scope.assignment.productionGroupId, isCurrent) };
        if (!isCurrent()) return;
        const updatedScope = scope;
        change(value => value.executionEditor ? { ...value, executionEditor: { ...value.executionEditor, scope: updatedScope } } : value);
      }
      const intent = executionFormIntent(scope, form, replan);
      const result = await productionPlanClient.executionPreview(intent, scope, isCurrent);
      if (isCurrent()) change(value => ({ ...value, executionPreview: result }));
    } catch (error) { fail(error); } finally { finish(); }
  }
  const close = () => { if (!state || state.busy || blocked) return; if (dirty) change(value => ({ ...value, confirmClose: true })); else change(value => ({ ...value, editor: null, action: null, preview: null, executionEditor: null, executionPreview: null, trackingEditor: null, trackingPreview: null, error: "" })); };
  function applied(command: ProductionCommand, result: VerifiedProductionOutcome) {
    if (!isCurrent() || !session.user) return;
    acknowledgeProductionPlanPending(window.sessionStorage, { userId: session.user.id }, command);
    change(value => ({ ...value, pending: null, corrupt: false, receipt: "unchecked", preview: null, executionPreview: null, trackingPreview: null, detailTracking: null, revision: value.revision + 1, groups: undefined, orders: undefined, queue: undefined,
      ...(result.status === "applied" ? { editor: null, action: null, executionEditor: null, trackingEditor: null, error: "", notice: result.changed ? command.intent.action === "board" ? "原操作已生效，已重新读取排单。" : command.intent.action === "set_order_tracking" ? "物料与运输已保存。" : command.intent.action === "record_execution" ? "实际进度已保存。" : "排单已保存。" : "记录没有变化。" }
        : { error: new ProductionPlanError(result.error.status, result.error.code).message, notice: "本次未应用，请重新读取后再预览。" }) }));
  }
  async function postBoard(body: BoardBody) {
    const command = boardCommand(body);
    if (!session.user || blocked || !start()) throw new Error("请先核对原请求");
    const scope = { userId: session.user.id };
    try {
      // Share one actor/tab outbox with plan details, execution and tracking.
      try {
        saveProductionPlanPending(window.sessionStorage, scope, command);
      } catch {
        change(value => ({ ...value, corrupt: true }));
        throw new Error("无法保留原请求，本次没有发送。");
      }
      let saved;
      try {
        saved = await productionPlanClient.executeBoard(command, isCurrent);
        if (!isCurrent()) throw new Error("登录状态已变化");
        acknowledgeProductionPlanPending(window.sessionStorage, scope, command);
      } catch (error) {
        change(value => ({ ...value, pending: command, receipt: "unchecked" }));
        if (error instanceof ProductionPlanError && error.status === 401) session.invalidate();
        throw new Error("提交结果待核对，已保留原请求。");
      }
      if (!saved.workspace || saved.outcome.status === "rejected") {
        const code = saved.outcome.status === "rejected" ? saved.outcome.error.code : "";
        throw new Error(code.startsWith("board_rule_") ? code.slice("board_rule_".length)
          : code === "board_stale" ? "其他窗口已经更新。请重新读取，再继续调整。"
          : code === "board_native_inconsistent" ? "订单和计划记录不一致，操作已回滚。"
          : "操作未完成，请重新读取后核对。");
      }
      return saved.workspace;
    } finally { finish(); }
  }
  async function send(command?: ProductionCommand) {
    if (!state || !session.user || state.corrupt || (!command && (state.pending || !state.preview && !state.executionPreview && !state.trackingPreview))) return;
    if (command && (state.receipt !== "unknown" || retryProof.current?.lease !== lease
      || retryProof.current.command !== canonicalPlanJson(command) || !state.pending || canonicalPlanJson(state.pending) !== canonicalPlanJson(command))) return;
    if (!start()) return;
    try {
      let cached: ProductionCommand | null;
      try { cached = readProductionPlanPending(window.sessionStorage, { userId: session.user.id }); }
      catch { change(value => ({ ...value, corrupt: true, error: "本机待核对记录无法安全读取，本次没有发送。" })); return; }
      if (command ? !cached || canonicalPlanJson(cached) !== canonicalPlanJson(command) : cached !== null) {
        change(value => ({ ...value, corrupt: true, error: "本机待核对记录已变化，已暂停保存，请重新读取后核对。" })); return;
      }
      retryProof.current = null;
      const selected = state.trackingPreview ?? state.executionPreview ?? state.preview;
      const input = command ?? canonicalProductionCommand({ requestId: crypto.randomUUID(), intent: selected?.intent, previewHash: selected?.previewHash });
      try { saveProductionPlanPending(window.sessionStorage, { userId: session.user.id }, input); }
      catch { change(value => ({ ...value, corrupt: true, error: "待核对记录无法安全保存，本次没有发送。请先核对本机记录。" })); return; }
      change(value => ({ ...value, pending: input, receipt: "unchecked" }));
      const result = await productionPlanClient.execute(input, isCurrent); if (isCurrent()) applied(input, result);
    } catch (error) { fail(error); } finally { finish(); }
  }
  async function check() {
    if (!state?.pending || !start()) return;
    const command = state.pending; retryProof.current = null;
    change(value => ({ ...value, receipt: "unchecked" }));
    try { const result = await productionPlanClient.receipt(command, isCurrent); if (!isCurrent() || !session.user) return;
      const cached = readProductionPlanPending(window.sessionStorage, { userId: session.user.id });
      if (!cached || canonicalPlanJson(cached) !== canonicalPlanJson(command)) {
        change(value => ({ ...value, corrupt: true, error: "本机待核对记录已变化，无法确认原操作。" })); return;
      }
      if (result.state === "known") applied(command, result.result);
      else {
        if (result.state === "unknown") retryProof.current = { lease, command: canonicalPlanJson(command) };
        change(value => ({ ...value, receipt: result.state, notice: result.state === "pending" ? "原操作仍在处理中，请稍后再核对。" : "暂未找到原操作回执。可继续核对，或明确重试原编号与原内容。" }));
      }
    } catch (error) { fail(error); } finally { finish(); }
  }
  async function history(row: Assignment, next = false) {
    if (!start()) return;
    try { const previous = next ? state?.history : null;
      const result = await productionPlanClient.history(row.id, previous?.nextOffset ?? 0, previous?.asOfVersion ?? null, isCurrent);
      if (isCurrent()) change(value => ({ ...value, detail: null, executionHistory: null, trackingHistory: null, history: previous ? { ...result, resources: { ...previous.resources, ...result.resources }, history: [...previous.history, ...result.history] } : result }));
    } catch (error) { fail(error); } finally { finish(); }
  }
  async function historyExecution(row: Assignment, next = false, resources: PlanResources = state?.detail?.resources ?? state?.queue?.resources ?? state?.history?.resources ?? {}) {
    if (!start()) return;
    try {
      const previous = next ? state?.executionHistory : null;
      const result = await productionPlanClient.executionHistory(row.id, previous?.read.nextOffset ?? 0, previous?.read.asOfVersion ?? null, isCurrent);
      if (isCurrent()) change(value => ({ ...value, detail: null, history: null, trackingHistory: null, executionHistory: { executor: previous?.executor ?? resourceName(resources, row.resourceSnapshotHash),
        read: previous ? { ...result, history: [...previous.read.history, ...result.history] } : result } }));
    } catch (error) { fail(error); } finally { finish(); }
  }
  async function openOrderPlans(orderId: string) {
    if (!start()) return;
    try { const detail = await productionPlanClient.order(orderId, isCurrent); if (isCurrent()) change(value => ({ ...value, detail, detailTracking: null, detailTrackingError: "", history: null, executionHistory: null, trackingHistory: null })); }
    catch (error) { fail(error); } finally { finish(); }
  }
  const trackingLabel = (orderId: string, fallback: string) => {
    const summary = state?.detail?.summary.id === orderId ? state.detail.summary : state?.queue?.ordersById[orderId] ?? state?.orders?.items.find(item => item.id === orderId);
    return summary ? title(summary) : fallback;
  };
  async function openTracking(orderId: string, retain = false) {
    if (blocked || !start()) return;
    try {
      const scope = await productionPlanClient.orderTracking(orderId, isCurrent); if (!isCurrent()) return;
      const initial = { supplyHubId: scope.tracking?.supplyHubId ?? null, remark: scope.tracking?.remark ?? "" }, label = trackingLabel(orderId, scope.order.orderNo);
      change(value => ({ ...value, trackingEditor: { scope, initial, label: retain && value.trackingEditor ? value.trackingEditor.label : label,
        form: retain && value.trackingEditor?.scope.order.id === orderId ? value.trackingEditor.form : initial }, trackingPreview: null,
        editor: null, executionEditor: null, action: null, preview: null, executionPreview: null, detail: null, history: null, executionHistory: null, trackingHistory: null,
        notice: retain ? "仓库、订单与版本已重新读取，输入已保留，请重新预览差异。" : "" }));
    } catch (error) { fail(error); } finally { finish(); }
  }
  async function previewTracking() {
    if (!state?.trackingEditor || blocked || !start()) return;
    try {
      const { scope, form } = state.trackingEditor;
      if (!session.hasPermission("schedule.edit")) throw new ProductionPlanError(403, "permission_denied");
      if (!scope.canEdit) throw new ProductionPlanError(409, "production_order_read_only");
      const result = await productionPlanClient.orderTrackingPreview({ action: "set_order_tracking", orderId: scope.order.id, expectedVersion: scope.tracking?.version ?? 0, data: form }, scope, isCurrent);
      if (isCurrent()) change(value => ({ ...value, trackingPreview: result }));
    } catch (error) { fail(error); } finally { finish(); }
  }
  async function historyTracking(orderId: string, next = false) {
    if (!start()) return;
    try {
      const previous = next && state?.trackingHistory?.read.order.id === orderId ? state.trackingHistory : null;
      const result = await productionPlanClient.orderTrackingHistory(orderId, previous?.read.nextOffset ?? 0, previous?.read.asOfVersion ?? null, isCurrent);
      if (isCurrent()) change(value => ({ ...value, detail: null, history: null, executionHistory: null, trackingHistory: {
        label: previous?.label ?? trackingLabel(orderId, result.order.orderNo), read: previous ? { ...result, history: [...previous.read.history, ...result.history] } : result } }));
    } catch (error) { fail(error); } finally { finish(); }
  }
  const queue = state?.queue?.groupId === groupId ? state?.queue : undefined;
  const movable = (row: Assignment) => row.dateMode === "auto_queue" && !queue?.executions[row.id] && Boolean(queue?.ordersById[row.orderId]?.eligible);
  const canReplan = Boolean(queue?.assignments.some(movable) && session.hasPermission("schedule.edit") && queue.group.enabled);
  const canMove = (index: number, direction: -1 | 1) => Boolean(canReplan && queue?.assignments[index] && queue.assignments[index + direction] && movable(queue.assignments[index]) && movable(queue.assignments[index + direction]));
  const replan = (orderedIds: string[] | null = null) => { if (queue && !blocked) change(value => ({ ...value, action: { kind: "replan", queue, anchorDate: queue.assignments[0]?.plannedStartDate ?? "", orderedIds }, editor: null, preview: null, executionEditor: null, executionPreview: null, trackingEditor: null, trackingPreview: null, trackingHistory: null, error: "" })); };
  const move = (index: number, direction: -1 | 1) => { if (!queue) return; const ids = queue.assignments.map(row => row.id); [ids[index], ids[index + direction]] = [ids[index + direction], ids[index]]; replan(ids); };
  const canEditor = Boolean(state?.editor && (state.editor.form.assignmentId ? state.editor.order.canEdit && session.hasPermission("schedule.edit") : state.editor.order.canCreate && session.hasPermission("schedule.create")));
  const canTracking = Boolean(state?.trackingEditor?.scope.canEdit && session.hasPermission("schedule.edit"));
  const canRetry = Boolean(state?.pending && state.receipt === "unknown" && !state.corrupt
    && (state.pending.intent.action === "board" ? session.hasPermission("schedule.create") && session.hasPermission("schedule.edit") && session.hasPermission("schedule.complete") : state.pending.intent.action === "record_execution" ? session.hasPermission("schedule.complete") && (!state.pending.intent.replan || session.hasPermission("schedule.edit")) : session.hasPermission(state.pending.intent.action === "create" ? "schedule.create" : "schedule.edit")));
  const directory = state?.view === "groups" ? state.groups : state?.orders;
  const chooseView = (value: State["view"]) => change(current => ({ ...current, view: value, offset: 0, search: "", groups: undefined, orders: undefined, listError: "" }));
  const page = (next: number) => change(value => ({ ...value, offset: next, groups: undefined, orders: undefined, listError: "" }));
  const orderLink = (id: string) => router.push(`/order-center/server-detail?id=${encodeURIComponent(id)}`);
  const previewOrders = state?.action?.kind === "replan" ? state.action.queue.ordersById
    : state?.editor ? { [state.editor.order.summary.id]: state.editor.order.summary }
      : state?.action?.kind === "cancel" ? { [state.action.order.summary.id]: state.action.order.summary } : {};

  const views = <div className="ps-view-tabs" role="group" aria-label="生产计划视图">{([["groups", "生产组"], ["orders", "未排订单"], ["warnings", "计划异常"]] as const).map(([key, label]) => <button key={key} aria-pressed={state?.view === key} className={state?.view === key ? "active" : ""} onClick={() => chooseView(key)}>{label}</button>)}{nextDeskEnabled() && browserIdentityMode()==="session" && session.hasPermission("style_progress.read") && <button aria-pressed={false} onClick={()=>router.push("/production-scheduling?plan=1&view=0")}>动态齐套</button>}</div>;
  return <PermissionAuthorityProvider can={session.hasPermission}>
    <PageContainer className={board?"ps-scheduling-page ps-server-scheduling-page ps-production-board":"ps-scheduling-page ps-server-scheduling-page"}>
      {nextDeskEnabled() && <>
        <NextHeader><Button variant="secondary" onClick={()=>setWorkshop(true)}>月度加工记录</Button></NextHeader>
        {workshop && <MonthlyWorkshopReview onClose={()=>setWorkshop(false)}/>}
      </>}
      {!board && <>
      {nextDeskEnabled()?<><div className="wb-row"><h2>生产计划</h2></div><NextHeader><Button variant="secondary" onClick={refresh}>重新读取</Button></NextHeader></>:<PageHeader eyebrow="PRODUCTION SCHEDULING" title="生产排单" count={directory ? `${directory.total} ${state?.view === "groups" ? "个生产组" : "张订单"}` : undefined}
        description="按生产组查看计划队列，再处理未排订单。" secondaryActions={<Button variant="secondary" onClick={refresh}>重新读取</Button>} />}
      {initialGroup&&workParams.get("order")&&state&&session.hasPermission("schedule.create")&&<div className="wn-notice">试排 · 日产 {workParams.get("daily")} 件 · {workParams.get("start")} 起
      <Button disabled={blocked||groupId!==initialGroup||!queue} onClick={()=>void openEditor(workParams.get("order")!,undefined,false,false,{executorId:initialGroup,dailyOutput:workParams.get("daily")||"",startDate:workParams.get("start")||""})}>核对试排订单</Button></div>}
      </>}
      {state?.notice && <p role="status">{state.notice}</p>}{state?.error && <p role="alert">{state.error}</p>}
      {(state?.pending || state?.corrupt) && <Card><p role="alert">{state.corrupt ? "本机待核对记录无法安全读取，已暂停新增保存。" : "有一条生产操作结果待核对；原请求已保留。"}</p>
        {state.pending && <Button variant="secondary" disabled={state.busy} onClick={() => void check()}>核对原请求</Button>}
        {canRetry && <Button disabled={state.busy} onClick={() => void send(state.pending!)}>重试原请求</Button>}
      </Card>}
      {board ? state && <Suspense fallback={<p role="status">正在读取排单…</p>}><PlanningWorkspace key={session.user?.id + (state.pending ? "-checking" : "")} post={postBoard} onDetail={openOrderPlans} nativeBlocked={blocked} revision={state.revision}/></Suspense> : <>
      {nextDeskEnabled() && <NextHeader slot="views">{views}</NextHeader>}
      <Toolbar className="ps-workspace-toolbar" search={<SearchField label="搜索排单" value={state?.search ?? ""} onChange={search => change(value => ({ ...value, search, offset: 0, groups: undefined, orders: undefined, listError: "" }))}
        placeholder={state?.view === "groups" ? "搜索生产组、地点或日历，空格为且" : "搜索订单、款号或客户，空格为且"} />}
        actions={nextDeskEnabled() ? undefined : views} />
      {state?.listError && <p role="alert">{state.listError}</p>}
      {state?.view === "groups" && <>{state.groups && !state.groups.items.length ? <Card><EmptyState title={state.search ? "没有匹配的生产组" : "暂无生产组"} description={state.search ? "请调整搜索关键词。" : "请先在基础设置维护生产组和工作日历。"} action={session.hasPermission("settings.production_group.edit") ? <Button variant="secondary" disabled={blocked} onClick={() => router.push("/basic-settings/production-groups")}>维护生产组</Button> : undefined} /></Card> : <><div className="ps-compact-group-picker"><label htmlFor="server-plan-group">当前生产组</label><select id="server-plan-group" className="qc-control" value={groupId ?? ""} onChange={event => change(value => ({ ...value, selectedGroupId: event.target.value, queue: undefined }))}>
        <option value="">请选择</option>{state.groups?.items.map(item => <option key={item.id} value={item.id}>{item.name} · {item.assignmentCount}条计划{item.enabled ? "" : "（已停用）"}</option>)}</select></div>
        <MasterDetail className="ps-scheduling-master-detail" selected={Boolean(groupId)} masterLabel="生产组总览" detailLabel="计划队列"
          master={<nav className="ps-group-master ps-group-overview ps-group-nav" aria-label="生产组总览">{state.groups?.items.map(item => <button type="button" key={item.id} className={item.id === groupId ? "active" : ""} onClick={() => {if(!nextDeskEnabled()||item.id!==groupId)change(value => ({ ...value, selectedGroupId: item.id, queue: undefined }));}}>
            <header><strong>{item.name}</strong>{!item.enabled && <em>已停用</em>}</header><span>{item.headOrderId ? `队首 ${title(state.groups?.ordersById[item.headOrderId])}` : "暂无待执行排单"}</span><b className="ps-group-pending">待执行 {item.pendingAssignmentCount} 条 · 已登记完成 {item.completedQuantity}</b><small>队尾 {item.plannedThroughDate ?? "—"}</small></button>)}
            {!state.groups && !state.listError && <p role="status">正在读取生产组…</p>}</nav>}
          detail={queue ? <Card className="ps-group-queue"><header><div><strong>{queue.group.name} · 计划队列</strong><span>计划 {queue.assignments.length} 条 · 已登记实际记录 {Object.keys(queue.executions).length} 条</span></div><Button variant="secondary" disabled={!canReplan || blocked || state.busy} onClick={() => replan()}>预览重排</Button></header>
            {nextDeskEnabled()&&<Timeline canMove={id=>canReplan&&queue.assignments.some(a=>a.id===id&&movable(a))} move={replan} key={queue.groupId+":"+state.revision} queue={queue} blocked={blocked} open={id=>void openOrderPlans(id)} go={url=>router.push(url)}/>}
            <div className="ps-queue-table-wrap"><table className="ps-queue-table"><thead><tr><th>顺序</th><th>款号 / 订单</th><th>数量（件）</th><th>生产窗口</th><th>日期方式</th><th>采用资源</th><th className="ps-sticky-action">操作</th></tr></thead>
              <tbody>{queue.assignments.map((row, index) => <tr key={row.id}><td data-label="顺序">{index + 1}</td><td data-label="款号 / 订单"><strong>{title(queue.ordersById[row.orderId])}</strong><small>{queue.ordersById[row.orderId]?.orderNo}</small>{!queue.ordersById[row.orderId]?.eligible && <small>历史 / 已冻结，仅查看</small>}</td><td data-label="数量（件）">计划 {row.plannedQuantity}<small>完成 {queue.executions[row.id]?.completedQuantity ?? "尚未登记"}</small>{row.colorNameSnapshot && <small>{row.colorNameSnapshot}</small>}</td>
                <td data-label="生产窗口">{row.plannedStartDate} → {row.plannedEndDate}<small>{queue.executions[row.id]?.status === "completed" ? `实际结束 ${queue.executions[row.id].actualCompletedDate}` : queue.executions[row.id] ? "进行中" : "尚未登记进度"}</small></td><td data-label="日期方式">{row.dateMode === "auto_queue" ? "自动队列" : "手工固定"}</td><td data-label="采用资源">{resourceName(queue.resources, row.resourceSnapshotHash)}</td><td data-label="操作" className="ps-sticky-action"><div className="ps-row-actions"><FloatingMenu label={`更多排单：${title(queue.ordersById[row.orderId])} · ${index + 1}`} menuClassName="ps-row-more-menu">
                  <Button variant="text" size="compact" onClick={() => orderLink(row.orderId)}>查看订单</Button><Button variant="text" size="compact" disabled={state.busy} onClick={() => void openOrderPlans(row.orderId)}>查看订单排单</Button><Button variant="text" size="compact" disabled={blocked} onClick={() => void openTracking(row.orderId)}>物料与运输</Button><Button variant="text" size="compact" disabled={state.busy} onClick={() => void history(row)}>查看历史</Button><Button variant="text" size="compact" disabled={state.busy} onClick={() => void historyExecution(row)}>查看执行历史</Button>
                  {session.hasPermission("schedule.complete") && queue.ordersById[row.orderId]?.eligible && <><Button variant="text" size="compact" disabled={blocked} onClick={() => void openExecution(row.orderId, row.id)}>{queue.executions[row.id]?.status === "completed" ? "更正实际记录" : "登记进度"}</Button>{queue.executions[row.id]?.status !== "completed" && <Button variant="text" size="compact" disabled={blocked} onClick={() => void openExecution(row.orderId, row.id, true)}>结束排单</Button>}</>}
                  {session.hasPermission("schedule.edit") && queue.ordersById[row.orderId]?.eligible && <><Button variant="text" size="compact" disabled={blocked} onClick={() => void openEditor(row.orderId, row.id)}>编辑排单</Button><Button variant="text" size="compact" disabled={blocked} onClick={() => void openEditor(row.orderId, row.id, true)}>取消排单</Button></>}
                  <Button variant="text" size="compact" disabled={!canMove(index, -1) || blocked} onClick={() => move(index, -1)}>上移</Button><Button variant="text" size="compact" disabled={!canMove(index, 1) || blocked} onClick={() => move(index, 1)}>下移</Button></FloatingMenu></div></td></tr>)}</tbody></table>
            </div>{!queue.assignments.length && <p className="ps-empty">这个生产组暂无计划。请从未排订单选择订单排单。</p>}</Card> : <Card><p role="status">{groupId ? "正在读取计划队列…" : "请选择生产组。"}</p></Card>} /></>}</>}
      {state && state.view !== "groups" && <>{state.view === "orders" && <div className="ps-pool-toolbar"><div className="ps-view-tabs">{([["remaining", "全部未排"], ["unassigned", "完全未排"], ["partial", "部分排单"], ["all", "全部订单"]] as const).map(([key, label]) => <button key={key} className={state.allocation === key ? "active" : ""} onClick={() => change(value => ({ ...value, allocation: key, offset: 0, orders: undefined }))}>{label}</button>)}</div></div>}
        {state.view === "warnings" && <p>{nextDeskEnabled()?"这里只列超排订单，备料风险请在生产组日历查看。":"核对已完成与待执行计划占用超出需求的数量；物料与物流风险尚未纳入。"}</p>}
        <Card className="ps-unscheduled-pool"><div className="ps-pool-row head"><span>款号 / 客户</span><span>订单数量</span><span>已排 / 已完成</span><span>{state.view === "warnings" ? "超排" : "可排"}</span><span>交期</span><span>计划状态</span><span>操作</span></div>
          {state.orders?.items.map(item => <div className="ps-pool-row" key={item.id}><span><strong>{title(item)}</strong><small>{item.customerName} · {item.orderNo}</small></span><span>{item.quantity ?? "待核实"}</span><span>{item.plannedQuantity}<small>完成 {item.completedQuantity}</small></span><span><strong>{(state.view === "warnings" ? item.overassignedQuantity : item.remainingQuantity) ?? "待核实"}</strong></span><span>{item.deliveryDate ?? "—"}</span><span>{{ unassigned: "完全未排", partial: "部分排单", allocated: "已排足", overassigned: "超排", unknown: "需求待核实" }[item.allocationState]}</span><span><Button variant="text" size="compact" disabled={state.busy} onClick={() => void openOrderPlans(item.id)}>查看排单</Button>{session.hasPermission("schedule.create") && <Button size="compact" disabled={blocked} onClick={() => void openEditor(item.id)}>排单</Button>}</span></div>)}
          {state.orders && !state.orders.items.length && <p className="ps-empty">当前筛选下没有订单。</p>}{!state.orders && !state.listError && <p role="status">正在读取订单…</p>}</Card></>}
      <div className="qc-master-actions"><Button variant="secondary" disabled={!directory || !state?.offset} onClick={() => page(Math.max(0, (state?.offset ?? 0) - 20))}>上一页</Button><span>{directory ? `${directory.offset + (directory.items.length ? 1 : 0)}–${directory.offset + directory.items.length} / ${directory.total}` : "正在读取…"}</span><Button variant="secondary" disabled={!directory?.hasMore} onClick={() => page((state?.offset ?? 0) + 20)}>下一页</Button></div>
      </>}
      <Modal className="ps-server-tracking-modal" open={Boolean(state?.trackingEditor && !state.trackingPreview)} title="物料与运输"
        description="维护本订单的集货仓与备注，保存前核对变更。" onClose={close} onSubmit={canTracking ? () => void previewTracking() : undefined}
        footer={<><Button variant="secondary" disabled={blocked} onClick={close}>{canTracking ? "取消" : "关闭"}</Button><Button variant="secondary" disabled={blocked} onClick={() => { if (state?.trackingEditor) void openTracking(state.trackingEditor.scope.order.id, true); }}>重新读取跟进</Button>
          {canTracking && <Button type="submit" disabled={blocked}>预览跟进</Button>}</>}>
        {state?.trackingEditor && <><h3>{state.trackingEditor.label}</h3><fieldset className="qc-readonly-fieldset" disabled={blocked}>
          <ServerProductionTrackingFields scope={state.trackingEditor.scope} form={state.trackingEditor.form} canEdit={canTracking} isCurrent={isCurrent}
            update={patch => change(value => value.trackingEditor ? { ...value, trackingEditor: { ...value.trackingEditor, form: { ...value.trackingEditor.form, ...patch } }, trackingPreview: null, error: "" } : value)} />
        </fieldset></>}{state?.error && <p role="alert">{state.error}</p>}
      </Modal>
      <Modal className="ps-server-tracking-preview" open={Boolean(state?.trackingPreview)} title="确认物料与运输" description="只保存本订单的集货仓与备注；订单数量、排期与实际产出保持原样。"
        onClose={() => { if (!blocked) change(value => ({ ...value, trackingPreview: null })); }}
        footer={<><Button variant="secondary" disabled={blocked} onClick={() => change(value => ({ ...value, trackingPreview: null }))}>返回修改</Button><Button disabled={blocked || !state?.trackingPreview?.changed} onClick={() => void send()}>确认保存</Button></>}>
        {state?.trackingPreview && <><div className="ps-order-context"><strong>{state.trackingEditor?.label}</strong><span>{state.trackingPreview.order.orderNo}</span></div>
          <div className="ps-queue-table-wrap"><table className="ps-queue-table"><thead><tr><th>修改项目</th><th>修改前</th><th>修改后</th></tr></thead><tbody>
            <tr><td>集货仓</td><td>{state.trackingPreview.before?.hubSnapshot?.name ?? "未设置"}</td><td>{state.trackingPreview.after.hubSnapshot?.name ?? "未设置"}{state.trackingPreview.after.hubSnapshot && !state.trackingPreview.after.hubSnapshot.enabled ? "（已停用）" : ""}</td></tr>
            <tr><td>备注</td><td className="ps-tracking-remark">{state.trackingPreview.before?.remark || "未填写"}</td><td className="ps-tracking-remark">{state.trackingPreview.after.remark || "未填写"}</td></tr>
          </tbody></table></div>{!state.trackingPreview.changed && <p>记录没有变化，无需再次保存。</p>}</>}{state?.error && <p role="alert">{state.error}</p>}
        {state?.pending && <Button variant="secondary" disabled={state.busy} onClick={() => void check()}>核对原请求</Button>}{canRetry && <Button disabled={state?.busy} onClick={() => void send(state!.pending!)}>重试原请求</Button>}
      </Modal>
      <Modal className="ps-server-execution-modal" open={Boolean(state?.executionEditor && !state.executionPreview)} title={state?.executionEditor?.form.status === "completed" ? "结束排单" : "登记生产进度"}
        description="实际记录与计划独立；先核对本单，再选择是否调整后续排期。" onClose={close} onSubmit={() => void previewExecution(false)}
        footer={<><Button variant="secondary" disabled={blocked} onClick={close}>取消</Button><Button variant="secondary" disabled={blocked} onClick={() => {
          const editor = state?.executionEditor; if (editor) void openExecution(editor.scope.assignment.orderId, editor.scope.assignment.id, false, true);
        }}>重新读取实际记录</Button><Button type="submit" disabled={blocked || !state?.executionEditor?.scope.order.canComplete}>{state?.executionEditor?.form.status === "completed" ? "仅记录结束" : "预览进度"}</Button>
          {state?.executionEditor?.scope.assignment.executionType === "internal" && state.executionEditor.scope.assignment.status === "planned" && session.hasPermission("schedule.edit") && <Button variant="danger" disabled={blocked || state.executionEditor.form.status !== "completed"}
            onClick={() => void previewExecution(true)}>结束并预览后续排期</Button>}</>}>
        {state?.executionEditor && <fieldset className="qc-readonly-fieldset" disabled={blocked}><ServerProductionExecutionFields scope={state.executionEditor.scope} form={state.executionEditor.form}
          update={patch => change(value => value.executionEditor ? { ...value, executionEditor: { ...value.executionEditor, form: { ...value.executionEditor.form, ...patch } }, executionPreview: null, error: "" } : value)} /></fieldset>}
        {state?.error && <p role="alert">{state.error}</p>}
      </Modal>
      <Modal className="ps-server-execution-preview" open={Boolean(state?.executionPreview)} title={state?.executionPreview?.intent.replan ? "确认更新后续排期" : "确认实际进度"}
        description={state?.executionPreview?.intent.replan ? "本单实际记录与列出的后续变更一起保存；固定及已有实际记录的排单保持原样。" : "只保存本单实际记录，不移动其他订单的排期。"}
        onClose={() => { if (!blocked) change(value => ({ ...value, executionPreview: null })); }}
        footer={<><Button variant="secondary" disabled={blocked} onClick={() => change(value => ({ ...value, executionPreview: null }))}>返回修改</Button><Button disabled={blocked || !state?.executionPreview || !state.executionPreview.changed && !state.executionPreview.planChanges.length} onClick={() => void send()}>确认保存</Button></>}>
        {state?.executionPreview && <><div className="ps-order-context"><strong>{title(state.executionEditor?.scope.order.summary)}</strong><span>{state.executionEditor?.scope.order.summary.orderNo} · {state.executionEditor?.scope.assignment.colorNameSnapshot || "整单"}</span></div>
          <div className="ps-queue-table-wrap"><table className="ps-queue-table"><thead><tr><th>修改项目</th><th>修改前</th><th>修改后</th></tr></thead><tbody>
            <tr><td>累计完成数量</td><td>{state.executionPreview.before?.completedQuantity ?? "尚未登记"}</td><td>{state.executionPreview.after.completedQuantity}</td></tr>
            <tr><td>执行状态</td><td>{state.executionPreview.before ? state.executionPreview.before.status === "completed" ? "已结束" : "进行中" : "尚未登记"}</td><td>{state.executionPreview.after.status === "completed" ? "已结束" : "进行中"}</td></tr>
            <tr><td>实际开工</td><td>{state.executionPreview.before?.actualStartDate ?? "未记录"}</td><td>{state.executionPreview.after.actualStartDate ?? "未记录"}</td></tr>
            <tr><td>实际结束</td><td>{state.executionPreview.before?.actualCompletedDate ?? "未记录"}</td><td>{state.executionPreview.after.actualCompletedDate ?? "未记录"}</td></tr>
          </tbody></table></div>
          {state.executionPreview.intent.replan && <><h3>后续排期变更</h3>{!state.executionPreview.planChanges.length ? <p>后续排期没有变化。</p> : <div className="ps-queue-table-wrap"><table className="ps-queue-table"><thead><tr><th>款号 / 订单</th><th>原计划</th><th>本次计划</th></tr></thead><tbody>{state.executionPreview.planChanges.map(item => <tr key={item.before.id}>
            <td>{title(state.executionEditor?.scope.queue?.ordersById[item.after.orderId])}<small>{state.executionEditor?.scope.queue?.ordersById[item.after.orderId]?.orderNo} · {item.after.colorNameSnapshot || "整单"}</small></td><td>{item.before.plannedStartDate} → {item.before.plannedEndDate}</td><td>{item.after.plannedStartDate} → {item.after.plannedEndDate}<small>采用当前生产组与工作日历</small></td>
          </tr>)}</tbody></table></div>}</>}
          {state.executionPreview.intent.reason && <p>说明：{state.executionPreview.intent.reason}</p>}
          {state.executionPreview.warnings.map((item, index) => <p key={index} role="status">{warningText[item.kind] || "请核对本次排期。"}</p>)}
          {!state.executionPreview.changed && !state.executionPreview.planChanges.length && <p>记录没有变化，无需再次保存。</p>}
        </>}{state?.error && <p role="alert">{state.error}</p>}
        {state?.pending && <Button variant="secondary" disabled={state.busy} onClick={() => void check()}>核对原请求</Button>}{canRetry && <Button disabled={state?.busy} onClick={() => void send(state!.pending!)}>重试原请求</Button>}
      </Modal>
      <Modal open={Boolean(state?.editor && !state.preview)} title={state?.editor?.form.assignmentId ? "编辑排单" : "直接排单"} description="平均日产与工作日按最后编辑的字段计算；数量保持精确值。" onClose={close} onSubmit={previewEditor}
        footer={<><Button variant="secondary" disabled={state?.busy || blocked} onClick={close}>取消</Button><Button variant="secondary" disabled={state?.busy || blocked} onClick={() => { const form = state?.editor?.form; if (form) void openEditor(form.orderId, form.assignmentId ?? undefined, false, true); }}>重新读取订单</Button><Button type="submit" disabled={!canEditor || state?.busy || blocked}>预览排单</Button></>}>
        {state?.editor && <fieldset className="qc-readonly-fieldset" disabled={state.busy || blocked}><ServerProductionPlanFields form={state.editor.form} order={state.editor.order} isCurrent={isCurrent} update={patch => change(value => value.editor ? { ...value, editor: { ...value.editor, form: { ...value.editor.form, ...patch } }, preview: null, error: "" } : value)} /></fieldset>}{state?.error && <p role="alert">{state.error}</p>}
      </Modal>
      <Modal open={Boolean(state?.action && !state.preview)} title={state?.action?.kind === "cancel" ? "取消排单" : "预览队列重排"} onClose={close} onSubmit={() => {
        if (state?.action?.kind === "cancel") { const action = state.action; void preview({ action: "cancel", orderId: action.row.orderId, assignmentId: action.row.id, expectedVersion: action.row.version, expectedPlanVersion: action.order.order.planVersion, reason: action.reason }); }
        else if (state?.action?.kind === "replan") { const action = state.action; void preview({ action: "replan", groupId: action.queue.groupId, expectedQueueVersion: action.queue.version, anchorDate: action.anchorDate, orderedAssignmentIds: action.orderedIds }); }
      }} footer={<><Button variant="secondary" disabled={state?.busy || blocked} onClick={close}>返回</Button><Button type="submit" disabled={state?.busy || blocked}>查看变更预览</Button></>}>
        <fieldset className="qc-readonly-fieldset" disabled={state?.busy || blocked}>{state?.action?.kind === "cancel" ? <><p>{title(state.action.order.summary)} · {state.action.row.plannedQuantity} · {state.action.row.plannedStartDate} → {state.action.row.plannedEndDate}</p><FormItem label="取消说明"><textarea aria-label="取消排单说明" className="qc-control" value={state.action.reason} onChange={event => change(value => value.action?.kind === "cancel" ? { ...value, action: { ...value.action, reason: event.target.value } } : value)} /></FormItem><p>取消保留原记录和历史，不自动移动后续队列。</p></>
          : state?.action?.kind === "replan" ? <><FormItem label="队列起始日期" required><input type="date" className="qc-control" aria-label="队列起始日期" value={state.action.anchorDate} onChange={event => change(value => value.action?.kind === "replan" ? { ...value, action: { ...value.action, anchorDate: event.target.value } } : value)} /></FormItem><p>重新核对整组计划与最新日历；固定日期不会自动移动。已有首条日期时沿用原排期规则。</p>{state.action.orderedIds && <ol>{state.action.orderedIds.map(id => { const row = state.action?.kind === "replan" ? state.action.queue.assignments.find(item => item.id === id) : null; return <li key={id}>{row ? title(state.action?.kind === "replan" ? state.action.queue.ordersById[row.orderId] : undefined) : "计划资料待核对"}</li>; })}</ol>}</> : null}
        </fieldset>{state?.error && <p role="alert">{state.error}</p>}
      </Modal>
      <Modal open={Boolean(state?.preview)} title="确认排单变更" description="确认后保存这一份预览；资料变化时需要重新预览。" onClose={() => { if (!state?.busy && !blocked) change(value => ({ ...value, preview: null })); }}
        footer={<><Button variant="secondary" disabled={state?.busy || blocked} onClick={() => change(value => ({ ...value, preview: null }))}>返回修改</Button><Button disabled={state?.busy || blocked || !state?.preview?.changes.length} onClick={() => void send()}>确认保存</Button></>}>
        {nextDeskEnabled() && state?.editor && state.preview && state.preview.changes.map(({after},i)=>{
          const form=state.editor!.form;
          return after.id===form.assignmentId && after.orderId===form.orderId && form.startDate!==after.plannedStartDate ?
            <p className="wn-notice" role="status" key={i}>填写的开始日为 {form.startDate}，队列拟排至 {after.plannedStartDate}。确认保存将采用拟排日期。</p> : null;
        })}
        <div className="ps-queue-table-wrap"><table className="ps-queue-table"><thead><tr><th>款号 / 计划</th><th>修改前</th><th>修改后</th><th>采用资源</th></tr></thead><tbody>{state?.preview?.changes.map((item, index) => <tr key={item.after.id ?? index}><td><strong>{title(previewOrders[item.after.orderId])}</strong><small>{previewOrders[item.after.orderId]?.orderNo} · {item.after.colorNameSnapshot || "整单"}</small></td><td>{item.before ? `${item.before.plannedQuantity} · ${item.before.plannedStartDate} → ${item.before.plannedEndDate}` : "新增"}</td><td>{item.after.status === "cancelled" ? "取消" : `${item.after.plannedQuantity} · ${item.after.plannedStartDate} → ${item.after.plannedEndDate}`}</td><td>{resourceName(state.preview!.resources, item.after.resourceSnapshotHash)}</td></tr>)}</tbody></table></div>
        {nextDeskEnabled() && state?.preview && <PreviewReadiness changes={state.preview.changes}/>}
        {state?.preview?.warnings.map((item, index) => <p key={index} role="status">{warningText[item.kind] || "计划需要核对"}</p>)}{state?.preview && !state.preview.changes.length && <p>计划没有变化，无需再次保存。</p>}{state?.error && <p role="alert">{state.error}</p>}
        {state?.pending && <Button variant="secondary" disabled={state.busy} onClick={() => void check()}>核对原请求</Button>}
        {canRetry && <Button disabled={state?.busy} onClick={() => void send(state!.pending!)}>重试原请求</Button>}
      </Modal>
      <Drawer open={Boolean(state?.detail)} title="订单排单" description="内部和外发计划均归属本订单；取消保留记录。" onClose={() => { if (!state?.busy) change(value => ({ ...value, detail: null })); }}>
        {state?.detail && <><h3>{title(state.detail.summary)}</h3><p>{state.detail.summary.orderNo} · 订单 {state.detail.summary.quantity ?? "待核实"} · 已排 {state.detail.summary.plannedQuantity} · 完成 {state.detail.summary.completedQuantity} · 待执行 {state.detail.summary.outstandingPlannedQuantity}</p>
          <Button variant="secondary" disabled={state.busy} onClick={() => orderLink(state.detail!.order.id)}>查看订单</Button>
          {state.detail.canCreate && session.hasPermission("schedule.create") && <Button disabled={blocked} onClick={() => void openEditor(state.detail!.order.id)}>新增排单</Button>}
          <Card className="ps-server-order-tracking"><h3>物料与运输</h3>
            {state.detailTracking ? <><p>集货仓：{state.detailTracking.currentHub?.name ?? "未设置"}{state.detailTracking.currentHub && !state.detailTracking.currentHub.enabled ? "（已停用）" : ""}</p><p className="ps-tracking-remark">备注：{state.detailTracking.tracking?.remark || "未填写"}</p></> : <p role={state.detailTrackingError ? "alert" : "status"}>{state.detailTrackingError || "正在读取跟进资料…"}</p>}
            <Button variant="secondary" disabled={blocked} onClick={() => void openTracking(state.detail!.order.id)}>物料与运输</Button><Button variant="text" disabled={state.busy} onClick={() => void historyTracking(state.detail!.order.id)}>查看跟进历史</Button>
          </Card>
          {state.detail.assignments.map(row => <Card key={row.id}><strong>{row.executionType === "internal" ? "内部" : "外发"} · {resourceName(state.detail!.resources, row.resourceSnapshotHash)}</strong><p>{row.colorNameSnapshot || "整单"} · 计划 {row.plannedQuantity} · {row.status === "cancelled" ? "已取消" : "已计划"}</p><p>{row.plannedStartDate} → {row.plannedEndDate}</p>
            <p>完成 {state.detail!.executions[row.id]?.completedQuantity ?? "尚未登记"} · {state.detail!.executions[row.id]?.status === "completed" ? `已结束 ${state.detail!.executions[row.id].actualCompletedDate}` : state.detail!.executions[row.id] ? "进行中" : "尚未登记进度"}</p>
            <Button variant="text" disabled={state.busy} onClick={() => void history(row)}>查看历史</Button>
            <Button variant="text" disabled={state.busy} onClick={() => void historyExecution(row)}>查看执行历史</Button>
            {state.detail!.canComplete && session.hasPermission("schedule.complete") && (row.status === "planned" || state.detail!.executions[row.id]) && <><Button variant="text" disabled={blocked} onClick={() => void openExecution(row.orderId, row.id)}>{state.detail!.executions[row.id] ? "更正实际记录" : "登记进度"}</Button>{row.status === "planned" && state.detail!.executions[row.id]?.status !== "completed" && <Button variant="text" disabled={blocked} onClick={() => void openExecution(row.orderId, row.id, true)}>结束排单</Button>}</>}
            {row.status === "planned" && state.detail!.canEdit && session.hasPermission("schedule.edit") && <><Button variant="text" disabled={blocked} onClick={() => void openEditor(row.orderId, row.id)}>编辑排单</Button><Button variant="text" disabled={blocked} onClick={() => void openEditor(row.orderId, row.id, true)}>取消排单</Button></>}
          </Card>)}{!state.detail.assignments.length && <p>这张订单尚无排单。</p>}{state.error && <p role="alert">{state.error}</p>}</>}
      </Drawer>
      <Drawer className="ps-server-tracking-history" open={Boolean(state?.trackingHistory)} title="物料与运输历史" description="按保存版本查看当时选择的集货仓与备注。" onClose={() => { if (!state?.busy) change(value => ({ ...value, trackingHistory: null })); }}>
        {state?.trackingHistory && <><h3>{state.trackingHistory.label}</h3><p>{state.trackingHistory.read.order.orderNo}</p>{!state.trackingHistory.read.history.length && <p>尚无跟进记录。</p>}
          {state.trackingHistory.read.history.map(item => <Card key={item.version}><strong>跟进版本 {item.version}</strong><p>{new Date(item.recordedAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}</p><p>保存时集货仓：{item.snapshot.hubSnapshot?.name ?? "未设置"}</p><p className="ps-tracking-remark">备注：{item.snapshot.remark || "未填写"}</p></Card>)}
          {state.trackingHistory.read.hasMore && <Button variant="secondary" disabled={state.busy} onClick={() => void historyTracking(state.trackingHistory!.read.order.id, true)}>加载更早跟进记录</Button>}
        </>}{state?.error && <p role="alert">{state.error}</p>}
      </Drawer>
      <Drawer open={Boolean(state?.history)} title="排单历史" description="按保存版本查看当时的计划和资源。" onClose={() => { if (!state?.busy) change(value => ({ ...value, history: null })); }}>
        {state?.history && <Button variant="secondary" disabled={state.busy} onClick={() => void historyExecution(state.history!.assignment, false, state.history!.resources)}>查看执行历史</Button>}
        {state?.history?.history.map(item => <Card key={item.version}><strong>版本 {item.version} · {item.snapshot.status === "cancelled" ? "已取消" : "已排单"}</strong><p>{new Date(item.recordedAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}</p><p>{item.snapshot.plannedQuantity} · {item.snapshot.plannedStartDate} → {item.snapshot.plannedEndDate}</p><p>{resourceName(state.history!.resources, item.snapshot.resourceSnapshotHash)}</p>{item.reason && <p>{item.reason}</p>}{item.snapshot.remark && <p>{item.snapshot.remark}</p>}</Card>)}
        {state?.history?.hasMore && <Button variant="secondary" disabled={state.busy} onClick={() => void history(state.history!.assignment, true)}>加载更早记录</Button>}
      </Drawer>
      <Drawer open={Boolean(state?.executionHistory)} title="执行历史" description="每次实际记录均保留原排单与执行方，不移动历史产出。" onClose={() => { if (!state?.busy) change(value => ({ ...value, executionHistory: null })); }}>
        {state?.executionHistory && <><p>{state.executionHistory.executor} · {state.executionHistory.read.assignment.colorNameSnapshot || "整单"}</p><Button variant="secondary" disabled={state.busy} onClick={() => void history(state.executionHistory!.read.assignment)}>查看排单历史</Button>
          {!state.executionHistory.read.history.length && <p>尚未登记实际进度。</p>}
          {state.executionHistory.read.history.map(item => <Card key={item.version}><strong>实际版本 {item.version} · {item.snapshot.status === "completed" ? "已结束" : "进行中"}</strong><p>{new Date(item.recordedAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}</p><p>累计完成 {item.snapshot.completedQuantity}</p><p>实际开工 {item.snapshot.actualStartDate ?? "未记录"} · 实际结束 {item.snapshot.actualCompletedDate ?? "未记录"}</p>{item.reason && <p>说明：{item.reason}</p>}</Card>)}
          {state.executionHistory.read.hasMore && <Button variant="secondary" disabled={state.busy} onClick={() => void historyExecution(state.executionHistory!.read.assignment, true)}>加载更早执行记录</Button>}
        </>}{state?.error && <p role="alert">{state.error}</p>}
      </Drawer>
      <UnsavedDraftDialog open={state?.confirmClose ?? false} entityLabel={state?.trackingEditor ? "物料与运输" : "排单"} onKeepEditing={() => change(value => ({ ...value, confirmClose: false }))} onDiscard={() => change(value => ({ ...value, editor: null, action: null, preview: null, executionEditor: null, executionPreview: null, trackingEditor: null, trackingPreview: null, confirmClose: false, error: "" }))} />
    </PageContainer>
  </PermissionAuthorityProvider>;
}

export function ServerProductionSchedulingPage() {
  const query=useSearchParams();
  const selection=new URLSearchParams();
  for(const key of ["set","split"])if(query.has(key))selection.set(key,query.get(key)!);
  const planning=nextDeskEnabled()&&browserIdentityMode()==="session"&&query.get("plan")==="1";
  const session = useServerSession();
  return <AppShell title="生产排单">{session.status !== "authenticated" ? <PageContainer><p role="status">正在核对登录状态…</p></PageContainer>
    : !session.hasPermission("order.view") || !session.hasPermission("schedule.view") ? <PageContainer><EmptyState title="暂无生产排单权限" description="请联系管理员开通订单查看与排单查看权限。" /></PageContainer> : planning && session.hasPermission("style_progress.read") ? <Suspense fallback={<p role="status">正在加载动态齐套…</p>}><DynamicPlanning key={session.user?.id+":"+selection.toString()} selection={selection.toString()}/></Suspense> : <Workspace />}</AppShell>;
}
