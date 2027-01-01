"use client";
import { useContext, useState, useEffect, useRef } from "react";
import { ToolboxContext } from "@/features/toolbox/directory";
import { toolMatches } from "@/features/toolbox/catalog";
import { Modal } from "@/components/foundation/modal";
import { useServerSession } from "@/features/server-auth";
import { load } from "./data";
import { focusLink, qurl, type Workbook } from "./model";
import { Search, CornerDownLeft } from "lucide-react";
import { Kbd } from "./board/kbd";
import { useLiveSearch } from "./live-materials";
import { useGpsSearch } from "./gps-client";
import { MaterialRange } from "./material-range";
import { lineTitle } from "./gps-model";
type Entry = { label: string; href: string };
type Hit = { kind: string; title: string; detail: string; path: string };
function results(
  book: Workbook | undefined,
  nav: Entry[],
  text: string,
  trial?: string[],
) {
  const items: Hit[] = nav.map((n) => ({
    kind: "前往",
    title: n.label,
    detail: "",
    path: n.href,
  }));
  const words = text.toLowerCase().trim().split(/\s+/);
  if (book && text.trim()) {
    const orders = new Map(book.orders.map((o) => [o.id, o]));
    for (const o of book.orders)
      items.push({
        kind: "跟单",
        title: o.styleNo + " · " + (o.salesContractNo || o.orderNo),
        detail: o.brandName + " " + o.orderNo,
        path: focusLink(o.id),
      });
    for (const q of book.quotes)
      items.push({
        kind: "报价",
        title: q.summary.quoteStyleNo + " · " + q.summary.styleName,
        detail: q.summary.brandName + " " + q.quoteCode,
        path: qurl(q),
      });
    const lines = new Map(book.lines.map((l) => [l.id, l]));
    for (const l of book.lines) {
      if (trial && !trial.includes(l.order_id)) continue;
      const o = orders.get(l.order_id);
      if (!o) continue;
      const detail = [
        o.styleNo,
        o.salesContractNo || o.orderNo,
        l.supplier,
      ].join(" · ");
      const path = focusLink(o.id, l.id);
      items.push({
        kind: "物料",
        title: l.name + " " + l.variant,
        detail,
        path,
      });
      for (const d of book.documents || [])
        if (d.line === l.id && !d.voided_at)
          items.push({
            kind: { purchase: "采购", receive: "入库", issue: "出库" }[d.kind],
            title: d.reference + " · " + l.name,
            detail,
            path,
          });
    }
    for (const b of book.shipments) {
      for (const id of new Set(
        b.items.map((i) => lines.get(i.line)?.order_id),
      )) {
        const o = id && orders.get(id);
        if (o)
          items.push({
            kind: "出运",
            title: b.invoice,
            detail: [o.styleNo, o.salesContractNo || o.orderNo, b.mode].join(
              " · ",
            ),
            path: focusLink(o.id, undefined, b.id),
          });
      }
    }
  }
  return items.filter((i) =>
    words.every((w) =>
      [i.kind, i.title, i.detail].join(" ").toLowerCase().includes(w),
    ),
  );
}
export function Finder({
  nav,
  go,
  mobile,
}: {
  nav: Entry[];
  go: (p: string) => void;
  mobile: boolean;
}) {
  const [open, show] = useState(false);
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "k" &&
        !document.querySelector("[role=dialog][aria-modal=true]")
      ) {
        e.preventDefault();
        show(true);
      }
    };
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, []);
  return (
    <>
      <button
        type="button"
        className={"wf-find" + (mobile ? " wf-mobile" : "")}
        title="全局搜索 (⌘ K)"
        aria-label="全局搜索"
        onClick={() => show(true)}
      >
        <Search size={17} />
        {!mobile && (
          <>
            <b>全局搜索</b>
            <Kbd>⌘ K</Kbd>
          </>
        )}
      </button>
      {open && (
        <Modal
          open
          className="wf-command"
          title="全局搜索"
          onClose={() => show(false)}
        >
          <SearchResults
            nav={nav}
            go={(path) => {
              show(false);
              go(path);
            }}
          />
        </Modal>
      )}
    </>
  );
}
function SearchResults({ nav, go }: { nav: Entry[]; go: (s: string) => void }) {
  const { hasPermission: can } = useServerSession();
  const order = can("order.view"),
    quote = can("quote.view");
  const [book, set] = useState<Workbook>(),
    [error, fail] = useState(""),
    [value, edit] = useState(""),
    [index, choose] = useState(0);
  const [allMaterials, setAllMaterials] = useState(false);
  const trial = book?.edition?.trialOrders;
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const c = new AbortController();
    const timer = setTimeout(() => input.current?.focus(), 50);
    load(c.signal, order, quote)
      .then((b) => {
        if (!c.signal.aborted) set(b);
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(e.message);
      });
    return () => {
      c.abort();
      clearTimeout(timer);
    };
  }, [order, quote]);
  const gps = useGpsSearch(
    !!book?.edition?.gpsAt && order && can("style_progress.read"),
    value,
    12,
    !!trial && allMaterials,
  );
  const tools = useContext(ToolboxContext);
  const rows = [
    ...toolMatches(tools.entries, value),
    ...results(book, nav, value, allMaterials ? undefined : trial),
  ];
  const live = useLiveSearch(
    !!book?.edition?.materialSync && order && can("style_progress.read"),
    value,
  );
  for (const d of live.data?.rows ?? []) {
    rows.push({
      kind: "艾诺科",
      title: [d.item.code, d.item.name].filter(Boolean).join(" "),
      detail: [d.contract, d.style, d.item.variant].filter(Boolean).join(" · "),
      path:
        "/materials?" +
        new URLSearchParams({ source: "ainuoke", q: d.contract }),
    });
  }
  const labels = { invoice: "发票", dispatch: "出运单", issue: "出库单" };
  for (const d of gps.data?.rows ?? []) {
    for (const hit of d.matches?.length ? d.matches : [null]) {
      const params = new URLSearchParams({ order: d.orderId, gpsItem: d.id });
      if (hit) params.set("gpsAllocation", hit.allocationId);
      rows.push({
        kind: "GPS",
        title: hit
          ? `${labels[hit.kind]} ${hit.value} · ${d.contract}`
          : lineTitle(d),
        detail: [hit ? lineTitle(d) : d.contract, d.style, d.supplier]
          .filter(Boolean)
          .join(" · "),
        path: "/materials?" + params,
      });
    }
  }
  useEffect(() => {
    document
      .getElementById("wf-hit-" + index)
      ?.scrollIntoView({ block: "nearest" });
  }, [index, value]);
  return (
    <>
      <label className="wf-input">
        <Search size={19} />
        <input
          ref={input}
          role="combobox"
          aria-label="搜索全部业务"
          aria-controls="wf-results"
          aria-expanded="true"
          aria-activedescendant={rows[index] ? "wf-hit-" + index : undefined}
          placeholder="搜索功能、款号、订单、物料或单据号"
          value={value}
          onChange={(e) => {
            edit(e.target.value);
            choose(0);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !rows.length) return;
            if (["ArrowUp", "ArrowDown"].includes(e.key)) {
              e.preventDefault();
              choose(
                (index + (e.key === "ArrowDown" ? 1 : -1) + rows.length) %
                  rows.length,
              );
            }
            if (e.key === "Enter" && rows[index]) {
              e.preventDefault();
              go(rows[index].path);
            }
          }}
        />
      </label>
      {trial && (
        <MaterialRange
          all={allMaterials}
          change={(all) => {
            setAllMaterials(all);
            choose(0);
          }}
        />
      )}
      <div
        className="wf-results"
        role="listbox"
        id="wf-results"
        aria-label="搜索结果"
      >
        {rows.map((r, i) => (
          <button
            key={i}
            id={"wf-hit-" + i}
            role="option"
            tabIndex={-1}
            aria-selected={i === index}
            onClick={() => go(r.path)}
          >
            <span>{r.kind}</span>
            <b>{r.title}</b>
            <small>{r.detail}</small>
            {i === index && <CornerDownLeft size={16} />}
          </button>
        ))}
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !book ? (
        <p>正在读取单据…</p>
      ) : live.pending ? (
        <p role="status">查询艾诺科物料…</p>
      ) : live.error ? (
        <p role="alert">
          {live.error} <button onClick={live.retry}>重试</button>
        </p>
      ) : gps.pending ? (
        <p role="status">查询物料和出运…</p>
      ) : gps.error ? (
        <p role="alert">
          {gps.error} <button onClick={gps.retry}>重试</button>
        </p>
      ) : gps.data && gps.data.total > gps.data.rows.length ? (
        <p>
          GPS 匹配 {gps.data.total} 行，显示前 {gps.data.rows.length} 行
        </p>
      ) : !rows.length ? (
        <p>未找到对应记录</p>
      ) : null}
      <small>↑ ↓ 选择　 Enter 打开　 Esc 关闭</small>
    </>
  );
}
