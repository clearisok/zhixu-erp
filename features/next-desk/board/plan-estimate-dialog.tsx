"use client";
import { useState } from "react";
import { Button, Modal } from "@/components/foundation";
import { Loading, message, send, useLedger } from "@/features/quote-center/components/fx-ledger/shared";
import type { QuotePriceGroup } from "@/features/quote-center/model/quote-price-summary";
import {
  planEstimateMetrics,
  type PlanEstimateDetail,
  type PlanEstimateInputs,
} from "@/features/quote-center/model/plan-estimate";
import { costLineAmount, fabricConsumption, fabricCostAmount } from "@/features/quote-center/model/quote-calculations";
import { projectForBrowser } from "@/features/quote-center/model/exact-decimal-view";
import type { FabricCostLine, TrimCostLine } from "@/features/quote-center/model/quote-view-model";
import "./plan-estimate-dialog.css";

type Props = {
  group: Pick<
    QuotePriceGroup,
    "quoteId" | "revisionId" | "priceVersionId" | "shortName" | "revision" | "revisionShortName"
  > &
    Partial<Pick<QuotePriceGroup, "rows" | "estimateVersion">>;
  version: number;
  onClose: () => void;
  onSaved: () => void;
};
const yuan = (n: number | null) => (n === null || !Number.isFinite(n) ? "—" : "¥" + n.toFixed(2));
const sections = ["fabrics", "trims", "otherCosts"] as const;
type Section = (typeof sections)[number];
const labels = { fabrics: "面料", trims: "辅料", otherCosts: "其他费用", labor: "工价", pricingParameters: "成本加成" };
const fields = {
  fabrics: {
    name: "面料名称",
    purchaseUnit: "采购单位",
    unitPrice: "单价（¥）",
    lossRate: "损耗（%）",
    segmentLengthCm: "段长（cm）",
    netWidthCm: "净幅（cm）",
    gsm: "克重（g/㎡）",
    composition: "成分",
    supplier: "供应商",
  },
  trims: {
    name: "辅料名称",
    specification: "规格",
    unitPrice: "单价（¥）",
    lossRate: "损耗（%）",
    usage: "用量",
    unit: "单位",
    supplier: "供应商",
  },
  otherCosts: { name: "费用名称", amount: "金额（¥）" },
  labor: { value: "工价", description: "说明" },
  pricingParameters: { markupRate: "加成率（%）" },
};
const numeric = new Set([
  "value",
  "amount",
  "unitPrice",
  "lossRate",
  "segmentLengthCm",
  "netWidthCm",
  "gsm",
  "usage",
  "markupRate",
]);
const unit = (v: unknown) => (v === "meter" ? "米" : v === "kg" ? "千克" : String(v ?? "—"));
type Key = keyof typeof fields;
function line(v: PlanEstimateInputs, key: Key, i: number) {
  return (key === "labor" || key === "pricingParameters" ? v[key] : v[key][i]) as Record<string, unknown>;
}
function sourceLine(v: PlanEstimateInputs, key: Key, item: Record<string, unknown>) {
  return (key === "labor" || key === "pricingParameters" ? v[key] : v[key].find((r) => r.id === item.id)) as
    | Record<string, unknown>
    | undefined;
}
function subtotal(v: PlanEstimateInputs, k: Section, i: number) {
  try {
    if (k === "otherCosts") return yuan(v.otherCosts[i].amount == null ? null : Number(v.otherCosts[i].amount));
    if (k === "trims") {
      const item = projectForBrowser(v.trims[i]) as TrimCostLine;
      return yuan(item.usage == null || item.unitPrice == null ? null : costLineAmount(item));
    }
    const item = projectForBrowser(v.fabrics[i]) as FabricCostLine;
    if (item.segmentLengthCm == null || (item.purchaseUnit === "kg" && (item.gsm == null || item.netWidthCm == null)))
      return "—";
    return (
      fabricConsumption(item) +
      (item.purchaseUnit === "kg" ? " kg" : " m") +
      " / 件　" +
      yuan(item.unitPrice == null ? null : fabricCostAmount(item))
    );
  } catch {
    return "—";
  }
}

export function PlanEstimateDialog(props: Props) {
  const { group: g, onClose } = props;
  const ref = { quoteId: g.quoteId, revisionId: g.revisionId, priceVersionId: g.priceVersionId, priceId: g.rows?.[0]?.id };
  const request = useLedger<PlanEstimateDetail>("planEstimate", ref);
  const title = [g.revisionShortName || g.revision, g.shortName].filter(Boolean).join(" · ");
  if (!request.value)
    return (
      <Modal open onClose={onClose} title="成本明细" description={title}>
        <Loading {...request} />
      </Modal>
    );
  return <Editor {...props} data={request.value} title={title} />;
}

