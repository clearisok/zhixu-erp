"use client";
import { useState } from "react";
import { Button, FormItem, Modal } from "@/components/foundation";
import { useProtectedRouter } from "@/components/foundation/server-navigation-protection";
import type { FxDecision, FxReview, FxVerification, FxQueueRow, OrderProposal } from "../../model/fx-ledger";
import {
  Grid,
  Facts,
  Loading,
  day,
  message,
  money,
  OrderLines,
  call,
  send,
  status,
  useLedger,
  type Props,
} from "./shared";

const names: Record<string, string> = {
  date: "采用此交期计价",
  keep_date: "保留原交期",
  apply: "采用新价",
  keep: "本次保价",
  lock: "长期锁价",
  unlock: "解锁并重算",
  verify: "核实历史依据",
  skip: "本次未选",
  finance: "通知财务核价",
  intent: "暂存来源意向",
  source_adoption: "首次采用",
  source_replacement: "更换来源",
  sale_adjustment: "成交调整",
  labor_adoption: "工价调整",
};
const quoteLink = (p: { quoteId: string; id: string }) =>
  "/quote-center/detail?" + new URLSearchParams({ id: p.quoteId, prices: "1", order: p.id }).toString();
function initial(p: OrderProposal): FxVerification[] {
  return p.lines.map((l) => ({
    colorId: l.colorId,
    rate: l.rate ?? "",
    confirmed: l.basis ?? "",
    from: "",
    evidence: "",
  }));
}
type Proof = { proof: string; before: string; after: string };
type ReviewProps = Props & { orderId: string; quoteId?: string; fromOrder?: boolean };
export function ReviewDialog(props: ReviewProps) {
  const data = useLedger<FxReview>("review", { orderId: props.orderId });
  if (!data.value)
    return (
      <Modal open title="订单价格与交期" className="qc-fx fx5" onClose={props.onClose}>
        <Loading {...data} />
      </Modal>
    );
  return <Decision key={data.value.fingerprint} {...props} data={data.value} />;
}
function Decision({ onClose, onSaved, quoteId, fromOrder, data: d }: ReviewProps & { data: FxReview }) {
  const p = d.proposal,
    dt = p.date,
    router = useProtectedRouter();
  const [kind, pick] = useState<FxDecision>(),
    [reason, write] = useState(""),
    [error, fail] = useState(""),
    [busy, setBusy] = useState(false);
  const [items, edit] = useState(() => initial(p)),
    [proof, show] = useState<Proof>();
  const allowed = !d.readOnly && d.canAdjust && !fromOrder && quoteId === p.quoteId && !!p.version;
  const [key] = useState(() => crypto.randomUUID());
  async function commit() {
    if (!kind || busy) return;
    setBusy(true);
    fail("");
    const body = {
      quoteId,
      orderId: p.id,
      kind,
      fingerprint: d.fingerprint,
      reason: reason.trim() || (kind === "apply" ? "采用交期匹配价格" : kind === "date" ? "采用最新目录交期" : ""),
      ...(kind === "verify" ? { items } : {}),
    };
    try {
      if (kind === "verify" && !proof) {
        show(await call<Proof>("proof", body));
        return;
      }
      await send("decide", { ...body, proof: proof?.proof }, key);
      onSaved();
      onClose();
    } catch (e) {
      fail(message(e));
    } finally {
      setBusy(false);
    }
  }
  function action(k: FxDecision) {
    return (
      <Button
        key={k}
        variant={k === "apply" || k === "date" ? "primary" : "secondary"}
        onClick={() => {
          pick(k);
          write("");
          show(undefined);
          fail("");
        }}
      >
        {names[k]}
      </Button>
    );
  }
  const saving = kind === "verify" && !proof ? "预览接续" : "确认" + (kind ? names[kind] : "");
  return (
    <Modal
      open
      title={p.number + " · 价格与交期"}
      className="qc-fx fx5"
      onClose={onClose}
      closeDisabled={busy}
      footer={
        <>
          {kind ? (
            <>
              <Button variant="secondary" disabled={busy} onClick={() => pick(undefined)}>
                返回
              </Button>
              <Button disabled={busy || (!reason.trim() && !["apply", "date"].includes(kind))} onClick={commit}>
                {busy ? "处理中…" : saving}
              </Button>
            </>
          ) : (
            <>
              {dt.pending && d.canDate && !d.readOnly && (
                <>
                  {action("keep_date")}
                  {d.directoryAdoption && action("date")}
                </>
              )}
              {fromOrder && p.version > 0 && <Button onClick={() => router.push(quoteLink(p))}>去报价中心复核</Button>}
              {allowed && !p.frozen && (
                <>
                  {action(p.locked ? "unlock" : "lock")}
                  {!p.locked && d.canVerify && action("verify")}
                  {!p.reason && p.applicable && (
                    <>
                      {action("keep")}
                      {action("apply")}
                    </>
                  )}
                </>
              )}
              <Button variant="text" onClick={onClose}>
                关闭
              </Button>
            </>
          )}
        </>
      }
    >
      <Facts
        items={[
          ["合同成衣交期", dt.contract],
          ["艾诺科最新交期", dt.directory],
          ["本次计价交期", dt.day],
          ["当前状态", p.version ? status(p) : "未正式定价"],
          ...(p.previousDay && p.previousDay !== dt.day ? [["上次采用交期", p.previousDay] as [string, string]] : []),
        ]}
      />
      {dt.pending && (
        <p role="status">
          目录与合同交期不同{dt.observedAt ? "，采集于 " + day(dt.observedAt) : ""}。
          {d.directoryAdoption
            ? "仅改变本单计价依据，正式合同和交付计划保持原值。"
            : "等待合同详情核实，可注明原因保留原交期。"}
        </p>
      )}
      {dt.warning && <p role="alert">{dt.warning}</p>}
      {p.lines.length > 0 && (
        <>
          <OrderLines order={p} />
          <Facts
            items={[
              ["当前整单金额", money(p.before)],
              ["建议整单金额", money(p.after)],
              ["差额（元）", money(p.delta)],
              ["分配月份", p.months.join("、") || "未分月"],
            ]}
          />
        </>
      )}
      {!!p.months.length && dt.day && !p.months.includes(dt.day.slice(0, 7)) && (
        <p role="status">交期与已分配月份不同，请财务核对分月。</p>
      )}
      {kind && (
        <fieldset disabled={busy}>
          <h3>{names[kind]}</h3>
          {kind === "verify" && (
            <>
              <Grid
                label="核实历史成交基准"
                heads={["颜色 / 方案", "已含汇率", "确认基准（元）", "向前生效日", "凭据编号"]}
              >
                {items.map((l, i) => (
                  <tr key={l.colorId ?? "whole"}>
                    <td>
                      {p.lines[i].colorName || "整单"} · {p.lines[i].name}
                    </td>
                    {(["rate", "confirmed", "from", "evidence"] as const).map((field, j) => (
                      <td key={field}>
                        <input
                          className="qc-control"
                          type={field === "from" ? "date" : "text"}
                          aria-label={
                            ["已含汇率", "确认基准", "向前生效日", "凭据编号"][j] + (p.lines[i].colorName ?? "整单")
                          }
                          value={l[field]}
                          onChange={(e) => {
                            edit(items.map((r, n) => (n === i ? { ...r, [field]: e.target.value } : r)));
                            show(undefined);
                          }}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </Grid>
              {proof && (
                <p role="status">
                  核实前 {money(proof.before)} 元，核实后 {money(proof.after)} 元。原成交保持不变。
                </p>
              )}
            </>
          )}
          {kind === "apply" && <p>确认后整单成交将更新为 {money(p.after)} 元，形成新的成交版本。</p>}
          {kind === "unlock" && <p>解锁后重新匹配当前价格，成交价须另行确认。</p>}
          {kind === "lock" && <p>锁价期间暂停汇率调整、手工议价和改配，直到明确解锁。</p>}
          <FormItem label="原因" required={!["apply", "date"].includes(kind)}>
            <input
              className="qc-control"
              aria-label="原因"
              maxLength={1000}
              value={reason}
              onChange={(e) => {
                write(e.target.value);
                show(undefined);
              }}
            />
          </FormItem>
        </fieldset>
      )}
      {error && <p role="alert">{error}</p>}
      {!kind && d.history.length > 0 && (
        <>
          <h3>变更历史</h3>
          <Grid label="价格变更历史" heads={["时间", "操作", "经办人", "依据", "原因"]}>
            {d.history.map((h, i) => (
              <tr key={i}>
                <td>{day(h.at)}</td>
                <td>{names[h.kind] ?? h.kind}</td>
                <td>{h.actor}</td>
                <td className="fx5-wrap">{h.detail || "—"}</td>
                <td className="fx5-wrap">{h.reason}</td>
              </tr>
            ))}
          </Grid>
        </>
      )}
    </Modal>
  );
}
export function ReviewQueue({ onClose }: Pick<Props, "onClose">) {
  const { value, ...load } = useLedger<FxQueueRow[]>("queue", {});
  const [term, filter] = useState(""),
    [kind, choose] = useState("");
  const router = useProtectedRouter();
  const rows = value?.filter(
    (r) =>
      (!kind || r.status === kind) &&
      [r.number, r.brand, r.style, r.reason, r.revision].join(" ").toLowerCase().includes(term.trim().toLowerCase()),
  );
  return (
    <Modal open title="订单价格复核" className="qc-fx fx5" onClose={onClose}>
      <div className="fx5-bar">
        <input
          className="qc-control"
          placeholder="订单号、品牌、款号、版本或原因"
          aria-label="查找待核订单"
          value={term}
          onChange={(e) => filter(e.target.value)}
        />
        <select aria-label="复核状态" className="qc-control" value={kind} onChange={(e) => choose(e.target.value)}>
          <option value="">全部状态</option>
          {[...new Set(value?.map((r) => r.status))].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
        <Button variant="text" onClick={load.reload}>
          刷新
        </Button>
      </div>
      {!rows ? (
        <Loading {...load} />
      ) : (
        <Grid
          label="待复核订单"
          heads={["订单号", "品牌 / 款号", "版本", "计价交期", "差额（元）", "状态", "原因"]}
          empty="暂无匹配订单"
        >
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <Button variant="text" onClick={() => router.push(quoteLink(r))}>
                  {r.number}
                </Button>
              </td>
              <td>
                {r.brand} · {r.style}
              </td>
              <td>{r.revision}</td>
              <td>{r.date || "—"}</td>
              <td>{money(r.delta)}</td>
              <td>{r.status}</td>
              <td>{r.reason ?? "—"}</td>
            </tr>
          ))}
        </Grid>
      )}
    </Modal>
  );
}
