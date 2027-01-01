"use client";
import { useEffect, useRef, useState } from "react";
import { Button, Modal } from "@/components/foundation";
import { Loading, message, send, useLedger } from "@/features/quote-center/components/fx-ledger/shared";
import type { QuotePriceGroup } from "@/features/quote-center/model/quote-price-summary";
import {
  planEstimateMetrics,
  type PlanEstimateDetail,
  type PlanEstimateInputs,
} from "@/features/quote-center/model/plan-estimate";
import {
  costLineAmount,
  fabricConsumption,
  fabricCostAmount,
  USD_LABOR_RMB_CONVERSION_FACTOR,
} from "@/features/quote-center/model/quote-calculations";
import { projectForBrowser } from "@/features/quote-center/model/exact-decimal-view";
import type { FabricCostLine, TrimCostLine } from "@/features/quote-center/model/quote-view-model";
import { downloadPlanEstimate } from "@/features/quote-center/server/customer-export-client";
import { unitGap } from "./price-selection";
import "./plan-estimate-dialog.css";

type Props = {
  group: Pick<
    QuotePriceGroup,
    "quoteId" | "revisionId" | "priceVersionId" | "shortName" | "revision" | "revisionShortName"
  > &
    Partial<Pick<QuotePriceGroup, "rows" | "estimateVersion" | "conflict">>;
  version: number;
  edit?: boolean;
  focusField?: string;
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
function costItem(v: PlanEstimateInputs, k: Section, i: number) {
  const missing = { usage: "—", amount: "—" };
  try {
    if (k === "otherCosts")
      return { usage: "", amount: yuan(v.otherCosts[i].amount == null ? null : Number(v.otherCosts[i].amount)) };
    if (k === "trims") {
      const item = projectForBrowser(v.trims[i]) as TrimCostLine;
      return {
        usage: item.usage == null ? "—" : [item.usage, item.unit].filter((x) => x !== "").join(" "),
        amount: yuan(item.usage == null || item.unitPrice == null ? null : costLineAmount(item)),
      };
    }
    const item = projectForBrowser(v.fabrics[i]) as FabricCostLine;
    if (item.segmentLengthCm == null || (item.purchaseUnit === "kg" && (item.gsm == null || item.netWidthCm == null)))
      return missing;
    return {
      usage: fabricConsumption(item) + (item.purchaseUnit === "kg" ? " kg" : " m"),
      amount: yuan(item.unitPrice == null ? null : fabricCostAmount(item)),
    };
  } catch {
    return missing;
  }
}

function subtotal(v: PlanEstimateInputs, k: Section, i: number) {
  const item = costItem(v, k, i);
  return k === "fabrics" && item.usage !== "—" ? item.usage + " / 件　" + item.amount : item.amount;
}

// An equal rounded total does not imply equal inputs. Compare the visible cost
// fields in a stable order, using the rate of this price rather than a preset.
function estimateKey(v: PlanEstimateInputs, rate = v.pricingParameters.usdCnyRate) {
  function inputs(k: Key, i = 0) {
    const row = line(v, k, i);
    return Object.keys(fields[k]).map((name) => row[name]);
  }
  return JSON.stringify([
    ...sections.map((k) => v[k].map((_, i) => inputs(k, i))),
    inputs("labor"),
    inputs("pricingParameters"),
    v.pricingParameters.laborCurrency,
    v.pricingParameters.laborCurrency === "USD" && rate != null ? Number(rate) : null,
  ]);
}

function confirmationDiffers(data: PlanEstimateDetail) {
  return !!data.atConfirmation && estimateKey(data.atConfirmation) !== estimateKey(data.values, data.rate);
}

function versions(data: PlanEstimateDetail) {
  const confirmed = data.atConfirmation;
  // Keep a previous review visible if its own exchange rate differed at confirmation.
  const history = data.history.filter(
    (h) => !confirmed || h.estimateVersion !== data.confirmationVersion || estimateKey(h.values) !== estimateKey(confirmed),
  );
  return [
    { id: "", label: "当前成本", values: data.values },
    ...(confirmed && confirmationDiffers(data) ? [{ id: "confirmed", label: "确认时成本", values: confirmed }] : []),
    ...history.map((h) => ({
      id: String(h.estimateVersion),
      label: "第 " + h.estimateVersion + " 版 · " + new Date(h.createdAt).toLocaleString("zh-CN"),
      values: h.values,
    })),
  ];
}

type DetailProps = Props & { data: PlanEstimateDetail; title: string };
const measure = (x: string | null, suffix: string) => (x == null ? null : x + suffix);

// Display at least two decimal places without rounding off purchased unit prices.
function unitPrice(value: string | null, currency = "¥") {
  if (value == null) return "—";
  const [whole, fraction = ""] = value.split(".");
  return currency + whole + "." + fraction.padEnd(2, "0");
}

export function CostTable({
  values,
  rate,
  metrics,
}: {
  values: PlanEstimateInputs;
  rate: string | null;
  metrics: ReturnType<typeof planEstimateMetrics>;
}) {
  const usd = values.pricingParameters.laborCurrency === "USD";
  const labor = unitPrice(values.labor.value, usd ? "$" : "¥");
  const preMarkup =
    metrics.total == null
      ? null
      : (metrics.fabric ?? 0) + (metrics.trim ?? 0) + (metrics.other ?? 0) + (metrics.laborCny ?? 0);
  const markup = values.pricingParameters.markupRate;
  return (
    <>
      {(values.fabrics.length > 0 || values.trims.length > 0) && (
        <table className="pe-lines pe-materials" aria-label="面辅料成本">
          <thead>
            <tr>
              <th scope="col">面辅料</th>
              <th scope="col">单件用量</th>
              <th scope="col">损耗率</th>
              <th scope="col">单价</th>
              <th scope="col">单件成本</th>
            </tr>
          </thead>
          <tbody>
            {(["fabrics", "trims"] as const).map((k) =>
              values[k].map((item, i) => {
                const { usage, amount } = costItem(values, k, i);
                const fabric = "purchaseUnit" in item;
                const details = [fabric ? item.composition : item.specification, item.supplier].filter(Boolean);
                return (
                  <tr key={k + item.id}>
                    <th scope="row">
                      <span className="pe-category">{labels[k]}</span>
                      {item.name || "—"}
                      {details.length > 0 && <small>{details.join(" · ")}</small>}
                      {fabric && (
                        <small className="pe-specifications">
                          {item.segmentLengthCm != null && <span>段长 {item.segmentLengthCm} cm</span>}
                          {item.netWidthCm != null && <span>净幅 {item.netWidthCm} cm</span>}
                          {item.gsm != null && <span>{item.gsm} g/㎡</span>}
                        </small>
                      )}
                    </th>
                    <td data-label={fabric ? "单耗" : "用量"}>
                      {usage}
                      {fabric && Number(item.lossRate) > 0 && <small>含损耗</small>}
                    </td>
                    <td data-label="损耗率">{measure(item.lossRate, "%") ?? "—"}</td>
                    <td data-label="单价">{unitPrice(item.unitPrice)}</td>
                    <td>{amount}</td>
                  </tr>
                );
              }),
            )}
          </tbody>
        </table>
      )}
      <table className="pe-lines pe-fees" aria-label="加工与费用">
        <thead>
          <tr>
            <th scope="col">加工与费用</th>
            <th scope="col">计算依据</th>
            <th scope="col">单件成本</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">
              <span className="pe-category">工价</span>
              {values.labor.description || (usd ? "美元工价" : "人民币工价")}
            </th>
            <td>{usd ? labor + " × " + (rate ?? "—") + " × " + USD_LABOR_RMB_CONVERSION_FACTOR : "人民币 / 件"}</td>
            <td>{yuan(metrics.laborCny)}</td>
          </tr>
          {values.otherCosts.map((item, i) => (
            <tr key={item.id}>
              <th scope="row">
                <span className="pe-category">其他</span>
                {item.name || "费用 " + (i + 1)}
              </th>
              <td>{item.specification}</td>
              <td>{costItem(values, "otherCosts", i).amount}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">成本加成</th>
            <td>
              {yuan(preMarkup)} × {measure(markup, "%") ?? "—"}
            </td>
            <td>{yuan(preMarkup == null || markup == null ? null : (preMarkup * Number(markup)) / 100)}</td>
          </tr>
        </tfoot>
      </table>
    </>
  );
}

function CostView({ data, title, group, version, onClose }: DetailProps) {
  const [choice, choose] = useState("");
  const [busy, downloading] = useState(false);
  const [error, report] = useState("");
  const choices = versions(data);
  const selected = choices.find((v) => v.id === choice) ?? choices[0];
  const { values, id } = selected;
  const rate = id ? values.pricingParameters.usdCnyRate : data.rate;
  const metrics = planEstimateMetrics(values, rate);
  const current = !id;
  const stale =
    version !== data.version || (group.estimateVersion != null && data.estimateVersion !== group.estimateVersion);
  const row = group.rows?.[0];
  const showPrices = !stale && !group.conflict && (current || id === "confirmed") && row?.confirmed !== undefined;
  const gap = showPrices ? unitGap(row.confirmed, metrics.total) : null;
  async function download() {
    if (busy || !data.canExport || stale) return;
    downloading(true);
    report("");
    try {
      await downloadPlanEstimate(data, !id ? "current" : id === "confirmed" ? "confirmed" : Number(id));
    } catch (e) {
      report(message(e));
    } finally {
      downloading(false);
    }
  }
  return (
    <Modal
      open
      title="成本明细"
      description={title}
      className="pe-dialog pe-view"
      onClose={onClose}
      closeDisabled={busy}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            关闭
          </Button>
          {data.canExport && (
            <Button disabled={busy || stale} onClick={() => void download()}>
              {busy ? "正在导出…" : "导出 Excel"}
            </Button>
          )}
        </>
      }
    >
      {choices.length > 1 && (
        <div className="pe-picker">
          <select
            className="qc-control"
            aria-label="成本版本"
            disabled={busy}
            value={id}
            onChange={(e) => {
              choose(e.target.value);
              report("");
            }}
          >
            {choices.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="pe-totals">
        <span>
          成本价（含加成）<b>{metrics.total === null ? "待补" : yuan(metrics.total)}</b>
          {current && metrics.total !== null && row?.costNeedsReview && <small>未复核</small>}
        </span>
        {showPrices && row.quoted !== undefined && (
          <span>
            报价<b>{row.quoted == null ? "—" : yuan(Number(row.quoted))}</b>
          </span>
        )}
        {showPrices && (
          <span>
            确认价<b>{row.confirmed == null ? "—" : yuan(Number(row.confirmed))}</b>
          </span>
        )}
        {showPrices && (
          <span>
            单件差额
            <b data-tone={gap == null || gap === 0 ? undefined : gap > 0 ? "gain" : "loss"}>
              {gap == null || gap === 0 ? "" : gap > 0 ? "+" : "−"}
              {yuan(gap == null ? null : Math.abs(gap))}
            </b>
          </span>
        )}
        {values.pricingParameters.laborCurrency === "USD" && (
          <span>
            USD/CNY<b>{rate ?? "—"}</b>
          </span>
        )}
      </div>
      {stale ? (
        <p role="alert">报价或成本已变化，请刷新后查看。</p>
      ) : (
        current && data.sourceChanged && <p role="status">报价来源已变更，保留上次复核的成本。</p>
      )}
      {current && showPrices && row.confirmed != null && data.atConfirmation === null && <p role="status">确认时成本未留存</p>}
      <CostTable values={values} rate={rate} metrics={metrics} />
      {error && <p role="alert">{error}</p>}
    </Modal>
  );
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
  const Panel = props.edit && request.value.canEdit ? Editor : CostView;
  return <Panel {...props} data={request.value} title={title} />;
}

function Editor({ data, title, group: g, version, onClose, onSaved, focusField }: DetailProps) {
  const target = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focusField) return;
    const frame = requestAnimationFrame(() => {
      target.current?.scrollIntoView({ block: "center" });
      target.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusField]);
  const choices = versions(data);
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
  const confirmed = !stale && !g.conflict ? g.rows?.[0]?.confirmed : undefined;
  const gap = unitGap(confirmed, metrics.total);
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
          const focus = section === "labor" ? k === "value" && focusField === "labor.required"
            : focusField === (section === "fabrics" ? "fabric" : section === "trims" ? "trim" : "other") + "." + item.id + "." + k + ".required";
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
                    aria-label={aria} ref={focus ? target : undefined}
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
        title="配置成本"
        description={title}
        onClose={close}
        closeDisabled={busy}
        className="pe-dialog"
        footer={
          <>
            <span className="pe-sum">成本价 {yuan(metrics.total)}</span>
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
          {choices.length > 1 ? (
            <select
              className="qc-control"
              aria-label="成本版本"
              disabled={busy}
              value={past}
              onChange={(e) => show(e.target.value)}
            >
              {choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          ) : (
            <span>{data.manuallyReviewed ? "人工复核" : "报价自动带入"}</span>
          )}
          {writable && !snapshot && (
            <Button
              variant="text"
              disabled={busy}
              onClick={() => {
                if (!window.confirm("用此方案的报价明细替换当前成本草稿？保存前不会改动已留档的成本。")) return;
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
            成本价（含加成）<b>{metrics.total === null ? "待补" : yuan(metrics.total)}</b>
          </span>
          {confirmed !== undefined && !snapshot && (
            <span>
              {dirty ? "试算差额" : "单件差额"}
              <b data-loss={gap != null && gap < 0}>
                {gap != null && gap > 0 ? "+" : ""}
                {yuan(gap)}
              </b>
            </span>
          )}
          {confirmed != null && !snapshot && (dirty || confirmationDiffers(data) || !data.atConfirmation) && (
            <span>
              确认时成本价<b>{data.atConfirmation ? yuan(frozen) : "未留存"}</b>
            </span>
          )}
          {values.pricingParameters.laborCurrency === "USD" && (
            <span>
              USD/CNY<b>{rate ?? "—"}</b>
            </span>
          )}
        </div>
        {stale ? (
          <p role="alert">报价或成本已变化。请关闭窗口刷新后再编辑。</p>
        ) : !snapshot && currencyChanged ? (
          <p role="alert">工价币种已变化，请重新带入报价并复核。</p>
        ) : (
          !snapshot &&
          data.sourceChanged &&
          !useSource && <p role="status">报价用料或工价已变动。已保留原成本，可逐项恢复报价值或重新带入报价。</p>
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
                <details key={row.id} open={values[k].length === 1 || !!focusField?.includes("." + row.id + ".")}>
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
          放弃后，本次未保存的成本修改将丢失。
        </Modal>
      )}
    </>
  );
}