function Editor({ data, title, group: g, version, onClose, onSaved }: Props & { data: PlanEstimateDetail; title: string }) {
  const [edited, set] = useState(data.values);
  const [useSource, adopt] = useState(false);
  const [busy, saving] = useState(false);
  const [error, report] = useState("");
  const [past, show] = useState("");
  const [exit, requestExit] = useState(false);
  const stale = version !== data.version || (g.estimateVersion != null && g.estimateVersion !== data.estimateVersion);
  const writable = data.canEdit && !stale;
  const snapshot =
    past === "confirmed" ? data.atConfirmation : data.history.find((h) => String(h.estimateVersion) === past)?.values;
  const values = snapshot || edited;
  const rate = snapshot ? snapshot.pricingParameters.usdCnyRate : data.rate;
  const metrics = planEstimateMetrics(values, rate);
  const frozen = data.atConfirmation
    ? planEstimateMetrics(data.atConfirmation, data.atConfirmation.pricingParameters.usdCnyRate).total
    : null;
  const dirty = useSource || JSON.stringify(edited) !== JSON.stringify(data.values);
  const readOnly = !writable || !!snapshot || busy;
  const close = () => (dirty ? requestExit(true) : onClose());
  const raw = g.rows?.[0]?.confirmed ?? g.rows?.[0]?.quoted;
  const gap = raw == null || metrics.total === null ? null : Number(raw) - metrics.total;
  const valid = ([...sections, "labor", "pricingParameters"] as const).every((key) =>
    (key === "labor" || key === "pricingParameters" ? [edited[key]] : edited[key]).every((_, i) => {
      const row = line(edited, key, i);
      return Object.keys(fields[key]).every(
        (k) => !numeric.has(k) || row[k] == null || /^\d+(?:\.\d+)?$/.test(String(row[k])),
      );
    }),
  );
  const currencyChanged = edited.pricingParameters.laborCurrency !== data.source.pricingParameters.laborCurrency;
  const canSave =
    writable && !busy && !currencyChanged && valid && (dirty || data.estimateVersion === 0 || data.sourceChanged);
  async function save() {
    if (!canSave) return;
    saving(true);
    report("");
    requestExit(false);
    try {
      await send(
        "savePlanEstimate",
        {
          quoteId: g.quoteId,
          revisionId: g.revisionId,
          priceVersionId: g.priceVersionId,
          priceId: data.priceId,
          expectedVersion: data.version,
          estimateVersion: data.estimateVersion,
          values: edited,
          useSource,
        },
        crypto.randomUUID(),
      );
      onSaved();
    } catch (e) {
      report(message(e));
      saving(false);
    }
  }
  function inputs(section: Key, i = 0) {
    const item = line(values, section, i),
      source = sourceLine(data.source, section, item);
    function change(key: string, value: unknown) {
      const copy = structuredClone(edited);
      line(copy, section, i)[key] = value;
      set(copy);
      report("");
    }
    return (
      <div className="pe-fields">
        {Object.entries(fields[section]).map(([k, text]) => {
          const changed = source && source[k] !== item[k],
            value = String(item[k] ?? "");
          const caption = k === "value" ? text + "（" + values.pricingParameters.laborCurrency + " / 件）" : text;
          const aria = item.id ? labels[section] + " " + (i + 1) + " " + caption : caption;
          const invalid = numeric.has(k) && !!value && !/^\d+(?:\.\d+)?$/.test(value);
          return (
            <div key={k} className="pe-field" data-modified={!!changed}>
              <label>
                <span>{caption}</span>
                {k === "purchaseUnit" ? (
                  <select aria-label={aria} className="qc-control" value={value} onChange={(e) => change(k, e.target.value)}>
                    <option value="kg">千克</option>
                    <option value="meter">米</option>
                  </select>
                ) : (
                  <input
                    aria-label={aria}
                    className="qc-control"
                    inputMode={numeric.has(k) ? "decimal" : "text"}
                    value={value}
                    aria-invalid={invalid}
                    onChange={(e) => change(k, numeric.has(k) && !e.target.value ? null : e.target.value)}
                  />
                )}
              </label>
              {changed && (
                <Button
                  variant="text"
                  size="compact"
                  disabled={readOnly}
                  aria-label={aria + " 恢复报价值 " + unit(source[k])}
                  onClick={() => change(k, source[k])}
                >
                  报价 {unit(source[k])}
                  {!readOnly && " · 恢复"}
                </Button>
              )}
            </div>
          );
        })}
      </div>
    );
  }
  function restore() {
    if (!snapshot) return;
    const copy = structuredClone(edited);
    for (const k of [...sections, "labor", "pricingParameters"] as const) {
      const count = k === "labor" || k === "pricingParameters" ? 1 : copy[k].length;
      for (let i = 0; i < count; i++) {
        const current = line(copy, k, i),
          previous = sourceLine(snapshot, k, current);
        if (!previous) {
          report("成本行已变化，请按现有方案逐项复核。");
          return;
        }
        for (const key of Object.keys(fields[k])) current[key] = previous[key];
      }
    }
    set(copy);
    show("");
    report("");
  }
  const sameStructure =
    snapshot &&
    snapshot.pricingParameters.laborCurrency === edited.pricingParameters.laborCurrency &&
    sections.every((k) => snapshot[k].length === edited[k].length);
  return (
    <>
      <Modal
        open
        title="成本明细"
        description={title}
        onClose={close}
        closeDisabled={busy}
        className="pe-dialog"
        footer={
          <>
            <span className="pe-sum">估算 {yuan(metrics.total)}</span>
            <Button variant="secondary" disabled={busy} onClick={close}>
              {dirty ? "取消" : "关闭"}
            </Button>
            {writable &&
              (snapshot ? (
                <Button disabled={!sameStructure} onClick={restore}>
                  带入当前草稿
                </Button>
              ) : (
                <Button disabled={!canSave} onClick={() => void save()}>
                  {busy ? "保存中…" : "保存本方案"}
                </Button>
              ))}
          </>
        }
      >
        <div className="pe-picker">
          <select
            className="qc-control"
            aria-label="成本版本"
            disabled={busy}
            value={past}
            onChange={(e) => show(e.target.value)}
          >
            <option value="">当前估算 · {data.estimateVersion ? "第 " + data.estimateVersion + " 版" : "按报价带入"}</option>
            {data.atConfirmation && <option value="confirmed">确认时估算</option>}
            {data.history.map((h) => (
              <option key={h.estimateVersion} value={h.estimateVersion}>
                第 {h.estimateVersion} 版 · {new Date(h.createdAt).toLocaleString("zh-CN")}
              </option>
            ))}
          </select>
          {writable && !snapshot && (
            <Button
              variant="text"
              disabled={busy}
              onClick={() => {
                if (!window.confirm("用此方案的报价值替换当前成本草稿？保存前不会改动已留档的估算。")) return;
                set(data.source);
                adopt(true);
                report("");
              }}
            >
              重新带入报价
            </Button>
          )}
        </div>
        <div className="pe-totals">
          <span>
            估算总成本（含加成）<b>{yuan(metrics.total)}</b>
          </span>
          {raw != null && !snapshot && (
            <span>
              单件差额
              <b data-loss={gap != null && gap < 0}>
                {gap != null && gap > 0 ? "+" : ""}
                {yuan(gap)}
              </b>
            </span>
          )}
          {g.rows?.[0]?.confirmed != null && !snapshot && (
            <span>
              确认时估算<b>{data.atConfirmation ? yuan(frozen) : "未留存"}</b>
            </span>
          )}
          {values.pricingParameters.laborCurrency === "USD" && (
            <span>
              USD/CNY<b>{rate ?? "—"}</b>
            </span>
          )}
        </div>
        {stale ? (
          <p role="alert">报价或估算已变化。请关闭窗口刷新后再编辑。</p>
        ) : !snapshot && currencyChanged ? (
          <p role="alert">工价币种已变化，请重新带入报价并复核。</p>
        ) : (
          !snapshot &&
          data.sourceChanged &&
          !useSource && <p role="status">报价用料或工价已变动。已保留原估算，可逐项恢复报价值或重新带入报价。</p>
        )}
        {!valid && <p role="alert">请输入非负数字，小数点后需要填写数字。</p>}
        {error && <p role="alert">{error}</p>}
        <fieldset disabled={readOnly} className="qc-readonly-fieldset">
          {sections.map((k) => (
            <section key={k}>
              <h3>
                {labels[k]}
                <b>{yuan(k === "fabrics" ? metrics.fabric : k === "trims" ? metrics.trim : metrics.other)}</b>
              </h3>
              {values[k].map((row, i) => (
                <details key={row.id} open={values[k].length === 1}>
                  <summary>
                    {row.name || labels[k] + " " + (i + 1)}
                    <span>{subtotal(values, k, i)}</span>
                  </summary>
                  {inputs(k, i)}
                </details>
              ))}
            </section>
          ))}
          <section>
            <h3>
              工价与加成<b>折合工价 {yuan(metrics.laborCny)}</b>
            </h3>
            <div className="pe-labor">
              {inputs("labor")}
              {inputs("pricingParameters")}
            </div>
          </section>
        </fieldset>
      </Modal>
      {exit && (
        <Modal
          open
          title="保留本方案的成本修改？"
          description={title}
          onClose={() => requestExit(false)}
          footer={
            <>
              <Button variant="text" onClick={() => requestExit(false)}>
                继续编辑
              </Button>
              <Button variant="secondary" onClick={onClose}>
                放弃修改
              </Button>
              <Button disabled={!canSave} onClick={() => void save()}>
                保存本方案
              </Button>
            </>
          }
        >
          放弃后，本次未保存的估算修改将丢失。
        </Modal>
      )}
    </>
  );
}
