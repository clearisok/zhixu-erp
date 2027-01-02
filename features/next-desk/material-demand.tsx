import { useState } from "react";
import type {
  DemandChoice,
  DemandPanel,
  DemandRow,
  DemandSelection,
} from "../../server/cargo/demand-contract";
import { balance, sum } from "../../server/cargo/tracking-values";
import { Badge } from "./boards";
import { GpsPending, GpsTable } from "./gps-client";
import { Facts } from "./gps-details";
import {
  fmt,
  gapTone,
  History,
  useDemandQuery,
  useDemandSave,
} from "./material-settings";

type Pick = DemandSelection | null;
export type DemandDraft = {
  revision: string;
  pick: Pick;
  add: boolean;
  overrides: Map<string, boolean>;
};
type DraftProps = {
  draft?: DemandDraft;
  edit: (draft: DemandDraft) => void;
};
const ids = (s: Pick) => (s?.kind === "lines" ? s.ids : []);
const multiple = (s: Pick) => ids(s).length > 1;
const selected = (r: DemandRow, s: Pick) =>
  r.choices.filter((d) => ids(s).includes(d.id));
const same = (a: Pick, b: Pick) =>
  a?.kind === b?.kind &&
  ids(a).length === ids(b).length &&
  ids(a).every((id) => ids(b).includes(id));
const editable = (r: DemandRow) =>
  r.status !== "blocked" &&
  r.status !== "overseas" &&
  (!r.issue || r.issue === "待确认");

function proposed(r: DemandRow, s: Pick) {
  if (s?.kind === "purchase") return r.purchase;
  const lines = selected(r, s);
  if (
    !lines.length ||
    lines.length !== ids(s).length ||
    lines.some((d) => d.amount === null)
  )
    return null;
  return sum(lines, (d) => d.amount!);
}
function previewGap(r: DemandRow, quantity: number | null) {
  if (r.issue && r.issue !== "待确认") return r.issue;
  const gap = balance(r.received, quantity);
  return <b className={gapTone(gap)}>{fmt(gap)}</b>;
}

type Peer = {
  row: DemandRow;
  selection: DemandSelection;
  auto: boolean;
  n: number;
};

// Only transfer the choice of version. Each color supplies its own line IDs and quantity.
function linked(r: DemandRow, pick: Pick, peer: DemandRow): Pick {
  if (
    r.name !== peer.name ||
    r.spec !== peer.spec ||
    r.unit !== peer.unit ||
    r.color === peer.color
  )
    return null;
  const lines = selected(r, pick);
  if (!lines.length || lines.length !== ids(pick).length) return null;
  const matches: string[] = [];
  for (const d of lines) {
    if (!d.link || r.choices.filter((x) => x.link === d.link).length !== 1)
      return null;
    const matched = peer.choices.filter((x) => x.link === d.link);
    if (
      matched.length !== 1 ||
      matched[0].way !== d.way ||
      matched[0].part !== d.part
    )
      return null;
    matches.push(matched[0].id);
  }
  return { kind: "lines", ids: matches };
}
function candidates(r: DemandRow, pick: Pick, peers: DemandRow[]) {
  if (proposed(r, pick) === null) return [];
  return peers
    .flatMap((row): Peer[] => {
      if (
        row.orderId !== r.orderId ||
        row.style !== r.style ||
        row.key === r.key ||
        row.saved ||
        !editable(row) ||
        row.status === "changed" ||
        row.status === "confirmed"
      )
        return [];
      const matched = linked(r, pick, row);
      const selection = matched ?? row.recommended;
      const n = proposed(row, selection);
      if (!selection || n === null || n < 0 || ids(selection).length > 200)
        return [];
      return [{ row, selection, auto: !!matched, n }];
    })
    .sort((a, b) => Number(b.auto) - Number(a.auto));
}

