import { useEffect, useState } from "react";
import { Button, Modal } from "@/components/foundation";
import {
  suggestedReduction,
  type FxBrand,
  type FxCandidate,
  type FxHistory,
  type FxLine,
  type FxPreview,
  type FxStyle,
} from "../model/fx";
import { workspaceRequest } from "./price-records";

type Page<T> = { rows: T[]; more: boolean };
type Step = "history" | "brands" | "styles" | "prices" | "preview";
const fx = <T,>(body: object) => workspaceRequest<T>("fx-event", body);
const amount = (v: string | null) => (v == null ? "—" : "¥" + Number(v).toFixed(2));
const delta = (v?: string) =>
  v == null ? "—" : (Number(v) > 0 ? "下调 " : Number(v) < 0 ? "上调 " : "") + amount(String(Math.abs(Number(v))));
const joinNames = (list: (string | undefined)[]) => [...new Set(list.filter(Boolean))].join("、");
export function Results({ data }: { data: FxPreview | FxHistory }) {
  return (
    <div className="qc-fx-result">
      <div className="qc-fx-scroll">
        <table>
          <thead>
            <tr>
              {["品牌 / 款号", "方案", "原汇率", "建议差额", "确认差额", "报价变化", "确认价变化"].map((v) => (
                <th key={v}>{v}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.changes.map((v, i) => (
              <tr key={i}>
                <td>
                  {v.brand} {v.style}
                </td>
                <td>{v.name}</td>
                <td>{v.oldRate}</td>
                <td>{delta(v.suggested)}</td>
                <td>{delta(v.delta)}</td>
                <td>
                  {amount(v.before)} → {amount(v.after)}
                </td>
                <td>{v.confirmed == null ? "未确认" : amount(v.confirmed) + " → " + amount(v.adjusted)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.orders && (
        <>
          <h3>同步订单成交价 · {data.orders.length} 单</h3>
          {data.orders.map((o) => (
            <div className="qc-fx-order" key={o.id}>
              <b>{o.number || o.id}</b>
              {o.lines.map((l, i) => (
                <span key={i}>
                  {l.name}　{amount(l.before)} → {amount(l.after)}
                </span>
              ))}
            </div>
          ))}
        </>
      )}
    </div>
  );
}

const steps = ["brands", "styles", "prices", "preview"];
export function FxDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [step, setStep] = useState<Step>("history");
  const [history, setHistory] = useState<Page<FxHistory>>({ rows: [], more: false });
  const [brands, setBrands] = useState<FxBrand[]>([]);
  const [ids, setIds] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [found, setFound] = useState<Page<FxCandidate>>({ rows: [], more: false });
  const [added, setAdded] = useState<FxCandidate[]>([]);
  const [styles, setStyles] = useState<FxStyle[]>([]);
  const [rate, setRate] = useState("");
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [manual, setManual] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<FxPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (step === "prices" || step === "preview") return;
    let alive = true;
    const timer = setTimeout(
      async () => {
        try {
          if (step === "history") {
            const h = await fx<Page<FxHistory>>({ action: "history", offset });
            if (alive) setHistory(h);
          } else if (step === "brands") {
            const b = await fx<FxBrand[]>({ action: "brands" });
            if (alive) setBrands(b);
          } else {
            const f = await fx<Page<FxCandidate>>({ action: "search", brandIds: ids, search: query, offset });
            if (alive) setFound(f);
          }
        } catch (e) {
          if (alive) setError(String(e));
        } finally {
          if (alive) setLoading(false);
        }
      },
      step === "styles" ? 200 : 0,
    );
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [step, ids, query, offset, refresh]);
  function move(next: Step) {
    setStep(next);
    setOffset(0);
    setError("");
    setLoading(!["prices", "preview"].includes(next));
    setSaved(false);
    if (next === "brands") setQuery("");
  }
  function reset() {
    setIds([]);
    setQuery("");
    setAdded([]);
    setRate("");
    setManual({});
    setSelected({});
    setStyles([]);
    setPreview(null);
  }
  const valid = /^\d{1,3}(?:\.\d{1,6})?$/.test(rate) && Number(rate) > 0;
  const plans = styles.flatMap((s) =>
    s.plans.map((p) => ({
      s,
      p,
      key: JSON.stringify([s.id, p.id]),
      same: valid && Number(p.rate) === Number(rate),
      suggestion: valid ? suggestedReduction(p.labor, p.rate, rate) : "",
    })),
  );
  const lines: FxLine[] = plans
    .filter((v) => selected[v.key] && !v.same)
    .map(({ s, p, key, suggestion }) => ({
      id: s.id,
      version: s.version,
      brandVersion: s.brandVersion,
      plan: p.id,
      delta: manual[key] ?? suggestion,
    }));
  const items = styles.filter((s) => lines.some((l) => l.id === s.id)).map(({ id, version }) => ({ id, version }));
  async function next() {
    if (busy) return;
    if (
      step === "preview" &&
      !window.confirm("确认新建默认报价版本、更新所选品牌后续报价汇率，并同步修改预览中的订单成交价？")
    )
      return;
    setBusy(true);
    setError("");
    try {
      if (step === "styles") {
        const data = await fx<FxStyle[]>({
          action: "load",
          items: added.map(({ id, version }) => ({ id, version })),
        });
        if (data.length !== added.length || data.some((s) => !ids.includes(s.brandId)))
          throw Error("所选款式已变化，请重新搜索并添加");
        setStyles(data);
        setManual({});
        setSelected(
          Object.fromEntries(data.flatMap((s) => s.plans.map((p) => [JSON.stringify([s.id, p.id]), true]))),
        );
        move("prices");
      } else if (step === "prices") {
        const data = await fx<FxPreview>({ action: "preview", rate, items, lines });
        setPreview(data);
        move("preview");
      } else if (step === "preview") {
        await fx({ action: "apply", items, lines, rate, fingerprint: preview?.fingerprint });
        reset();
        move("history");
        setSaved(true);
        onSaved();
      }
    } catch (e) {
      if (step === "preview") move("prices");
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  function page(more: boolean) {
    const change = (v: number) => {
      setOffset(v);
      setError("");
      setLoading(true);
    };
    return (
      (offset > 0 || more) && (
        <div className="qc-fx-pages">
          <Button variant="text" disabled={offset === 0} onClick={() => change(offset - 10)}>
            上一页
          </Button>
          第 {1 + offset / 10} 页
          <Button variant="text" disabled={!more} onClick={() => change(offset + 10)}>
            下一页
          </Button>
        </div>
      )
    );
  }
  const back = () => {
    if (step === "brands") {
      reset();
      move("history");
    } else move(step === "styles" ? "brands" : step === "prices" ? "styles" : "prices");
  };
  return (
    <Modal
      open
      className="qc-fx"
      title={step === "history" ? "汇率事件" : "新建汇率调整"}
      closeDisabled={busy}
      onClose={() => {
        if (!busy) onClose();
      }}
      footer={
        step === "history" ? undefined : (
          <>
            <Button variant="secondary" disabled={busy} onClick={back}>
              {step === "brands" ? "返回历史" : step === "preview" ? "返回修改" : "上一步"}
            </Button>
            {step === "brands" ? (
              <Button disabled={!ids.length || loading || !!error} onClick={() => move("styles")}>
                选择款号
              </Button>
            ) : (
              <Button
                disabled={
                  busy ||
                  (step === "styles" && !added.length) ||
                  (step === "prices" &&
                    (!valid || !lines.length || lines.some((l) => !/^-?\d{1,9}(?:\.\d{1,2})?$/.test(l.delta))))
                }
                onClick={() => void next()}
              >
                {busy
                  ? "处理中…"
                  : step === "styles"
                    ? "设置调价"
                    : step === "prices"
                      ? "预览调价"
                      : "生效并同步订单"}
              </Button>
            )}
          </>
        )
      }
    >
      {step === "history" ? (
        <div className="qc-fx-top">
          <h3>调整历史</h3>
          <Button
            onClick={() => {
              reset();
              move("brands");
            }}
          >
            ＋ 新建汇率事件
          </Button>
        </div>
      ) : (
        <ol className="qc-fx-steps">
          {["选择品牌", "添加款号", "设置差额", "核对生效"].map((name, i) => (
            <li aria-current={steps[i] === step ? "step" : undefined} key={name}>
              {i + 1}　{name}
            </li>
          ))}
        </ol>
      )}
      {saved && <p role="status">汇率调整已生效，关联订单已同步。</p>}
      {error && (
        <p role="alert">
          {error}{" "}
          {step !== "prices" && (
            <Button
              variant="text"
              onClick={() => {
                setError("");
                setLoading(true);
                setRefresh((v) => v + 1);
              }}
            >
              重新读取
            </Button>
          )}
        </p>
      )}
      {loading && step !== "styles" && <p role="status">读取中…</p>}
      {step === "history" && !loading && !error && (
        <>
          {!history.rows.length && <p className="qc-fx-empty">暂无汇率调整事件</p>}
          {history.rows.map((h) => (
            <details key={h.id} className="qc-fx-event">
              <summary>
                <b>
                  {joinNames(h.changes.map((v) => v.oldRate))} → {h.rate}
                </b>
                <span>{joinNames(h.changes.map((v) => v.brand)) || joinNames(h.changes.map((v) => v.style))}</span>
                <span>
                  {new Set(h.changes.map((v) => v.id)).size} 款 · {h.changes.length} 个方案
                  {h.orders ? " · " + h.orders.length + " 单" : ""}
                </span>
                <small>
                  {h.actor}{" · "}
                  {new Date(h.date).toLocaleString("zh-CN", { hour12: false, timeZone: "Asia/Shanghai" })}
                </small>
              </summary>
              <Results data={h} />
            </details>
          ))}
          {page(history.more)}
        </>
      )}
      {step === "brands" && !loading && !error && (
        <>
          <h3>可调价品牌 · 已选 {ids.length}</h3>
          <div className="qc-fx-brands">
            {brands.map((b) => (
              <label key={b.id}>
                <input
                  type="checkbox"
                  checked={ids.includes(b.id)}
                  onChange={(e) => {
                    const keep = e.target.checked ? [...ids, b.id] : ids.filter((id) => id !== b.id);
                    setIds(keep);
                    setAdded(added.filter((row) => keep.includes(row.brandId)));
                  }}
                />
                {b.name}
              </label>
            ))}
          </div>
          {!brands.length && <p>暂无包含美元工价及有效汇率的经销报价</p>}
        </>
      )}
      {step === "styles" && (
        <div className="qc-fx-picker">
          <section>
            <h3>
              {brands
                .filter((b) => ids.includes(b.id))
                .map((b) => b.name)
                .join("、")}
            </h3>
            <input
              type="search"
              className="qc-control"
              aria-label="搜索报价款号"
              maxLength={200}
              placeholder="搜索款号、款式名称或报价编号"
              value={query}
              disabled={busy}
              onChange={(e) => {
                setLoading(true);
                setOffset(0);
                setError("");
                setQuery(e.target.value);
              }}
            />
            {loading ? (
              <p role="status">搜索中…</p>
            ) : (
              !error && (
                <>
                  {!found.rows.length && <p>所选品牌下没有匹配的美元经销报价</p>}
                  {found.rows.map((row) => {
                    const chosen = added.some((v) => v.id === row.id);
                    return (
                      <div className="qc-fx-row" key={row.id}>
                        <span>
                          <b>{row.style}</b>　{row.name}
                          <small>
                            {row.brand} · {row.revision}
                          </small>
                        </span>
                        <Button
                          variant="text"
                          disabled={busy || chosen || added.length >= 25}
                          onClick={() => setAdded([...added, row])}
                        >
                          {chosen ? "已添加" : "＋ 添加"}
                        </Button>
                      </div>
                    );
                  })}
                  {page(found.more)}
                </>
              )
            )}
          </section>
          <section>
            <h3>已添加 {added.length} / 25</h3>
            {!added.length && <p>从搜索结果中添加款号</p>}
            {added.map((row) => (
              <div key={row.id} className="qc-fx-row">
                <span>
                  <b>{row.style}</b>
                  <small>
                    {row.brand} · {row.name}
                  </small>
                </span>
                <Button
                  disabled={busy}
                  variant="text"
                  onClick={() => setAdded(added.filter((v) => v.id !== row.id))}
                >
                  移除
                </Button>
              </div>
            ))}
          </section>
        </div>
      )}
      {step === "prices" && (
        <fieldset disabled={busy}>
          <label className="qc-fx-rate">
            新汇率（USD/CNY）
            <input
              className="qc-control"
              value={rate}
              inputMode="decimal"
              placeholder="如 6.5"
              onChange={(e) => {
                setRate(e.target.value);
                setManual({});
              }}
            />
          </label>
          <p>差额按件计算，正数下调，负数上调。修改汇率会重置手填差额。原汇率相同的方案自动跳过。</p>
          <div className="qc-fx-scroll">
            <table>
              <thead>
                <tr>
                  {["品牌 / 款号", "价格方案", "工价 USD", "原汇率", "建议差额 ¥", "确认差额 ¥"].map((v) => (
                    <th key={v}>{v}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {plans.map(({ s, p, key, suggestion, same }) => (
                  <tr key={key}>
                    <td>
                      <label>
                        <input
                          type="checkbox"
                          disabled={same}
                          checked={!!selected[key] && !same}
                          onChange={(e) => setSelected({ ...selected, [key]: e.target.checked })}
                        />
                        {s.brand} · {s.style}
                      </label>
                    </td>
                    <td>{p.name}</td>
                    <td>{p.labor}</td>
                    <td>{p.rate}</td>
                    <td>{same ? "汇率相同" : suggestion || "—"}</td>
                    <td>
                      <input
                        className="qc-control"
                        aria-label={s.style + p.name + "确认差额"}
                        disabled={!selected[key] || !valid || same}
                        value={same ? "" : (manual[key] ?? suggestion)}
                        onChange={(e) => setManual({ ...manual, [key]: e.target.value })}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </fieldset>
      )}
      {step === "preview" && preview && (
        <>
          <h3>
            新汇率 {rate} · 新建 {items.length} 个默认报价版本
          </h3>
          <p>以下品牌的后续报价将使用新汇率。已有订单按各行当前成交价同步调整。</p>
          <Results data={preview} />
        </>
      )}
    </Modal>
  );
}
