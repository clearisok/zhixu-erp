"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Modal } from "@/components/foundation";
import { useServerNavigationProtection } from "@/components/foundation/server-navigation-protection";
import { useServerSession } from "@/features/server-auth";
import { OrderSourceError, orderPricingRequest } from "@/features/order-center/components/order-business-source-request";
import { units } from "@/features/next-desk/model";
import {
  difference, extended, nextDeal, total,
  type FollowUpChoice, type FollowUpPreview, type FollowUpSelection, type QuoteOrder,
} from "../../model/fx-ledger";
import { money } from "./shared";
import "./follow-up-adoption.css";

type Preview = { version: number; fingerprint: string; followUp: FollowUpPreview };
type Command = {
  requestId: string;
  expectedVersion: number;
  selection: FollowUpSelection;
  fingerprint: string;
  reason: string;
};
type Line = FollowUpPreview["lines"][number];
type Props = {
  order: Pick<QuoteOrder, "id" | "number" | "version" | "quoteId">;
  revisionId: string;
  from: string;
  to: string;
  onClose: () => void;
  onSaved: () => void;
  reload: () => void;
};

const cash = (value: string | null) => value === null ? "—" : "¥" + money(value);
function Change({ value }: { value: string | null }) {
  if (value === null) return <>—</>;
  const sign = value === "0" ? "" : value.startsWith("-") ? "−" : "+";
  return <span data-change={sign}>{sign}{cash(value.replace(/^-/, ""))}</span>;
}

function previewError(error: unknown) {
  if (error instanceof OrderSourceError) {
    if (error.status === 403) return "当前账号没有采用新版价格的权限。";
    if (error.code === "order_commands_frozen") return "订单当前只读，暂不能采用新版价格。";
    if (error.code === "commercial_confirmation_required") return "订单所用的价格方案尚未全部确认。";
    if (error.code === "follow_up_negative_price") return "保留差额后成交价为负，请重新核对议价。";
    if (error.code === "follow_up_choice_required") return "请先为每个有议价的颜色选择成交价。";
    if (error.code === "follow_up_labor_required") return "请逐色选择是否保留原独立工价。";
    if (error.status === 409) return "报价、订单或计价条件已变化，请刷新后重新核对。";
  }
  return "无法核对新版价格，请刷新订单后重试。";
}

function Totals({ lines }: { lines: Line[] }) {
  const before = total(...lines.map(l => extended(l.before, l.quantity)));
  const ready = lines.every(l => l.after !== null);
  const after = ready ? total(...lines.map(l => extended(l.after!, l.quantity))) : null;
  return (
    <dl className="lv-adopt-totals" aria-live="polite">
      <div><dt>原整单金额</dt><dd>{cash(before)}</dd></div>
      <div><dt>新整单金额</dt><dd>{cash(after)}</dd></div>
      <div><dt>整单差额</dt><dd><Change value={after === null ? null : difference(after, before)} /></dd></div>
    </dl>
  );
}

function LaborLine({ line, choose, disabled, chosen }: {
  line: Line;
  chosen?: FollowUpChoice["mode"];
  choose: (choice: FollowUpChoice) => void;
  disabled: boolean;
}) {
  const { colorId, colorName, changes, labor } = line;
  const amount = (value: Line["labor"]["before"]) => value.currency + " " + money(value.price);
  const option = (mode: FollowUpChoice["mode"], label: string) => (
    <label data-selected={chosen === mode} data-disabled={mode === "new" && !labor.canReplace}>
      <input type="radio" name={"labor-" + (colorId ?? "order")} checked={chosen === mode}
        disabled={disabled || (mode === "new" && !labor.canReplace)} onChange={() => choose({ colorId, mode })} />
      {label} <b>{amount(mode === "new" ? labor.proposed : labor.before)}</b>
    </label>
  );
  return <>
    <tr className="lv-adopt-production"><td colSpan={6}>
      <dl>
        {labor.independent ? <div><dt>采用后工价</dt><dd>
          {!chosen ? "待选择" : chosen === "keep" ? amount(labor.before) + " · 保留独立工价" : amount(labor.proposed) + " · 采用新版工价"}
        </dd></div> : <div><dt>原工价</dt><dd>
          {amount(labor.before)} <span>→ 新版工价</span> {amount(labor.proposed)}
        </dd></div>}
        {changes?.map(change => <div key={change.field}>
          <dt>{change.field}</dt><dd>{change.before.join("、") || "无"} <span>→</span> {change.after.join("、") || "无"}</dd>
        </div>)}
      </dl>
    </td></tr>
    {labor.independent && <tr className="lv-adopt-decision"><td colSpan={6}>
      <div role="radiogroup" aria-label={(colorName || "整单") + "独立工价处理"}>
        <span>{labor.canReplace ? "选择本单工价" : "当前账号只能保留独立工价"}</span>
        {option("new", "采用新版工价")}
        {option("keep", "保留独立工价")}
      </div>
    </td></tr>}
  </>;
}

