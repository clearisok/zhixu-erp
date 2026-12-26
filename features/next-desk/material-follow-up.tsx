import { useServerSession } from "@/features/server-auth";
import { Changes, FollowModes, NoteButton } from "./material-changes";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Drawer } from "@/components/foundation";
import { json } from "./data";
import { SearchBox } from "./gps";
import { scopeParams, type MaterialScope } from "./order-group-selection";
import { GpsPager, GpsPending, useGpsQuery } from "./gps-client";
import { Events, materialId, type Detail, type Setting } from "./material-events";
import { fmt } from "./material-settings";
import { StartCounts, StartDetail, StartTitle } from "./start-follow";
import type { StartPage, StartRow, StartWindow } from "../../server/cargo/start-contract";
import type {
  FollowFilter,
  FollowPage,
} from "../../server/cargo/follow-contract";
import {
  iname,
  spec,
  values,
  ways,
  type Material,
} from "../../server/cargo/tracking-values";

const filters: Record<FollowFilter, string> = {
  all: "全部",
  chase: "自购待催",
  gap: "差额待跟进",
  transit: "到厂待确认",
  risk: "生产缺料风险",
  check: "待核",
};
type Row = NonNullable<FollowPage["detail"]>["rows"][number];
type Result = FollowPage | StartPage;
type Expanded = { id: string; revision: string; part: number; preview: boolean; focus?: StartRow };
type Query = {
  follow: "supplier" | "material" | "start";
  filter: FollowFilter;
  window: StartWindow;
  riskOnly: boolean;
  batch: string;
  q: string;
  page: number;
  review: boolean;
  overseas: boolean;
};

function FollowRow({
  row: { material: r, facts: f },
  ctx,
  day,
  drill,
}: {
  row: Row;
  ctx?: React.ComponentProps<typeof FollowModes>["ctx"];
  day: string;
  drill: (r: Material, column: number, target: HTMLButtonElement) => void;
}) {
  const v = values(r, { extra: false, trim: false }, day);
  const quantity = (field: string, n: number | null, column: number) => (
    <button
      data-field={field}
      onClick={(e) => drill(r, column, e.currentTarget)}
    >
      <small>{field}</small>
      <b>{fmt(n)}{n !== null && r.unit}</b>
    </button>
  );
  const notes = [
    f.reason && "待核：" + f.reason,
    f.chase && filters.chase,
    !f.chase && !f.reason && (f.gap ?? 0) > 0 && filters.gap,
    f.transit && filters.transit,
    f.risk,
  ].filter(Boolean);
  return (
    <div className="mt-follow-row">
      <button
        className="wn-link"
        data-field="全部事件"
        onClick={(e) => drill(r, 2, e.currentTarget)}
      >
        {[r.contract, r.style, iname(r), spec(r)].filter(Boolean).join(" · ")}
      </button>
      <div className="wg-line">
        {[ways(r), f.supplier, !r.unit && (r.unitMixed ? "单位不统一" : "缺少单位")]
          .filter(Boolean).join(" · ")}
      </div>
      <div className="mt-follow-quantities">
        {quantity("需求", v[7], 7)}
        {quantity("入库缺口", f.gap, 11)}
        {quantity("采购未入库", f.outstanding, 9)}
        {quantity("已出运", v[17], 17)}
        {quantity("已记到厂", f.arrived, 19)}
        {quantity("到厂缺口", f.arrivalGap, 19)}
      </div>
      {(f.covered || f.expected || f.deadline) && (
        <div className="mt-follow-dates wg-line">
          <span>登记覆盖日 {f.covered || "—"}</span>
          <span>预计覆盖日 {f.expected || "—"}</span>
          {f.deadline && <span>最迟到厂 {f.deadline}</span>}
        </div>
      )}
      {!!notes.length && <div className="wg-line">{notes.join(" · ")}</div>}
      {ctx && r.demand && <NoteButton ctx={ctx} demandKey={r.demand.key} />}
    </div>
  );
}

function Changed({ refresh }: { refresh: () => void }) {
  return (
    <div className="wg-pending" role="alert">
      数据已变化，请刷新
      <button className="wn-btn" onClick={refresh}>刷新</button>
    </div>
  );
}

