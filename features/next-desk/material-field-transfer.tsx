"use client";

import { useState } from "react";
import { ArrowLeft, ArrowRight, ArrowUp, ArrowDown } from "lucide-react";
import { materialFields } from "../../server/cargo/material-fields";
const labels = new Map(materialFields.map((f) => [f.id, f.label]));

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
      <div className="oge-list">
        {!shown.length && (
          <div className="oge-empty">
            {q ? "没有匹配的字段" : "已加入全部字段"}
          </div>
        )}
        {shown.map((id) => (
          <div
            key={id}
            className="oge-record"
            data-picked={picked.includes(id)}
          >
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
