"use client";
import { useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/foundation";
import { Counter } from "./board/counter";
import { Layers, Scissors, Plus, ReceiptText } from "lucide-react";
import { scrollToQuoteSection } from "@/features/quote-center/components/quote-quick-navigation";
import type { nullablePriceVersionMetrics } from "@/features/quote-center/model/quote-presentation";

const money = (v: number | null) => (v === null ? "—" : "¥" + v.toFixed(2));
export function Mix({
  name,
  metrics,
  quoteAmounts,
  estimate,
}: {
  name: string;
  quoteAmounts?: ReactNode;
  estimate?: number | null;
  metrics: ReturnType<typeof nullablePriceVersionMetrics>;
}) {
  const items = [
    ["面料", "fabrics", metrics.fabricCost],
    ["辅料", "trims", metrics.trimCost],
    ["工价", "labor", metrics.laborRmb],
    ["其他费用", "other-costs", metrics.otherCost],
  ] as const;
  const sum = items.reduce((n, [, , cost]) => n + Math.max(0, cost ?? 0), 0);
  return (
    <section id="quote-section-costs" className="ws-mix qc-page-section-anchor"
      aria-label={quoteAmounts ? name + " · 报价构成" : estimate !== undefined ? name + " · 单件成本构成" : undefined}>
      {quoteAmounts || (estimate !== undefined ? <div className="qe-cost-total">
        <span>成本价（含加成）</span>
        <strong>{money(estimate)}</strong>
        <small>加成前 {money(metrics.preMarkupTotal)} / 件</small>
      </div> : <div>
        <span>{name} · 单件成本构成</span>
        <strong>{money(metrics.preMarkupTotal)}</strong>
        <small>加成前 · 人民币 / 件</small>
      </div>)}
      <div>
        <div className="ws-scale" aria-hidden>
          {items.map(([label, , cost]) => (
            <span
              key={label}
              style={{
                width: (sum ? (Math.max(0, cost ?? 0) / sum) * 100 : 0) + "%",
              }}
            />
          ))}
        </div>
        <div className="ws-keys">
          {items.map(([label, link, cost]) => (
            <button
              type="button"
              key={link}
              onClick={() => scrollToQuoteSection("quote-section-" + link)}
            >
              <i />
              {label}
              <b>{money(cost)}</b>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
type Row = {
  id: string;
  name: string;
  supplier?: string;
  composition?: string;
  specification?: string;
};
export function CostPicker<T extends Row>({
  label,
  lines,
  subtotal,
  amount,
  add,
  children,
}: {
  label: string;
  lines: T[];
  subtotal: number | null;
  amount: (line: T) => number | null;
  add?: () => void;
  children: (line: T) => ReactNode;
}) {
  const [selection, pick] = useState("");
  const root = useRef<HTMLElement>(null);
  const active = lines.find((i) => i.id === selection) ?? lines[0];
  const Icon =
    label === "面料" ? Layers : label === "辅料" ? Scissors : ReceiptText;
  function create() {
    const prev = new Set(lines.map((l) => l.id));
    add?.();
    requestAnimationFrame(() => {
      const id = Array.from(
        root.current?.querySelectorAll<HTMLElement>("[data-cost-key]") ?? [],
      ).find((n) => !prev.has(n.dataset.costKey!))?.dataset.costKey;
      if (id) {
        pick(id);
        requestAnimationFrame(() =>
          root.current
            ?.querySelector<HTMLInputElement>(".ws-entry:not([hidden]) input")
            ?.focus(),
        );
      }
    });
  }
  return (
    <section className="ws-picker" ref={root} aria-label={label + "成本编辑"}>
      <aside>
        <div className="ws-label">
          <Icon size={17} />
          {label}
          <Counter>{lines.length}</Counter>
        </div>
        <div className="ws-rows">
          {lines.map((l, i) => (
            <button
              key={l.id}
              data-cost-key={l.id}
              type="button"
              aria-pressed={l === active}
              onClick={() => pick(l.id)}
            >
              <span>
                <b>{l.name || "未命名" + label + " " + (i + 1)}</b>
                <small>
                  {l.supplier || l.composition || l.specification || "待补资料"}
                </small>
              </span>
              <strong>{money(amount(l))}</strong>
            </button>
          ))}
        </div>
        {add && (
          <Button variant="secondary" onClick={create}>
            <Plus size={15} />
            增加{label}
          </Button>
        )}
        <div className="ws-total">
          小计 / 件<b>{money(subtotal)}</b>
        </div>
      </aside>
      <div className="ws-editor">
        {lines.map((l) => (
          <div key={l.id} className="ws-entry" hidden={l !== active}>
            {children(l)}
          </div>
        ))}
        {!active && <div className="wb-empty">暂无{label}明细</div>}
      </div>
    </section>
  );
}
