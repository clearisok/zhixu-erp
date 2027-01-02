import { useState } from "react";
import { ArrowLeft, ChevronDown, FolderPen } from "lucide-react";
import { Drawer } from "@/components/foundation";
import { GroupEditor, type Group, type GroupOrder } from "./order-group-editor";
import { free, inGroups, type PersonalGroups } from "./order-group-selection";
import "./order-group-bar.css";

const flip = (ids: string[], id: string) =>
  ids.includes(id) ? ids.filter((k) => k !== id) : [...ids.filter((k) => k !== free), id];
const norm = (v: string) => v.normalize("NFKC").trim().toLowerCase();

function GroupPicker({
  catalog,
  ids,
  close,
  apply,
}: {
  catalog: NonNullable<PersonalGroups["catalog"]>;
  ids: string[];
  close: () => void;
  apply: (ids: string[]) => void;
}) {
  const [draft, set] = useState(ids.filter((k) => catalog.groups.some((g) => g.id === k)));
  const [q, search] = useState("");
  const visible = catalog.groups.filter((g) => norm(g.name).includes(norm(q)));
  return (
    <Drawer
      open
      title="选择订单组"
      className="wn-drawer og-drawer"
      onClose={close}
      footer={
        <div className="wn og-foot">
          <button className="wn-btn" onClick={close}>
            取消
          </button>
          <button className="wn-btn solid" onClick={() => apply(draft)}>
            应用
          </button>
        </div>
      }
    >
      <div className="wn og-list">
        <input
          className="wg-input"
          type="search"
          value={q}
          aria-label="搜索订单组"
          placeholder="搜索订单组"
          onChange={(e) => search(e.target.value)}
        />
        <div className="og-summary">
          <span role="status">
            {draft.length ? "已选 " + draft.length + " 组" : "全部订单"}
            {" · " + inGroups(catalog, draft).length + " 单"}
          </span>
          <button className="wn-link" onClick={() => set([])}>
            清空选择
          </button>
        </div>
        {visible.map((g) => (
          <label key={g.id}>
            <input
              type="checkbox"
              checked={draft.includes(g.id)}
              onChange={() => set(flip(draft, g.id))}
            />
            <span>{g.name}</span>
            <small>{g.ids.length} 单</small>
          </label>
        ))}
        {!visible.length && <div role="status">没有匹配的订单组</div>}
      </div>
    </Drawer>
  );
}

export function OrderGroupBar({
  state,
  externalEditor,
  q,
  reset,
}: {
  state: PersonalGroups;
  externalEditor?: boolean;
  q: string;
  reset: (q: string) => void;
}) {
  const { catalog, ids, invalid, outside } = state;
  const [popup, show] = useState<"more" | "outside" | null>(null);
  const close = () => show(null);
  if (!catalog) return null;
  if (outside)
    return (
      <div className="og-bar">
        <button
          className="og-quick"
          onClick={() => {
            state.peek(undefined);
            reset(outside.q);
          }}
        >
          <ArrowLeft size={15} />
          返回原组
        </button>
        <span>
          临时查看　{outside.order.contract} · {outside.order.style}
        </span>
      </div>
    );
  const { groups, orders } = catalog;
  const ungrouped = ids.includes(free);
  const apply = (next: string[]) => {
    close();
    state.choose(next);
    reset(q);
  };
  const peek = (order: GroupOrder) => {
    close();
    state.peek({ order, q });
    reset("");
  };
  const save = async (draft: Group[], focus: string) => {
    if (await state.save(draft, focus)) reset(q);
  };
  const members = inGroups(catalog, ids);
  const included = new Set(members.map((o) => o.id));
  const words = norm(q).split(/\s+/u).filter(Boolean);
  const results =
    !ids.length || invalid || !words.length
      ? []
      : orders.filter((o) => {
          if (included.has(o.id)) return false;
          const hay = norm([o.contract, o.style, o.factoryStyle, o.brand].join(" "));
          return words.every((w) => hay.includes(w));
        });
  const pickedMore = groups.slice(3).filter((g) => ids.includes(g.id)).length;
  return (
    <>
      <div className="og-bar" role="group" aria-label="订单组">
        <button
          className="og-quick"
          aria-label="全部订单"
          aria-pressed={!ids.length}
          onClick={() => apply([])}
        >
          全部订单
        </button>
        {groups.slice(0, 3).map((g) => (
          <button
            key={g.id}
            className="og-quick"
            aria-label={g.name}
            title={g.name}
            aria-pressed={ids.includes(g.id)}
            onClick={() => apply(invalid ? [g.id] : flip(ids, g.id))}
          >
            <span>{g.name}</span>
            <small>{g.ids.length}</small>
          </button>
        ))}
        {groups.length > 3 && (
          <button
            className="og-quick"
            aria-pressed={!!pickedMore}
            aria-haspopup="dialog"
            onClick={() => show("more")}
          >
            更多组{pickedMore ? " · " + pickedMore : ""}
            <ChevronDown size={14} />
          </button>
        )}
        {!!groups.length && (
          <button
            className="og-quick"
            aria-label="未分组"
            aria-pressed={ungrouped}
            onClick={() => apply(ungrouped ? [] : [free])}
          >
            未分组
          </button>
        )}
        {!invalid && ids.length > 0 && (
          <span role="status" className="og-count">
            {ids.length > 1 ? ids.length + " 组 · " : ""}
            {members.length} 单
          </span>
        )}
        {!!results.length && (
          <button
            className="wn-link og-outside"
            onClick={() => (results.length === 1 ? peek(results[0]) : show("outside"))}
          >
            组外命中 {results.length} 单
          </button>
        )}
        {!externalEditor && (
          <button className="og-quick og-edit" aria-haspopup="dialog" onClick={state.start}>
            <FolderPen size={15} />
            编辑订单组
          </button>
        )}
      </div>
      {state.warning && (
        <div className="wg-warning" role="status">
          {state.warning}
        </div>
      )}
      {popup === "more" && <GroupPicker {...{ catalog, ids, close, apply }} />}
      {popup === "outside" && (
        <Drawer open title="组外订单" className="wn-drawer og-drawer" onClose={close}>
          <div className="wn og-list">
            {results.map((o) => (
              <button className="wn-link" key={o.id} onClick={() => peek(o)}>
                {o.contract} · {o.style} · {o.brand}
              </button>
            ))}
          </div>
        </Drawer>
      )}
      {state.editing && (
        <GroupEditor
          groups={groups}
          orders={orders}
          initial={ids.find((id) => groups.some((g) => g.id === id)) ?? ""}
          onSave={save}
          onClose={state.cancel}
          saving={state.saving}
          error={state.saveError}
        />
      )}
    </>
  );
}
