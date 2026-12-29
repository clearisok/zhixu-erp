"use client";

import { useEffect, useState } from "react";
import { useProtectedRouter } from "@/components/foundation/server-navigation-protection";
import { confirmationDestination, useConfirmationReview } from "@/features/quote-center/components/confirmation-readiness";
import { Button, FormItem, Modal } from "@/components/foundation";
import { confirmedCommercialTermsServerClient as commercial } from "@/features/confirmed-commercial-terms/client";
import type { ConfirmedCommercialTermsClientDto } from "@/features/confirmed-commercial-terms/model";
import { useServerSession } from "@/features/server-auth";
import { Loading, call, money, send, useLedger } from "@/features/quote-center/components/fx-ledger/shared";
import { QuoteShortLabelInput } from "@/features/quote-center/components/quote-short-label-input";
import {
  difference,
  shanghaiToday,
  sourceKey,
  validDay,
  type FxDraft,
  type FxPreviewV5,
  type FxSource,
  type PlanAdjustmentBasis,
} from "@/features/quote-center/model/fx-ledger";
import { planEstimateMetrics } from "@/features/quote-center/model/plan-estimate";
import type { QuotePriceGroup } from "@/features/quote-center/model/quote-price-summary";
import { normalizeShortLabel } from "@/features/quote-center/model/quote-short-label";
import { quoteServerClient, type QuoteServerListItem } from "@/features/quote-center/server/quote-server-client";
import { unitGap } from "./price-selection";
import "./price-actions.css";

type Props = {
  group: QuotePriceGroup;
  groups: QuotePriceGroup[];
  version: number;
  quote: QuoteServerListItem;
  action: "confirm" | "trial" | "pending";
  onSaved: (notice: string) => void;
  onClose: () => void;
};
type ConfirmationProps = Pick<Props, "group" | "version" | "onClose" | "onSaved"> & { style: string };

const priceAccess = [
  "quote.view",
  "quote.cost.view",
  "quote.confirm",
  "commercial.sale.view",
  "commercial.sale.edit",
  "commercial.labor.view",
];
const publishAccess = [...priceAccess, "quote.edit", "quote.settings.edit", "quote.revision.update", "settings.brand.edit"];
export function canConfirmPlan(g: QuotePriceGroup, permissions: readonly string[]) {
  return (
    g.current &&
    !g.conflict &&
    g.rows[0]?.confirmed === null &&
    [...priceAccess, "commercial.labor.edit"].every((p) => permissions.includes(p))
  );
}
export function canAdjustPlan(g: QuotePriceGroup, permissions: readonly string[]) {
  const first = g.rows[0];
  return (
    g.current &&
    !g.conflict &&
    first?.confirmed != null &&
    first.labor != null &&
    (first.currency === "CNY" || Number(first.rate) > 0) &&
    publishAccess.every((p) => permissions.includes(p))
  );
}
function source({ quoteId, revisionId, priceVersionId }: FxSource) {
  return { quoteId, revisionId, priceVersionId };
}
const validAmount = (value: string) => /^\d{1,12}(?:\.\d{1,2})?$/.test(value);
const validRate = (value: string) => /^\d{1,3}(?:\.\d{1,6})?$/.test(value) && Number(value) > 0;
const displayMoney = (n: string | number) =>
  Number(n).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const yuan = (n?: string | number | null) => (n == null ? "—" : "¥" + displayMoney(n));
