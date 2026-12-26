"use client";
import { NextHeader } from "@/components/foundation/app-shell";
import { buildInfo } from "../runtime/build-info";
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ServerListThumbnail } from "@/features/quote-center/components/server-list-thumbnail";
import {
  createListImageLoader,
  type ListImageLoader,
} from "@/features/quote-center/server/list-image-loader";
import {
  Search,
  ArrowUpRight,
  ArrowRight,
  Shirt,
  PackageCheck,
  Plus,
  RefreshCw,
  FileDown,
  FileUp,
  Check,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { AppShell, Drawer } from "@/components/foundation";
import { useProtectedRouter } from "@/components/foundation/server-navigation-protection";
import { createServerAuthClient, useServerSession } from "@/features/server-auth";
import { DirectQuoteCreateButton } from "@/features/quote-center/components/quote-direct-create";
import { nextDeskEnabled } from "@/features/quote-center/authority/quote-authority";

import { StatusDot } from "./board/status-dot";
import { materialRange } from "./material-range";
import { Workflow } from "./workflow";
import { LiveMaterials, showLiveMaterials } from "./live-materials";
import { GpsProvider, GpsSource } from "./gps-client";
import { MaterialDesk } from "./material-desk";
import { GpsPanel } from "./gps";
import { stamp } from "./gps-model";
import {
  manualLinePath,
  sourceOf,
  spacePath,
  stageKeys,
  stages,
  totalQty,
} from "./flow-model";
import { FollowDesk } from "./follow";
import {
  stage,
  flag,
  qurl,
  ourl,
  status,
  todayCN,
  type Quote,
  type Line,
  type Workbook,
} from "./model";
import {
  load,
  openWorkbook,
  exportRows,
  exportShips,
  compareFile,
} from "./data";
import { FlowFilters, FlowSummary, Ledger } from "./material-ledger";
import { materialFilter, procurement } from "./model";
import { EditorDrawer, type Editor } from "./editor";
const titles = {
  workbench: "跟单台",
  styles: "款式档案",
  materials: "物料追踪",
  transit: "出运批次",
};
type Page = keyof typeof titles;

const header = [
  "合同 / 订单",
  "款号",
  "物料",
  "规格与颜色",
  "供应商",
  "供料",
  "单位",
  "需求",
  "采购量",
  "采购状态",
  "采购差额（需求减采购）",
  "累计入库",
  "入库差额（需求减入库）",
  "出库",
  "库存",
  "可用",
  "已出库待分配",
  "已出运",
  "预约出运",
  "已到厂",
  "状态",
];
function cover(q: Quote | undefined, loader?: ListImageLoader) {
  return q?.styleImage ? (
    <ServerListThumbnail
      row={q}
      loader={loader}
      coverName={q.summary.styleName || "款式图"}
    />
  ) : (
    <span className="wn-cover">
      <Shirt />
    </span>
  );
}
const ok = ["入库满足", "已确认", "全部到厂"],
  warn = ["入库不足", "待核实", "逾期待核实", "今日预计", "待补时效", "待匹配"];
function tag(s: string) {
  const tone = ok.includes(s)
    ? "green"
    : warn.includes(s)
      ? "yellow"
      : "indigo";
  return (
    <span className={"wn-tag " + tone}>
      <StatusDot color={tone} halo={false} />
      {s}
    </span>
  );
}
function grid(head: string[], rows: ReactNode[][]) {
  return rows.length ? (
    <div className="wn-scroll">
      <table>
        <thead>
          <tr>
            {head.map((k) => (
              <th key={k}>{k}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <div className="wn-empty">暂无匹配记录</div>
  );
}
function tabs(list: string[], active: string, change: (s: string) => void) {
  return (
    <div className="wn-tabs">
      {list.map((k) => (
        <button key={k} aria-pressed={active === k} onClick={() => change(k)}>
          {k}
        </button>
      ))}
    </div>
  );
}
export function Desk({ page }: { page: Page }) {
  const session = useServerSession();
  const params = useSearchParams();
  const locationKey =
    page === "materials" || page === "transit" ? params.toString() : "";
  if (!nextDeskEnabled() || session.status !== "authenticated") return null;
  return (
    <SessionDesk
      key={session.user.id + session.permissions.join(",") + page + locationKey}
      page={page}
    />
  );
}
// A different tab may have signed in as another user. Check the session once
// for the whole ledger, independently of its tables, filters and private drafts.
function useLedgerAccess(enabled: boolean) {
  const { user, permissions } = useServerSession();
  const [error, fail] = useState("");
  useEffect(() => {
    if (!enabled || !user || error) return;
    let pending: AbortController | undefined;
    let timer: number | undefined;
    const verify = async () => {
      const stop = (pending = new AbortController());
      const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(20000)]);
      const client = createServerAuthClient({
        fetchImpl: (url, init) => fetch(url, { ...init, signal }),
      });
      try {
        const [actor, grants] = await Promise.all([
          client.getMe(),
          client.getPermissions(),
        ]);
        if (stop.signal.aborted) return;
        if (actor.id !== user.id) fail("登录已变更，请重新核对登录状态");
        else if (
          permissions.length !== grants.length ||
          permissions.some((p) => !grants.includes(p))
        )
          fail("登录或权限已变更，请重新核对登录状态");
      } catch (e) {
        if (stop.signal.aborted) return;
        const status = (e as { status?: number }).status;
        fail(
          status === 401 || status === 403
            ? "登录或权限已变更，请重新登录后查看。"
            : "未能核实登录状态，请重试",
        );
      }
    };
    const check = () => {
      if (document.hidden) return;
      pending?.abort();
      window.clearTimeout(timer);
      timer = window.setTimeout(verify, 50);
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearTimeout(timer);
      pending?.abort();
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [enabled, user, permissions, error]);
  return error;
}

function SessionDesk({ page }: { page: Page }) {
  const { hasPermission: can, refresh: refreshSession } = useServerSession(),
    router = useProtectedRouter();
  const [book, setBook] = useState<Workbook>(),
    [error, setError] = useState(""),
    [pending, refresh] = useState(0),
    [notice, setNotice] = useState("");
  const [now, setNow] = useState(todayCN);
  const [savedLine, setSavedLine] = useState<{
    id: string;
    order: string;
    key: string;
  }>();
  const [journalRevision, refreshJournal] = useState(0);
  // SessionDesk is keyed by user, grants and page. Each visible cell releases its own
  // subscription on unmount, including after a development Strict Mode remount.
  const [imageLoader] = useState(() =>
    page === "styles" ? createListImageLoader() : undefined,
  );
  const canOrder = can("order.view"),
    canQuote = can("quote.view"),
    edit = can("style_progress.edit"),
    read = can("style_progress.read") && canOrder;
  const query = useSearchParams();
  const scope = query.get("order") || "";
  const gpsAllocation = query.get("gpsAllocation") || "";
  const gpsItem = query.get("gpsItem") || "";
  const sourceKey = query.toString();
  const setSource = (gps: boolean) => {
    const params = new URLSearchParams(sourceKey);
    if (query.get("source") === "ainuoke") params.delete("q");
    params.set("source", gps ? "gps" : "manual");
    for (const k of ["gpsItem", "gpsAllocation", "line", "batch"]) params.delete(k);
    router.push("/" + page + "?" + params);
  };
  const source = sourceOf(query);
  const hasGps = !!(book?.edition?.gpsAt && read);
  const ledger = page === "materials" || page === "transit";
  const directEdition = !!book?.edition?.direct;
  const directTransit = page === "transit" && directEdition;
  // Older journal bookmarks can have a search or filter but no source.
  const manualLink = source
    ? source === "manual"
    : query.has("filter") || query.has("q");
  const redirect = directTransit && read && manualLink
    ? spacePath("ship", scope, "", "manual")
    : "";
  useEffect(() => {
    if (redirect) router.replace(redirect);
  }, [redirect, router]);
  const directLedger = ledger && hasGps && directEdition;
  const accessError = useLedgerAccess(directLedger);
  const live = hasGps && page === "materials" && showLiveMaterials(book?.edition, query, scope);
  const showGps = directTransit || (hasGps && ledger && (live || !manualLink));
  const [search, find] = useState(query.get("q") || ""),
    [view, choose] = useState("明细"),
    [filter, setFilter] = useState(query.get("filter") || "全部"),
    [editor, open] = useState<Editor | null>(null);
  const [updating, update] = useState(false);
  const focus = query.get("focus") || "";
  const targetLine =
    page === "materials" && scope && source === "manual"
      ? query.get("line") || ""
      : "";
  const [expanded, expand] = useState(targetLine);
  const [group, setGroup] = useState("");
  const [selected, select] = useState<Quote | null>(null),
    [comparison, compare] = useState<
      { invoice: string; status: string }[] | null
    >(null);
  const input = useRef<HTMLInputElement>(null),
    file = useRef<HTMLInputElement>(null);
  // Navigation within the loaded list must not restart either cursor.
  const initialFocus = useEffectEvent(() => focus);
  const [retryPages, setRetryPages] = useState<(() => void) | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    function publish(value: Workbook, retry: (() => void) | null = null) {
      if (signal.aborted) return;
      setBook(value);
      setRetryPages(() => retry);
      update(false);
    }
    function failed(error: Error) {
      if (signal.aborted) return;
      controller.abort();
      setRetryPages(null);
      setBook(undefined);
      setError(error.message);
      update(false);
    }
    async function start() {
      // Exports and the cross-order ledgers require complete indexes.
      if (page !== "workbench") {
        publish(await load(signal, canOrder, canQuote && !ledger));
        return;
      }
      const { first, finish } = await openWorkbook(
        signal,
        canOrder,
        canQuote,
        initialFocus(),
      );
      // An all-orders view would unmount its GPS filter on a partial index.
      // During a journal refresh keep that view inert until the remaining
      // pages settle. Failed pages still publish a retryable partial workbook.
      if (!journalRevision || !first.partial || initialFocus()) publish(first);
      if (!first.partial || signal.aborted) return;
      let reading = false;
      function resume() {
        if (signal.aborted || reading) return;
        reading = true;
        setRetryPages(null);
        finish()
          .then((rest) => {
            reading = false;
            publish(rest, rest.partial ? resume : null);
          })
          .catch(failed);
      }
      resume();
    }
    start().catch(failed);
    return () => controller.abort();
  }, [pending, journalRevision, canQuote, canOrder, ledger, page]);
  useEffect(() => {
    const timer = setInterval(() => setNow(todayCN()), 60000);
    return () => {
      clearInterval(timer);
    };
  }, []);
  function lineSaved(line: { id: string; order: string }) {
    open(null);
    setError("");
    setNotice("");
    setSavedLine({ ...line, key: sourceKey });
    // Refresh the journal without remounting the active GPS filter/search.
    update(true);
    refreshJournal((n) => n + 1);
  }
  function reload(msg = "") {
    refreshJournal(0);
    setSavedLine(undefined);
    setError("");
    setNotice(msg);
    open(null);
    select(null);
    if (page === "workbench") update(true);
    else setBook(undefined);
    refresh((n) => n + 1);
  }
  const go = (s: string) => router.push(s);
  const link = (text: string, path: string) => (
    <button className="wn-link" onClick={() => go(path)}>
      {text}
      <ArrowUpRight />
    </button>
  );
  const space =
    page === "workbench"
      ? stageKeys.find((k) => k === query.get("space"))
      : undefined;
  const title = space ? stages[space] : titles[page];
  const action = (name: string, fn: () => void) => (
    <button className="wn-btn solid" onClick={fn} disabled={updating}>
      <Plus />
      {name}
    </button>
  );
  const tracking = page === "materials" && showGps && book?.edition?.materialSync;
  const materialPage = !!(
    tracking && book?.edition?.tracking && !live && !source &&
    !gpsItem && !gpsAllocation && !query.has("gpsRisk")
  );
  const top = (
    <div className={tracking ? "wn-tools wg-track-actions" : "wn-tools"}>
      {book?.edition && !tracking && (
        <small className="wg-edition" title={book.edition.materialSync ? "基础数据副本时间，物料采集时间单独显示" : "独立副本，未连接自动同步"}>
          {buildInfo.buildId === "weaveops-next-junto-v5"
            ? "Junto 副本"
            : "本机版"}{" "}
          · {stamp(book.edition.weaveopsAt)}
        </small>
      )}
      {page === "materials" && read && book?.edition?.tracking && (
        <button className="wn-btn" onClick={() => {
          const params = new URLSearchParams();
          if (scope) params.set("order", scope);
          if (materialPage) params.set("source","gps");
          go("/materials" + (params.size ? "?" + params : ""));
        }}>
          {materialPage ? "原核对" : "返回物料详情"}
        </button>
      )}
      <button className="wn-btn" aria-label="刷新记录" onClick={() => reload()}>
        <RefreshCw />
      </button>
      {!space && (page === "workbench" || page === "styles") && canQuote && (
        <DirectQuoteCreateButton />
      )}
      {!showGps &&
        edit &&
        read &&
        page === "materials" &&
        action(book?.edition ? "新增本站需求" : "新增需求", () =>
          open({ kind: "line", order: scope }),
        )}
      {!showGps &&
        edit &&
        read &&
        page === "transit" &&
        action("新建出运批次", () => open({ kind: "ship", order: scope }))}
    </div>
  );
  if (!book || accessError || redirect)
    return (
      <AppShell title={title} directTransit={!book || directEdition}>
        <div className="wn-empty">
          {accessError || error ? (
            <>
              <p role="alert">
                {savedLine && "需求已保存，重新读取失败。"}
                {accessError || error}
              </p>
              <button
                className="wn-btn"
                onClick={() => accessError ? void refreshSession() : reload()}
              >
                重试
              </button>
            </>
          ) : (
            "正在读取业务记录…"
          )}
        </div>
      </AppShell>
    );
  const { orders, quotes, lines, shipments, links, partial } = book;
  const remaining = [partial?.orders && "订单", partial?.quotes && "报价"]
    .filter(Boolean)
    .join("、");
  const orderBy = new Map(orders.map((o) => [o.id, o])),
    lineBy = new Map(lines.map((l) => [l.id, l]));
  const receipt =
    savedLine && read && savedLine.key === sourceKey ? savedLine : null;
  const created =
    receipt &&
    orderBy.has(receipt.order) &&
    lineBy.get(receipt.id)?.order_id === receipt.order
      ? lineBy.get(receipt.id)
      : null;
  const orderFor = (l: Line) => orderBy.get(l.order_id);
  const match = (...values: unknown[]) =>
    values.join(" ").toLowerCase().includes(search.trim().toLowerCase());
  const lineFields = (l: Line) => {
    const o = orderFor(l);
    return [
      o?.salesContractNo || o?.orderNo || "",
      o?.styleNo || "",
      l.name,
      l.variant,
      l.supplier,
      l.supply,
      l.unit,
      l.demand,
      l.supply === "自购" ? (l.purchased ?? "未登记") : "不适用",
      procurement(l),
      l.purchase_gap ?? "—",
      l.inbound ?? "待核实",
      l.gap ?? "—",
      l.outbound,
      l.stock ?? "—",
      l.available ?? "—",
      l.staged,
      l.shipped,
      l.reserved,
      l.arrived ?? "未登记",
      flag(l),
    ];
  };
  const matchLine = (l: Line) =>
    match(
      ...lineFields(l),
      orderFor(l)?.brandName,
      orderFor(l)?.orderNo,
      ...(book.documents ?? [])
        .filter((d) => d.line === l.id)
        .map((d) => d.reference),
      ...shipments
        .filter((s) => s.items.some((i) => i.line === l.id))
        .map((s) => s.invoice),
    );
  const range =
    page === "materials" || space === "buy"
      ? materialRange(book.edition, query)
      : null;
  const matched = lines.filter(
    (l) =>
      (scope ? l.order_id === scope : !range || range.has(l.order_id)) &&
      matchLine(l),
  );
  const scopedLines = matched.filter(
    (l) =>
      !group || JSON.stringify([l.name, l.variant, l.unit, l.supply]) === group,
  );
  const lineList = scopedLines.filter((l) => materialFilter(l, filter));
  const openOrder = (id: string) => {
    const o = orderBy.get(id);
    return o ? link(o.salesContractNo || o.orderNo, ourl(o)) : "未关联";
  };
  const qlist = quotes.filter((q) =>
    match(
      q.quoteCode,
      q.summary.styleName,
      q.summary.quoteStyleNo,
      q.summary.brandName,
      status(q),
    ),
  );
  const batches = shipments
    .filter(
      (b) =>
        !scope || b.items.some((i) => lineBy.get(i.line)?.order_id === scope),
    )
    .filter(
      (b) =>
        match(b.invoice, b.note, b.mode) ||
        b.items.some((i) => {
          const l = lineBy.get(i.line);
          return l && matchLine(l);
        }),
    );
  const waiting = batches.filter(
    (b) => b.items.some((i) => !i.arrived) && b.departed <= now,
  );
  const unconfirmed = qlist.filter((q) => q.summary.status !== "confirmed");
  function styles() {
    const list =
      filter === "待确认"
        ? unconfirmed
        : filter === "已确认"
          ? qlist.filter((q) => q.summary.status === "confirmed")
          : qlist;
    return (
      <>
        {tabs(["全部", "待确认", "已确认"], filter, setFilter)}
        <div className="wn-catalog">
          {list.map((q) => (
            <section key={q.id}>
              <button onClick={() => select(q)}>
                {cover(q, imageLoader)}
                <div>
                  <b>{q.summary.quoteStyleNo || q.quoteCode}</b>
                  {tag(status(q))}
                </div>
                <p>
                  {q.summary.styleName || "未填款名"} ·{" "}
                  {q.summary.brandName || "未填品牌"}
                </p>
                <small>
                  {q.summary.revisionLabel}　{q.summary.priceVersionCount}{" "}
                  个价格方案　{q.summary.quoteDate}
                </small>
              </button>
            </section>
          ))}
        </div>
        {!list.length && <div className="wn-empty">暂无匹配款式</div>}
      </>
    );
  }
  function materials() {
    const groups = new Map<string, Line[]>();
    for (const l of lineList) {
      const key =
        view === "按订单"
          ? l.order_id
          : view === "按供应商"
            ? l.supplier
            : JSON.stringify([l.name, l.variant, l.unit, l.supply]);
      groups.set(key, [...(groups.get(key) || []), l]);
    }
    return (
      <section>
        <NextHeader slot="views">
          {tabs(["明细", "按订单", "按物料", "按供应商"], view, (k) => {
            setGroup("");
            choose(k);
          })}
        </NextHeader>
        <NextHeader>
          <button
            className="wn-btn"
            disabled={!lineList.length}
            onClick={() =>
              exportRows("物料追踪", [
                header,
                ...lineList.map(lineFields),
              ]).catch((e) => setError(e.message))
            }
          >
            <FileDown />
            导出明细
          </button>
        </NextHeader>
        {group && (
          <div className="wn-notice">
            {JSON.parse(group).join(" · ")}
            <button
              onClick={() => {
                setGroup("");
                find("");
              }}
            >
              清除分组
            </button>
          </div>
        )}
        {targetLine && !lineList.some((l) => l.id === targetLine) && (
          <p role="alert">指定需求不在当前合同或筛选范围内，请核对访问权限。</p>
        )}
        <FlowSummary rows={lineList} />
        <FlowFilters rows={scopedLines} active={filter} choose={setFilter} />
        {view === "明细" ? (
          <Ledger
            open={open}
            selected={expanded}
            locate={targetLine}
            select={expand}
            rows={lineList}
            book={book!}
            now={now}
            edit={edit}
            order={openOrder}
          />
        ) : (
          grid(
            [
              view.slice(1),
              "物料项",
              "采购待核",
              "采购不足",
              "待发运",
              "入库不足",
              "待核实",
              "入库满足",
              "厂供",
              "操作",
            ],
            [...groups.entries()].map(([k, g]) => {
              const lead = g[0];
              return [
                view === "按订单"
                  ? openOrder(k)
                  : view === "按供应商"
                    ? k
                    : lead.name +
                      " · " +
                      lead.variant +
                      " · " +
                      lead.unit +
                      " · " +
                      lead.supply,
                g.length,
                ...["采购待核", "采购不足", "待发运"].map(
                  (k) => g.filter((l) => materialFilter(l, k)).length,
                ),
                ...["入库不足", "待核实", "入库满足", "厂供单列"].map(
                  (f) => g.filter((l) => flag(l) === f).length,
                ),
                <button
                  key="details"
                  className="wn-link"
                  onClick={() => {
                    choose("明细");
                    if (view === "按物料") setGroup(k);
                    find(
                      view === "按订单"
                        ? orderFor(lead)?.orderNo || ""
                        : view === "按供应商"
                          ? k
                          : lead.name,
                    );
                  }}
                >
                  查看明细
                </button>,
              ];
            }),
          )
        )}
      </section>
    );
  }
  function transit() {
    const list = batches.filter(
      (b) =>
        filter === "全部" ||
        (filter === "待到厂"
          ? waiting.includes(b)
          : filter === "逾期待核实"
            ? b.eta && b.eta < now && waiting.includes(b)
            : stage(b, now) === filter),
    );
    return (
      <section>
        <header>
          {tabs(
            [
              "全部",
              "待到厂",
              "逾期待核实",
              "部分到厂",
              "全部到厂",
              "预约出运",
            ],
            filter,
            setFilter,
          )}
          </header>
        <NextHeader>
          <div className="wn-tools">
            <input
              hidden
              type="file"
              accept=".xlsx"
              ref={file}
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                try {
                  setError("");
                  compare(await compareFile(f, shipments, now));
                } catch (err) {
                  setError((err as Error).message);
                }
              }}
            />
            <button className="wn-btn" onClick={() => file.current?.click()}>
              <FileUp />
              核对 Cargo-GPS
            </button>
            <button
              className="wn-btn"
              disabled={!list.length}
              onClick={() =>
                exportShips(list, now).catch((e) => setError(e.message))
              }
            >
              <FileDown />
              导出 Excel
            </button>
          </div>
        </NextHeader>
        {grid(
          [
            "报关发票号",
            "运输方式",
            "发运日期",
            "预计到厂",
            "已到厂行数",
            "状态",
            "操作",
          ],
          list.map((s) => {
            const done = s.items.filter((i) => i.arrived).length;
            return [
              <button
                key="invoice"
                className="wn-link"
                onClick={() => open({ kind: "view", batch: s })}
              >
                {s.invoice}
              </button>,
              <span key="mode">
                {s.mode}
                <small>{s.note}</small>
              </span>,
              s.departed,
              s.eta || "待补时效",
              <div key="done" className="wn-meter">
                <progress value={done} max={s.items.length} />
                {done}/{s.items.length}
              </div>,
              tag(stage(s, now)),
              edit && done < s.items.length ? (
                <div className="wn-tools">
                  <button
                    className="wn-link"
                    onClick={() => open({ kind: "eta", batch: s })}
                  >
                    预计 / 备注
                  </button>
                  {s.departed <= now && (
                    <button
                      className="wn-btn"
                      onClick={() => open({ kind: "arrive", batch: s })}
                    >
                      <PackageCheck />
                      {done ? "登记余下" : "登记到厂"}
                    </button>
                  )}
                </div>
              ) : (
                <button
                  className="wn-link"
                  onClick={() => open({ kind: "view", batch: s })}
                >
                  查看明细
                </button>
              ),
            ];
          }),
        )}
      </section>
    );
  }
  return (
    <AppShell title={title} headerActions={top} directTransit={directEdition}>
      <GpsProvider
        key={pending}
        ledger={directLedger}
        edition={
          hasGps &&
          page !== "styles" &&
          space !== "pricing" &&
          space !== "money"
            ? book.edition
            : undefined
        }
      >
        <div className={page === "workbench" ? "wn wf-wrap" : "wn"}>
          {page !== "workbench" && !tracking && (
            <div className="wn-heading">
              <h1>{title}</h1>
              {!showGps && (
                <div className="wn-tools">
                  <div className="wn-search">
                    <Search />
                    <input
                      aria-label="搜索"
                      ref={input}
                      placeholder={
                        page === "styles"
                          ? "款号、品牌、报价编号"
                          : page === "transit"
                            ? "发票号、物料、款号"
                            : page === "materials"
                              ? "款号、物料、单号、供应商"
                              : "搜索款号、订单、物料…"
                      }
                      value={search}
                      type="search"
                      onChange={(e) => find(e.target.value)}
                    />
                  </div>
                </div>
              )}
            </div>
          )}
          {hasGps && ledger && !materialPage && (
            <GpsSource
              pageLevel
              orderId={scope}
              active={showGps}
              live={live}
              choose={directTransit ? undefined : setSource}
              materialGo={page === "materials" ? go : undefined}
            />
          )}
          {scope && (
            <div className="wn-notice">
              当前订单　{openOrder(scope)}
              <button
                onClick={() =>
                  go("/" + page + (hasGps && !showGps ? "?source=manual" : ""))
                }
              >
                查看全部
              </button>
            </div>
          )}
          {receipt && (
            <div className="wn-notice wn-saved-line" role="status">
              <Check />
              {updating ? (
                "已保存，正在核对本站台账…"
              ) : created ? (
                <>
                  <span>
                    已存入本站手工台账 ·{" "}
                    {orderBy.get(receipt.order)?.salesContractNo ||
                      orderBy.get(receipt.order)?.orderNo}{" "}
                    · {created.name} {totalQty([created.demand])} {created.unit}
                  </span>
                  <button
                    onClick={() =>
                      go(manualLinePath(receipt.order, receipt.id))
                    }
                  >
                    查看该行
                  </button>
                </>
              ) : (
                "已保存，当前范围无法核对该行，请先刷新。"
              )}
              <button onClick={() => setSavedLine(undefined)}>关闭</button>
            </div>
          )}
          {notice && (
            <div className="wn-notice" role="status">
              <Check />
              {notice}
              <button onClick={() => setNotice("")}>关闭</button>
            </div>
          )}
          {error && <p role="alert">{error}</p>}
          {partial && !updating && (
            <div className="wn-notice" role={retryPages ? "alert" : "status"}>
              {retryPages ? (
                <>
                  {"其余" + remaining + "读取失败"}
                  <button onClick={retryPages}>重试</button>
                </>
              ) : (
                "正在读取其余" + remaining + "…"
              )}
            </div>
          )}
          {(page === "materials" || page === "transit") && !read ? (
            "无权查看物料跟进"
          ) : directTransit && !hasGps ? (
            <div className="wn-empty" role="alert">艾诺科出运数据暂不可用</div>
          ) : materialPage ? (
            <MaterialDesk key={scope+":"+pending} orderId={scope} orders={book.orders}/>
          ) : live ? (
            <LiveMaterials key={sourceKey + pending} orderId={scope} />
          ) : showGps && (page === "materials" || page === "transit") ? (
            <GpsPanel
              kind={page}
              key={scope + page + gpsItem + ":" + gpsAllocation}
              orderId={scope}
              go={go}
              initialItem={gpsItem}
              initialAllocation={gpsAllocation}
              clearItem={() => {
                const remaining = new URLSearchParams(sourceKey);
                remaining.delete("gpsItem");
                remaining.delete("gpsAllocation");
                router.replace("/" + page + "?" + remaining);
              }}
            />
          ) : page === "workbench" ? (
            <div inert={updating} aria-busy={updating}>
              {space ? (
                <Workflow
                  space={space}
                  key={query.toString() + pending}
                  {...{ book, now, open, go, cover }}
                  saved={reload}
                />
              ) : (
                <FollowDesk
                  key={query.toString()}
                  focus={focus}
                  line={query.get("line") || ""}
                  batch={query.get("batch") || ""}
                  {...{ book, now, open, go, cover }}
                />
              )}
            </div>
          ) : page === "styles" ? (
            styles()
          ) : page === "materials" ? (
            materials()
          ) : (
            transit()
          )}
          {editor && (
            <EditorDrawer
              editor={editor}
              close={() => open(null)}
              book={
                editor.kind === "line" && range
                  ? {
                      ...book,
                      orders: orders.filter(
                        (o) => range.has(o.id) || o.id === editor.order,
                      ),
                    }
                  : book
              }
              saved={(line) =>
                line ? lineSaved(line) : reload("已保存，记录已更新")
              }
            />
          )}
          {selected && (
            <Drawer
              open
              className="wn-drawer"
              title={selected.summary.quoteStyleNo || selected.quoteCode}
              description={selected.summary.styleName}
              onClose={() => select(null)}
            >
              <div className="wn-style">
                {cover(selected, imageLoader)}
                <h3>
                  {selected.summary.brandName}　{status(selected)}
                </h3>
                <p>
                  {selected.quoteCode} · {selected.summary.revisionLabel} ·{" "}
                  {selected.summary.quoteDate}
                </p>
                {selected.plans?.map((p) => (
                  <p key={p.name}>
                    {p.name}　目标价{" "}
                    {p.target === null ? "未填" : "¥" + p.target}
                  </p>
                ))}
                <button
                  className="wn-btn solid"
                  onClick={() => go(qurl(selected))}
                >
                  打开报价与历史版本 <ArrowRight />
                </button>
                <h3>实际采用的订单</h3>
                {canOrder
                  ? links.some((l) => l.quoteId === selected.id)
                    ? links
                        .filter((l) => l.quoteId === selected.id)
                        .map((l) => (
                          <p key={l.orderId}>
                            {openOrder(l.orderId)}　
                            {l.revisionId === selected.defaultRevisionId
                              ? "采用当前版本"
                              : "采用其他版本"}
                          </p>
                        ))
                    : "尚无关联订单"
                  : "无权查看"}
              </div>
            </Drawer>
          )}
          {comparison && (
            <Drawer
              open
              className="wn-drawer"
              title="Cargo-GPS 核对结果"
              description="仅核对本次文件与本地批次的汇总字段，不更新到厂明细。"
              onClose={() => compare(null)}
            >
              {comparison.map((r, i) => (
                <p key={i}>
                  <strong>{r.invoice}</strong>　{r.status}
                </p>
              ))}
            </Drawer>
          )}
        </div>
      </GpsProvider>
    </AppShell>
  );
}