function PriceLine({ line, chosen, choose, disabled, laborChoice, chooseLabor }: {
  line: Line;
  chosen?: FollowUpChoice["mode"];
  choose: (choice: FollowUpChoice) => void;
  laborChoice?: FollowUpChoice["mode"];
  chooseLabor: (choice: FollowUpChoice) => void;
  disabled: boolean;
}) {
  const { colorId, colorName, basis, before, after, confirmed, quantity } = line;
  const delta = after === null ? null : difference(after, before);
  const adjustment = difference(before, basis);
  const keep = nextDeal(before, basis, confirmed);
  const color = colorName || "整单";
  function option(mode: FollowUpChoice["mode"], title: string, value: string) {
    const negative = value.startsWith("-");
    return (
      <label data-disabled={negative} data-selected={chosen === mode}>
        <input type="radio" name={"deal-" + (colorId ?? "order")} checked={chosen === mode}
          disabled={disabled || negative} onChange={() => choose({ colorId, mode })} />
        {title} <b>{negative ? "负价不可用" : cash(value)}</b>
      </label>
    );
  }
  return (
    <tbody className="lv-adopt-line">
      <tr>
        <th scope="row">{color}<small>{line.name}</small></th>
        <td data-label="数量">{units(quantity)} 件</td>
        <td data-label="原成交价">{cash(before)}</td>
        <td data-label="新成交价"><strong>{after === null ? "待选择" : cash(after)}</strong></td>
        <td data-label="单价变化"><Change value={delta} /></td>
        <td data-label="金额变化"><Change value={delta === null ? null : extended(delta, quantity)} /></td>
      </tr>
      {adjustment !== "0" && (
        <tr className="lv-adopt-decision">
          <td colSpan={6}>
            <div role="radiogroup" aria-label={color + "议价处理"}>
              <span>原确认价 {cash(basis)}　议价 <b><Change value={adjustment} /></b></span>
              {option("new", "采用确认价", confirmed)}
              {option("keep", "保留差额", keep)}
            </div>
          </td>
        </tr>
      )}
      <LaborLine line={line} chosen={laborChoice} choose={chooseLabor} disabled={disabled} />
    </tbody>
  );
}

