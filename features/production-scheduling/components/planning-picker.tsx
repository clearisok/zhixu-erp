"use client";
import { useMemo, useState } from "react";
import { Check, ChevronRight } from "lucide-react";
import { Button, Modal, SearchField } from "@/components/foundation";
import { dueDay, type RankRow } from "../planning-ranking";
import { validDate } from "../planning-stock";
import { amount, orderName, period, shortDate, type WindowOption } from "../planning-options";
import "./planning-picker.css";

export const normalizeOrderText = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
export const customerCode = (r: RankRow) => normalizeOrderText(r.c?.trim() || "客户待核");
export const orderContract = (r: RankRow) => (/^LAB1227-R\d+$/i.test(r.contract || "") ? "" : r.contract);

export function orderSearch(r: RankRow) {
  return normalizeOrderText(
    [
      r.d,
      r.c,
      r.color,
      r.colorRef,
      orderContract(r),
      r.q,
      r.q.toLocaleString("zh-CN"),
      ...(r.refs ?? []).flatMap((ref) => [ref.con, ref.so]),
    ].join(" | "),
  );
}

export function pendingByDue<T extends RankRow>(rows: readonly T[]): T[] {
  // Keep equal dates stable and never reorder the live group queue.
  return rows
    .filter((r) => !r.gid)
    .map((row) => {
      const due = dueDay(row);
      return { row, date: validDate(due) ? due : "9999-12-31" };
    })
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((item) => item.row);
}

