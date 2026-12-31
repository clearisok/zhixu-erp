"use client";

import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { ArrowLeft, ArrowRight, ArrowUp, ArrowDown, GripVertical } from "lucide-react";
import { materialFields } from "../../server/cargo/material-fields";
const labels = new Map(materialFields.map((f) => [f.id, f.label]));

// Only the grip captures a pointer. The label, checkbox and arrows retain
// their normal click/keyboard behaviour and the rest of the list can scroll.
function useFieldDrag(list: RefObject<HTMLDivElement | null>, ids: string[], reorder?: (ids: string[]) => void) {
  const [marker, mark] = useState<{ from: number; slot: number }>();
  const active = useRef<{ pointer: number; from: number; x: number; y: number; frame: number }>(null);
  function stop() {
    if (active.current) cancelAnimationFrame(active.current.frame);
    active.current = null;
    mark(undefined);
  }
  useEffect(() => () => {
    if (active.current) cancelAnimationFrame(active.current.frame);
  }, []);
  function slotAt(x: number, y: number) {
    const pane = list.current!;
    const box = pane.getBoundingClientRect();
    if (x < box.left || x > box.right || y < box.top || y > box.bottom) return -1;
    const index = Array.from(pane.children).findIndex((row) => {
      const rect = row.getBoundingClientRect();
      return y < rect.top + rect.height / 2;
    });
    return index < 0 ? ids.length : index;
  }
  function track() {
    const drag = active.current;
    if (!drag || !list.current) return;
    const { x, y, from } = drag;
    const box = list.current.getBoundingClientRect();
    const slot = slotAt(x, y);
    const target = slot === from || slot === from + 1 ? -1 : slot;
    mark((prev) => prev?.slot === target && prev.from === from ? prev : { from, slot: target });
    // Continue scrolling while the pointer is stationary near either edge.
    const dy = y < box.top + 28 ? -7 : y > box.bottom - 28 ? 7 : 0;
    if (slot >= 0 && dy) {
      const top = list.current.scrollTop;
      list.current.scrollTop += dy;
      if (top !== list.current.scrollTop) drag.frame = requestAnimationFrame(track);
    }
  }
  function start(e: PointerEvent, from: number) {
    if (!reorder || e.button !== 0 || !e.isPrimary || active.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    active.current = { pointer: e.pointerId, from, x: e.clientX, y: e.clientY, frame: 0 };
    mark({ from, slot: -1 });
  }
  function move(e: PointerEvent) {
    const drag = active.current;
    if (!drag || e.pointerId !== drag.pointer) return;
    drag.x = e.clientX;
    drag.y = e.clientY;
    cancelAnimationFrame(drag.frame);
    drag.frame = requestAnimationFrame(track);
  }
  function drop(e: PointerEvent) {
    const drag = active.current;
    if (!drag || e.pointerId !== drag.pointer) return;
    stop();
    const slot = slotAt(e.clientX, e.clientY);
    const to = slot > drag.from ? slot - 1 : slot;
    if (to < 0 || to === drag.from) return;
    const next = ids.slice();
    next.splice(to, 0, ...next.splice(drag.from, 1));
    reorder?.(next);
  }
  return { marker, start, move, drop, stop };
}

function FieldPane({
  ids,
  move,
  reorder,
}: {
  ids: string[];
  move: (picked: string[]) => void;
  reorder?: (ids: string[]) => void;
}) {
  const [q, search] = useState("");
  const [picked, choose] = useState<string[]>([]);
  const selected = !!reorder;
  const list = useRef<HTMLDivElement>(null);
  const drag = useFieldDrag(list, ids, q ? undefined : reorder);
  const title = selected ? "已选字段" : "可选字段";
  const shown = ids.filter((id) => labels.get(id)?.includes(q.trim()));
  const movable = shown.filter((id) => id !== "name");
  const all = movable.length > 0 && movable.every((id) => picked.includes(id));
  const count = picked.filter((id) => movable.includes(id)).length;
  function shift(id: string, delta: number) {
    const next = ids.slice();
    const i = ids.indexOf(id);
    next.splice(i, 1);
    next.splice(i + delta, 0, id);
    reorder?.(next);
  }
  return (
    <section aria-label={title} className="oge-pane">
      <div className="oge-pane-head">
        <strong>{title}</strong>
        <span>{ids.length} 列</span>
        <button
          className="wn-btn"
          disabled={!picked.length}
          onClick={() => {
            move(ids.filter((id) => picked.includes(id)));
            choose([]);
          }}
        >
          {selected && <ArrowLeft />}
          {selected ? "移出" : "加入"}
          {picked.length ? " " + picked.length + " 列" : "勾选项"}
          {!selected && <ArrowRight />}
        </button>
      </div>
      <div className="oge-filters">
        <input
          type="search"
          aria-label={"搜索" + title}
          placeholder="搜索字段"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      <div className="oge-all">
        <label>
          <input
            type="checkbox"
            checked={all}
            disabled={!movable.length}
            ref={(e) => {
              if (e) e.indeterminate = count > 0 && !all;
            }}
            onChange={(e) =>
              choose(
                e.target.checked
                  ? [...new Set([...picked, ...movable])]
                  : picked.filter((id) => !movable.includes(id)),
              )
            }
          />
          全选筛选结果
        </label>
        {!!picked.length && (
          <button className="oge-link" onClick={() => choose([])}>
            清除勾选（{picked.length}）
          </button>
        )}
      </div>
      <div className="oge-list" ref={list}>
        {!shown.length && (
          <div className="oge-empty">
            {q ? "没有匹配的字段" : "已加入全部字段"}
          </div>
        )}
        {shown.map((id, i) => (
          <div
            key={id}
            className="oge-record"
            data-picked={picked.includes(id)}
            data-dragging={drag.marker?.from === i || undefined}
            data-drop={drag.marker?.slot === i ? "before" :
              drag.marker?.slot === i + 1 && i === ids.length - 1 ? "after" : undefined}
          >
            {selected && (
              <span
                className="oge-grip"
                aria-hidden="true"
                data-disabled={!!q || ids.length < 2}
                onPointerDown={(e) => drag.start(e, i)}
                onPointerMove={drag.move}
                onPointerUp={drag.drop}
                onLostPointerCapture={drag.stop}
                onPointerCancel={drag.stop}
              >
                <GripVertical size={16} />
              </span>
            )}
            <label>
              <input
                type="checkbox"
                aria-label={"勾选 " + labels.get(id)}
                checked={picked.includes(id)}
                disabled={id === "name"}
                onChange={(e) =>
                  choose(
                    e.target.checked
                      ? [...picked, id]
                      : picked.filter((k) => k !== id),
                  )
                }
              />
              {labels.get(id)}
              {id === "name" && <small>必选</small>}
            </label>
            {selected && (
              <>
                <button
                  className="oge-link"
                  aria-label={"上移" + labels.get(id)}
                  disabled={!!q || ids[0] === id}
                  onClick={() => shift(id, -1)}
                >
                  <ArrowUp size={16} />
                </button>
                <button
                  className="oge-link"
                  aria-label={"下移" + labels.get(id)}
                  disabled={!!q || ids.at(-1) === id}
                  onClick={() => shift(id, 1)}
                >
                  <ArrowDown size={16} />
                </button>
              </>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

export function FieldTransfer({
  ids,
  update,
}: {
  ids: string[];
  update: (ids: string[]) => void;
}) {
  const available = materialFields
    .map((f) => f.id)
    .filter((k) => !ids.includes(k));
  return (
    <div className="oge-panes oge-fields">
      <FieldPane
        ids={available}
        move={(picked) => update([...ids, ...picked])}
      />
      <FieldPane
        ids={ids}
        move={(picked) => update(ids.filter((id) => !picked.includes(id)))}
        reorder={update}
      />
    </div>
  );
}