export function FollowUpAdoption({ order, revisionId, from, to, onClose, onSaved, reload }: Props) {
  const session = useServerSession();
  const [choices, setChoices] = useState<FollowUpChoice[]>([]);
  const [laborChoices, setLaborChoices] = useState<FollowUpChoice[]>([]);
  const [review, setReview] = useState<{ selection: FollowUpSelection; preview: Preview }>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState<Command>();
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const path = "/api/v1/quotes/" + encodeURIComponent(order.quoteId) + "/orders/" + encodeURIComponent(order.id) + "/business-source";
  const selection = useMemo<FollowUpSelection>(() => ({
    kind: "quote", quoteId: order.quoteId, revisionId,
    followUp: { version: order.version, choices, ...(laborChoices.length && { laborChoices }) },
  }), [order.quoteId, order.version, revisionId, choices, laborChoices]);
  useServerNavigationProtection({ blocked: saving || !!retry, message: "订单价格更新结果待核对，请先确认提交结果。" });

  useEffect(() => {
    let active = true;
    orderPricingRequest<Preview>(path + "/preview", selection)
      .then((preview) => {
        if (!active) return;
        if (preview.version !== order.version || !preview.followUp?.lines.length || !preview.fingerprint) {
          setError("订单版本已变化，请刷新后重新核对。");
          return;
        }
        setReview({ preview, selection });
      })
      .catch(err => {
        if (active) setError(previewError(err));
      });
    return () => { active = false; };
  }, [path, selection, order.version]);

  const preview = review?.preview;
  const refreshing = review?.selection !== selection;
  const lines = preview?.followUp.lines;
  const missing = lines?.filter(l => l.after === null).length;
  const missingLabor = lines?.filter(l => l.labor.mode === null).length;
  const ready = !!preview && !refreshing && !missing && !missingLabor && !error;
  const choose = (choice: FollowUpChoice) => {
    setError("");
    setChoices(prev => [...prev.filter(c => c.colorId !== choice.colorId), choice]);
  };
  const chooseLabor = (choice: FollowUpChoice) => {
    setError("");
    setLaborChoices(prev => [...prev.filter(c => c.colorId !== choice.colorId), choice]);
  };
  async function save() {
    if (lock.current || (!retry && (!ready || !preview))) return;
    const command = retry ?? {
      selection,
      requestId: crypto.randomUUID(),
      expectedVersion: preview!.version,
      fingerprint: preview!.fingerprint,
      reason: "采用新版价格 · " + from + " → " + to,
    };
    lock.current = true;
    setSaving(true);
    setError("");
    try {
      await orderPricingRequest(path, command);
      window.dispatchEvent(new CustomEvent("order-pricing-changed", { detail: order.id }));
      onSaved();
    } catch (err) {
      if (err instanceof OrderSourceError && err.status === 401) session.invalidate();
      if (err instanceof OrderSourceError && err.status < 500) {
        setRetry(undefined);
        setError(previewError(err));
      } else {
        setRetry(command);
        setError("未收到更新结果，请重试原请求核对，避免重复采用。");
      }
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }
  return (
    <Modal open title="采用新版价格" className="lv-adopt" onClose={onClose} closeDisabled={saving}
      description={[order.number, from + " → " + to, preview?.followUp.day && "计价交期 " + preview.followUp.day].filter(Boolean).join(" · ")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>{retry ? "关闭" : "取消"}</Button>
          {error && !retry ? <Button onClick={reload}>刷新订单</Button> : (
            <Button disabled={saving || (!ready && !retry)} onClick={save}>
              {saving ? "正在更新…" : retry ? "重试原请求" : "确认采用"}
            </Button>
          )}
        </>
      }
    >
      {lines && (
        <>
          <Totals lines={lines} />
          <div className="lv-adopt-table">
            <table aria-label="逐色成交价对比">
              <thead><tr><th>颜色 / 方案</th><th>数量</th><th>原成交价</th><th>新成交价</th><th>单价变化</th><th>金额变化</th></tr></thead>
              {lines.map(l => (
                <PriceLine key={l.colorId ?? "order"} line={l} choose={choose}
                  chooseLabor={chooseLabor} laborChoice={laborChoices.find(c => c.colorId === l.colorId)?.mode}
                  chosen={choices.find(c => c.colorId === l.colorId)?.mode} disabled={saving || !!retry || !!error} />
              ))}
            </table>
          </div>
        </>
      )}
      {error ? <p role="alert">{error}</p> : (
        <p role="status">{refreshing ? "正在核对成交价…" : missing
          ? "还有 " + missing + " 项议价待选择，选完后计算整单金额。"
          : missingLabor ? "还有 " + missingLabor + " 项独立工价待选择。"
          : "确认后更新此订单的成交价、工价和生产用料依据，保留原成交记录。"}</p>
      )}
    </Modal>
  );
}
