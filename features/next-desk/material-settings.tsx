import { useEffect, useState, type ReactNode } from "react";
import type {
  DecisionRecord,
  DemandBody,
  DemandSettings,
  UnitRule,
} from "../../server/cargo/demand-contract";
import { usesSpoolSpec } from "../../server/cargo/demand-contract";
import { json } from "./data";
import { GpsPending } from "./gps-client";
import { amount, stamp } from "./gps-model";

export function fmt(n: number | null) {
  return n === null ? "待核" : n < 0 ? "-" + amount(-n) : amount(n);
}
export const gapTone = (n: number | null) =>
  n === null ? "" : n < 0 ? "mt-deficit" : "mt-met";

const path = "cargo/demand";
type Result<T> = { key: string; data?: T; error?: string };

export function useDemandQuery<T>(query: string) {
  const [attempt, again] = useState(0);
  const [result, set] = useState<Result<T>>();
  const key = JSON.stringify([query, attempt]);
  useEffect(() => {
    const stop = new AbortController();
    json(path + query, {
      signal: AbortSignal.any([stop.signal, AbortSignal.timeout(20000)]),
    })
      .then((data) => {
        if (!stop.signal.aborted) set({ key, data });
      })
      .catch((e) => {
        if (!stop.signal.aborted)
          set({ key, error: e.status ? e.message : "未能读取需求，请重试" });
      });
    return () => stop.abort();
  }, [query, key]);
  return {
    ...(result?.key === key ? result : {}),
    retry: () => again((n) => n + 1),
  };
}

export function useDemandSave() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(body: DemandBody, done: () => void) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await json(path, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Zhixu-Request": "1" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20000),
      });
    } catch (e) {
      setError(
        e instanceof Error && "status" in e
          ? e.message
          : "保存结果未确认，请重新读取后核对",
      );
      setBusy(false);
      return;
    }
    done();
  }
  return { save, busy, error };
}

export function History({ records }: { records: DecisionRecord[] }) {
  if (!records.length) return <p className="mt-note">暂无确认记录</p>;
  const versions = new Map(
    records.map((r) => [
      JSON.stringify([r.orderId, r.key, r.version]),
      r.value,
    ]),
  );
  return (
    <ol className="mt-history">
      {records.map(({ orderId, key, version, value, by, at }) => {
        const item =
          value ?? versions.get(JSON.stringify([orderId, key, version - 1]));
        return (
          <li key={JSON.stringify([orderId, key, version])}>
            <strong>
              {[
                item?.style,
                item?.name,
                item?.color,
                value ? fmt(value.quantity) + " " + value.unit : "撤销确认",
              ]
                .filter(Boolean)
                .join(" · ")}
            </strong>
            {value && <div>{value.label}</div>}
            <small>
              版本 {version} · {by} · {stamp(at)}
            </small>
          </li>
        );
      })}
    </ol>
  );
}

function Conversion({
  rule,
  done,
  retry,
}: {
  rule: UnitRule;
  done: () => void;
  retry: () => void;
}) {
  const [text, setText] = useState(rule.factor?.toString() ?? "");
  const [remove, setRemove] = useState(false);
  const { save, busy, error } = useDemandSave();
  const n = Number(text);
  const valid = n > 0 && n <= 1e9 && Number(n.toFixed(8)) === n;
  const { name, kind, from, to, version } = rule;
  return (
    <form
      className="mt-choices"
      onSubmit={(e) => {
        e.preventDefault();
        if (!remove && (!valid || n === rule.factor)) return;
        save(
          {
            unit: { kind, name, from, to, version, factor: remove ? null : n },
          },
          done,
        );
      }}
    >
      <label>
        每 1 {from} 折合多少{to}
        <input
          type="number"
          min="0.00000001"
          max="1000000000"
          step="0.00000001"
          required
          disabled={busy || remove}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      {!remove && !!text && !valid && (
        <p role="alert">换算数应大于 0 且不超过 10 亿，最多保留 8 位小数。</p>
      )}
      {remove && <p>撤销后，这类物料的不同单位数量将停止换算。</p>}
      {error && <p role="alert">{error}</p>}
      <div className="wg-row">
        <button
          className="wn-btn solid"
          type="submit"
          disabled={busy || (!remove && (!valid || n === rule.factor))}
        >
          {busy ? "正在保存…" : remove ? "确认撤销换算" : "保存换算"}
        </button>
        {rule.factor !== null && (
          <button
            className="wn-btn"
            type="button"
            disabled={busy}
            onClick={() => setRemove(!remove)}
          >
            {remove ? "取消" : "撤销换算"}
          </button>
        )}
        {error && (
          <button className="wn-btn" type="button" onClick={retry}>
            重新读取
          </button>
        )}
      </div>
    </form>
  );
}