export function CustomerFilter({
  orders,
  value,
  onChange,
}: {
  orders: RankRow[];
  value: string;
  onChange: (key: string) => void;
}) {
  const customers = new Map<string, string>();
  for (const r of orders) {
    const key = customerCode(r);
    if (!customers.has(key)) customers.set(key, r.c?.trim() || "客户待核");
  }
  return (
    <select aria-label="客户" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">全部客户</option>
      {[...customers]
        .sort((a, b) => a[1].localeCompare(b[1], "zh-CN"))
        .map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      {value && !customers.has(value) && <option value={value}>该客户暂无订单</option>}
    </select>
  );
}

export function OrderPicker({
  orders,
  group,
  selected,
  select,
  close,
  tail,
}: {
  tail?: boolean;
  orders: RankRow[];
  group: number;
  selected?: number;
  select: (r: RankRow) => void;
  close: () => void;
}) {
  const [search, setSearch] = useState("");
  const [customer, setCustomer] = useState("");
  const q = normalizeOrderText(search);
  const pending = useMemo(() => pendingByDue(orders), [orders]);
  const matches = (r: RankRow) => (!customer || customerCode(r) === customer) && (!q || orderSearch(r).includes(q));
  const todo = pending.filter(matches);
  const ready = orders.filter((r) => r.gid && matches(r));
  return (
    <Modal
      open
      title={tail ? "选择订单排在 " + group + " 组队尾" : "选择订单"}
      className="fp-modal"
      onClose={close}
      footer={
        <Button variant="secondary" onClick={close}>
          取消
        </Button>
      }
    >
      <div className="fp-lookup">
        <SearchField value={search} onChange={setSearch} label="搜索可排订单" placeholder="搜索款号、客户、颜色、排量或合同" />
        <CustomerFilter orders={orders} value={customer} onChange={setCustomer} />
      </div>
      <div className="fp-results" key={customer + "|" + q}>
        {!todo.length && !ready.length && <p>未找到可排订单</p>}
        {[false, true].map((scheduled) => {
          const list = scheduled ? ready : todo;
          return !list.length ? null : (
            <div className="fp-orders" key={String(scheduled)}>
              <h4>
                {scheduled ? group + " 组 · 调整排期" : "待排订单"} · {list.length} 单{!scheduled && "　离厂日 ↑"}
              </h4>
              {list.map((r) => (
                <button key={r.j} type="button" aria-pressed={r.j === selected} onClick={() => select(r)}>
                  <span>
                    <b>{r.d || "款号待核"}</b>
                    <small>{[r.c, r.color, orderContract(r)].filter(Boolean).join(" · ")}</small>
                  </span>
                  <span>
                    <b>{amount(r.q)}</b>
                    <small>{scheduled ? period(r.start, r.end) : r.p.toLocaleString("zh-CN") + " 件/天"}</small>
                  </span>
                  <span title={dueDay(r)}>
                    {(r.batches?.length ?? 0) > 1 ? "末批 " : "离厂 "}
                    {shortDate(dueDay(r))}
                  </span>
                  {r.j === selected ? <Check /> : <ChevronRight />}
                </button>
              ))}
            </div>
          );
        })}
      </div>
    </Modal>
  );
}

function neighbor(row: NonNullable<WindowOption["previous"]>) {
  return orderName(row);
}

export function WindowPicker({
  windows,
  source,
  group,
  before,
  recommended,
  select,
  close,
}: {
  windows: WindowOption[];
  source: RankRow;
  group: number;
  before: number | null;
  recommended?: number | null;
  select: (slot: number | null) => void;
  close: () => void;
}) {
  return (
    <Modal
      open
      title={group + " 组 · 选择插入位置"}
      className="fp-modal fp-insert"
      onClose={close}
      footer={
        <Button variant="secondary" onClick={close}>
          取消
        </Button>
      }
    >
      <div className="fp-info">
        <b>{orderName(source)}</b>
        <span>日产 {amount(source.p)}</span>
        <span>{dueDay(source) ? shortDate(dueDay(source)) + " 离厂" : "离厂日待核"}</span>
      </div>
      <p className="fp-intent">每行是一个可插入的位置。选中后先看试排结果，确认后再调整队列。</p>
      <div className="fp-times">
        <div className="fp-pair fp-caps">
          <span>插入位置</span>
          <span>本单上线 → 下线</span>
          <span>后续订单影响</span>
        </div>
        {windows.map((w) => {
          const active = before === w.before;
          return (
            <button
              type="button"
              className="fp-pair"
              key={w.before ?? "tail"}
              data-slot={w.before ?? "tail"}
              aria-pressed={active}
              onClick={() => select(w.before)}
            >
              <span>
                <b>{w.next ? "排在 " + (w.next.d || "下一款") + " 前" : w.previous ? "排在队尾" : "排在组首"}</b>
                <small>
                  {w.previous ? "接 " + neighbor(w.previous) : w.next ? "组首 · " + amount(w.next.q) : "本组暂无排单"}
                </small>
              </span>
              <span>
                <b>{period(w.start, w.end)}</b>
                <small className={w.delay ? "fp-danger" : ""}>
                  {w.delay === null
                    ? "离厂待核"
                    : w.delay
                      ? "晚 " + w.delay + " 天"
                      : w.end === dueDay(source)
                        ? "当天离厂"
                        : "余 " + Math.round((Date.parse(dueDay(source)) - Date.parse(w.end)) / 86400000) + " 天"}
                  {active ? <em>当前选择</em> : w.before === recommended && <em>推荐</em>}
                </small>
              </span>
              <span>
                <b>{w.moved ? w.moved + " 段改期" : w.next ? "无需改期" : "无后单"}</b>
                {w.moved > 0 && (
                  <small className={w.added || w.worse ? "fp-danger" : ""}>
                    {w.added || w.worse
                      ? [w.added ? "新增晚交 " + w.added + " 段" : "", w.worse ? "加重晚交 " + w.worse + " 段" : ""]
                          .filter(Boolean)
                          .join(" · ")
                      : "无新增晚交"}
                  </small>
                )}
              </span>
              {active ? <Check aria-label="已选位置" /> : <ChevronRight />}
            </button>
          );
        })}
        {!windows.length && <p>没有可用位置，请核对最早上线日期和日产，或选择其他组。</p>}
      </div>
    </Modal>
  );
}
