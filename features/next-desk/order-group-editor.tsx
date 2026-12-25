"use client";
import { useRef, useState, useMemo } from "react";
import { Plus, ArrowRight, ArrowLeft, ClipboardList, Copy, Trash2 } from "lucide-react";
import { Drawer } from "@/components/foundation";
import { FieldTransfer } from "./material-field-transfer";
import { fieldModes, fieldDefaults } from "../../server/cargo/material-fields";
import { GpsPager } from "./gps-client";
import {
  copyPreview,
  groupId,
  matchOrders,
  nameError,
  type Group,
  type GroupOrder,
} from "./order-group-matching";
import "./order-group-editor.css";

export type { Group, GroupOrder };
type Props = {
  groups: Group[];
  initial: string;
  onSave: (groups: Group[], focusId: string) => void;
  onClose: () => void;
  saving: boolean;
  error?: string;
} & ({ orders: GroupOrder[]; fields?: false } | { fields: true; orders?: never });
const empty = { q: "", brand: "", status: "", start: 0 };
const pageSize = 20;
const unique = (items: string[]) => Array.from(new Set(items));
const toggle = (items: string[], id: string) =>
  items.includes(id) ? items.filter((k) => k !== id) : [...items, id];

function Side({
  selected,
  rows,
  picked,
  setPicked,
  filter,
  change,
  move,
}: {
  selected: boolean;
  rows: GroupOrder[];
  picked: string[];
  setPicked: (v: string[]) => void;
  filter: typeof empty;
  change: (v: typeof empty) => void;
  move: (v: string[]) => void;
}) {
  const title = selected ? "已选订单" : "候选订单";
  const verb = selected ? "移出" : "加入";
  const Arrow = selected ? ArrowLeft : ArrowRight;
  const { q, brand, status } = filter;
  const options = useMemo(
    () => ({
      brand: unique(rows.map((o) => o.brand).filter(Boolean)),
      status: unique(rows.map((o) => o.status).filter(Boolean)),
    }),
    [rows],
  );
  const visible = useMemo(() => {
    const words = q.trim().toUpperCase().split(/\s+/).filter(Boolean);
    return rows.filter((row) => {
      if ((brand && row.brand !== brand) || (status && row.status !== status)) return false;
      if (!words.length) return true;
      const text = [row.contract, row.style, row.factoryStyle, row.brand, row.status]
        .join(" ")
        .toUpperCase();
      return words.every((w) => text.includes(w));
    });
  }, [rows, q, brand, status]);
  const ids = useMemo(() => new Set(visible.map((r) => r.id)), [visible]);
  const checked = useMemo(() => new Set(picked), [picked]);
  const count = useMemo(() => picked.filter((id) => ids.has(id)).length, [picked, ids]);
  const all = ids.size > 0 && count === ids.size;
  const start = Math.min(
    filter.start,
    Math.max(0, Math.ceil(visible.length / pageSize) - 1) * pageSize,
  );
  const list = useRef<HTMLDivElement>(null);
  function show(next: typeof empty) {
    list.current?.scrollTo(0, 0);
    change(next);
  }
  return (
    <section aria-label={title} className="oge-pane">
      <div className="oge-pane-head">
        <strong>{title}</strong>
        <span>
          {visible.length === rows.length ? rows.length : visible.length + "/" + rows.length} 单
        </span>
        <button className="wn-btn" disabled={!picked.length} onClick={() => move(picked)}>
          {selected && <Arrow />}
          {verb}
          {picked.length ? " " + picked.length + " 单" : "勾选项"}
          {!selected && <Arrow />}
        </button>
      </div>
      <div className="oge-filters">
        <input
          type="search"
          value={filter.q}
          aria-label={"搜索" + title}
          placeholder="合同号、款号、品牌"
          onChange={(e) => show({ ...filter, q: e.target.value, start: 0 })}
        />
        {(["brand", "status"] as const).map((k) => {
          const label = k === "brand" ? "品牌" : "状态";
          return (
            <select
              aria-label={title + label}
              key={k}
              value={filter[k]}
              onChange={(e) => show({ ...filter, [k]: e.target.value, start: 0 })}
            >
              <option value="">全部{label}</option>
              {unique([...options[k], filter[k]])
                .filter(Boolean)
                .map((t) => (
                  <option key={t}>{t}</option>
                ))}
            </select>
          );
        })}
      </div>
      <div className="oge-all">
        <label>
          <input
            type="checkbox"
            disabled={!ids.size}
            checked={all}
            ref={(el) => {
              if (el) el.indeterminate = count > 0 && !all;
            }}
            aria-label={title + "全选筛选结果"}
            onChange={(e) =>
              setPicked(
                e.target.checked
                  ? unique([...picked, ...ids])
                  : picked.filter((id) => !ids.has(id)),
              )
            }
          />
          全选筛选结果
        </label>
        {picked.length > 0 && (
          <button className="oge-link" onClick={() => setPicked([])}>
            清除勾选（{picked.length}）
          </button>
        )}
      </div>
      <div className="oge-list" ref={list}>
        {visible.slice(start, start + pageSize).map((r) => (
          <div className="oge-record" key={r.id} data-picked={checked.has(r.id)}>
            <label>
              <input
                type="checkbox"
                aria-label={"勾选 " + r.contract}
                checked={checked.has(r.id)}
                onChange={() => setPicked(toggle(picked, r.id))}
              />
              <span className="oge-info">
                <span>
                  <b>{r.contract}</b> · {r.style}
                </span>
                <small>{[r.brand, r.factoryStyle, r.status].filter(Boolean).join(" · ")}</small>
              </span>
              <span className="oge-qty">
                <span>
                  {r.quantity == null ? "数量未定" : r.quantity.toLocaleString("zh-CN") + " 件"}
                </span>
                <small>
                  {r.contractDeliveryDate
                    ? "交期 " + r.contractDeliveryDate.slice(0, 10)
                    : "交期未定"}
                </small>
              </span>
            </label>
            <button
              className="oge-link"
              aria-label={verb + " " + r.contract}
              onClick={() => move([r.id])}
            >
              {verb}
            </button>
          </div>
        ))}
        {!visible.length && (
          <div className="oge-empty">
            {rows.length ? "无匹配订单" : selected ? "尚未加入订单" : "全部订单已加入"}
          </div>
        )}
      </div>
      <GpsPager
        total={visible.length}
        size={pageSize}
        start={start}
        label={title + "翻页"}
        set={(start) => show({ ...filter, start })}
      />
    </section>
  );
}