const ruleKey = ({ kind, name, from, to }: UnitRule) =>
  JSON.stringify([kind, name, from, to]);
function SavedSettings({
  history,
  refresh,
}: {
  history: boolean;
  refresh: () => void;
}) {
  const req = useDemandQuery<DemandSettings>("");
  const [key, select] = useState("");
  const [notice, notify] = useState("");
  if (!req.data) return <GpsPending {...req} />;
  if (history)
    return req.data.canViewHistory ? (
      <History records={req.data.history} />
    ) : (
      <p>当前账号无权查看需求确认记录</p>
    );
  const { rules, canEdit } = req.data;
  const rule = rules.find((r) => ruleKey(r) === key) ?? rules[0];
  const bySpec = rule && usesSpoolSpec(rule.name, rule.from, rule.to);
  return (
    <>
      {notice && <p role="status">{notice}</p>}
      {!rule ? (
        <p>暂无需要换算的物料</p>
      ) : (
        <>
          <label>
            物料与单位
            <select
              value={ruleKey(rule)}
              onChange={(e) => {
                select(e.target.value);
                notify("");
              }}
            >
              {rules.map((r) => (
                <option key={ruleKey(r)} value={ruleKey(r)}>
                  {r.kind} · {r.name} · {r.from} → {r.to}
                  {usesSpoolSpec(r.name, r.from, r.to) ? "（按规格）" : r.factor === null ? "（未设置）" : ""}
                </option>
              ))}
            </select>
          </label>
          {rule.factor !== null && (
            <div>
              {bySpec && "历史系数（不参与换算） "}
              1 {rule.from} = {fmt(rule.factor)} {rule.to}
              <small>
                {rule.by} · {stamp(rule.at)}
              </small>
            </div>
          )}
          {bySpec ? (
            <p>按规格中的每筒码数换算。码数缺失或冲突时，需求保留待核。</p>
          ) : canEdit ? (
            <Conversion
              key={ruleKey(rule)}
              rule={rule}
              retry={req.retry}
              done={() => {
                notify("换算设置已更新");
                req.retry();
                refresh();
              }}
            />
          ) : (
            <p>当前账号仅可查看换算设置</p>
          )}
        </>
      )}
    </>
  );
}

export function MaterialSettings({
  overseas,
  setOverseas,
  refresh,
  children,
}: {
  overseas: boolean;
  setOverseas: (v: boolean) => void;
  refresh: () => void;
  children: ReactNode;
}) {
  const [tab, select] = useState(0);
  return (
    <div className="mt-choices">
      <div className="wn-tabs" role="group" aria-label="设置分类">
        {["口径设置", "单位换算", "需求确认记录"].map((label, i) => (
          <button
            key={label}
            aria-pressed={tab === i}
            onClick={() => select(i)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 0 ? (
        <>
          <label className="wn-check">
            <input
              type="checkbox"
              role="switch"
              checked={!overseas}
              onChange={(e) => setOverseas(!e.target.checked)}
            />
            隐藏海外采购
            <small aria-hidden="true">厂供辅料</small>
          </label>
          {children}
        </>
      ) : (
        <SavedSettings key={tab} history={tab === 2} refresh={refresh} />
      )}
    </div>
  );
}
