"use client";
import { factoryDate } from "../line-board-display";
import { useState } from "react";
import { Button } from "@/components/foundation";
import { demand, nextStockQty, stockQty, validDate, workday } from "../planning-stock";
import { readSupply, supply, SUPPLY_LIMIT } from "../line-supply";
import { type Plan, type Seed } from "../line-types";
import "./line-supply.css";

type Props = {
  plan: Plan;
  row: Seed;
  busy: boolean;
  apply: (date: string, note: string) => void;
};
const count = (n: number) => n.toLocaleString("zh-CN") + " 件";
const md = (date: string) => date.slice(5).replace("-", "/");

export function LineSupply(props: Props) {
  const key = props.row.j;
  const stored = props.plan.supply?.[Math.abs(key)];
  return <SupplyCard key={JSON.stringify([key, stored])} {...props} />;
}

function SupplyCard({ plan, row, busy, apply }: Props) {
  const id = Math.abs(row.j);
  const saved = plan.supply?.[id];
  const summary = supply(plan, row);
  const { date, flags, status, confirmed, reference } = summary;
  const auto = saved ? supply({ ...plan, supply: undefined }, row) : summary;
  const notes = readSupply(row);
  const stock = plan.stocks[id] ?? row.stock;
  const qty = stockQty(stock?.qty);
  const split = flags.includes("分段用量待核");
  const incoming = !split && stock?.next <= SUPPLY_LIMIT ? nextStockQty(stock) : null;
  const shortage = qty !== null && incoming !== null ? Math.max(0, row.q - qty - incoming) : 0;
  const need = row.p && row.q ? demand(row.q, row.p, 3) : 0;
  const [edit, editing] = useState(false);
  const [day, setDay] = useState(saved?.date || date || "");
  const [note, setNote] = useState(saved?.note || "");
  const valid = validDate(day) && day >= factoryDate() && day <= SUPPLY_LIMIT;
  const changed = day !== saved?.date || note.trim() !== saved?.note;
  const canSave = valid && !!note.trim() && changed && !busy;
  const earliest = day && valid ? workday(day, 0) : "";
  const summaryDay =
    date ||
    (summary.gate?.kind === "ready" || summary.full || status === "日期可接" || status === "预计可接" ? factoryDate() : "");
  const latest = notes.events.at(-1);
  const first = notes.events[0];
  const warning = flags.filter((f) => f !== "现料待核" && f !== "分批到料" && f !== "日期约数");
  const before = !!date && plan.slots.some((s) => s.order === id && s.state === "planned" && s.start < date);
  function cancel() {
    setDay(saved?.date || date || "");
    setNote(saved?.note || "");
    editing(false);
  }

  return (
    <section className="ps-line-supply" aria-label="物料交接建议">
      <header>
        <h3>
          最早交接 <b>{summaryDay || "待核实"}</b>
        </h3>
        <Button variant="text" size="compact" disabled={busy || edit} onClick={() => editing(true)} aria-expanded={edit}>
          {confirmed ? "修改确认" : "确认日期"}
        </Button>
      </header>
      <p className="pls-source">
        <strong>{status}</strong>
        {reference && (
          <span>
            备注
            {first && first.date !== reference
              ? " " + md(first.date) + (first.stage === "部分" ? " 部分" : " 首批") + " →"
              : ""}{" "}
            {md(reference)}
            {latest?.approximate ? " 左右" : ""}
            {latest?.stage === "到全" ? " 到全" : ""}
          </span>
        )}
      </p>
      {confirmed && (
        <p className="pls-note">
          {saved?.date} 可用 · {summary.note}
        </p>
      )}
      {qty === null && !split && summary.gate?.e.now != null ? (
        <p>
          已核物料上限 {count(summary.gate.e.now)} · 前三天需 {count(need)}
        </p>
      ) : qty === null || split ? (
        <p>
          现料{split ? "需分段核对" : "待核实"}
          {need > 0 ? " · 整单前三天需 " + count(need) : ""}
        </p>
      ) : (
        <p>
          已填现料 {count(qty)}
          {qty < row.q && need > 0 && qty < need ? " · 前三天差 " + count(need - qty) : ""}
        </p>
      )}
      {!split && !summary.full && stock?.next && (
        <p>
          下批 {stock.next}
          {incoming !== null ? " · 预计可做 " + count(incoming) : ""}
        </p>
      )}
      {!!warning.length && (
        <p className="pls-alert">
          {warning.map((f) => (f === "续料不足" && shortage ? f + "，合计差 " + count(shortage) : f)).join(" · ")}
        </p>
      )}
      {before && <p className="pls-alert">已有排段早于建议日，请核对交接。</p>}
      {edit && (
        <div className="pls-edit">
          <label>
            物料可用日
            <input
              type="date"
              value={day}
              min={factoryDate()}
              max={SUPPLY_LIMIT}
              disabled={busy}
              aria-invalid={!!day && !valid}
              onChange={(e) => setDay(e.currentTarget.value)}
            />
          </label>
          <label>
            确认依据
            <input
              type="text"
              value={note}
              maxLength={120}
              disabled={busy}
              placeholder="填写仓库或跟单核实结果"
              onChange={(e) => setNote(e.currentTarget.value)}
            />
          </label>
          <p>
            {day && !valid
              ? "请选择 " + factoryDate() + " 至 " + SUPPLY_LIMIT + "。"
              : earliest && earliest !== day
                ? "周日休息，最早 " + earliest + " 交接。"
                : "仅更新本单的交接建议，库存和已有排期不变。"}
          </p>
          {saved && <p>移除确认后{auto.date ? "按 " + auto.date + " 建议交接。" : "恢复自动建议。"}</p>}
          <footer>
            {saved && (
              <Button size="compact" variant="text" disabled={busy} onClick={() => apply("", "")}>
                移除确认
              </Button>
            )}
            <Button size="compact" variant="secondary" disabled={busy} onClick={cancel}>
              取消
            </Button>
            <Button size="compact" disabled={!canSave} onClick={() => apply(day, note.trim())}>
              暂存确认
            </Button>
          </footer>
        </div>
      )}
    </section>
  );
}