function Transfer({
  group,
  orders,
  groups,
  update,
}: {
  group: Group;
  orders: GroupOrder[];
  groups: Group[];
  update: (ids: string[]) => void;
}) {
  const [left, setLeft] = useState(empty),
    [right, setRight] = useState(empty);
  const [adding, checkAdd] = useState<string[]>([]),
    [removing, checkRemove] = useState<string[]>([]);
  const [panel, setPanel] = useState<"paste" | "copy" | "">("");
  const [paste, setPaste] = useState("");
  const [report, setReport] = useState<string[]>([]);
  const [source, setSource] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const member = useMemo(() => new Set(group.ids), [group.ids]);
  const [candidates, selected] = useMemo(() => {
    const out: GroupOrder[] = [],
      inside: GroupOrder[] = [];
    for (const order of orders) (member.has(order.id) ? inside : out).push(order);
    return [out, inside];
  }, [member, orders]);
  const choices = useMemo(() => groups.filter((g) => g.id !== group.id), [groups, group.id]);
  const { additions, duplicates, total } = useMemo(
    () => copyPreview(choices, source, member),
    [choices, source, member],
  );
  function move(ids: string[], add: boolean) {
    const changed = new Set(ids);
    const next = add ? unique([...group.ids, ...ids]) : group.ids.filter((id) => !changed.has(id));
    update(next);
    if (add) {
      checkAdd(adding.filter((id) => !changed.has(id)));
    } else {
      checkRemove(removing.filter((id) => !changed.has(id)));
    }
    setReport([]);
    setNotice((add ? "已加入 " : "已移出 ") + ids.length + " 单，当前组共 " + next.length + " 单");
  }
  function match() {
    const { found, missing, ambiguous, existing } = matchOrders(orders, paste, member);
    checkAdd(unique([...adding, ...found]));
    setLeft(empty);
    setNotice("");
    setReport(
      [
        "唯一匹配并勾选 " + found.length + " 单",
        existing.length ? "组内已有 " + existing.join("、") : "",
        missing.length ? "未匹配 " + missing.join("、") : "",
        ambiguous.length ? "多单匹配，请手动选择 " + ambiguous.join("、") : "",
      ].filter(Boolean),
    );
  }
  return (
    <>
      <div className="oge-tools">
        <button
          className="wn-btn"
          aria-expanded={panel === "paste"}
          onClick={() => setPanel(panel === "paste" ? "" : "paste")}
        >
          <ClipboardList />
          批量粘贴
        </button>
        {!!choices.length && (
          <button
            className="wn-btn"
            aria-expanded={panel === "copy"}
            onClick={() => setPanel(panel === "copy" ? "" : "copy")}
          >
            <Copy />
            从已有组加入
          </button>
        )}
        <span role="status">{notice}</span>
      </div>
      {panel === "paste" && (
        <div className="oge-panel">
          <div className="oge-line">
            <textarea
              autoFocus
              aria-label="粘贴合同号、款号或工厂款号"
              rows={2}
              placeholder="粘贴合同号、款号或工厂款号，支持 Excel 多列、换行和逗号"
              value={paste}
              onChange={(e) => {
                setPaste(e.target.value);
                setReport([]);
              }}
            />
            <button className="wn-btn" disabled={!paste.trim()} onClick={match}>
              匹配候选
            </button>
          </div>
          {report.length > 0 && (
            <div role="status">
              {report.map((text) => (
                <div key={text}>{text}</div>
              ))}
            </div>
          )}
        </div>
      )}
      {panel === "copy" && (
        <div className="oge-panel">
          <div className="oge-options">
            {choices.map((g) => (
              <label key={g.id}>
                <input
                  type="checkbox"
                  checked={source.includes(g.id)}
                  onChange={() => setSource(toggle(source, g.id))}
                />
                {g.name || "未命名订单组"}（{g.ids.length} 单）
              </label>
            ))}
          </div>
          <div className="oge-line">
            <span role="status">
              {source.length
                ? "新增 " +
                  additions.length +
                  " 单 · 重复 " +
                  duplicates +
                  " 单 · 加入后共 " +
                  total +
                  " 单。"
                : ""}
              原组保持不变。
            </span>
            <button
              className="wn-btn"
              disabled={!additions.length}
              onClick={() => {
                move(additions, true);
                setSource([]);
                setPanel("");
              }}
            >
              加入当前组
            </button>
          </div>
        </div>
      )}
      <div className="oge-panes">
        <Side
          selected={false}
          rows={candidates}
          picked={adding}
          setPicked={checkAdd}
          filter={left}
          change={setLeft}
          move={(ids) => move(ids, true)}
        />
        <Side
          selected
          rows={selected}
          picked={removing}
          setPicked={checkRemove}
          filter={right}
          change={setRight}
          move={(ids) => move(ids, false)}
        />
      </div>
    </>
  );
}

