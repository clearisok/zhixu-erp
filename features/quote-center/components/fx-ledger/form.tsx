"use client";
import { useState } from "react";
import { Button, FormItem, Modal } from "@/components/foundation";
import { Checkbox } from "@/components/foundation/checkbox";
import { suggestedReduction } from "../../model/fx";
import { normalizeShortLabel } from "../../model/quote-short-label";
import { QuoteShortLabelInput } from "../quote-short-label-input";
import {
  difference,
  shanghaiToday,
  sourceKey,
  total,
  validDay,
  type FxDraft,
  type PriceOption,
  type FxInput,
  type FxPreviewV5,
  type FxDesk,
  type FxSave,
} from "../../model/fx-ledger";
import { Facts, Grid, OrderLines, call, message, money, rate, send } from "./shared";
import { Transfer } from "./transfer";

type Props = {
  initial: FxDraft;
  options: Map<string, PriceOption>;
  brands: FxDesk["brands"];
  saved: (message: string, batch?: string) => void;
  back: () => void;
};
const validRate = (x: string) => /^\d{1,3}(?:\.\d{1,6})?$/.test(x) && Number(x) > 0;
const deltaOk = (x: string) => /^-?\d{1,9}(?:\.\d{1,2})?$/.test(x);
function before(o: PriceOption, history?: string) {
  return history && o.history?.event === history ? o.history : o.previous;
}
function suggested(o: PriceOption, target: string, history?: string) {
  return validRate(target) ? suggestedReduction(o.labor, before(o, history).rate, target) : "";
}
function initialLine(o: PriceOption, target: string, historicalEvent?: string): FxInput {
  const delta = suggested(o, target, historicalEvent);
  return {
    quoteId: o.quoteId,
    revisionId: o.revisionId,
    priceVersionId: o.priceVersionId,
    version: o.version,
    brandVersion: o.brandVersion,
    originHash: o.originHash,
    previousId: o.previous.id,
    delta,
    confirmed: "",
    confirmedOn: shanghaiToday(),
    evidence: "",
    ack: false,
    historicalEvent,
  };
}
function Preview({ data: p, selected, pick }: { data: FxPreviewV5; selected: string[]; pick: (s: string[]) => void }) {
  const available = p.orders.filter((o) => !o.reason).map((o) => o.id),
    all = available.length > 0 && available.every((id) => selected.includes(id));
  return (
    <>
      <Facts
        items={[
          ["调价原因", p.shortReason],
          ...(p.reason === p.shortReason ? [] : [["补充说明", p.reason] as [string, string]]),
        ]}
      />
      <h3>生效范围 · {p.changes.length} 个方案</h3>
      {p.excluded.length > 0 && (
        <details open>
          <summary>未勾选 · {p.excluded.length} 个方案保留在追加草稿</summary>
          <ul>
            {p.excluded.map((l) => (
              <li key={sourceKey(l)}>{l.label}</li>
            ))}
          </ul>
        </details>
      )}
      <Grid label="品牌后续全部新报价" heads={["品牌", "原默认汇率", "生效后汇率", "影响范围"]}>
        {p.brands.map((b, i) => (
          <tr key={i}>
            <td>{b.name}</td>
            <td>{rate(b.before)}</td>
            <td>{rate(b.after)}</td>
            <td>{b.enabled ? "此品牌后续全部新报价" : "保持现有默认值"}</td>
          </tr>
        ))}
      </Grid>
      <Grid
        label="本次选中的存量款"
        heads={["品牌 / 款号", "版本 / 方案", "原汇率", "新汇率", "报出价", "客人确认价", "确认日", "凭据编号"]}
      >
        {p.changes.map((l) => (
          <tr key={sourceKey(l)}>
            <td>
              {l.brand} · {l.style}
            </td>
            <td>
              {l.revision} · {l.name}
            </td>
            <td>
              {rate(l.before.rate)}
              {l.before.startsOn === l.after.startsOn && <small>同日起点替代</small>}
            </td>
            <td>{rate(l.after.rate)}</td>
            <td>{money(l.after.quoted)}</td>
            <td>{money(l.after.confirmed)}</td>
            <td>{l.after.confirmedOn}</td>
            <td>{l.evidence}</td>
          </tr>
        ))}
      </Grid>
      {!p.canAdjust ? (
        <p>仅报价和品牌生效，当前权限不能调整订单。</p>
      ) : (
        <>
          <div className="fx5-bar">
            <h3>
              整单采用 · {selected.length} / {p.orders.length}
            </h3>
            <label>
              <Checkbox
                checked={all}
                disabled={!available.length}
                onChange={(e) => pick(e.target.checked ? available : [])}
              />
              全选可执行订单
            </label>
          </div>
          {!p.orders.length && <p>没有对应订单，本次仅报价和品牌生效。</p>}
          {p.orders.map((o) => (
            <div className="fx5-order" key={o.id}>
              <Checkbox
                aria-label={"采用 " + o.number}
                checked={selected.includes(o.id)}
                disabled={!!o.reason}
                onChange={(e) => pick(e.target.checked ? [...selected, o.id] : selected.filter((x) => x !== o.id))}
              />
              <details className="qc-fx-event">
                <summary>
                  <b>{o.number}</b>
                  {o.date.day ?? "无交期"}
                  <span>{o.reason || "可采用"}</span>
                  <span>{o.months.join("、")}</span>
                  <small>
                    {money(o.before)} → {money(o.after)}　差额 {money(o.delta)} 元
                  </small>
                </summary>
                <OrderLines order={o} />
              </details>
            </div>
          ))}
        </>
      )}
    </>
  );
}
export function EventForm({ initial, options, brands, saved, back }: Props) {
  const [draft, set] = useState(initial),
    [rows, remember] = useState(options),
    [preview, show] = useState<FxPreviewV5>(),
    [selected, pick] = useState<string[]>([]);
  const [busy, start] = useState(false),
    [error, fail] = useState(""),
    [dirty, changed] = useState(false);
  const [request, key] = useState(() => crypto.randomUUID());
  const [confirm, ask] = useState(false);
  const [composing, setComposing] = useState(false);
  function update(patch: Partial<FxDraft>) {
    set({ ...draft, ...patch });
    changed(true);
    show(undefined);
    fail("");
    key(crypto.randomUUID());
  }
  function change(add: PriceOption[], remove: string[]) {
    const map = new Map(rows);
    add.forEach((o) => map.set(sourceKey(o), o));
    remove.forEach((k) => map.delete(k));
    remember(map);
    update({
      lines: [
        ...draft.lines.filter((l) => !remove.includes(sourceKey(l))),
        ...add.map((o) => initialLine(o, draft.rate)),
      ],
    });
  }
  function edit(i: number, patch: Partial<FxInput>) {
    update({ lines: draft.lines.map((l, j) => (j === i ? { ...l, ack: false, ...patch } : l)) });
  }
  function resetRate(v: string) {
    update({
      rate: v,
      lines: draft.lines.map((l) => {
        const o = rows.get(sourceKey(l));
        return o ? initialLine(o, v, l.historicalEvent) : { ...l, ack: false };
      }),
    });
  }
  function leave() {
    if (!dirty || window.confirm("离开将丢弃未暂存的修改。确认返回？")) back();
  }
  async function submit(action: "save" | "preview" | "publish") {
    if (busy) return;
    fail("");
    start(true);
    try {
      if (action === "preview") {
        const result = await call<FxPreviewV5>("preview", { draft });
        show(result);
        pick(result.orders.filter((o) => !o.reason).map((o) => o.id));
        key(crypto.randomUUID());
      } else if (action === "save") {
        await send<FxSave>("save", { draft }, request);
        saved("已保存草稿");
      } else if (preview) {
        const result = await send<FxSave>("publish", { draft, selected, fingerprint: preview.fingerprint }, request);
        saved(
          "已生效，采用订单 " + result.updated + " 单" + (result.remainingId ? "。未确认的方案已另存追加草稿。" : ""),
          draft.appendTo ?? draft.id,
        );
      }
    } catch (e) {
      fail(message(e));
    } finally {
      start(false);
      ask(false);
    }
  }
  const count = draft.lines.filter((l) => l.ack).length;
  const canPreview =
    count > 0 && validRate(draft.rate) && validDay(draft.startsOn) && !composing && !!normalizeShortLabel(draft.shortReason);
  const sum = total(...(preview?.orders.filter((o) => selected.includes(o.id)).map((o) => o.delta) ?? []));
  return (
    <Modal
      open
      title={preview ? "确认调价影响" : draft.appendTo ? "追加品牌和款号" : "新增汇率调整"}
      className="qc-fx fx5 fx5-large"
      onClose={leave}
      closeDisabled={busy}
      footer={
        <>
          <span className="fx5-start" role="status">
            {preview
              ? selected.length + " 单 · 差额 " + money(sum) + " 元"
              : count + " / " + draft.lines.length + " 个方案已确认"}
          </span>
          {preview ? (
            <>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  show(undefined);
                  fail("");
                }}
              >
                返回修改
              </Button>
              <Button disabled={busy} onClick={() => ask(true)}>
                确认生效
              </Button>
            </>
          ) : (
            <>
              <Button variant="text" disabled={busy} onClick={leave}>
                取消
              </Button>
              <Button variant="secondary" disabled={busy} onClick={() => submit("save")}>
                暂存草稿
              </Button>
              <Button disabled={busy || !canPreview} onClick={() => submit("preview")}>
                预览影响
              </Button>
            </>
          )}
        </>
      }
    >
      {preview ? (
        <Preview
          data={preview}
          selected={selected}
          pick={(s) => {
            pick(s);
            key(crypto.randomUUID());
          }}
        />
      ) : (
        <fieldset disabled={busy}>
          <div className="fx5-fields">
            <FormItem label="目标汇率 USD/CNY" required>
              <input
                className="qc-control"
                aria-label="目标汇率 USD/CNY"
                inputMode="decimal"
                maxLength={10}
                value={draft.rate}
                disabled={!!draft.appendTo}
                onChange={(e) => resetRate(e.target.value)}
              />
            </FormItem>
            <FormItem label="成衣交期起始日" required>
              <input
                aria-label="成衣交期起始日"
                type="date"
                className="qc-control"
                value={draft.startsOn}
                disabled={!!draft.appendTo}
                onChange={(e) =>
                  update({ startsOn: e.target.value, lines: draft.lines.map((l) => ({ ...l, ack: false })) })
                }
              />
            </FormItem>
            <QuoteShortLabelInput
              label="调价原因"
              placeholder="例如：汇率回升"
              value={draft.shortReason ?? ""}
              onChange={(shortReason) => update({ shortReason })}
              onComposingChange={setComposing}
            />
            <FormItem label="补充说明">
              <input
                aria-label="补充说明"
                placeholder="选填，未填时沿用调价原因"
                className="qc-control"
                maxLength={1000}
                value={draft.reason}
                onChange={(e) => update({ reason: e.target.value })}
              />
            </FormItem>
          </div>
          {draft.rate && !validRate(draft.rate) && <p role="alert">汇率须为正数，最多六位小数。</p>}
          <Transfer key={draft.startsOn} brands={brands} draft={draft} options={rows} change={change} />
          {draft.lines.length > 0 && (
            <>
              <h3>逐行确认 · 正数下调，负数上调</h3>
              <Grid
                label="客人确认明细"
                heads={[
                  "确认提交",
                  "款号 / 方案",
                  "原汇率",
                  "建议差额",
                  "实际差额",
                  "新报出价",
                  "客人确认价",
                  "确认日",
                  "凭据编号",
                ]}
              >
                {draft.lines.map((l, i) => {
                  const k = sourceKey(l),
                    o = rows.get(k);
                  if (
                    !o ||
                    o.conflict ||
                    o.version !== l.version ||
                    o.brandVersion !== l.brandVersion ||
                    o.previous.id !== l.previousId ||
                    o.originHash !== l.originHash
                  )
                    return (
                      <tr key={k}>
                        <td colSpan={9} role="alert">
                          {o?.style}　{o?.conflict || "来源已变化，请移出后重选"}
                        </td>
                      </tr>
                    );
                  const previous = before(o, l.historicalEvent),
                    label = o.style + " " + o.revision + " " + o.name;
                  const quoted = deltaOk(l.delta) ? difference(previous.quoted, l.delta) : "";
                  const valid =
                    !!quoted &&
                    !quoted.startsWith("-") &&
                    /^\d{1,12}(?:\.\d{1,2})?$/.test(l.confirmed) &&
                    validDay(l.confirmedOn) &&
                    !!l.evidence.trim();
                  return (
                    <tr key={k}>
                      <td>
                        <Checkbox
                          aria-label={"确认提交 " + label}
                          disabled={!valid}
                          checked={l.ack}
                          onChange={(e) => edit(i, { ack: e.target.checked })}
                        />
                        {l.confirmed && Number(l.confirmed) === 0 && <b>零价</b>}
                      </td>
                      <td>
                        <b>{o.style}</b>
                        <small>
                          {o.revision} · {o.name}
                        </small>
                      </td>
                      <td>
                        {o.history ? (
                          <select
                            aria-label={"前驱 " + label}
                            className="qc-control"
                            value={l.historicalEvent ?? ""}
                            onChange={(e) => edit(i, initialLine(o, draft.rate, e.target.value || undefined))}
                          >
                            <option value="">原价 {rate(o.previous.rate)}</option>
                            <option value={o.history.event}>旧事件 {rate(o.history.rate)}</option>
                          </select>
                        ) : (
                          rate(previous.rate)
                        )}
                        <small>原确认 {money(previous.confirmed)}</small>
                      </td>
                      <td>{money(suggested(o, draft.rate, l.historicalEvent))}</td>
                      <td>
                        <input
                          aria-label={"实际差额 " + label}
                          className="qc-control"
                          inputMode="decimal"
                          value={l.delta}
                          onChange={(e) => edit(i, { delta: e.target.value, confirmed: "", evidence: "" })}
                        />
                      </td>
                      <td>{money(quoted)}</td>
                      <td>
                        <input
                          aria-label={"客人确认价 " + label}
                          inputMode="decimal"
                          className="qc-control"
                          value={l.confirmed}
                          onChange={(e) => edit(i, { confirmed: e.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          aria-label={"确认日 " + label}
                          type="date"
                          className="qc-control"
                          value={l.confirmedOn}
                          onChange={(e) => edit(i, { confirmedOn: e.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          aria-label={"凭据编号 " + label}
                          className="qc-control"
                          maxLength={256}
                          value={l.evidence}
                          onChange={(e) => edit(i, { evidence: e.target.value })}
                        />
                      </td>
                    </tr>
                  );
                })}
              </Grid>
            </>
          )}
        </fieldset>
      )}
      {error && <p role="alert">{error}</p>}
      {confirm && (
        <Modal
          open
          title="确认生效"
          className="qc-fx fx5-confirm"
          closeDisabled={busy}
          onClose={() => ask(false)}
          footer={
            <>
              <Button variant="secondary" disabled={busy} onClick={() => ask(false)}>
                取消
              </Button>
              <Button disabled={busy} onClick={() => submit("publish")}>
                {busy ? "提交中…" : "确认并提交"}
              </Button>
            </>
          }
        >
          <p>
            将生效 {count} 个方案，更新 {preview?.brands.filter((b) => b.enabled).length} 个品牌的新报价汇率，调整{" "}
            {selected.length} 张订单，合计差额 {money(sum)} 元。生效记录不能覆盖。
          </p>
        </Modal>
      )}
    </Modal>
  );
}