function Preview({
  path,
  revision,
  scopeRevision,
  preview,
  refresh,
  back,
}: {
  path: string;
  revision: string;
  scopeRevision?: string;
  preview: NonNullable<FollowPage["preview"]>;
  refresh: () => void;
  back: () => void;
}) {
  const stop = useRef<AbortController | null>(null);
  const [state, set] = useState<
    "ready" | "checking" | "changed" | "error" | "copied" | "manual"
  >("ready");
  const text = useRef<HTMLTextAreaElement>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const copy = async () => {
    const controller = new AbortController();
    stop.current = controller;
    set("checking");
    try {
      const fresh: FollowPage = await json("cargo/gps" + path, {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]),
      });
      if (controller.signal.aborted) return;
      if (
        fresh.changed ||
        fresh.stale ||
        fresh.revision !== revision ||
        (scopeRevision && (!fresh.canPlan || fresh.scopeRevision !== scopeRevision)) ||
        fresh.preview?.text !== preview.text ||
        fresh.preview.count !== preview.count
      ) {
        set("changed");
        return;
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      const status = (error as { status?: number }).status;
      if (status === 409) set("changed");
      else if (status === 401 || status === 403) refresh();
      else set("error");
      return;
    }
    try {
      await navigator.clipboard.writeText(preview.text);
      set("copied");
    } catch {
      text.current?.select();
      set("manual");
    }
  };
  if (state === "changed") return <Changed refresh={refresh} />;
  return (
    <div className="mt-follow-preview">
      <div className="wg-row">
        <button className="wn-btn" onClick={back}>返回明细</button>
        <span>可催 {preview.count} 行</span>
        {preview.text && (
          <button className="wn-btn solid" disabled={state === "checking"} onClick={copy}>
            {state === "checking" ? "正在核对…" : "复制催料清单"}
          </button>
        )}
        <span role="status">
          {state === "copied" && "已复制催料清单"}
          {state === "error" && "核对失败，未复制，请重试"}
          {state === "manual" && "无法访问剪贴板，请手动复制"}
        </span>
      </div>
      {preview.text && (
        <textarea
          ref={text}
          aria-label="催料清单"
          readOnly
          rows={Math.min(12, Math.max(4, preview.text.split("\n").length + 2))}
          value={preview.text}
        />
      )}
      {!!preview.excluded.length && (
        <p className="wg-line">
          未纳入：{preview.excluded
            .map(({ reason, count }) => reason + " " + count + " 行")
            .join(" · ")}
        </p>
      )}
    </div>
  );
}

// Reacquire the one eligible supplier row within the same order scope. Start
// summaries and whole shipment lookups never supply outbound text directly.
function FocusedPreview({
  row, scope, data, refresh, back,
}: {
  row: StartRow;
  scope: MaterialScope;
  data: StartPage;
  refresh: () => void;
  back: () => void;
}) {
  const r = row.material;
  const p = new URLSearchParams({
    view: "tracking-v4", follow: "supplier", focusOrder: r.order, demandKey: r.demand!.key,
  });
  scopeParams(p, scope);
  const list = useGpsQuery<FollowPage>("/materials?" + p);
  const from = list.data;
  const supplier = from?.groups[0];
  if (from && supplier) {
    p.set("group", supplier.id);
    p.set("revision", from.revision);
    p.set("preview", "1");
  }
  const path = "/materials?" + p;
  const valid = from && !from.stale && from.canPlan &&
    from.scopeRevision === data.scopeRevision && from.total === 1 &&
    supplier?.chase === 1 && supplier.name === row.facts.supplier;
  const group = useGpsQuery<FollowPage>(valid ? path : null);
  const fresh = group.data;
  const item = fresh?.detail?.rows[0];
  const ready = !!fresh;
  const area = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        back();
      }
    };
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [back]);
  useEffect(() => {
    const first = area.current?.querySelector("button");
    first?.focus({ preventScroll: true });
    first?.scrollIntoView({ block: "nearest" });
  }, [ready]);
  const changed = !!from && (
    !valid ||
    (fresh && (fresh.changed || fresh.stale || fresh.revision !== from.revision ||
      !fresh.canPlan || fresh.scopeRevision !== data.scopeRevision ||
      fresh.preview?.count !== 1 || !item?.facts.chase ||
      materialId(item.material) !== materialId(r) ||
      item.material.demand?.quantity !== r.demand?.quantity ||
      item.facts.outstanding !== row.facts.outstanding || item.facts.gap !== row.facts.gap))
  );
  return (
    <div ref={area} className="mt-start-preview">
      <strong>{row.facts.supplier} · {iname(r)}</strong>
      {changed ? <Changed refresh={refresh} /> : fresh?.preview ? (
        <Preview
          key={fresh.revision}
          path={path}
          revision={fresh.revision}
          scopeRevision={data.scopeRevision}
          preview={fresh.preview}
          refresh={refresh}
          back={back}
        />
      ) : (
        <>
          <button className="wn-btn" onClick={back}>返回明细</button>
          <GpsPending {...(from ? group : list)} retry={refresh} />
        </>
      )}
    </div>
  );
}