function Peers({
  peers,
  checked,
  toggle,
}: {
  peers: Peer[];
  checked: (p: Peer) => boolean;
  toggle: (p: Peer, active: boolean) => void;
}) {
  return (
    <div className="mt-ledger">
      <GpsTable
        label="同款需求联动"
        columns={[
          "一并确认",
          "品名 / 颜色",
          "采用依据",
          "当前需求",
          "确认后需求",
          "确认后需求入库差",
        ]}
        rows={peers.map((p) => {
          const { row, selection, auto, n } = p;
          return {
            id: row.key,
            cells: [
              <label className="mt-check" key="check">
                <input
                  type="checkbox"
                  aria-label={["一并确认", row.name, row.color, row.spec].join(
                    " ",
                  )}
                  checked={checked(p)}
                  onChange={(e) => toggle(p, e.target.checked)}
                />
                {auto ? "同批同料" : "单独勾选"}
              </label>,
              <span key="material">
                {row.name} · {row.color}
                <small>{row.spec}</small>
              </span>,
              selection.kind === "purchase"
                ? "按采购数量"
                : selected(row, selection).map((d) => (
                    <div key={d.id}>
                      {d.way} {d.part} · {d.date} · {d.id}
                    </div>
                  )),
              fmt(row.quantity),
              fmt(n) + " " + row.unit,
              previewGap(row, n),
            ],
          };
        })}
      />
    </div>
  );
}

function Versions({
  row,
  pick,
  choose,
  add,
  disabled,
}: {
  row: DemandRow;
  pick: Pick;
  choose: (selection: Pick) => void;
  add: boolean;
  disabled: boolean;
}) {
  const check = (d: DemandChoice, on: boolean) => {
    const next = add ? ids(pick).filter((v) => v !== d.id) : [];
    if (on) next.push(d.id);
    choose(next.length ? { kind: "lines", ids: next } : null);
  };
  return (
    <div className="mt-ledger">
      <GpsTable
        label="需求版本"
        columns={[
          "采用",
          "申购日期 / 明细",
          "采购方式 / 部位",
          "原始数量",
          "计入需求",
          "备注",
        ]}
        rows={row.choices.map((d, index) => ({
          id: d.id + ":" + index,
          cells: [
            <label key="control" className="mt-check">
              <input
                type={add ? "checkbox" : "radio"}
                name="demand-version"
                aria-label={["采用", d.way, d.part, d.date, d.id, d.n, d.unit]
                  .filter(Boolean)
                  .join(" ")}
                checked={ids(pick).includes(d.id)}
                disabled={disabled || d.amount === null}
                onChange={(e) => check(d, e.target.checked)}
              />
              {ids(row.recommended).includes(d.id) && <Badge>建议</Badge>}
              {row.status === "changed" &&
                row.saved &&
                ids(row.saved.selection).includes(d.id) && (
                  <Badge tone="green">上次采用</Badge>
                )}
              {row.status === "changed" &&
                row.saved &&
                !row.saved.sourceIds.includes(d.id) && (
                  <Badge tone="yellow">新增</Badge>
                )}
            </label>,
            <span key="id">
              {d.date || "—"}
              <small>{d.id}</small>
            </span>,
            [d.way, d.part].filter(Boolean).join(" · "),
            fmt(d.n) + " " + (d.unit || "缺少单位"),
            d.amount === null
              ? row.issue || "无法换算"
              : fmt(d.amount) + " " + row.unit,
            d.info || "—",
          ],
        }))}
      />
    </div>
  );
}

