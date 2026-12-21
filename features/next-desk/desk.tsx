"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import {
  Search,
  ArrowUpRight,
  ArrowRight,
  Boxes,
  Shirt,
  Truck,
  PackageCheck,
  Plus,
  RefreshCw,
  FileDown,
  FileUp,
  ClipboardList,
  Clock3,
  Check,
  Layers,
  ChevronRight,
  AlertCircle,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { AppShell, Drawer } from "@/components/foundation";
import { useProtectedRouter } from "@/components/foundation/server-navigation-protection";
import { useServerSession } from "@/features/server-auth";
import { DirectQuoteCreateButton } from "@/features/quote-center/components/quote-direct-create";
import { nextDeskEnabled } from "@/features/quote-center/authority/quote-authority";
import { Kbd } from "./board/kbd";
import { StatusDot } from "./board/status-dot";
import { Counter } from "./board/counter";
import {
  stage,
  flag,
  units,
  blocked,
  qurl,
  ourl,
  status,
  todayCN,
  type Quote,
  type Line,
  type Workbook,
} from "./model";
import { load, exportRows, exportShips, compareFile } from "./data";
import { FlowFilters, FlowSummary, Ledger } from "./material-ledger";
import { materialFilter, procurement } from "./model";
import { EditorDrawer, type Editor } from "./editor";
const titles = {
  workbench: "工作台",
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
function cover(q?: Quote) {
  const a = q?.styleImage;
  return (
    <span className="wn-cover">
      {q && a ? (
        <Image
          unoptimized
          width={320}
          height={360}
          alt={q.summary.styleName}
          loading="lazy"
          src={
            "/api/v1/quotes/" +
            encodeURIComponent(q.id) +
            "/revisions/" +
            encodeURIComponent(q.defaultRevisionId) +
            "/attachments/" +
            encodeURIComponent(a.attachmentId) +
            "/thumbnail"
          }
        />
      ) : (
        <Shirt />
      )}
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
  if (!nextDeskEnabled() || session.status !== "authenticated") return null;
  return (
    <SessionDesk
      key={session.user.id + session.permissions.join(",") + page}
      page={page}
    />
  );
}
function SessionDesk({ page }: { page: Page }) {
  const { hasPermission: can } = useServerSession(),
    router = useProtectedRouter();
  const [book, setBook] = useState<Workbook>(),
    [error, setError] = useState(""),
    [pending, refresh] = useState(0),
    [notice, setNotice] = useState("");
  const [now, setNow] = useState(todayCN);
  const canOrder = can("order.view"),
    canQuote = can("quote.view"),
    edit = can("style_progress.edit"),
    read = can("style_progress.read") && canOrder;
  const query = useSearchParams();
  const scope = query.get("order") || "";
  const [search, find] = useState(query.get("q") || ""),
    [view, choose] = useState("明细"),
    [filter, setFilter] = useState(query.get("filter") || "全部"),
    [editor, open] = useState<Editor | null>(null);
  const [expanded, expand] = useState("");
  const [group, setGroup] = useState("");
  const [selected, select] = useState<Quote | null>(null),
    [comparison, compare] = useState<
      { invoice: string; status: string }[] | null
    >(null);
  const input = useRef<HTMLInputElement>(null),
    file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const c = new AbortController();
    load(c.signal, canOrder, canQuote)
      .then((b) => {
        if (!c.signal.aborted) setBook(b);
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, [pending, canQuote, canOrder]);
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (
        e.key.toLowerCase() === "k" &&
        (e.metaKey || e.ctrlKey) &&
        !editor &&
        !selected &&
        !comparison
      ) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    document.addEventListener("keydown", shortcut);
    const timer = setInterval(() => setNow(todayCN()), 60000);
    return () => {
      document.removeEventListener("keydown", shortcut);
      clearInterval(timer);
    };
  }, [editor, selected, comparison]);
  function reload(msg = "") {
    setError("");
    setNotice(msg);
    open(null);
    select(null);
    setBook(undefined);
    refresh((n) => n + 1);
  }
  const go = (s: string) => router.push(s);
  const link = (text: string, path: string) => (
    <button className="wn-link" onClick={() => go(path)}>
      {text}
      <ArrowUpRight />
    </button>
  );
  const title = titles[page];
  const action = (name: string, fn: () => void) => (
    <button className="wn-btn solid" onClick={fn}>
      <Plus />
      {name}
    </button>
  );
  const top = (
    <div className="wn-tools">
      <button className="wn-btn" aria-label="刷新记录" onClick={() => reload()}>
        <RefreshCw />
      </button>
      {(page === "workbench" || page === "styles") && canQuote && (
        <DirectQuoteCreateButton />
      )}
      {edit &&
        read &&
        page === "materials" &&
        action("新增需求", () => open({ kind: "line", order: scope }))}
      {edit &&
        read &&
        page === "transit" &&
        action("新建出运批次", () => open({ kind: "ship", order: scope }))}
    </div>
  );
  if (!book)
    return (
      <AppShell title={title}>
        <div className="wn-empty">
          {error ? (
            <>
              <p role="alert">{error}</p>
              <button className="wn-btn" onClick={() => reload()}>
                重试
              </button>
            </>
          ) : (
            "正在读取业务记录…"
          )}
        </div>
      </AppShell>
    );
  const { orders, quotes, lines, shipments, links } = book;
  const orderBy = new Map(orders.map((o) => [o.id, o])),
    lineBy = new Map(lines.map((l) => [l.id, l])),
    quoteBy = new Map(quotes.map((q) => [q.id, q]));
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
  const matched = lines.filter(
    (l) => (!scope || l.order_id === scope) && matchLine(l),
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
  const orderList = orders
    .filter(
      (o) =>
        match(o.brandName, o.styleNo, o.salesContractNo, o.orderNo) ||
        matched.some((l) => l.order_id === o.id),
    )
    .sort((a, b) =>
      (a.contractDeliveryDate || "9999").localeCompare(
        b.contractDeliveryDate || "9999",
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
  const needs = matched.filter((l) => materialFilter(l, "需处理"));
  const outstanding = orderList.filter((o) => !blocked(o));
  const todo = [
    ...waiting
      .filter((s) => !s.eta || s.eta <= now)
      .map((s) => ({
        name: s.eta
          ? s.eta === now
            ? "核对今日到厂"
            : "核实逾期批次"
          : "补充预计日期",
        hint: s.invoice + " · " + s.mode,
        click: () =>
          open({ kind: !edit ? "view" : s.eta ? "arrive" : "eta", batch: s }),
        tone: "orange",
      })),
    ...needs.map((l) => ({
      name:
        l.name +
        " · " +
        (["入库不足", "待核实"].includes(flag(l))
          ? flag(l)
          : Number(l.staged) > 0
            ? "待发运"
            : procurement(l)),
      hint: orderFor(l)?.styleNo + " · " + l.supplier,
      click: () =>
        edit && orderFor(l) && !blocked(orderFor(l)!) && !(Number(l.staged) > 0)
          ? open({
              kind: ["入库不足", "待核实"].includes(flag(l))
                ? "receive"
                : "purchase",
              line: l,
            })
          : go("/materials?q=" + encodeURIComponent(l.name)),
      tone: "orange",
    })),
    ...outstanding
      .filter((o) => !o.businessSource)
      .map((o) => ({
        name: "匹配订单报价",
        hint: o.styleNo + " · " + o.orderNo,
        click: () => go(ourl(o)),
        tone: "blue",
      })),
    ...unconfirmed.map((q) => ({
      name: "核对客户确认",
      hint: q.summary.quoteStyleNo + " · " + q.summary.brandName,
      click: () => go(qurl(q)),
      tone: "blue",
    })),
  ];
  function board() {
    const stats = [
      ...(canOrder
        ? [
            {
              label: "待交付订单",
              n: outstanding.length,
              href: "/order-center",
              icon: ClipboardList,
              color: "blue",
              unit: "单",
            },
          ]
        : []),
      ...(canQuote
        ? [
            {
              label: "待确认报价",
              n: unconfirmed.length,
              href: "/styles?filter=待确认",
              icon: Shirt,
              color: "purple",
              unit: "单",
            },
          ]
        : []),
      ...(read
        ? [
            {
              label: "物料需跟进",
              n: needs.length,
              href: "/materials?filter=需处理",
              icon: Boxes,
              color: "orange",
              unit: "项",
            },
            {
              label: "待到厂批次",
              n: waiting.length,
              href: "/transit?filter=待到厂",
              icon: Truck,
              color: "teal",
              unit: "批",
            },
          ]
        : []),
    ];
    return (
      <>
        <div className="wn-stats">
          {stats.map(({ label, n, href, icon: Icon, color, unit }) => (
            <button key={label} onClick={() => go(href)}>
              <i className={color}>
                <Icon />
              </i>
              <span>
                {label}
                <strong>
                  {n.toLocaleString()}
                  <small>{unit}</small>
                </strong>
              </span>
              <ArrowUpRight />
            </button>
          ))}
        </div>
        <div className="wn-main">
          <div className="wn-stack">
            {canOrder && (
              <section>
                <header>
                  <h2>订单交付</h2>
                  {link("全部订单", "/order-center")}
                </header>
                {grid(
                  [
                    "款号 / 订单",
                    "合同交期",
                    "订单数量",
                    ...(read ? ["入库满足项"] : []),
                    "成交依据",
                  ],
                  outstanding.map((o) => {
                    const q = quoteBy.get(
                      links.find((k) => k.orderId === o.id)?.quoteId || "",
                    );
                    const related = lines.filter(
                        (l) => l.order_id === o.id && l.supply !== "厂供",
                      ),
                      met = related.filter(
                        (l) => flag(l) === "入库满足",
                      ).length;
                    return [
                      <button
                        key="order"
                        className="wn-item"
                        onClick={() => go(ourl(o))}
                      >
                        {cover(q)}
                        <span>
                          <b>{o.styleNo || "未填款号"}</b>
                          <small>{o.salesContractNo || o.orderNo}</small>
                        </span>
                      </button>,
                      o.contractDeliveryDate || "待核对",
                      units(o.quantity),
                      ...(read
                        ? [
                            !related.length ? (
                              "未登记"
                            ) : related.some((l) => l.inbound === null) ? (
                              tag("待核实")
                            ) : (
                              <div className="wn-meter">
                                <progress max={related.length} value={met} />
                                {met}/{related.length}
                              </div>
                            ),
                          ]
                        : []),
                      tag(o.businessSource ? "已匹配" : "待匹配"),
                    ];
                  }),
                )}
              </section>
            )}
            {canQuote && (
              <section>
                <header>
                  <h2>款式与报价</h2>
                  {link("全部款式", "/styles")}
                </header>
                <div className="wn-strip">
                  {qlist.slice(0, 5).map((q) => (
                    <button key={q.id} onClick={() => select(q)}>
                      {cover(q)}
                      <b>{q.summary.quoteStyleNo || q.quoteCode}</b>
                      <small>{q.summary.styleName || "未填款名"}</small>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
          <div className="wn-stack">
            <section>
              <header>
                <h2>
                  优先处理 <Counter>{todo.length}</Counter>
                </h2>
                <Clock3 />
              </header>
              <div className="wn-tasks">
                {todo.length ? (
                  todo.map((t, i) => (
                    <button key={i} onClick={t.click}>
                      <i className={t.tone}>
                        {t.tone === "orange" ? <AlertCircle /> : <Layers />}
                      </i>
                      <span>
                        <b>{t.name}</b>
                        <small>{t.hint}</small>
                      </span>
                      <ChevronRight />
                    </button>
                  ))
                ) : (
                  <div className="wn-empty">没有匹配的待办</div>
                )}
              </div>
            </section>
            {read && (
              <section>
                <header>
                  <h2>出运进度</h2>
                  {link("查看批次", "/transit")}
                </header>
                {batches.slice(0, 4).map((s) => (
                  <button
                    className="wn-ship"
                    key={s.id}
                    onClick={() => open({ kind: "view", batch: s })}
                  >
                    <span>
                      {s.invoice}
                      <small>
                        {s.mode} · {s.eta || "日期待补"}
                      </small>
                    </span>
                    {tag(stage(s, now))}
                  </button>
                ))}
              </section>
            )}
          </div>
        </div>
      </>
    );
  }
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
                {cover(q)}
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
        <header>
          {tabs(["明细", "按订单", "按物料", "按供应商"], view, (k) => {
            setGroup("");
            choose(k);
          })}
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
        </header>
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
        <FlowSummary rows={lineList} />
        <FlowFilters rows={scopedLines} active={filter} choose={setFilter} />
        {view === "明细" ? (
          <Ledger
            open={open}
            selected={expanded}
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
        </header>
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
    <AppShell title={title} headerActions={top}>
      <div className="wn">
        <div className="wn-heading">
          <h1>{page === "workbench" ? "业务概览" : title}</h1>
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
              <Kbd>⌘ K</Kbd>
            </div>
            {page === "workbench" && <time>{now.replaceAll("-", " / ")}</time>}
          </div>
        </div>
        {scope && (
          <div className="wn-notice">
            当前订单　{openOrder(scope)}
            <button onClick={() => go("/" + page)}>查看全部</button>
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
        {(page === "materials" || page === "transit") && !read
          ? "无权查看物料跟进"
          : page === "workbench"
            ? board()
            : page === "styles"
              ? styles()
              : page === "materials"
                ? materials()
                : transit()}
        {editor && (
          <EditorDrawer
            editor={editor}
            close={() => open(null)}
            book={book}
            saved={() => reload("已保存，记录已更新")}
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
              {cover(selected)}
              <h3>
                {selected.summary.brandName}　{status(selected)}
              </h3>
              <p>
                {selected.quoteCode} · {selected.summary.revisionLabel} ·{" "}
                {selected.summary.quoteDate}
              </p>
              {selected.plans?.map((p) => (
                <p key={p.name}>
                  {p.name}　目标价 {p.target === null ? "未填" : "¥" + p.target}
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
    </AppShell>
  );
}
