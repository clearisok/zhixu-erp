"use client";
import { useSearchParams } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import {
  Truck,
  ArrowUpRight,
  Plus,
  ChevronRight,
  FileDown,
} from "lucide-react";
import { MaterialReconciliation } from "./material-reconciliation";
import { GpsWorkspace } from "./gps";
import { Proposal } from "./commercial";
import { Drawer } from "@/components/foundation";
import { useServerNavigationProtection } from "@/components/foundation/server-navigation-protection";
import { Heading, Tools, Find, Options, type Context } from "./flow-tools";
import {
  type Line,
  blocked,
  stage,
  units,
  focusLink,
  procurement,
} from "./model";
import { purchases, totalQty } from "./flow-model";
import { exportRows, write } from "./data";
import { Badge } from "./boards";
import { distance } from "./readiness";
type Group = ReturnType<typeof purchases>[number];
export function Buy(c: Context) {
  const { items, current, go, edit, open } = c;
  const [search, set] = useState(""),
    [filter, choose] = useState("全部"),
    [selected, pick] = useState(""),
    [draft, show] = useState(false),
    [error, fail] = useState("");
  const orders = new Map(items.map((i) => [i.order.id, i.order]));
  const groups = purchases(
    (current ? [current] : items)
      .filter((f) => !blocked(f.order))
      .flatMap((f) => f.lines),
  );
  const list = groups.filter(
    (g) =>
      (filter === "全部" ||
        (filter === "待核数量"
          ? g.unknown
          : filter === "采购不足"
            ? +g.shortage
            : g.rows.length > 1)) &&
      [
        g.first.name,
        g.first.variant,
        g.first.supplier,
        ...g.rows.map((l) => orders.get(l.order_id)?.styleNo),
        ...(c.book.edition?.trialOrders
          ? g.rows.map((l) => orders.get(l.order_id)?.salesContractNo)
          : []),
      ]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const group = list.find((g) => g.key === selected) || list[0];
  const all = useSearchParams().get("materialRange") === "all";
  const url =
    "/materials" +
    (current ? "?order=" + current.order.id : "") +
    (c.book.edition ? (current ? "&" : "?") + "source=manual" : "") +
    (c.book.edition?.trialOrders && !current && all
      ? "&materialRange=all"
      : "");
  return (
    <>
      <Heading title={c.book.edition ? "采购协同" : "合并采购需求"}>
        <button className="wn-btn" onClick={() => go(url)}>
          {c.book.edition ? "手工收发台账" : "收发台账"} <ArrowUpRight />
        </button>
        {edit && (
          <button
            disabled={current && blocked(current.order)}
            className="wn-btn solid"
            onClick={() => open({ kind: "line", order: current?.order.id })}
          >
            <Plus />
            {c.book.edition ? "新增本站需求" : "新增需求"}
          </button>
        )}
      </Heading>
      {current && edit && !blocked(current.order) && current.quote && (
        <Proposal key={current.order.id} c={c} order={current.order} />
      )}
      {current && c.read && (
        <MaterialReconciliation
          key={current.order.id}
          order={current.order}
          schedule={c.schedule}
        />
      )}
      <GpsWorkspace kind="materials" orderId={current?.order.id || ""} go={go}>
        <article className="v5-panel">
          <Tools>
            <Options
              items={["全部", "可合并", "待核数量", "采购不足"]}
              value={filter}
              set={choose}
            />
            <Find
              value={search}
              set={set}
              placeholder="供应商、物料、规格、款号"
            />
          </Tools>
          <div className="v5-pair">
            <div className="v5-list">
              {list.map((g) => (
                <button
                  key={g.key}
                  aria-pressed={group === g}
                  onClick={() => pick(g.key)}
                >
                  <span>
                    <b>{g.first.name}</b>
                    <small>
                      {g.first.supplier} · {g.first.variant || "规格待核"}
                    </small>
                  </span>
                  <span>
                    {units(g.demand)} {g.first.unit}
                    <small>{g.rows.length} 行需求</small>
                  </span>
                </button>
              ))}
            </div>
            {group ? (
              <div className="v5-side">
                <Tools>
                  <div>
                    <h2>
                      {group.first.supplier} · {group.first.name}
                    </h2>
                    <small>
                      {group.first.variant || "规格待核"}　按 {group.first.unit}{" "}
                      分配
                    </small>
                  </div>
                  {edit && (
                    <button className="wn-btn solid" onClick={() => show(true)}>
                      登记采购合同 <ChevronRight />
                    </button>
                  )}
                </Tools>
                <div className="v5-facts">
                  {[
                    ["总需求", units(group.demand)],
                    ["已登记采购", units(group.purchased)],
                    [
                      "已知采购缺口",
                      group.unknown === group.rows.length
                        ? "—"
                        : units(group.shortage),
                    ],
                    ["待核数量", group.unknown + " 行"],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <small>{k}</small>
                      <b>{v}</b>
                    </div>
                  ))}
                </div>
                <div className="v5-scroll">
                  <table>
                    <thead>
                      <tr>
                        {[
                          "订单",
                          "交期",
                          "需求",
                          "采购",
                          "入库",
                          "采购状态",
                        ].map((k) => (
                          <th key={k}>{k}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {group.rows.map((l) => {
                        const o = orders.get(l.order_id)!;
                        return (
                          <tr key={l.id}>
                            <td>
                              <button
                                className="wn-link"
                                onClick={() => go(focusLink(o.id, l.id))}
                              >
                                {o.styleNo} ↗
                              </button>
                              <small>{o.salesContractNo || o.orderNo}</small>
                            </td>
                            <td>{o.contractDeliveryDate || "待核实"}</td>
                            <td>{units(l.demand)}</td>
                            <td>{units(l.purchased)}</td>
                            <td>{units(l.inbound)}</td>
                            <td>
                              <Badge
                                tone={
                                  procurement(l) === "采购覆盖"
                                    ? "green"
                                    : "yellow"
                                }
                              >
                                {procurement(l)}
                              </Badge>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <Tools>
                  <small>
                    只汇总在办自购需求。待核行不计缺口，各订单的超采不冲减其他订单。
                  </small>
                  <button
                    className="wn-btn"
                    onClick={() =>
                      exportRows("采购需求", [
                        [
                          "合同",
                          "款号",
                          "供应商",
                          "物料",
                          "规格",
                          "单位",
                          "需求",
                          "采购",
                          "已知缺口",
                          "状态",
                        ],
                        ...group.rows.map((l) => {
                          const o = orders.get(l.order_id)!;
                          return [
                            o.salesContractNo || o.orderNo,
                            o.styleNo,
                            l.supplier,
                            l.name,
                            l.variant,
                            l.unit,
                            l.demand,
                            l.purchased ?? "待核",
                            l.purchase_gap === null
                              ? "待核"
                              : Number(l.purchase_gap) > 0
                                ? l.purchase_gap
                                : "0",
                            procurement(l),
                          ];
                        }),
                      ]).catch((e) => fail(e.message))
                    }
                  >
                    <FileDown />
                    本组明细
                  </button>
                </Tools>
                {error && <p role="alert">{error}</p>}
                {draft && (
                  <Allocate group={group} c={c} close={() => show(false)} />
                )}
              </div>
            ) : (
              <div className="v5-none">当前范围没有匹配的在办自购需求</div>
            )}
          </div>
        </article>
      </GpsWorkspace>
    </>
  );
}
function Allocate({
  group,
  c,
  close,
}: {
  group: Group;
  c: Context;
  close: () => void;
}) {
  const [amounts, set] = useState<Record<string, string>>({}),
    [busy, lock] = useState(false),
    [dirty, touch] = useState(false),
    [error, fail] = useState("");
  const last = useRef({ body: "", key: "" }),
    saving = useRef(false);
  useServerNavigationProtection({
    dirty,
    blocked: busy,
    message: "采购分配尚未保存，确定离开？",
  });
  const chosen = group.rows.filter((l) => !!amounts[l.id]);
  const valid = chosen.every(
    (l) =>
      /^(0|[1-9]\d{0,13})(\.\d{1,4})?$/.test(amounts[l.id]) &&
      +amounts[l.id] > 0,
  );
  const sum = valid
    ? units(totalQty(chosen.map((l) => amounts[l.id])))
    : "请核对数量";
  function cancel() {
    if (!busy && (!dirty || confirm("放弃本次采购分配？"))) close();
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving.current || !valid || !chosen.length) return;
    const body = {
      action: "purchaseGroup",
      ...Object.fromEntries(new FormData(e.currentTarget)),
      items: chosen.map((l) => ({
        line: l.id,
        version: l.version,
        amount: amounts[l.id],
      })),
    };
    if (
      !confirm(
        "确认登记采购合同？将为 " +
          chosen.length +
          " 行记录共 " +
          sum +
          " " +
          group.first.unit +
          "。已登记的合同请勿重复录入。",
      )
    )
      return;
    if (last.current.body !== JSON.stringify(body))
      last.current = { body: JSON.stringify(body), key: crypto.randomUUID() };
    saving.current = true;
    lock(true);
    fail("");
    try {
      await write({ ...body, requestId: last.current.key });
      close();
      c.saved(
        "采购合同已登记 · " +
          chosen.length +
          " 行 · " +
          sum +
          " " +
          group.first.unit,
      );
    } catch (e) {
      fail(
        e instanceof TypeError
          ? "网络异常，请先核对合同，原内容可重试"
          : (e as Error).message,
      );
    } finally {
      lock(false);
      saving.current = false;
    }
  }
  return (
    <Drawer
      open
      className="wn-drawer"
      title="按订单分配采购"
      description={
        group.first.supplier +
        " · " +
        group.first.name +
        " · " +
        group.first.variant
      }
      onClose={cancel}
    >
      <form onChange={() => touch(true)} onSubmit={submit}>
        <fieldset disabled={busy}>
          <label>
            采购合同号
            <input name="reference" maxLength={180} required />
          </label>
          <label>
            采购日期
            <input
              name="date"
              type="date"
              defaultValue={c.now}
              max={c.now}
              required
            />
          </label>
          <label>
            预计到仓（选填）
            <input name="expected" type="date" />
          </label>
          <small>按实际合同输入本次采购量，留空的订单不登记。</small>
          {group.rows.map((l) => {
            const o = c.items.find((f) => f.order.id === l.order_id)!.order;
            return (
              <label key={l.id}>
                {o.styleNo} · {o.salesContractNo || o.orderNo} · 需求{" "}
                {units(l.demand)} {l.unit} · 已采购 {units(l.purchased)}
                <input
                  value={amounts[l.id] || ""}
                  inputMode="decimal"
                  placeholder="本次采购量"
                  onChange={(e) => set({ ...amounts, [l.id]: e.target.value })}
                />
              </label>
            );
          })}
          <label>
            备注（选填）
            <input name="note" maxLength={180} />
          </label>
          <strong>
            {chosen.length} 行 · 合计 {sum} {group.first.unit}
          </strong>
          {error && <p role="alert">{error}</p>}
          <div className="wn-tools">
            <button type="button" className="wn-btn" onClick={cancel}>
              取消
            </button>
            <button
              className="wn-btn solid"
              disabled={busy || !valid || !chosen.length}
            >
              {busy ? "保存中…" : "确认分配"}
            </button>
          </div>
        </fieldset>
      </form>
    </Drawer>
  );
}
export function Logistics({
  book,
  items,
  current,
  now,
  go,
  edit,
  open,
  goStage,
}: Context) {
  const [search, set] = useState(""),
    [mode, choose] = useState("全部");
  const byLine = new Map<string, { line: Line; f: (typeof items)[number] }>();
  for (const f of items)
    for (const line of f.lines) byLine.set(line.id, { line, f });
  const list = (current ? current.batches : book.shipments)
    .map((b) => {
      const rows = b.items.flatMap((i) => {
        const info = byLine.get(i.line);
        return info ? [{ ...info, i }] : [];
      });
      const done = rows.filter((r) => r.i.arrived).length;
      const alert =
        b.departed <= now && done < rows.length && (!b.eta || b.eta <= now);
      const lane =
        done === rows.length
          ? "全部到厂"
          : b.departed > now
            ? "预约"
            : alert
              ? "需跟进"
              : "在途";
      return {
        b,
        rows,
        lane,
        done,
        canWrite: edit && rows.every((r) => !blocked(r.f.order)),
      };
    })
    .filter(({ b, rows }) =>
      [
        b.invoice,
        b.mode,
        b.note,
        ...rows.flatMap((r) => [
          r.line.name,
          r.f.order.styleNo,
          r.f.order.salesContractNo,
        ]),
      ]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
    );
  const lanes = ["需跟进", "预约", "在途", "全部到厂"];
  const unassigned = (current ? [current] : items).flatMap((f) =>
    f.staged.map((l) => ({ l, f })),
  );
  return (
    <>
      <Heading title="发运与到厂">
        {!book.edition?.direct && (
          <button
            className="wn-btn"
            onClick={() =>
              go(
                "/transit" +
                  (current ? "?order=" + current.order.id : "") +
                  (book.edition ? (current ? "&" : "?") + "source=manual" : ""),
              )
            }
          >
            批次明细与核对 <ArrowUpRight />
          </button>
        )}
        {edit && (
          <button
            className="wn-btn solid"
            disabled={current && blocked(current.order)}
            onClick={() => open({ kind: "ship", order: current?.order.id })}
          >
            <Plus />
            新建出运
          </button>
        )}
      </Heading>
      {unassigned.length > 0 && (
        <div className="v5-hold">
          <b>已出库待分配</b>
          {unassigned.map(({ l, f }) => (
            <button key={l.id} onClick={() => go(focusLink(f.order.id, l.id))}>
              {f.order.styleNo} · {l.name} {units(l.staged)} {l.unit} ↗
            </button>
          ))}
        </div>
      )}
      <Tools>
        <Options
          items={["全部", "未完成", "需跟进"]}
          value={mode}
          set={choose}
        />
        <Find value={search} set={set} placeholder="发票号、款号、物料" />
      </Tools>
      <div className="v5-lanes">
        {lanes
          .filter(
            (k) =>
              mode === "全部" ||
              (mode === "未完成" ? k !== "全部到厂" : k === "需跟进"),
          )
          .map((k, j) => {
            const subset = list
              .filter((x) => x.lane === k)
              .sort((a, b) =>
                (a.b.eta || "9999").localeCompare(b.b.eta || "9999"),
              );
            return (
              <div className="v5-lane" key={k} data-lane={j}>
                <h2>
                  {k} <span>{subset.length}</span>
                </h2>
                {subset.map(({ b, rows, done, canWrite }) => (
                  <article key={b.id}>
                    <Tools>
                      <button onClick={() => open({ kind: "view", batch: b })}>
                        <b>{b.invoice} ↗</b>
                      </button>
                      <small>
                        <Truck /> {b.mode}
                      </small>
                    </Tools>
                    <p>
                      {b.departed.slice(5)} 发运　→　
                      {b.eta ? b.eta.slice(5) + " 预计" : "预计待补"}
                    </p>
                    <Tools>
                      <Badge
                        tone={
                          k === "全部到厂" ? "green" : !j ? "yellow" : "indigo"
                        }
                      >
                        {!j && b.eta && b.eta < now
                          ? "逾期 " + distance(b.eta, now) + " 天"
                          : stage(b, now)}
                      </Badge>
                      <small>
                        到厂 {done}/{rows.length}
                      </small>
                    </Tools>
                    {rows.map(({ line, i, f }) => (
                      <button
                        key={i.line}
                        className="v5-cargo"
                        onClick={() => go(focusLink(f.order.id, line.id))}
                      >
                        <span>
                          {f.order.styleNo} · {line.name}
                          <small>
                            {i.arrived ? i.arrived + " 到厂" : "未登记到厂"}
                          </small>
                        </span>
                        <b>
                          {units(i.amount)} {line.unit}
                        </b>
                      </button>
                    ))}
                    <div className="v5-actions">
                      {canWrite && done < rows.length && (
                        <>
                          <button
                            onClick={() => open({ kind: "eta", batch: b })}
                          >
                            改预计日
                          </button>
                          {b.departed <= now && (
                            <button
                              onClick={() => open({ kind: "arrive", batch: b })}
                            >
                              登记到厂
                            </button>
                          )}
                        </>
                      )}
                      {rows.length > 0 && (
                        <button
                          onClick={() => goStage("orders", rows[0].f.order.id)}
                        >
                          看订单
                        </button>
                      )}
                    </div>
                  </article>
                ))}
                {!subset.length && <small>暂无批次</small>}
              </div>
            );
          })}
      </div>
    </>
  );
}
