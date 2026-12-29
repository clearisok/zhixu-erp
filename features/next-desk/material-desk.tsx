import { useState, useRef, useLayoutEffect, useEffect } from "react";
import { createPortal } from "react-dom";
import {
  ArrowUpRight,
  ArrowUpDown,
  ArrowDown,
  ArrowUp,
  SlidersHorizontal,
  FileDown,
  Check,
} from "lucide-react";
import { Drawer } from "@/components/foundation";
import { NextHeader } from "@/components/foundation/app-shell";
import { exportRows } from "./data";
import { GpsTable, GpsPager, GpsPending, useGpsQuery } from "./gps-client";
import { SearchBox } from "./gps";
import { Badge } from "./boards";
import { Facts } from "./gps-details";
import type { Order } from "./model";
import {
  Option,
  Events,
  eventFor,
  materialId,
  type Detail,
} from "./material-events";
import { MaterialTotals } from "./material-totals";
import { MaterialFollowUp } from "./material-follow-up";
import { GroupEditor } from "./order-group-editor";
import { useMaterialFields } from "./material-field-groups";
import { fieldColumns, fieldModes as modes } from "../../server/cargo/material-fields";
import { OrderGroupBar } from "./order-group-bar";
import { scopeParams, usePersonalGroups } from "./order-group-selection";
import { MaterialSettings, fmt, gapTone } from "./material-settings";
import { coverage } from "../../server/cargo/follow-coverage";
import type { TrackingResult } from "../../server/cargo/tracking-page";
import {
  columns,
  values,
  purchaseReceipts,
  available,
  quantity,
  route,
  missing,
  draft,
  reservedShipment,
  iname,
  ways,
  spec,
  type Material,
  type Options,
} from "../../server/cargo/tracking-values";
import "./material-desk.css";

type View = keyof typeof modes;
const gridClass: Record<View, string> = {
  常用列: "mt-main",
  入库: "mt-stock mt-more",
  出运: "mt-sent mt-more",
  "全部 23 列": "mt-wide",
};
type State = Options & {
  view: View;
  flat: boolean;
  advice: boolean;
  overseas: boolean;
  review: boolean;
  sort: number;
  desc: boolean;
  q: string;
  page: number;
};
type Open = (r: Material, col?: number) => void;

const columnLabel = (j: number) => j === -1 ? "品名 / 颜色" : columns[j];
const itemDescription = (r: Material) => [r.kind, ways(r), spec(r)].filter(Boolean).join(" · ");
const unitLabel = (r: Material) => r.unit || (r.unitMixed ? "单位不统一" : "缺少单位");

// Keep the table and the workbook on the same quantity and review indicators.
function quantityDisplay(
  r: Material,
  x: string | number | null,
  j: number,
  normal: boolean,
  day: string,
) {
  const status = j === 7 ? r.demand?.status : undefined;
  const hint =
    status === "changed" ? "有更新" : status === "review" ? "待确认" : "";
  const text =
    j === 11 && x === null && r.demand?.issue
      ? r.demand.issue
      : typeof x === "string" ? x : fmt(x);
  const check = j === 18 && missing(r).length > 0;
  const hasDraft = (j === 15 || (normal && j === 19)) && draft(r).length > 0;
  const shortage = j === 20 && text === "已发批次均到厂"
    ? coverage(r, day, "").arrivalGap
    : null;
  const arrivalHint = shortage && shortage > 0 ? "尚差 " + fmt(shortage) + " " + unitLabel(r) : "";
  return { text, status, hint, check, hasDraft, arrivalHint };
}