const signed = (n: number) => (n < 0 ? "−" : n > 0 ? "+" : "") + yuan(Math.abs(n));
const evidenceOk = (s: string) => !!s.trim() && !/[\u0000-\u001f]|^(data:|javascript:)/i.test(s.trim());
function caption(g: QuotePriceGroup, style: string) {
  return [
    style,
    g.revisionShortName || g.revision,
    g.shortName,
    g.quantity != null ? Number(g.quantity).toLocaleString("zh-CN") + " 件" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
function errorText(error: unknown) {
  const code = (error as { code?: string })?.code;
  if (code === "quote_confirmation_incomplete") return "请先在报价明细补全品牌、业务员、款式、数量和用料。";
  if (code === "confirmation_review_required" || code === "confirmation_cost_incomplete" || code === "confirmation_exception_denied")
    return error instanceof Error ? error.message : "请重新检查整版成本和报价。";
  if ((error as { status?: number })?.status === 409) return "报价或确认依据已变化，请关闭后重新读取。";
  if (error instanceof Error && /[\u4e00-\u9fff]/.test(error.message)) return error.message;
  return "操作结果待核实，请重新读取报价后再试。";
}

type FieldProps = {
  label: string;
  value: string;
  change: (text: string) => void;
  kind?: "date" | "text" | "amount" | "rate" | "labor";
  required?: boolean;
  readOnly?: boolean;
  min?: string;
  maxLength?: number;
};
function Field({ label, value, change, kind = "text", required, readOnly, min, maxLength = 256 }: FieldProps) {
  const numeric = kind !== "text" && kind !== "date";
  return (
    <FormItem label={label} required={required}>
      <input
        className="qc-control"
        aria-label={label}
        value={value}
        type={numeric ? "number" : kind}
        step={kind === "rate" ? "0.000001" : kind === "labor" ? "any" : numeric ? "0.01" : undefined}
        min={min ?? (numeric ? "0" : undefined)}
        maxLength={maxLength}
        required={required}
        readOnly={readOnly}
        onChange={(e) => change(e.target.value)}
      />
    </FormItem>
  );
}

function ConfirmForm(props: ConfirmationProps & { terms: ConfirmedCommercialTermsClientDto }) {
  const { terms, group: g, version, onClose, onSaved } = props,
    row = g.rows[0];
  const [sale, setSale] = useState(terms.current?.customerConfirmedPrice ?? row.quoted ?? "");
  const [labor, setLabor] = useState(terms.current?.confirmedLaborPrice ?? row.labor ?? "");
  const [date, setDate] = useState(shanghaiToday);
  const [evidence, setEvidence] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useProtectedRouter();
  const review = useConfirmationReview(source(g), version, true, busy,
    issue => router.push(confirmationDestination(g, issue)), g.estimateVersion);
  const valid = review.ready && validAmount(sale) && /^\d{1,12}(?:\.\d{1,12})?$/.test(labor) && validDay(date);
  const gap = validAmount(sale) ? unitGap(sale, row.estimateTotal) : null;
  const diff = validAmount(sale) && row.quoted != null ? Number(difference(sale, row.quoted)) : null;
  const changedCurrency = terms.current?.laborCurrency && terms.current.laborCurrency !== row.currency;
  const complete = terms.current?.customerConfirmedPrice != null && terms.current?.confirmedLaborPrice != null;
  async function confirm() {
    if (!valid || !evidenceOk(evidence) || busy || changedCurrency || complete) return;
    setBusy(true);
    setError("");
    try {
      const evidenceFields = {
        businessDate: date,
        confirmationEvidence: evidence.trim(),
        ...review.fields,
      };
      if (terms.linkage === "linked") {
        const input = {
          ...evidenceFields,
          expectedQuoteVersion: version,
          expectedVersion: terms.current?.version ?? 0,
          customerConfirmedPrice: sale.replace(/^0+(?=\d)/, ""),
          confirmedLaborPrice: labor.replace(/^0+(?=\d)/, ""),
          laborCurrency: row.currency,
        };
        const result = await commercial.updateByQuote(g.quoteId, g.revisionId, g.priceVersionId, input);
        if (result.verifiedQuoteVersion !== version) throw new Error("共享条款版本需核对，请重新读取。");
      } else {
        await quoteServerClient.confirmationWorkflow(g.quoteId, {
          action: "confirmation.save",
          expectedVersion: version,
          revisionId: g.revisionId,
          priceVersionId: g.priceVersionId,
          confirmedLaborPrice: labor,
          confirmedGarmentPrice: sale,
          note: "",
          ...evidenceFields,
        });
      }
      onSaved(g.shortName + " 已确认 " + yuan(sale) + (gap === null ? "" : " · 单件差额 " + signed(gap)));
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      title="确认价格"
      description={caption(g, props.style)}
      className="qp-action"
      onClose={onClose}
      closeDisabled={busy}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            取消
          </Button>
          <Button onClick={confirm} disabled={busy || !valid || !evidenceOk(evidence) || !!changedCurrency || complete}>
            {busy ? "正在留档…" : "确认并留档"}
          </Button>
        </>
      }
    >
      <div className="qp-facts">
        {row.estimateTotal !== undefined && (
          <div>
            成本价<b>{row.estimateTotal === null ? "待补" : yuan(row.estimateTotal)}</b>
          </div>
        )}
        <div>
          报价<b>{yuan(row.quoted)}</b>
        </div>
        <div>
          报价工价 / 件<b>{row.labor == null ? "—" : (row.currency === "USD" ? "$" : "¥") + displayMoney(row.labor)}</b>
        </div>
      </div>
      {review.panel}
      <fieldset disabled={busy}>
        <div className="qp-pair">
          <Field label="客户确认价（¥ / 件）" value={sale} change={setSale} kind="amount" required />
          <Field label={"确认工价（" + row.currency + " / 件）"} value={labor} change={setLabor} kind="labor" required />
          <Field label="确认日期" value={date} change={setDate} kind="date" required />
          <Field label="确认依据" value={evidence} change={setEvidence} required />
        </div>
      </fieldset>
      {gap != null && (
        <div className="qp-impact" role="status" data-loss={gap < 0}>
          <div>
            <b>试算差额{gap < 0 && " · 确认价低于成本价"}</b>
            {diff != null && <small>相对报价 {diff === 0 ? "不变" : signed(diff)}</small>}
          </div>
          <strong>{signed(gap)}</strong>
        </div>
      )}
      <p>
        {terms.linkage === "linked"
          ? "将更新本方案共享确认条款，既有订单成交价保持不变。"
          : "只确认「" + g.shortName + "」，保留原报价和确认时的成本价。"}
      </p>
      {review.ready && (!valid || (!!evidence.trim() && !evidenceOk(evidence))) && (
        <p role="alert">请核对日期、确认依据和金额。客户确认价最多两位小数。</p>
      )}
      {changedCurrency && <p role="alert">共享条款币种已变化，请进入报价明细核对。</p>}
      {complete && <p role="alert">客户已确认，请刷新报价后查看。</p>}
      {error && <p role="alert">{error}</p>}
    </Modal>
  );
}

export function PlanConfirmation(props: ConfirmationProps) {
  const { quoteId, revisionId, priceVersionId } = props.group;
  const [terms, setTerms] = useState<ConfirmedCommercialTermsClientDto>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    commercial
      .getByQuote(quoteId, revisionId, priceVersionId)
      .then((result) => {
        if (!active) return;
        if (result.current && (result.current.laborVisibility !== "allowed" || result.current.saleVisibility !== "allowed"))
          setError("当前权限无法核对共享工价和确认价，请刷新报价。");
        else setTerms(result);
      })
      .catch(() => {
        if (active) setError("未能核实共享确认条款，请刷新报价后重试。");
      });
    return () => {
      active = false;
    };
  }, [quoteId, revisionId, priceVersionId]);
  if (!terms)
    return (
      <Modal open title="确认价格" description={caption(props.group, props.style)} onClose={props.onClose} className="qp-action">
        {error ? <p role="alert">{error}</p> : <p role="status">正在核对确认依据…</p>}
      </Modal>
    );
  return <ConfirmForm {...props} terms={terms} />;
}

