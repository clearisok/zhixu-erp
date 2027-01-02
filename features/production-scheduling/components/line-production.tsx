"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { amount } from "../planning-options";
import { composition, factoryDate, onlineProgress } from "../line-board-display";
import type { Line, Seed } from "../line-types";

const format = (n: number) => n.toLocaleString("zh-CN");

export function useFactoryDay() {
  const [today, set] = useState(() => factoryDate());
  useEffect(() => {
    let timer: number;
    function sync() {
      const now = Date.now();
      set(factoryDate(new Date(now)));
      // Cambodia is UTC+7 year round. Recover on refocus after a suspended tab.
      window.clearTimeout(timer);
      timer = window.setTimeout(sync, 86400000 - ((now + 7 * 3600000) % 86400000) + 50);
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("focus", sync);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("focus", sync);
    };
  }, []);
  return today;
}

export function LiveProgress({ slot, today }: { slot: Line; today: string }) {
  const { quantity, estimated } = onlineProgress(slot, today);
  const label = estimated ? "预计完成" : "已报完成";
  const info =
    "已报 " +
    amount(slot.completed) +
    " · 日产 " +
    amount(slot.daily) +
    (estimated ? " · 上线首日半产，预计只计已结束的生产日" : "");
  return (
    <div className="lb-progress" title={info}>
      <span>
        {label} <b>{format(quantity)}</b> / {amount(slot.q)}
      </span>
      <progress max={slot.q} value={quantity} aria-label={label} aria-valuetext={amount(quantity) + "，共 " + amount(slot.q)} />
    </div>
  );
}

// Read-only breakdown; a portal keeps it clear of the queue's scroll clipping.
export function QuantityCell({ row, slot, split }: { row: Seed; slot: Line; split: boolean }) {
  const [open, set] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null),
    tip = useRef<HTMLDivElement>(null);
  const id = useId(),
    timer = useRef<number | undefined>(undefined);
  const { type, parts, note, source, hint } = composition(row, slot, split);
  const show = () => {
    window.clearTimeout(timer.current);
    set(true);
  };
  const leave = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => set(false), 130);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useLayoutEffect(() => {
    if (!open) return;
    function align() {
      const a = anchor.current?.getBoundingClientRect(),
        box = tip.current;
      if (!a || !box) return;
      const x = Math.max(8, Math.min(a.left - 8, window.innerWidth - box.offsetWidth - 8));
      const y =
        a.bottom + box.offsetHeight + 12 <= window.innerHeight ? a.bottom + 5 : Math.max(8, a.top - box.offsetHeight - 5);
      box.style.left = x + "px";
      box.style.top = y + "px";
    }
    const dismiss = (e: Event) => {
      if (!anchor.current?.contains(e.target as Node) && !tip.current?.contains(e.target as Node)) set(false);
    };
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") set(false);
    }
    align();
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    window.addEventListener("resize", align);
    window.addEventListener("scroll", dismiss, true);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("resize", align);
      window.removeEventListener("scroll", dismiss, true);
    };
  }, [open, slot, row]);
  return (
    <div className="lb-qty">
      <button
        type="button"
        ref={anchor}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        aria-label={row.d + " 排量 " + amount(slot.q) + "，日产 " + amount(slot.daily) + "，查看分色"}
        onPointerEnter={(e) => {
          if (e.pointerType === "mouse") show();
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") leave();
        }}
        onFocus={show}
        onBlur={leave}
        onClick={show}
      >
        <b>{format(slot.q)}</b>
        <small>{format(slot.daily)} / 天</small>
      </button>
      {open &&
        createPortal(
          <div
            className="lb-breakdown"
            ref={tip}
            role="tooltip"
            id={id}
            onPointerEnter={show}
            onPointerLeave={(e) => {
              if (e.pointerType === "mouse") leave();
            }}
          >
            <strong>
              {type} · {amount(slot.q)}
            </strong>
            {!!parts.length && (
              <dl>
                {parts.map((p, i) => (
                  <div key={i}>
                    <dt>{p.name}</dt>
                    <dd>{amount(p.qty)}</dd>
                  </div>
                ))}
              </dl>
            )}
            {source && <small>{source}</small>}
            {hint && <p>{hint}</p>}
            {note && <p>分配备注　{note}</p>}
          </div>,
          document.body,
        )}
    </div>
  );
}
