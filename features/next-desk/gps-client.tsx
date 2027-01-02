"use client";
import { GpsTableSection } from "./gps-table-section";
import { createPortal } from "react-dom";
import { NextHeader } from "@/components/foundation/app-shell";
import { usePathname, useSearchParams } from "next/navigation";
import { MaterialRange } from "./material-range";
import { buildInfo } from "../runtime/build-info";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type {
  GpsMaterials,
  GpsOrderSummary,
  GpsOverview,
} from "../../server/cargo/gps-view";
import type { Cargo } from "./model";
import { json } from "./data";
import { stamp } from "./gps-model";

const Denied = createContext<() => void>(() => undefined);
type Result<T> = { key: string; data?: T; error?: string; transitChanged?: boolean; invalidated?: boolean };

export function useGpsQuery<T>(
  path: string | null,
  delay = 0,
  onDenied?: () => void,
  refreshOnFocus = false,
  source: "gps" | "ainuoke" | "material-changes" | "material-notes" = "gps",
  root?: { edition: Cargo["edition"]; ledger: boolean },
) {
  const parent = useContext(Overview);
  const scope = root ?? parent;
  const direct = !!scope?.edition?.direct;
  const ledger = !!scope?.ledger;
  const [attempt, again] = useState(0);
  const [poll, tick] = useState(0);
  const [result, set] = useState<Result<T>>();
  const key = JSON.stringify([source, path, attempt]);
  // Do not reuse a previous search after permissions or filters change.
  if (result && result.key !== key) set(undefined);
  useEffect(() => {
    if (path===null || (!direct && (!refreshOnFocus || !path))) return;
    const refresh = () => again((n) => n + 1);
    if (!ledger) window.addEventListener("focus", refresh);
    const timer =
      source === "ainuoke" || direct
        ? window.setInterval(() => {
            if (document.hidden) return;
            // A same-query poll must not tear down the grid or its open drawer.
            if (ledger) tick((n) => n + 1);
            else refresh();
          }, 300000)
        : undefined;
    return () => {
      window.removeEventListener("focus", refresh);
      window.clearInterval(timer);
    };
  }, [path, refreshOnFocus, source, direct, ledger]);
  const parentDenied = useContext(Denied);
  const denied = onDenied ?? parentDenied;
  useEffect(() => {
    if (path === null) return;
    const stop = new AbortController();
    const timer = setTimeout(() => {
      json("cargo/" + source + path, {
        signal: AbortSignal.any([stop.signal, AbortSignal.timeout(20000)]),
      })
        .then((data) => {
          if (!stop.signal.aborted) set({ key, data });
        })
        .catch((e) => {
          if (stop.signal.aborted) return;
          if (e.status === 401 || e.status === 403) denied();
          if (e.status === 409 && path.includes("transitRevision=")) {
            set({ key, error: "出运批次已变更，请刷新后重新核对", transitChanged: true });
            return;
          }
          set({
            key,
            invalidated: e.status === 409,
            error:
              source === "material-changes" || source === "material-notes"
                ? (e.status === 403 || e.status === 401 ? "登录或权限已变更" : e.message || "物料历史暂不可用")
                : e.status === 409 && path.includes("orderGroupId=")
                ? "订单组已变更，请刷新"
                : e.status === 404
                ? "未找到匹配的来源记录"
                : e.status === 401 || e.status === 403
                  ? "登录或权限已变更"
                  : source === "ainuoke"
                    ? "艾诺科物料读取失败"
                    : direct ? "艾诺科读取失败" : "Cargo-GPS 读取失败",
          });
        });
    }, delay);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [path, delay, key, denied, source, direct, poll]);
  // Never display the previous contract, page or filter under a new heading.
  const current = result?.key === key ? result : undefined;
  return {
    data: current?.data,
    error: current?.error,
    invalidated: current?.invalidated,
    refresh: () => tick((n) => n + 1),
    retry: () => {
      if (current?.transitChanged) parent?.refresh();
      again((n) => n + 1);
    },
  };
}
export function useGpsSearch(
  active: boolean,
  text: string,
  limit = 12,
  all = false,
) {
  const q = text.trim();
  const enabled = active && q.length > 0 && q.length <= 160;
  const result = useGpsQuery<GpsMaterials>(
    enabled
      ? "/materials?" +
          new URLSearchParams({
            q,
            limit: String(limit),
            ...(all ? { range: "all" } : {}),
          })
      : null,
    180,
    undefined,
    true,
  );
  return { ...result, pending: enabled && !result.data && !result.error };
}
export function GpsPending({
  error,
  retry,
}: {
  error?: string;
  retry: () => void;
}) {
  return (
    <div className="wg-pending" role={error ? "alert" : "status"}>
      {error || "正在读取来源数据…"}
      {error && (
        <button className="wn-btn" onClick={retry}>
          重试
        </button>
      )}
    </div>
  );
}

type Context = ReturnType<typeof useGpsQuery<GpsOverview>> & {
  edition: NonNullable<Cargo["edition"]>;
  ledger: boolean;
  index: Map<string, GpsOrderSummary>;
};
const Overview = createContext<Context | null>(null);
export const useGps = () => useContext(Overview);

export function GpsProvider({
  edition,
  ledger = false,
  children,
}: {
  edition: Cargo["edition"];
  ledger?: boolean;
  children: ReactNode;
}) {
  const [revoked, change] = useState(false);
  const stop = useMemo(() => () => change(true), []);
  const request = useGpsQuery<GpsOverview>(
    edition?.gpsAt && !revoked ? "" : null,
    0,
    stop,
    false,
    "gps",
    { edition, ledger },
  );
  const index = useMemo(
    () => new Map(request.data?.orders.map((o) => [o.id, o])),
    [request.data],
  );
  if (!edition?.gpsAt) return children;
  if (revoked) return <p role="alert">登录或权限已变更，请重新登录后查看。</p>;
  return (
    <Denied.Provider value={stop}>
      <Overview.Provider value={{ ...request, edition, index, ledger }}>
        {children}
      </Overview.Provider>
    </Denied.Provider>
  );
}

export type GpsKind = "materials" | "transit" | "schedule";
export type GpsNav = { go: (path: string) => void; orderId: string };
export function TransitSync({ target }: { target: HTMLSpanElement | null }) {
  const ctx = useGps();
  if (!ctx) return null;
  const at = ctx.data?.capturedAt ?? ctx.edition.gpsAt;
  const status = ctx.edition.continuity?.status;
  return (
    <>
      {target && at && createPortal(
        <small className="wg-line">艾诺科同步 · {stamp(at)}</small>,
        target,
      )}
      {ctx.data?.delayed && (!status || status === "ok") && (
        <div role="alert">同步延迟，显示上次结果</div>
      )}
    </>
  );
}

export function GpsSource({
  pageLevel = false,
  active,
  choose,
  orderId = "",
  manual = "手工台账",
  materialGo,
  live = false,
}: {
  active: boolean;
  choose?: (active: boolean) => void;
  orderId?: string;
  manual?: string;
  pageLevel?: boolean;
  materialGo?: (path: string) => void;
  live?: boolean;
}) {
  const ctx = useGps();
  const path = usePathname(),
    query = useSearchParams();
  if (!ctx) return null;
  const row = ctx.index.get(orderId);
  const tabs = choose && (
      <div className="wn-tabs" role="group" aria-label="记录来源">
        {materialGo && ctx.edition.materialSync && (
          <button
            aria-pressed={live}
            onClick={() => {
              if (live) return;
              const params = new URLSearchParams(query.toString());
              for (const k of [
                "line",
                "batch",
                "gpsRisk",
                "gpsItem",
                "gpsAllocation",
                "materialRange",
                "q",
                "filter",
              ])
                params.delete(k);
              params.set("source", "ainuoke");
              materialGo(path + "?" + params);
            }}
          >
            {ctx.edition.direct ? "申购核对" : "艾诺科"}
          </button>
        )}
        <button aria-pressed={!live && active} onClick={() => choose(true)}>
          {ctx.edition.direct ? "艾诺科" : "Cargo-GPS"}
        </button>
        <button aria-pressed={!live && !active} onClick={() => choose(false)}>
          {manual}
        </button>
      </div>
  );
  return (
    <>
      {pageLevel && tabs && <NextHeader slot="views"><div className="wg-source">{tabs}</div></NextHeader>}
      {(!pageLevel || !live) && <div className="wg-source">
      {!pageLevel && tabs}
      {!live && materialGo && !orderId && !ctx.edition.direct && ctx.edition.trialOrders && (
        <MaterialRange
          all={query.get("materialRange") === "all"}
          change={(all) => {
            const params = new URLSearchParams(query.toString());
            if (all) params.set("materialRange", "all");
            else params.delete("materialRange");
            materialGo(path + (params.size ? "?" + params : ""));
          }}
        />
      )}
      {!live && <small className="wg-stamp">
        {active ? (
          <>
            <span>{ctx.edition.direct ? "艾诺科同步" : "只读快照"} · {stamp(ctx.data?.capturedAt ?? ctx.edition.gpsAt!)}</span>
            {ctx.edition.direct && ctx.edition.continuity && ctx.edition.continuity.status !== "ok" ? (
              <span role="alert">{ctx.edition.continuity.status==="delayed"?"同步延迟":"同步异常"}，显示上次结果</span>
            ) : ctx.edition.direct && ctx.data?.delayed && <span role="alert">同步延迟，显示上次结果</span>}
            {ctx.data && !(materialGo && ctx.edition.materialSync) && (
              <span>按 {ctx.data.day} 快照日判断</span>
            )}
            {row && (
              <span>
                {row.tracks > 1 ? row.tracks + " 条追踪，最早" : "追踪"}核对{" "}
                {stamp(row.checkedAt)}
              </span>
            )}
          </>
        ) : (
          <>
            {buildInfo.buildId === "weaveops-next-junto-v5"
              ? "仅本站登记"
              : "仅本机登记"}{" "}
            · 不回写来源
          </>
        )}
      </small>}
      </div>}
    </>
  );
}
export function GpsMissing() {
  return <p className="wg-pending">该合同未匹配到来源记录</p>;
}
export type TableWindow = { heights: Map<string, number>; tail: ReactNode };
const blockSize = 25;
export function GpsTable({
  flat=false,header,
  windowed,
  label,
  columns,
  rows,
}: {
  flat?:boolean;
  windowed?: TableWindow;
  header?:(c:string)=>{content:ReactNode;sort?:"ascending"|"descending"};
  label: string;
  columns: string[];
  rows: {
    id: string;
    cells: ReactNode[] | (() => ReactNode[]);
    group?: { id: string; heading: ReactNode | (() => ReactNode) };
  }[];
}) {
  // A batch of materials can yield no visible advice lines and still have a continuation.
  if (!rows.length && !windowed?.tail) return <p className="wg-pending">没有符合条件的记录</p>;
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    const id = row.group?.id ?? "";
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(row);
  }
  const virtual = rows.length > 2 * blockSize ? windowed : undefined;
  const body = (items: typeof rows) => items.map(({ id, cells }) => (
    <tr key={id}>
      {(typeof cells === "function" ? cells() : cells).map((c, j) => (
        <td key={columns[j]} data-label={columns[j]}>{c}</td>
      ))}
    </tr>
  ));
  const table = (key: string, items: typeof rows) => {
    const heading = items[0].group?.heading;
    return (
      <table key={key} aria-label={label}>
        {items[0].group && (
          <caption>
            <div className="wg-track-group">{typeof heading === "function" ? heading() : heading}</div>
          </caption>
        )}
        <thead>
          <tr>
            {columns.map((c) => {
              const h = header?.(c);
              return <th key={c} scope="col" aria-sort={h?.sort}>{h?.content ?? c}</th>;
            })}
          </tr>
        </thead>
        {virtual && items.length > blockSize ? (
          Array.from({ length: Math.ceil(items.length / blockSize) }, (_, i) => (
            <GpsTableSection key={i} body id={JSON.stringify([key, i])} heights={virtual.heights}>
              {() => body(items.slice(i * blockSize, (i + 1) * blockSize))}
            </GpsTableSection>
          ))
        ) : <tbody>{body(items)}</tbody>}
      </table>
    );
  };
  return (
    <div
      className={
        "wn-scroll wg-scroll" + (rows[0]?.group || flat ? " wg-track-table" : "")
      }
      tabIndex={0}
      aria-label={label}
      role="region"
    >
      {[...groups].map(([key, items]) => virtual && items[0].group ? (
        <GpsTableSection key={key} id={JSON.stringify([key])} heights={virtual.heights}>
          {() => table(key, items)}
        </GpsTableSection>
      ) : table(key, items))}
      {windowed?.tail}
    </div>
  );
}
export function GpsPager({
  total,
  start,
  size,
  set,
  label = "来源记录翻页",
}: {
  label?: string;
  total: number;
  start: number;
  size: number;
  set: (n: number) => void;
}) {
  if (total <= size) return null;
  return (
    <nav className="wg-pages" aria-label={label}>
      <span>
        {start + 1}–{Math.min(total, start + size)} / {total}
      </span>
      <button
        className="wn-btn"
        disabled={!start}
        onClick={() => set(Math.max(0, start - size))}
      >
        上一页
      </button>
      <button
        className="wn-btn"
        disabled={start + size >= total}
        onClick={() => set(start + size)}
      >
        下一页
      </button>
    </nav>
  );
}