function Comparison({ basis, rate, sale }: { basis: PlanAdjustmentBasis; rate: string; sale: string }) {
  const {
    option: { previous },
    values,
    currency,
  } = basis;
  const usd = currency === "USD";
  const before = values && planEstimateMetrics(values, usd ? previous.rate : null);
  const after = values && planEstimateMetrics(values, usd ? rate : null);
  const newGap = unitGap(sale, after?.total);
  function row(label: string, from?: string | number | null, to?: string | number | null, fx = false) {
    const format = (v?: string | number | null) =>
      v == null ? "—" : fx ? money(v) : Number(v) < 0 ? signed(Number(v)) : yuan(v);
    // Show the difference of the amounts visible in the two adjacent cells.
    // Preserve the full exchange rate and the unrounded cost inputs.
    const cents = (v: string | number) => Math.round((Number(v) + 1e-9) * 100);
    const change =
      from == null || to == null
        ? null
        : fx
          ? Number(difference(String(to), String(from)))
          : (cents(to) - cents(from)) / 100;
    const sign = change != null && change > 0 ? "+" : "";
    return (
      <tr>
        <td>{label}</td>
        <td>{format(from)}</td>
        <td>
          <b>{format(to)}</b>
        </td>
        <td>{change == null ? "—" : change === 0 ? "不变" : fx ? sign + money(change) : signed(change)}</td>
      </tr>
    );
  }
  return (
    <>
      <div className="qp-compare" aria-live="polite">
        <table aria-label="调价前后对比">
          <thead>
            <tr>
              {["每件", "调整前", "调整后", "变化"].map((x) => (
                <th key={x} scope="col">
                  {x}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {usd && row("汇率", previous.rate, rate, true)}
            {row("确认价", previous.confirmed, sale)}
            {values && row("折合工价", before?.laborCny, after?.laborCny)}
            {values && row("成本价", before?.total, after?.total)}
            {values && row("试算差额", unitGap(previous.confirmed, before?.total), newGap)}
          </tbody>
        </table>
      </div>
      {values && newGap === null && <p>成本价待补，暂不计算试算差额。</p>}
      {newGap !== null && newGap < 0 && <p role="alert">调价后每件低于成本价 {yuan(-newGap)}。</p>}
    </>
  );
}

function nextMonth(start: string | null) {
  const today = shanghaiToday();
  const d = new Date((start && start > today ? start : today) + "T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() + 1, 1);
  return d.toISOString().slice(0, 10);
}

type AdjustProps = Props & { basis: PlanAdjustmentBasis; changeGroup: (id: string) => void };
function AdjustmentForm(props: AdjustProps) {
  const { basis, group, groups, onClose, onSaved, changeGroup } = props;
  const { option: o, currency, draft, estimateVersion } = basis;
  const previous = o.previous,
    pending = draft?.lines[0];
  const domestic = currency === "CNY";
  const baseRate = domestic ? "1" : previous.rate;
  const [fx, setFx] = useState(!domestic && (!draft || Number(draft.rate) !== Number(baseRate)));
  const [id] = useState(() => draft?.id ?? crypto.randomUUID());
  const [rate, setRate] = useState(draft?.rate ?? baseRate);
  const [sale, setSale] = useState(pending?.confirmed ?? previous.confirmed);
  const [reason, setReason] = useState(draft?.shortReason ?? "");
  const [notes, setNotes] = useState(draft?.reason ?? "");
  const [start, setStart] = useState(draft?.startsOn ?? nextMonth(previous.startsOn));
  const [confirmedOn, setConfirmedOn] = useState(pending?.confirmedOn ?? shanghaiToday());
  const [evidence, setEvidence] = useState(pending?.evidence ?? "");
  const [review, setReview] = useState(!!draft);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [composing, setComposing] = useState(false);
  const actualRate = fx ? rate : baseRate;
  const valid = validAmount(sale) && validRate(actualRate);
  const sameRate = valid && difference(actualRate, baseRate) === "0";
  const changed = valid && (fx ? !sameRate : difference(sale, previous.confirmed) !== "0");
  const dateOK = validDay(start) && (!previous.startsOn || start >= previous.startsOn) && validDay(confirmedOn);
  const stale = pending && (pending.previousId !== previous.id || pending.originHash !== o.originHash);
  const canSave =
    !busy &&
    !basis.readOnly &&
    !stale &&
    !composing &&
    changed &&
    dateOK &&
    !!normalizeShortLabel(reason) &&
    (!evidence.trim() || evidenceOk(evidence));
  function startReview() {
    if (!changed) return;
    if (!reason) setReason(fx ? (Number(rate) > Number(baseRate) ? "汇率上调" : "汇率下调") : "客户议价");
    setReview(true);
    setError("");
  }
  async function submit(mode: "hold" | "apply" | "discard") {
    if (busy || basis.readOnly || (mode !== "discard" && !canSave) || (mode === "apply" && !evidenceOk(evidence))) return;
    setBusy(true);
    setError("");
    try {
      const requestId = crypto.randomUUID(),
        ref = source(group);
      if (mode === "discard") {
        await send("planAdjustmentDiscard", { ...ref, draftId: id, version: draft?.version }, requestId);
        onSaved(group.shortName + " 已撤销暂存，保留原确认价 " + yuan(previous.confirmed));
        return;
      }
      const input: FxDraft = {
        id,
        version: draft?.version ?? 0,
        rate: actualRate,
        startsOn: start,
        shortReason: reason,
        reason: notes.trim(),
        lines: [
          {
            ...ref,
            version: o.version,
            brandVersion: o.brandVersion,
            originHash: o.originHash,
            previousId: previous.id,
            delta: "0",
            confirmed: sale,
            confirmedOn,
            evidence: evidence.trim(),
            ack: mode === "apply",
          },
        ],
      };
      const payload = { draft: input, estimateVersion };
      if (mode === "hold") {
        await send("planAdjustmentSave", payload, requestId);
        onSaved(group.shortName + " 已暂存调价 · 仍按 " + yuan(previous.confirmed) + " 展示");
        return;
      }

      // Revalidate the exact version and every editable field the user just
      // reviewed. The server repeats the preview under lock before publishing.
      const preview = await call<FxPreviewV5>("planAdjustmentPreview", payload);
      const [change] = preview.changes;
      if (
        preview.changes.length !== 1 ||
        preview.orders.length ||
        preview.brands.length ||
        sourceKey(change) !== sourceKey(group) ||
        change.before.id !== previous.id ||
        change.after.startsOn !== start ||
        difference(change.after.confirmed, sale) !== "0" ||
        (!domestic && difference(change.after.rate, actualRate) !== "0") ||
        difference(change.after.quoted, previous.quoted) !== "0"
      )
        throw new Error("调价依据已变化，请重新读取后再试。");
      await send("planAdjustmentPublish", { ...payload, fingerprint: preview.fingerprint }, requestId);
      onSaved(group.shortName + " 调价已留档 · " + start + " 起 " + yuan(previous.confirmed) + " → " + yuan(sale));
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      className="qp-action"
      title={review ? (draft ? "确认调价" : "发起调价") : "调价试算"}
      description={caption(props.group, props.quote.summary?.quoteStyleNo || props.quote.quoteCode)}
      onClose={onClose}
      closeDisabled={busy}
      footer={
        review ? (
          <>
            {draft ? (
              <Button className="qp-left" variant="text" disabled={busy || basis.readOnly} onClick={() => submit("discard")}>
                撤销暂存
              </Button>
            ) : (
              <Button className="qp-left" variant="text" disabled={busy} onClick={() => setReview(false)}>
                返回试算
              </Button>
            )}
            <Button variant="secondary" disabled={!canSave} onClick={() => submit("hold")}>
              暂存待确认
            </Button>
            <Button disabled={!canSave || !evidenceOk(evidence)} onClick={() => submit("apply")}>
              确认调价
            </Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>
              取消
            </Button>
            <Button disabled={!changed || basis.readOnly} onClick={startReview}>
              发起调价
            </Button>
          </>
        )
      }
    >
      <fieldset disabled={busy}>
        {review ? (
          <div className="qp-pair">
            <QuoteShortLabelInput label="调价原因" value={reason} onChange={setReason} onComposingChange={setComposing} />
            <Field
              label="适用交期起始日"
              value={start}
              change={setStart}
              kind="date"
              min={previous.startsOn || undefined}
              required
            />
          </div>
        ) : (
          <>
            <div className="qp-plan">
              {groups.length > 1 ? (
                <select
                  className="qc-control"
                  value={group.priceVersionId}
                  aria-label="试算方案"
                  onChange={(e) => changeGroup(e.target.value)}
                >
                  {groups.map((g) => (
                    <option key={g.priceVersionId} value={g.priceVersionId}>
                      {g.shortName}
                    </option>
                  ))}
                </select>
              ) : (
                <b>{group.shortName}</b>
              )}
              <span>
                {previous.startsOn ? previous.startsOn + " 起" : "当前确认价"} · {yuan(previous.confirmed)}
              </span>
            </div>
            {domestic ? (
              <b>客户议价</b>
            ) : (
              <div className="qp-options" role="group" aria-label="调整类型">
                <button
                  type="button"
                  aria-pressed={fx}
                  onClick={() => {
                    setFx(true);
                    setReason("");
                  }}
                >
                  汇率变化
                </button>
                <button
                  type="button"
                  aria-pressed={!fx}
                  onClick={() => {
                    setFx(false);
                    setReason("");
                  }}
                >
                  客户议价
                </button>
              </div>
            )}
            <div className="qp-pair">
              {!domestic && (
                <Field
                  label="调整后汇率 USD/CNY"
                  value={actualRate}
                  change={setRate}
                  kind="rate"
                  readOnly={!fx}
                  required={fx}
                />
              )}
              <Field label="新客户确认价（¥ / 件）" kind="amount" value={sale} change={setSale} required />
            </div>
          </>
        )}
        {valid ? (
          <Comparison basis={basis} rate={actualRate} sale={sale} />
        ) : (
          <p role="alert">请核对汇率及确认价。价格最多两位小数，汇率须为正数，最多六位小数。</p>
        )}
        {!review ? (
          <p>
            {fx
              ? sameRate
                ? "请输入新汇率。只改确认价时请选择「客户议价」。"
                : "按新汇率折算美元工价，客户确认价可单独修改。"
              : "只调整客户确认价，成本价不变。"}
          </p>
        ) : (
          <>
            <div className="qp-pair">
              <Field label="确认日期" kind="date" value={confirmedOn} change={setConfirmedOn} required />
              <Field label="客户确认依据" value={evidence} change={setEvidence} />
            </div>
            <details open={!!draft?.reason}>
              <summary>补充说明</summary>
              <Field label="完整原因" value={notes} change={setNotes} maxLength={1000} />
            </details>
            <p>
              只为「{group.shortName}」新增价格记录，原报价 {yuan(previous.quoted)}、已有订单成交价和品牌默认汇率保持不变。
            </p>
            {!evidence.trim() && <p>确认调价需填写客户确认依据。尚未确认时可以暂存。</p>}
            {evidence.trim() && !evidenceOk(evidence) && <p role="alert">请填写有效的确认依据编号。</p>}
            {previous.startsOn && start === previous.startsOn && <p>同日起始，新档将优先适用，原档保留在历史中。</p>}
            {!dateOK && <p role="alert">请核对日期{previous.startsOn ? "，起始日不得早于 " + previous.startsOn : ""}。</p>}
            {draft && !stale && (
              <Button variant="text" onClick={() => setReview(false)}>
                返回试算
              </Button>
            )}
          </>
        )}
        {stale && <p role="alert">暂存后原确认价已变化，请撤销暂存，重新试算。</p>}
        {basis.readOnly && <p role="alert">调价写入已暂停。</p>}
        {error && <p role="alert">{error}</p>}
      </fieldset>
    </Modal>
  );
}

function Adjustment(props: Props) {
  const { permissions } = useServerSession();
  const [id, changeGroup] = useState(props.group.priceVersionId);
  const groups = props.groups.filter(
    (g) =>
      canAdjustPlan(g, permissions) &&
      (g.rows.length > 1 ||
        !props.quote.confirmationSources?.some((x) => x.priceVersionId === g.priceVersionId && x.linkage === "unknown")),
  );
  const group = groups.find((g) => g.priceVersionId === id) ?? props.group;
  const { value: basis, error, reload } = useLedger<PlanAdjustmentBasis>("planAdjustment", source(group));
  const title = props.action === "pending" ? "确认调价" : "调价试算";
  if (!basis)
    return (
      <Modal open className="qp-action" title={title} onClose={props.onClose}>
        <Loading error={error} reload={reload} />
      </Modal>
    );
  const latest = group.rows[0];
  const changed =
    sourceKey(group) !== sourceKey(basis.option) ||
    props.version !== basis.option.version ||
    latest.currency !== basis.currency ||
    latest.confirmed == null ||
    difference(latest.confirmed, basis.option.previous.confirmed) !== "0" ||
    basis.estimateVersion !== group.estimateVersion ||
    latest.id !== basis.option.previous.id ||
    (props.action === "pending" && props.group.priceVersionId === id && !basis.draft);
  if (changed)
    return (
      <Modal open className="qp-action" title={title} onClose={props.onClose}>
        <p role="alert">报价或成本已变化，请刷新工作台后重新试算。</p>
      </Modal>
    );
  return (
    <AdjustmentForm
      key={sourceKey(group)}
      {...props}
      group={group}
      groups={groups}
      basis={basis}
      changeGroup={changeGroup}
    />
  );
}

export function PriceActions(props: Props) {
  return props.action === "confirm" ? (
    <PlanConfirmation key={sourceKey(props.group)} style={props.quote.summary?.quoteStyleNo || props.quote.quoteCode} {...props} />
  ) : <Adjustment {...props} />;
}