function Confirm({
  panel,
  merge,
  saved,
  retry,
  draft,
  edit,
}: DraftProps & {
  panel: DemandPanel;
  merge: boolean;
  saved: (message: string) => void;
  retry: () => void;
}) {
  const { row, peers, history, canEdit } = panel;
  const prior = row.saved;
  const changed = row.status === "changed";
  const initial = changed ? null : (prior?.selection ?? row.recommended);
  // Tracking polls in the background. Keep the working selection only
  // while the current sources, peer versions and permission still match.
  const revision = JSON.stringify([
    canEdit,
    ...[row, ...peers].map((r) => [
      r.orderId,
      r.key,
      r.version,
      r.fingerprint,
      r.status,
      r.issue,
    ]),
  ]);
  const stale = draft && draft.revision !== revision;
  const current =
    draft?.revision === revision
      ? draft
      : {
          revision,
          pick: stale || (merge && multiple(initial)) ? null : initial,
          add: !merge && multiple(initial),
          overrides: new Map<string, boolean>(),
        };
  const { pick, add, overrides } = current;
  const [undo, setUndo] = useState(false);
  const { save, busy, error } = useDemandSave();
  const choose = (pick: Pick, mode = add) => {
    // Keep individual exclusions when the main selection changes. A manual
    // inclusion for an unrelated fabric always requires a fresh opt-in.
    edit({
      revision,
      pick,
      add: mode,
      overrides: new Map([...overrides].filter(([, active]) => !active)),
    });
  };
  const setOverrides = (overrides: Map<string, boolean>) =>
    edit({ ...current, overrides });
  const n = proposed(row, pick);
  const canChoose = canEdit && editable(row);
  const options = canChoose ? candidates(row, pick, peers) : [];
  const checked = (p: Peer) => overrides.get(p.row.key) ?? p.auto;
  const batch = options.filter(checked);
  const unchanged =
    prior && !changed && same(pick, prior.selection) && !batch.length;
  const tooMany = batch.length >= 100 || ids(pick).length > 200;
  function submit() {
    const selection = undo ? { kind: "undo" as const } : pick;
    if (!selection) return;
    const targets = [{ row, selection }, ...(undo ? [] : batch)];
    const changes = targets.map(
      ({ row: { orderId, key, version, fingerprint }, selection }) => ({
        orderId,
        key,
        version,
        fingerprint,
        selection,
      }),
    );
    save({ changes }, () =>
      saved(undo ? "已撤销需求确认" : "已确认 " + changes.length + " 行需求"),
    );
  }
  return (
    <div className="mt-demand">
      <Facts
        rows={[
          [
            prior ? "已确认需求" : "当前需求",
            fmt(prior?.quantity ?? row.quantity) +
              " " +
              (prior?.unit || row.unit || "缺少单位"),
          ],
          ["系统建议", fmt(proposed(row, row.recommended))],
          ["采购", fmt(row.purchase)],
          ["入库数", fmt(row.received)],
          ["需求入库差", row.issue || previewGap(row, row.quantity)],
        ]}
      />
      {stale && (
        <p className="wg-warning">需求或联动物料已变化，请重新选择。</p>
      )}
      <div className="mt-inline">
        {prior && (
          <Badge tone="green">
            {row.version ? "已确认 · 版本 " + row.version : "历史确认"}
          </Badge>
        )}
        {row.yardsPerSpool && <span>按规格换算 · 1 个 = {fmt(row.yardsPerSpool)} 码</span>}
        {prior?.label}
        {row.reason !== prior?.label && <span>{row.reason}</span>}
        {row.issue && !row.reason.includes(row.issue) && (
          <Badge tone="yellow">{row.issue}</Badge>
        )}
      </div>
      <fieldset disabled={busy || undo || !canChoose}>
        <legend>选择需求依据</legend>
        <div className="mt-inline">
          <div className="wn-tabs" role="group" aria-label="申购处理方式">
            <button
              aria-pressed={!add && pick?.kind !== "purchase"}
              onClick={() => {
                choose(
                  multiple(pick) || pick?.kind === "purchase" ? null : pick,
                  false,
                );
              }}
            >
              只取一条
            </button>
            <button
              aria-pressed={add && pick?.kind !== "purchase"}
              onClick={() => {
                choose(pick?.kind === "purchase" ? null : pick, true);
              }}
            >
              合计勾选项
            </button>
            {row.purchase !== null && (
              <button
                aria-pressed={pick?.kind === "purchase"}
                onClick={() => {
                  choose({ kind: "purchase" }, false);
                }}
              >
                按采购数量
              </button>
            )}
          </div>
          {row.recommended && (
            <button
              className="wn-btn"
              onClick={() => {
                choose(row.recommended, multiple(row.recommended));
              }}
            >
              {changed ? "采用最新建议" : "采用系统建议"}
            </button>
          )}
        </div>
        {pick?.kind === "purchase" && (
          <div className="mt-inline">
            采购 {fmt(row.purchase)} {row.unit} · {row.purchaseNos.join("、")}
          </div>
        )}
        <Versions
          row={row}
          pick={pick}
          choose={choose}
          add={add}
          disabled={!canChoose}
        />
        {!!options.length && (
          <>
            <div className="mt-inline">
              <strong>同款联动</strong>
              <button
                className="wn-link"
                onClick={() =>
                  setOverrides(new Map(options.map((p) => [p.row.key, false])))
                }
              >
                仅确认当前物料
              </button>
            </div>
            <Peers
              peers={options}
              checked={checked}
              toggle={(p, active) =>
                setOverrides(new Map(overrides).set(p.row.key, active))
              }
            />
          </>
        )}
      </fieldset>
      {!canEdit && <p className="mt-inline">当前账号仅可查看需求</p>}
      {canEdit && (canChoose || prior) && (
        <div className="mt-comparegap">
          {undo ? (
            <span>
              撤销当前物料的确认，恢复按系统建议判断。历史记录将保留。
            </span>
          ) : (
            canChoose && (
              <>
                <span>
                  确认后需求　
                  <strong>
                    {fmt(n)} {row.unit}
                  </strong>
                </span>
                <span>确认后需求入库差　{previewGap(row, n)}</span>
                {batch.length > 0 && (
                  <strong>共确认 {1 + batch.length} 行</strong>
                )}
              </>
            )
          )}
          <div className="wg-row">
            {prior && (
              <button
                className="wn-btn"
                disabled={busy}
                onClick={() => setUndo(!undo)}
              >
                {undo ? "取消" : "撤销确认"}
              </button>
            )}
            {(canChoose || undo) && (
              <button
                className="wn-btn solid"
                disabled={
                  busy ||
                  (!undo && (tooMany || n === null || n < 0 || !!unchanged))
                }
                onClick={submit}
              >
                {busy
                  ? "正在保存…"
                  : undo
                    ? "确认撤销"
                    : prior
                      ? "更新需求"
                      : "确认需求"}
              </button>
            )}
          </div>
        </div>
      )}
      {n !== null && n < 0 && !undo && (
        <p role="alert">确认的需求数量不能为负数。</p>
      )}
      {tooMany && !undo && (
        <p role="alert">每次最多确认 100 行，每行最多选取 200 条申购。</p>
      )}
      {error && (
        <div className="mt-inline" role="alert">
          {error}
          <button className="wn-btn" onClick={retry}>
            重新读取
          </button>
        </div>
      )}
      {panel.canViewHistory && history.length > 0 && (
        <details>
          <summary>需求确认记录</summary>
          <History records={history} />
        </details>
      )}
    </div>
  );
}

export function DemandConfirmation({
  orderId,
  demandKey,
  fabric,
  merge,
  saved,
  draft,
  edit,
}: DraftProps & {
  orderId: string;
  demandKey: string;
  fabric: boolean;
  merge: boolean;
  saved: (message: string) => void;
}) {
  const req = useDemandQuery<DemandPanel>(
    "?" + new URLSearchParams({ orderId, key: demandKey }),
  );
  if (!req.data) return <GpsPending {...req} />;
  return (
    <Confirm
      panel={fabric ? req.data : { ...req.data, peers: [] }}
      merge={merge}
      saved={saved}
      retry={req.retry}
      draft={draft}
      edit={edit}
    />
  );
}