function exportPage(data: TrackingResult, cols: readonly number[], opt: State, normal: boolean) {
  // A grouped table carries its style in the caption instead of a data column.
  const fields = cols.includes(1) ? cols : [1, ...cols];
  const suffixes: { row: number; col: number; text: string }[] = [];
  const rows = data.items.map((r, i) => {
    const po = purchaseReceipts(r);
    const v = values(r, opt, data.day, po);
    return fields.map((j, k) => {
      if (j === -1) return [iname(r), itemDescription(r)].filter(Boolean).join(" · ");
      if (j === 6) return unitLabel(r);
      const x = v[j];
      if (j < 7 || j === 21) return x || "—";
      if (j === 22 && x === null)
        return po.reason ? (po.reason === "未见采购单" ? "无采购单" : "待核")
          : `欠 ${fmt(po.short)} · 余 ${fmt(po.over)}`;
      const d = quantityDisplay(r, x, j, normal, data.day);
      const suffix = [
        normal && j === 7 && unitLabel(r),
        d.status === "confirmed" ? "已确认" : d.hint,
        d.check && "待核",
        d.hasDraft && "含草拟",
        d.arrivalHint,
      ].filter(Boolean).join(" ");
      if (typeof x !== "number") return [d.text, suffix].filter(Boolean).join(" ");
      if (suffix) suffixes.push({ row: i + 2, col: k + 1, text: suffix });
      return x;
    });
  });
  return exportRows(`物料详情-第${data.page + 1}页`, [fields.map(columnLabel), ...rows], (sheet) => {
    fields.forEach((j, i) => {
      sheet.getColumn(i + 1).width = j === -1 ? 64 : j === 4 || j === 20 ? 40 : 22;
    });
    // Excel displays the hint while the underlying quantity remains summable.
    for (const { row, col, text } of suffixes) {
      const cell = sheet.getCell(row, col);
      if (/^[^"\\\r\n]{1,64}$/u.test(text)) cell.numFmt = `General" ${text}"`;
      else cell.note = text;
    }
  });
}

function cell(
  r: Material,
  v: ReturnType<typeof values>,
  j: number,
  normal: boolean,
  open: Open,
  show: (id: string) => void,
  day: string,
) {
  const unit = unitLabel(r);
  if (j === 1)
    return (
      <button
        className="wn-link mt-style-link"
        aria-label={r.style + " 查看合同 " + r.contract}
        onClick={() => show(r.order)}
      >
        {r.style}
      </button>
    );
  if (j === -1 || j === 2)
    return (
      <div className="mt-item">
        <button type="button" className="wn-link" onClick={() => open(r)}>
          {j === 2 ? r.name : iname(r)}
        </button>
        {j === -1 && (
          <small>
            {itemDescription(r)}
          </small>
        )}
      </div>
    );
  if (j === 5) return <strong>{v[j]}</strong>;
  if (j < 7 || j === 21)
    return (
      <span className={"mt-field f" + j}>{v[j] || (j === 6 ? unit : "—")}</span>
    );
  const x = v[j];
  const { text, status, hint, check, hasDraft, arrivalHint } = quantityDisplay(r, x, j, normal, day);
  const attention =
    status === "review" || status === "changed" || status === "blocked";
  if (j === 22 && v[22] === null) {
    const po = purchaseReceipts(r);
    return (
      <button
        className="mt-qty mt-po-gap"
        data-field={columns[j]}
        aria-label={[r.style, iname(r), columns[j], po.reason || `欠 ${fmt(po.short)} · 余 ${fmt(po.over)} ${unit}`].join(" ")}
        onClick={() => open(r, j)}
      >
        {po.reason ? (po.reason === "未见采购单" ? "无采购单" : "待核") : (
          <><span className="mt-deficit">欠 {fmt(po.short)}</span> · <span className="mt-met">余 {fmt(po.over)}</span></>
        )}
      </button>
    );
  }
  const label = columns[j];
  const gap = (j === 11 || j === 22) && typeof x === "number";
  const cls = gap
    ? gapTone(x)
    : check || (j === 20 && text.startsWith("20") && text < day)
      ? "wg-track-short"
      : j === 7
        ? attention
          ? "mt-deficit"
          : "mt-main-num"
        : x === 0
          ? "mt-0"
          : "";
  return (
    <button
      className={"mt-qty " + cls}
      data-field={label}
      aria-label={[
        r.style,
        iname(r),
        label,
        gap ? (j === 22 ? (x < 0 ? "未收足" : "已收足") : (x < 0 ? "欠料" : "已满足")) : "",
        text,
        j === 20 ? arrivalHint : unit,
        status === "confirmed" ? "已确认" : hint,
        hasDraft ? "含草拟" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      onClick={() => open(r, j === 11 && r.demand?.issue ? 7 : j)}
    >
      {text}
      {arrivalHint && <small className="mt-arrival-hint">{arrivalHint}</small>}
      {status === "confirmed" && (
        <Check className="mt-confirmed" aria-hidden="true" />
      )}
      {normal && j === 7 && <span className="mt-unit"> {unit}</span>}
      {hint && <span className="mt-review">{hint}</span>}
      {check && <span className="mt-review">待核</span>}
      {hasDraft && <span className="mt-review mt-unit">含草拟</span>}
    </button>
  );
}

function Advice({
  data,
  opt,
  open,
}: {
  data: TrackingResult;
  opt: Options;
  open: Open;
}) {
  const { day } = data;
  return (
    <div className="mt-advice">
      <GpsTable
        flat
        label="出运建议"
        columns={[
          "款号 / 合同",
          "品名 / 颜色",
          "入库数",
          "已出运",
          "待办数量",
          "开工日",
          "需到厂日",
          "出运建议",
          "最迟出运 / 已提日",
          "预计到柬日期",
        ]}
        rows={data.items.flatMap((r) => {
          const free = available(r, opt, day),
            plan = route(r.start, day, r.name),
            v = values(r, opt, day);
          const action = !data.canPlan
            ? "无排单权限"
            : !plan
              ? "待排单"
              : plan.mode
                ? "建议 · " + plan.mode
                : "快递仍晚，需协调";
          const row = (
            id: string,
            qty: number | null,
            flag: React.ReactNode,
            date: string,
            eta: string,
            col: number,
            unit = r.unit,
          ) => ({
            id: materialId(r) + ":" + id,
            cells: [
              <div key="m">
                {r.style}
                <small>{r.contract}</small>
              </div>,
              <button key="r" className="wn-link" onClick={() => open(r, col)}>
                {iname(r)}
              </button>,
              fmt(v[10]),
              fmt(v[17]),
              <button key="n" className="wn-link" onClick={() => open(r, col)}>
                {fmt(qty)} {unit}
              </button>,
              r.start || "—",
              plan?.due || "—",
              flag,
              date || "—",
              eta || "—",
            ],
          });
          return [
            ...(free !== null && free > 0
              ? [
                  row(
                    "need",
                    free,
                    <Badge tone={plan?.mode ? "indigo" : "yellow"}>
                      {action}
                    </Badge>,
                    plan?.limit || "",
                    plan?.eta || "",
                    10,
                  ),
                ]
              : []),
            ...r.b
              .filter((t) => reservedShipment(t, day))
              .map((t) =>
                row(
                  "held" + t.id,
                  quantity(t, opt.extra),
                  <Badge tone="green">已提 · {t.mode || "方式待核"}</Badge>,
                  t.outbound === "waiting" ? t.date : t.day,
                  t.eta,
                  16,
                  t.unit ?? r.unit,
                ),
              ),
            ...missing(r).map((t) =>
              row(
                "issue" + t.id,
                quantity(t, opt.extra),
                <Badge tone="yellow">已出库待核</Badge>,
                "",
                "",
                14,
              ),
            ),
          ];
        })}
      />
    </div>
  );
}
function scroll() {
  const el = document.querySelector(".ops-workspace");
  const grid = document.querySelector(".wg-ledger .wg-scroll");
  return {
    el,
    top: el?.scrollTop || 0,
    win: window.scrollY,
    left: grid?.scrollLeft || 0,
    gridTop: grid?.scrollTop || 0,
  };
}
export function MaterialDesk({
  orderId,
  orders,
  exportTarget,
}: {
  orderId: string;
  orders: Order[];
  exportTarget?: HTMLElement | null;
}) {
  const [s, set] = useState<State>({
    view: "常用列",
    flat: false,
    advice: false,
    overseas: false,
    review: false,
    sort: -1,
    desc: true,
    q: "",
    page: 0,
    trim: false,
    extra: false,
  });
  const [draw, show] = useState(""),
    [detail, select] = useState<Detail>();
  const [notice, notify] = useState("");
  const [exporting, setExporting] = useState(false);
  const groups = usePersonalGroups(orderId);
  const fields = useMaterialFields(draw === "fields");
  const { view, flat, advice, q, page, sort, desc, overseas, review, extra } =
    s;
  const change = (delta: Partial<State>) => {
    notify("");
    set((o) => ({ ...o, page: 0, ...delta }));
  };
  const params = new URLSearchParams({
    view: "tracking-v4",
    q,
    page: String(page),
  });
  scopeParams(params, groups.scope);
  if (sort >= 0) params.set("sort", String(sort));
  for (const [k, v] of Object.entries({
    flat,
    advice,
    desc,
    extra,
    overseas,
    review: review && !advice,
  }))
    if (v) params.set(k, "1");
  const req = useGpsQuery<TrackingResult>(groups.ready ? "/materials?" + params : null, 160);
  const { data } = req,
    items = data?.items ?? [];
  const selected = items.find((r) => r.order === draw),
    order = orders.find((o) => o.id === draw),
    stats = data?.contracts[draw];
  const r = detail && items.find((t) => materialId(t) === detail.id);
  const [origin, remember] = useState<ReturnType<typeof scroll> | null>(null);
  const saved = useRef<ReturnType<typeof scroll> | null>(null);
  const open: Open = (m, j) => {
    notify("");
    remember(scroll());
    window.history.pushState(
      { ...window.history.state, materialDetails: true },
      "",
      "#events",
    );
    select(eventFor(m, j));
  };
  const back = () => {
    if (history.state?.materialDetails) history.back();
    else select(undefined);
  };
  useEffect(() => {
    const pop = () => select(undefined);
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && detail) back();
    };
    window.addEventListener("popstate", pop);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("popstate", pop);
      window.removeEventListener("keydown", escape);
    };
  }, [detail]);
  const inDetail = !!detail,
    ready = !!data;
  useLayoutEffect(() => {
    if (inDetail) {
      saved.current = origin;
      window.scrollTo(0, 0);
      document.querySelector(".ops-workspace")?.scrollTo(0, 0);
      document
        .querySelector<HTMLButtonElement>(".mt-back")
        ?.focus({ preventScroll: true });
    } else if (saved.current && ready) {
      const a = saved.current;
      saved.current = null;
      a.el?.scrollTo(0, a.top);
      window.scrollTo(0, a.win);
      document.querySelector(".wg-ledger .wg-scroll")?.scrollTo(a.left, a.gridTop);
    }
  }, [inDetail, ready, origin]);
  const area = advice ? "出运建议" : "物料详情";
  const custom = fields.current && fieldColumns(fields.current.ids, flat);
  const wide = !custom && view === "全部 23 列";
  const normal = !custom && view === "常用列";
  const cols = custom ?? (flat && !wide ? [1, ...modes[view]] : modes[view]);
  const canExport = groups.ready && !fields.restoring && items.length > 0 && !exporting;
  async function download() {
    if (!canExport || !data) return;
    setExporting(true);
    notify("");
    try {
      await exportPage(data, cols, s, normal);
    } catch {
      notify("物料详情导出失败，请重试");
    } finally {
      setExporting(false);
    }
  }
  const switchFields = (id: string, preset: View = "常用列") => {
    fields.select(id);
    set((o) => ({ ...o, view: preset, sort: -1, desc: true }));
  };
  const title = (m: Material) => (
    <>
      {[
        ...new Map(
          items.filter((t) => t.style === m.style).map((t) => [t.order, t]),
        ).values(),
      ].map((t) => (
        <button key={t.order} className="wn-link" onClick={() => show(t.order)}>
          {t.contract}
          <ArrowUpRight />
        </button>
      ))}
      <span>款号 {m.style}</span>
      <span>{m.brand}</span>
      {data?.subtotals?.[m.style] && (
        <MaterialTotals totals={data.subtotals[m.style]} style={m.style} fields={cols} />
      )}
    </>
  );
  const header = (c: string) => {
    const n = columns.findIndex((x) => x === c);
    if ((n < 7 || n === 21) && !(flat && n === 1)) return { content: c };
    const Mark = sort === n ? (desc ? ArrowDown : ArrowUp) : ArrowUpDown;
    return {
      sort:
        sort === n
          ? desc
            ? ("descending" as const)
            : ("ascending" as const)
          : undefined,
      content: (
        <button
          className={"mt-sort" + (sort === n ? " sorted" : "")}
          aria-label={"按" + c + "排序"}
          onClick={() =>
            change({
              sort: sort === n && !desc ? -1 : n,
              desc: sort === n ? !desc : true,
            })
          }
        >
          {c}
          <Mark aria-hidden="true" size={12} />
        </button>
      ),
    };
  };
  const settings = {
    opt: s,
    change: (a: Partial<Options>) => set((o) => ({ ...o, ...a })),
  };
  const option = (
    <button
      className={
        "wn-btn mt-options" + (overseas || extra ? " mt-adjusted" : "")
      }
      title="物料设置"
      aria-label="物料设置"
      onClick={() => show("rule")}
    >
      <SlidersHorizontal size={15} />
    </button>
  );
  const search = (
    <SearchBox
      value={q}
      set={(q) => change({ q })}
      placeholder="合同、款号、物料、颜色、单号"
    />
  );
  return (
    <div className={detail ? "wg-panel" : "wg-panel wg-ledger"}>
      {exportTarget && !advice && !detail && createPortal(
        <button className="wn-btn" type="button" disabled={!canExport} onClick={download}>
          <FileDown aria-hidden="true" />
          {exporting ? "导出中…" : "导出数据"}
        </button>,
        exportTarget,
      )}
      <NextHeader slot="views">
        <div className="wg-source">
          <div className="wn-tabs" role="group" aria-label="物料追踪视图">
            {["物料详情", "出运建议"].map((k) => (
              <button
                key={k}
                aria-pressed={area === k}
                onClick={() => {
                  if (detail) back();
                  if (area !== k) {
                    show("");
                    change({ advice: k === "出运建议", sort: -1 });
                  }
                }}
              >
                {k}
              </button>
            ))}
          </div>
        </div>
      </NextHeader>
      <div className="mt-workspace">
        {!orderId && (!detail || groups.invalid) && (
          <OrderGroupBar
            state={groups}
            q={q}
            reset={(q) => {
              if (detail) back();
              show("");
              change({ q });
            }}
          />
        )}
        {notice && (
          <div className="wn-notice" role="status">
            {notice}
            <button className="wn-link" onClick={() => notify("")}>
              关闭
            </button>
          </div>
        )}
        {draw === "follow" && groups.ready && (
          <MaterialFollowUp
            key={JSON.stringify(groups.scope)}
            scope={groups.scope}
            reloadGroups={groups.refresh}
            {...settings}
            {...{ q, review, overseas, detail, select, open, back }}
            close={() => show("")}
            saved={(message) => {
              notify(message);
              req.retry();
              back();
            }}
          />
        )}
        {groups.invalid ? (
          <div className="wg-pending" role="alert">
            所选订单组已失效，请重新选择订单组或全部订单
          </div>
        ) : !groups.ready ? (
          <GpsPending error={groups.error} retry={groups.refresh} />
        ) : detail ? (
          draw === "follow" ? null : !data ? (
            <GpsPending {...req} />
          ) : r ? (
            <Events
              scope={groups.scope}
              capturedAt={data.capturedAt}
              refresh={req.retry}
              {...settings}
              {...{ items, detail, select, back, r, area }}
              day={data.day}
              saved={(message) => {
                notify(message);
                select((current) =>
                  current?.id === detail.id
                    ? { ...current, draft: undefined, merge: false }
                    : current,
                );
                if (review && !advice && history.state?.materialDetails) back();
                req.retry();
              }}
            />
          ) : (
            <button className="wn-btn" onClick={back}>
              物料已变更，返回列表
            </button>
          )
        ) : (
          <>
            {advice ? (
              <div className="wg-row wg-track-tools">
                {search}
                {option}
              </div>
            ) : (
              <div className="wg-row wg-track-tools mt-tools">
                <div className="mt-search">
                  {search}
                  <label className="mt-check">
                    <input
                      type="checkbox"
                      checked={review}
                      onChange={(e) => change({ review: e.target.checked })}
                    />
                    仅看待确认
                  </label>
                  <button
                    className="wn-btn mt-follow-open"
                    aria-haspopup="dialog"
                    onClick={() => show("follow")}
                  >
                    跟进
                  </button>
                </div>
                <div className="wn-tabs mt-layout" role="group" aria-label="列表视图">
                  {["按款分组", "平铺列表"].map((k, i) => (
                    <button
                      key={k}
                      aria-pressed={flat === !!i}
                      onClick={() => {
                        if (flat !== !!i)
                          change({ flat: !!i, sort: sort === 1 ? -1 : sort });
                      }}
                    >
                      {k}
                    </button>
                  ))}
                </div>
                <div
                  className={
                    "wn-tabs mt-columns" + (fields.groups.length ? " mt-has-fields" : "")
                  }
                  role="group"
                  aria-label="显示字段"
                >
                  {(Object.keys(modes) as View[]).map((k) => (
                    <button
                      key={k}
                      aria-pressed={!custom && view === k}
                      onClick={() => switchFields("", k)}
                    >
                      {k}
                    </button>
                  ))}
                  {fields.groups.slice(0, 2).map((g) => (
                    <button
                      key={g.id}
                      title={g.name}
                      className="mt-field-tab"
                      aria-pressed={fields.current?.id === g.id}
                      onClick={() => switchFields(g.id)}
                    >
                      {g.name}
                    </button>
                  ))}
                  {fields.groups.length > 2 && (
                    <select
                      aria-label="更多字段组"
                      value={
                        fields.groups.slice(2).some((g) => g.id === fields.current?.id)
                          ? fields.current?.id
                          : ""
                      }
                      onChange={(e) => switchFields(e.target.value)}
                    >
                      <option value="" disabled>
                        更多字段组
                      </option>
                      {fields.groups.slice(2).map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                {option}
              </div>
            )}
            {!data || (!advice && fields.restoring) ? (
              <GpsPending
                {...req}
                retry={() => {
                  groups.refresh();
                  req.retry();
                }}
              />
            ) : (
              <>
                {data.pending && (
                  <p className="wg-warning">部分合同的物料明细还未就绪，可到原核对查看。</p>
                )}
                {advice ? (
                  <Advice data={data} opt={s} open={open} />
                ) : (
                  <div
                    className={
                      "mt-grid " +
                      (flat ? "mt-flat " : "mt-grouped ") +
                      (custom ? "mt-wide mt-custom" : gridClass[view])
                    }
                  >
                    <GpsTable
                      flat={flat}
                      header={header}
                      label="艾诺科物料"
                      columns={cols.map(columnLabel)}
                      rows={items.map((r) => {
                        const v = values(r, s, data.day);
                        return {
                          id: materialId(r),
                          group: flat ? undefined : { id: r.style, heading: title(r) },
                          cells: cols.map((j) =>
                            cell(
                              r,
                              v,
                              j,
                              normal,
                              open,
                              show,
                              data.day,
                            ),
                          ),
                        };
                      })}
                    />
                    {data.totals && (
                      <MaterialTotals totals={data.totals} fields={cols} />
                    )}
                    {wide && (
                      <div className="mt-wide-switch">
                        <button
                          className="wn-link"
                          onClick={() => change({ view: "常用列", sort: -1 })}
                        >
                          回到常用列
                        </button>
                        {["物料资料", "需求与入库", "出运与到厂"].map((v, i) => (
                          <button
                            key={v}
                            className="wn-link"
                            onClick={() =>
                              document.querySelector(".mt-grid .wg-scroll")?.scrollTo({
                                left: [0, 620, 5000][i],
                                behavior: "smooth",
                              })
                            }
                          >
                            {v}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                <GpsPager
                  label={data.flat ? "物料翻页" : "款号翻页"}
                  total={data.total}
                  start={data.page * data.size}
                  size={data.size}
                  set={(v) => {
                    change({ page: Math.floor(v / data.size) });
                    window.scrollTo(0, 0);
                    document.querySelector(".ops-workspace")?.scrollTo(0, 0);
                  }}
                />
              </>
            )}
            {draw === "fields" && (
              <GroupEditor
                fields
                groups={fields.groups}
                initial={fields.current?.id || ""}
                saving={fields.saving}
                error={fields.saveError}
                onClose={() => show("rule")}
                onSave={async (draft, focus) => {
                  if (await fields.save(draft, focus)) {
                    set((o) => ({ ...o, view: "常用列", sort: -1, desc: true }));
                    show("");
                  }
                }}
              />
            )}
            <Drawer
              open={!!draw && draw !== "follow" && draw !== "fields"}
              onClose={() => show("")}
              title={draw === "rule" ? "物料设置" : "销售合同"}
              className="wn-drawer"
              footer={
                <button className="wn-btn" onClick={() => show("")}>
                  返回物料
                </button>
              }
            >
              {draw === "rule" ? (
                <MaterialSettings
                  fields={
                    <button
                      disabled={!fields.ready && !fields.error}
                      aria-haspopup="dialog"
                      onClick={() => {
                        if (fields.error) fields.refresh();
                        else {
                          fields.resetError();
                          show("fields");
                        }
                      }}
                    >
                      {fields.error ? fields.error + "，重试" : "字段配置"}
                    </button>
                  }
                  overseas={overseas}
                  setOverseas={(overseas) => change({ overseas })}
                  refresh={req.retry}
                >
                  <Option {...settings} />
                </MaterialSettings>
              ) : (
                selected &&
                stats && (
                  <Facts
                    rows={[
                      ["销售合同", selected.contract],
                      ["工厂款号", selected.style],
                      ["品牌", selected.brand],
                      [
                        "成衣数量",
                        order?.quantity != null ? fmt(order.quantity) + " 件" : "—",
                      ],
                      ["合同交期", order?.contractDeliveryDate || "—"],
                      ["原始需求", stats.source + " 条"],
                      ["面料 / 辅料", stats.fabric + " 行 / " + stats.other + " 行"],
                    ]}
                  />
                )
              )}
            </Drawer>
          </>
        )}
      </div>
    </div>
  );
}