export function GroupEditor({
  groups,
  initial,
  orders,
  fields,
  onSave,
  onClose,
  saving,
  error,
}: Props) {
  const [draft, setDraft] = useState(() =>
    groups.map((g) => ({ ...g, ids: unique(g.ids) })),
  );
  const [focus, setFocus] = useState(
    groups.find((g) => g.id === initial)?.id || groups[0]?.id || "",
  );
  const [deleting, setDeleting] = useState(false);
  const nameField = useRef<HTMLInputElement>(null);
  const group = draft.find((g) => g.id === focus);
  const label = fields ? "字段组" : "订单组";
  const invalid = nameError(draft, label, fields ? Object.keys(fieldModes) : []);
  function close() {
    if (!saving) onClose();
  }
  function select(id: string) {
    setFocus(id);
    setDeleting(false);
  }
  function create() {
    const names = new Set(draft.map((g) => g.name.trim().normalize("NFKC")));
    let n = 1;
    while (names.has("新" + label + " " + n)) n++;
    const id = groupId();
    setDraft([
      ...draft,
      { id, name: "新" + label + " " + n, ids: fields ? [...fieldDefaults] : [] },
    ]);
    select(id);
    requestAnimationFrame(() => nameField.current?.select());
  }
  function update(fields: Partial<Group>) {
    setDraft(draft.map((g) => (g.id === focus ? { ...g, ...fields } : g)));
  }
  function remove() {
    const next = draft.filter((g) => g.id !== focus);
    setDraft(next);
    select(next[0]?.id || "");
  }
  return (
    <Drawer
      open
      title={fields ? "字段配置" : "编辑订单组"}
      className={"wn-drawer oge-drawer" + (saving ? " oge-saving" : "")}
      onClose={close}
      footer={
        <>
          {(invalid || error) && <span role="alert">{invalid || error}</span>}
          <button className="wn-btn" disabled={saving} onClick={close}>
            取消
          </button>
          <button
            className="wn-btn solid"
            disabled={!!invalid || deleting || saving}
            onClick={() =>
              onSave(
                draft.map((g) => ({ ...g, name: g.name.trim() })),
                focus,
              )
            }
          >
            {saving ? "保存中…" : "保存"}
          </button>
        </>
      }
    >
      <fieldset disabled={saving} className="oge-edit" aria-busy={saving}>
        <div className="oge-body">
          <div className="oge-top">
            <label>
              {label}
              <select
                value={focus}
                disabled={!group || !!invalid || deleting}
                onChange={(e) => select(e.target.value)}
              >
                {!group && <option value="">暂无{label}</option>}
                {draft.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name.trim() || "未命名" + label}（{g.ids.length}{" "}
                    {fields ? "列" : "单"}）
                  </option>
                ))}
              </select>
            </label>
            {group && (
              <label>
                名称
                <input
                  ref={nameField}
                  aria-invalid={!!invalid}
                  value={group.name}
                  disabled={deleting}
                  onChange={(e) => update({ name: e.target.value })}
                />
              </label>
            )}
            <button className="wn-btn" disabled={!!invalid || deleting} onClick={create}>
              <Plus />
              新建{label}
            </button>
            {group && (
              <button
                className="wn-btn oge-danger"
                aria-expanded={deleting}
                onClick={() => setDeleting(!deleting)}
              >
                <Trash2 />
                删除{label}
              </button>
            )}
          </div>
          {deleting && group && (
            <div className="oge-confirm" role="alert">
              <span>
                删除「{group.name.trim() || "未命名" + label}
                」？
                {fields ? "仅删除该字段组，保留全部物料。" : "仅删除分组，保留全部订单。"}
                保存后生效。
              </span>
              <button className="wn-btn" onClick={() => setDeleting(false)}>
                保留
              </button>
              <button className="wn-btn oge-danger" onClick={remove}>
                确认删除
              </button>
            </div>
          )}
          {group && fields ? (
            <FieldTransfer key={focus} ids={group.ids} update={(ids) => update({ ids })} />
          ) : group && orders ? (
            <Transfer
              key={focus}
              group={group}
              groups={draft}
              orders={orders}
              update={(ids) => update({ ids })}
            />
          ) : (
            <div className="oge-empty">暂无{label}</div>
          )}
        </div>
      </fieldset>
    </Drawer>
  );
}