export function MaterialFollowUp({
  scope,
  reloadGroups,
  q,
  review,
  overseas,
  detail,
  select,
  open,
  back,
  close,
  saved,
  ...settings
}: Setting & {
  scope: MaterialScope;
  reloadGroups: () => void;
  q: string;
  review: boolean;
  overseas: boolean;
  detail?: Detail;
  select: (next: Detail) => void;
  open: (r: Material, column: number) => void;
  back: () => void;
  close: () => void;
  saved: (message: string) => void;
}) {
  const session = useServerSession();
  const owner = session.status === "authenticated" ? session.user.id : "";
  const [changes, showChanges] = useState(false);
  const [revoked, deny] = useState(false);
  const revoke = useCallback(() => { deny(true); showChanges(false); }, []);
  const [query, set] = useState<Query>({
    follow: "supplier", filter: "all", window: "week", riskOnly: true, batch: "", page: 0, q, review, overseas,
  });
  const [expanded, expand] = useState<Expanded>();
  const body = useRef<HTMLDivElement>(null);
  const origin = useRef<{ top: number; index: number } | null>(null);
  const update = (delta: Partial<Query>) => {
    origin.current = null;
    expand(undefined);
    set((current) => ({ ...current, page: 0, ...delta }));
  };
  const { follow, filter, batch } = query;
  const start = follow === "start";
  const allowed = !start || session.hasPermission("schedule.view");
  const tokens = batch.split(/[\s,，;；、]+/u).filter(Boolean);
  const invalid =
    batch.length > 2400 || tokens.length > 100 || tokens.some((s) => s.length > 100)
      ? "最多 100 个编号，每个限 100 字，合计限 2400 字。"
      : tokens.some((s) => /\p{Cc}/u.test(s))
        ? "编号中含有无效字符，请检查后重试。"
        : "";
  const params = new URLSearchParams({
    view: "tracking-v4", follow, page: String(query.page), q: query.q,
  });
  if (start) {
    params.set("window", query.window);
    params.set("riskOnly", query.window !== "none" && query.riskOnly ? "1" : "0");
  } else params.set("filter", filter);
  scopeParams(params, scope);
  if (batch) params.set("batch", batch);
  if (query.overseas) params.set("overseas", "1");
  if (query.review) params.set("review", "1");
  const base = "/materials?" + params;
  const list = useGpsQuery<Result>(invalid || !allowed ? null : base, 180);
  const { data } = list;
  if (expanded) {
    params.set("group", expanded.id);
    params.set("revision", expanded.revision);
    params.set("part", String(expanded.part));
    if (expanded.preview) params.set("preview", "1");
  }
  const path = "/materials?" + params;
  const group = useGpsQuery<Result>(allowed && expanded ? path : null);
  // Returning to a C1 group must recheck its signed-in scope and revision
  // before showing the previous quantities, including browser Back from Events.
  const inspecting = start && !!(detail || expanded?.focus);
  const [wasInspecting, inspect] = useState(inspecting);
  if (wasInspecting !== inspecting) {
    inspect(inspecting);
    if (start && !inspecting && expanded) group.retry();
  }
  const changed =
    data?.changed ||
    group.data?.changed ||
    (expanded && data && expanded.revision !== data.revision) ||
    (expanded && group.data && expanded.revision !== group.data.revision);
  const page = group.data?.detail;
  const refresh = () => {
    origin.current = null;
    expand(undefined);
    if (scope.orderGroupId) reloadGroups();
    list.retry();
  };

  const remember = (target: HTMLButtonElement) => {
    const buttons = body.current!.querySelectorAll<HTMLButtonElement>(".mt-follow-row button");
    origin.current = {
      top: body.current!.closest(".qc-drawer-body")!.scrollTop,
      index: Array.from(buttons).indexOf(target),
    };
  };
  const drill = (r: Material, column: number, target: HTMLButtonElement) => {
    remember(target);
    open(r, column);
  };
  useEffect(() => {
    if (detail || expanded?.focus || !page || !data || !origin.current || changed) return;
    const frame = requestAnimationFrame(() => {
      const node = body.current;
      const saved = origin.current;
      if (!node || !saved) return;
      const buttons = node.querySelectorAll<HTMLButtonElement>(".mt-follow-row button");
      buttons[saved.index]?.focus({ preventScroll: true });
      node.closest(".qc-drawer-body")!.scrollTop = saved.top;
      origin.current = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [detail, expanded?.focus, page, data, changed]);

  const ctx = owner && !revoked && data?.history && session.hasPermission("style_progress.view_history")
    ? { scope, owner, revoke } : undefined;
  const choose = (mode: Query["follow"] | "changes") => {
    showChanges(mode === "changes");
    if (mode !== "changes" && mode !== follow) update({ follow: mode });
  };
  if (changes && ctx)
    return <Changes key={JSON.stringify([owner,scope])} ctx={ctx} filters={query} select={choose} close={close} reloadGroups={reloadGroups}/>;

  if (detail) {
    const items = page?.rows.map(({ material }) => material) ?? [];
    const r = items.find((m) => materialId(m) === detail.id);
    if (!r || !data || changed)
      return (
        <>
          <button className="wn-btn mt-back" onClick={back}>返回物料跟进</button>
          {!data ? (
            <GpsPending {...list} />
          ) : !group.data && expanded ? (
            <GpsPending {...group} />
          ) : (
            "数据已变化，请刷新"
          )}
        </>
      );
    return (
      <Events
        {...settings}
        scope={scope}
        capturedAt={data.capturedAt}
        startContext={start && "allTotal" in data ? data : undefined}
        refresh={refresh}
        {...{ r, items, detail, select, back }}
        day={data.day}
        area="物料跟进"
        saved={(message) => {
          saved(message);
          refresh();
        }}
      />
    );
  }

  return (
    <Drawer open title="物料跟进" className="wn-drawer wg-drawer" onClose={close}>
      <div className={"wn wg-detail mt-follow" + (start ? " mt-start-mode" : "")} ref={body}>
        <div className="wg-row">
          <FollowModes mode={follow} select={choose} ctx={ctx} filters={query} />
          {start ? (
            <select
              aria-label="开工范围"
              value={query.window}
              onChange={(e) => update({ window: e.target.value as StartWindow })}
            >
              <option value="week">未来 7 天开工</option>
              <option value="all">全部已排单</option>
              <option value="none">未排单</option>
            </select>
          ) : <select
            aria-label="跟进状态"
            value={filter}
            onChange={(e) => update({ filter: e.target.value as FollowFilter })}
          >
            {Object.entries(filters).map(([key, label]) => (
              <option key={key} value={key} disabled={key === "risk" && !data?.canPlan}>
                {label}
              </option>
            ))}
          </select>}
          <SearchBox
            value={query.q}
            set={(q) => update({ q })}
            placeholder="合同、款号、物料、颜色、单号"
          />
          {review && (
            <label className="mt-check">
              <input
                type="checkbox"
                checked={query.review}
                onChange={(e) => update({ review: e.target.checked })}
              />
              仅看待确认
            </label>
          )}
        </div>
        <textarea
          aria-label="批量查款"
          placeholder="批量查款 · 粘贴合同号或完整款号，按换行、空格或逗号分隔"
          rows={2}
          value={batch}
          aria-invalid={!!invalid}
          onChange={(e) => update({ batch: e.target.value })}
        />
        {!allowed ? (
          <p className="wg-warning" role="alert">排单查看权限已变更</p>
        ) : invalid ? (
          <p className="wg-warning" role="alert">{invalid}</p>
        ) : !data ? (
          <GpsPending {...list} retry={refresh} />
        ) : changed ? (
          <Changed refresh={refresh} />
        ) : (
          <>
            {!!data.unmatched.length && (
              <p className="wg-line" role="status">未匹配：{data.unmatched.join("、")}</p>
            )}
            {data.pending && <p className="wg-warning">部分合同的物料明细还未就绪。</p>}
            {data.stale && <p className="wg-warning">{start ? "快照已过期，显示上次记录，暂停风险判断。" : "来源记录已过期，请核对。"}</p>}
            {"allTotal" in data ? (
              <StartCounts
                data={data}
                range={query.window}
                riskOnly={query.riskOnly}
                toggle={() => update({ riskOnly: !query.riskOnly })}
              />
            ) : !data.groups.length && <div className="wg-pending" role="status">没有符合条件的物料</div>}
            {data.groups.map((g) => {
              const active = expanded?.id === g.id;
              const gaps = "gaps" in g ? g.gaps.map(({ gap, unit }) => fmt(gap) + unit) : [];
              return (
                <div className="mt-follow-group" key={g.id}>
                  <button
                    className={start ? "mt-follow-title mt-start-title" : "mt-follow-title"}
                    aria-expanded={active}
                    onClick={(e) => {
                      const target = e.currentTarget;
                      origin.current = null;
                      expand(active ? undefined : { id: g.id, revision: data.revision, part: 0, preview: false });
                      requestAnimationFrame(() => target.scrollIntoView({ block: "nearest" }));
                    }}
                  >
                    {active ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                    {"start" in g ? <StartTitle group={g} /> : (
                      <>
                        <strong>{g.name}</strong>
                        <small>
                          {[g.count + " 行", g.chase && "待催 " + g.chase, g.check && "待核 " + g.check,
                            gaps.length && "入库缺口 " + gaps.join(" / ")].filter(Boolean).join(" · ")}
                        </small>
                      </>
                    )}
                  </button>
                  {active && (
                    !group.data ? <GpsPending {...group} retry={group.error && scope.orderGroupId ? refresh : group.retry} /> :
                    expanded.focus && "allTotal" in data ? (
                      <FocusedPreview
                        row={expanded.focus}
                        scope={scope}
                        data={data}
                        refresh={refresh}
                        back={() => expand({ ...expanded, focus: undefined })}
                      />
                    ) : expanded.preview && "preview" in group.data && group.data.preview ? (
                      <Preview
                        path={path}
                        revision={expanded.revision}
                        preview={group.data.preview}
                        refresh={refresh}
                        back={() => expand({ ...expanded, preview: false })}
                      />
                    ) : page ? (
                      <>
                        {follow === "supplier" && (
                          <button className="wn-btn" onClick={() => expand({ ...expanded, preview: true })}>
                            预览催料清单
                          </button>
                        )}
                        {page.rows.map((row) =>
                          "lots" in row && "allTotal" in data ? (
                            <StartDetail
                              key={materialId(row.material)}
                              row={row}
                              scope={scope}
                              data={data}
                              refresh={refresh}
                              drill={(target) => drill(row.material, 19, target)}
                            >
                              {row.facts.chase && !data.stale && row.material.demand && (
                                <button
                                  className="wn-link"
                                  onClick={(e) => {
                                    remember(e.currentTarget);
                                    expand({ ...expanded, focus: row });
                                  }}
                                >预览催料清单</button>
                              )}
                              {ctx && row.material.demand && (
                                <NoteButton ctx={ctx} demandKey={row.material.demand.key} />
                              )}
                            </StartDetail>
                          ) : (
                            <FollowRow key={materialId(row.material)} row={row} day={data.day} drill={drill} ctx={ctx} />
                          )
                        )}
                        <GpsPager
                          label="物料明细翻页"
                          total={page.total}
                          start={page.page * page.size}
                          size={page.size}
                          set={(offset) => {
                            expand({ ...expanded, part: Math.floor(offset / page.size) });
                            body.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus();
                          }}
                        />
                      </>
                    ) : <Changed refresh={refresh} />
                  )}
                </div>
              );
            })}
            <GpsPager
              label="跟进分组翻页"
              total={data.total}
              start={data.page * data.size}
              size={data.size}
              set={(offset) => update({ page: Math.floor(offset / data.size) })}
            />
          </>
        )}
      </div>
    </Drawer>
  );
}
