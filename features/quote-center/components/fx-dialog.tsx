import { useState } from "react";
import { Button, Modal } from "@/components/foundation";
import { suggestedReduction, type FxLine, type FxStyle, type FxPreview } from "../model/fx";
import { workspaceRequest } from "./price-records";

export function FxDialog({
  styles,
  onClose,
  onSaved,
}: {
  styles: FxStyle[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [rate, setRate] = useState("");
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [manual, setManual] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<FxPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const valid = /^\d{1,3}(?:\.\d{1,6})?$/.test(rate) && Number(rate) > 0;
  const brands = new Map(styles.map((s) => [s.brandId, s.brand]));
  const plans = styles.flatMap((s) =>
    s.plans.map((p) => ({
      s,
      p,
      key: JSON.stringify([s.id, p.id]),
      suggestion: valid ? suggestedReduction(p.labor, p.rate, rate) : "",
    })),
  );
  const lines: FxLine[] = plans
    .filter(({ key }) => selected[key])
    .map(({ s, p, key, suggestion }) => ({
      id: s.id,
      version: s.version,
      brandVersion: s.brandVersion,
      plan: p.id,
      delta: manual[key] ?? suggestion,
    }));
  const items = styles.filter((s) => lines.some((l) => l.id === s.id)).map((s) => ({ id: s.id, version: s.version }));
  async function run() {
    if (busy || !lines.length) return;
    if (preview && !window.confirm("确认新建默认报价版本、更新品牌汇率并同步修改预览中的订单成交价？")) return;
    setBusy(true);
    setError("");
    try {
      const result = await workspaceRequest<FxPreview>("fx-event", {
        items,
        lines,
        rate,
        action: preview ? "apply" : "preview",
        fingerprint: preview?.fingerprint,
      });
      if (preview) onSaved();
      else setPreview(result);
    } catch (e) {
      setError(String(e));
      setPreview(null);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      className="qc-compare"
      title="汇率调整"
      onClose={() => {
        if (!busy) onClose();
      }}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={preview ? () => setPreview(null) : onClose}>
            {preview ? "返回修改" : "取消"}
          </Button>
          <Button disabled={busy || !valid || !lines.length} onClick={() => void run()}>
            {preview ? "生效并同步订单" : "预览调价"}
          </Button>
        </>
      }
    >
      {error && <p role="alert">{error}</p>}
      {!preview ? (
        <fieldset disabled={busy} style={{ border: 0, minWidth: 0 }}>
          <label>
            新汇率（USD/CNY）
            <input
              className="qc-control"
              value={rate}
              inputMode="decimal"
              onChange={(e) => {
                setRate(e.target.value);
                setManual({});
              }}
            />
          </label>
          <p>仅列出已选款式中有美元工价和汇率的经销方案。正数下调，负数上调。改汇率会重置手填差额。</p>
          {[...brands].map(([id, brand]) => {
            const group = plans.filter((row) => row.s.brandId === id);
            return (
              <section key={id}>
                <label>
                  <input
                    type="checkbox"
                    checked={group.every((row) => selected[row.key])}
                    onChange={(e) =>
                      setSelected({
                        ...selected,
                        ...Object.fromEntries(group.map((row) => [row.key, e.target.checked])),
                      })
                    }
                  />{" "}
                  {brand} · 全选
                </label>
                <div style={{ overflowX: "auto" }}>
                  <table>
                    <thead>
                      <tr>
                        {["款号 / 方案", "工价 USD", "原汇率", "建议差额 ¥", "确认差额 ¥"].map((k) => (
                          <th key={k}>{k}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {group.map(({ s, p, key, suggestion }) => (
                        <tr key={key}>
                          <th>
                            <label>
                              <input
                                type="checkbox"
                                checked={!!selected[key]}
                                onChange={(e) => setSelected({ ...selected, [key]: e.target.checked })}
                              />
                              {s.style} · {p.name}
                            </label>
                          </th>
                          <td>{p.labor}</td>
                          <td>{p.rate}</td>
                          <td>{suggestion || "—"}</td>
                          <td>
                            <input
                              className="qc-control"
                              aria-label={s.style + p.name + "确认差额"}
                              disabled={!selected[key] || !valid}
                              value={manual[key] ?? suggestion}
                              onChange={(e) => setManual({ ...manual, [key]: e.target.value })}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })}
        </fieldset>
      ) : (
        <section>
          <h3>新默认报价版本 · 汇率 {rate}</h3>
          {preview.changes.map((v, i) => (
            <p key={i}>
              {v.style} · {v.name}　报价 {v.before} → {v.after}　确认价 {v.confirmed ?? "—"} → {v.adjusted ?? "—"}
            </p>
          ))}
          <h3>同步订单成交价 · {preview.orders.length} 单</h3>
          {preview.orders.map((o) => (
            <div key={o.id}>
              {o.id}
              {o.lines.map((l, i) => (
                <p key={i}>
                  {l.name} · {l.before} → {l.after}
                </p>
              ))}
            </div>
          ))}
        </section>
      )}
    </Modal>
  );
}
