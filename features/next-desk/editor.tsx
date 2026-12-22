"use client";
import { useRef, useState, type FormEvent } from "react";
import { Drawer } from "@/components/foundation";
import { useServerNavigationProtection } from "@/components/foundation/server-navigation-protection";
import {
  actions,
  blocked,
  todayCN,
  units,
  type Workbook,
  type Batch,
  type Line,
  type Movement,
} from "./model";
import { write } from "./data";
import { similarDemands } from "./flow-model";
export type Editor =
  | {
      kind: "line" | "ship";
      order?: string;
      suggestion?: {
        name: string;
        variant: string;
        unit: string;
        demand: string;
        supplier: string;
        source: string;
      };
    }
  | {
      kind: "inbound" | "demand" | "purchase" | "receive" | "issue";
      line: Line;
    }
  | { kind: "void"; line: Line; doc: Movement }
  | { kind: "arrive" | "eta" | "view"; batch: Batch };
const date = (
  label: string,
  name: string,
  initial = "",
  required = true,
  min?: string,
  max?: string,
) => (
  <label>
    {label}
    <input
      type="date"
      name={name}
      defaultValue={initial}
      min={min}
      max={max}
      required={required}
    />
  </label>
);
const number = (name: string, required = true, val = "") => (
  <input
    aria-label={name.startsWith("amt") ? "出运数量" : undefined}
    name={name}
    inputMode="decimal"
    defaultValue={val}
    required={required}
    placeholder={
      required
        ? "请输入数量"
        : name.startsWith("amt")
          ? "本批不发则留空"
          : "留空为未知"
    }
    pattern="[0-9]+([.][0-9]{1,4})?"
  />
);
export function EditorDrawer({
  editor: e,
  book,
  close,
  saved,
}: {
  editor: Editor;
  book: Workbook;
  close: () => void;
  saved: (line?: { id: string; order: string }) => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [dirty, setDirty] = useState(false);
  const [duplicate, warn] = useState<{ key: string; message: string }>();
  const guard = useRef(false),
    receipt = useRef({ key: "", requestId: "" });
  const s = "batch" in e ? e.batch : undefined,
    now = todayCN();
  const fill =
    e.kind === "purchase"
      ? [
          e.line.purchase_gap === null ? "按需求填入" : "按采购缺口填入",
          e.line.purchase_gap ?? e.line.demand,
        ]
      : e.kind === "receive"
        ? ["按入库缺口填入", e.line.gap]
        : e.kind === "issue"
          ? ["按可用库存填入", e.line.available]
          : null;
  const issues = (l: Line) =>
    (book.documents ?? []).filter(
      (d) =>
        d.line === l.id &&
        d.kind === "issue" &&
        !d.voided_at &&
        Number(d.remaining) > 0,
    );
  const canShip = (l: Line) => Number(l.available) > 0 || Number(l.staged) > 0;
  const orders = book.orders.filter((o) => !blocked(o));
  const [order, setOrder] = useState(("order" in e && e.order) || "");
  useServerNavigationProtection({
    blocked: busy || dirty,
    message: "此操作尚未完成，确定离开？",
  });
  const title = actions[e.kind] || "批次明细";
  const details = (id: string) => book.lines.find((l) => l.id === id);
  const lineText = (l: Line) =>
    [book.orders.find((o) => o.id === l.order_id)?.styleNo, l.name, l.variant]
      .filter(Boolean)
      .join(" · ");
  const log = book.history.filter(
    (h) => h.item_id === (s?.id || ("line" in e ? e.line.id : "")),
  );
  function cancel() {
    if (!busy && (!dirty || confirm("放弃未保存的内容？"))) close();
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (guard.current) return;
    const form = new FormData(event.currentTarget);
    const body: Record<string, unknown> = {
      action: e.kind,
      ...Object.fromEntries(form.entries()),
    };
    if ("line" in e)
      Object.assign(body, { id: e.line.id, version: e.line.version });
    if (e.kind === "void") {
      if (
        !confirm(
          "确认作废 " +
            e.doc.reference +
            "？该单据将从累计量中扣除，原记录保留。",
        )
      )
        return;
      body.document = e.doc.id;
    }
    if (s) Object.assign(body, { id: s.id, version: s.version });
    if (e.kind === "ship") {
      if (
        book.lines.some(
          (l) => form.get("amt" + l.id) && form.get("src" + l.id) === "choose",
        )
      )
        return setError("请选择出库单或使用仓内可用量直发");
      body.items = book.lines
        .filter((l) => form.get("amt" + l.id))
        .map((l) => ({
          line: l.id,
          version: l.version,
          amount: form.get("amt" + l.id),
          issue: form.get("src" + l.id) || null,
        }));
      for (const key of Object.keys(body))
        if (key.startsWith("amt") || key.startsWith("src")) delete body[key];
    }
    if (e.kind === "arrive") {
      body.lines = form.getAll("arrived");
      if (!form.has("arrived")) return setError("请勾选已到厂的明细");
      if (!confirm("确认登记所选明细到厂？提交后将保留记录，不能直接撤回。"))
        return;
    }
    const key = JSON.stringify(body);
    if (e.kind === "line") {
      if (book.partial) return setError("列表尚未读全，请先刷新核对。");
      const matches = similarDemands(book.lines, body);
      const first = matches[0];
      const submitter = (event.nativeEvent as SubmitEvent).submitter;
      if (
        first &&
        (duplicate?.key !== key || !submitter?.hasAttribute("data-split"))
      ) {
        const target = orders.find((o) => o.id === first.order_id);
        setError("");
        warn({
          key,
          message:
            [
              target?.salesContractNo || target?.orderNo,
              first.name,
              first.variant,
              first.supply,
              first.supplier,
              units(first.demand) + " " + first.unit,
            ]
              .filter(Boolean)
              .join(" · ") +
            "。本站台账已有 " +
            matches.length +
            " 行相同需求。确认分批将另增一行，原记录保留。",
        });
        return;
      }
    }
    if (receipt.current.key !== key)
      receipt.current = { key, requestId: crypto.randomUUID() };
    guard.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await write({
        ...body,
        requestId: receipt.current.requestId,
      });
      saved(
        e.kind === "line"
          ? { id: result.id, order: String(body.order) }
          : undefined,
      );
    } catch (err) {
      setError(
        err instanceof TypeError
          ? "结果未知，请先刷新核对。相同内容重试沿用原请求。"
          : (err as Error).message,
      );
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }
  return (
    <Drawer
      open
      className="wn-drawer"
      title={title}
      description={
        s
          ? s.invoice + " · " + s.mode + " · " + s.departed
          : "line" in e
            ? lineText(e.line)
            : "手工跟进记录 · 不回写艾诺科"
      }
      onClose={cancel}
    >
      <form
        onSubmit={submit}
        onChange={() => {
          setDirty(true);
          warn(undefined);
        }}
        onKeyDown={(event) => {
          // Pressing Enter again in an input is not consent to a separate split.
          if (
            duplicate &&
            event.key === "Enter" &&
            event.target instanceof HTMLInputElement
          )
            event.preventDefault();
        }}
      >
        <fieldset disabled={busy}>
          {e.kind === "line" && (
            <>
              <label>
                {e.suggestion && (
                  <small>
                    {e.suggestion.source} ·
                    仅带入试算值，请核对既有需求与供料方式。
                  </small>
                )}
                正式订单
                <select name="order" required defaultValue={order}>
                  <option value="">选择订单</option>
                  {orders
                    .filter((o) => !e.suggestion || o.id === e.order)
                    .map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.styleNo} · {o.salesContractNo || o.orderNo}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                物料名称
                <input
                  name="name"
                  defaultValue={e.suggestion?.name}
                  maxLength={180}
                  required
                />
              </label>
              <label>
                规格与颜色（选填）
                <input
                  name="variant"
                  defaultValue={e.suggestion?.variant}
                  maxLength={180}
                />
              </label>
              <div>
                <label>
                  供料方式
                  <select
                    name="supply"
                    defaultValue={e.suggestion ? "" : "自购"}
                    required
                  >
                    {e.suggestion && <option value="">请选择</option>}
                    <option>自购</option>
                    <option>客供</option>
                    <option>厂供</option>
                  </select>
                </label>
                <label>
                  供应商
                  <input
                    name="supplier"
                    defaultValue={e.suggestion?.supplier}
                    required
                  />
                </label>
              </div>
              <div>
                <label>
                  需求量{number("demand", true, e.suggestion?.demand)}
                </label>
                <label>
                  单位
                  <input
                    name="unit"
                    defaultValue={e.suggestion?.unit}
                    required
                    placeholder="米、条、枚"
                  />
                </label>
              </div>
              <label>累计入库（选填）{number("inbound", false)}</label>
            </>
          )}
          {"line" in e && (
            <div className="wm-basis">
              <b>
                {e.line.supplier} · {e.line.supply}
              </b>
              <small>
                需求 {units(e.line.demand)} · 入库 {units(e.line.inbound)} ·
                已出库 {units(e.line.outbound)} · 可用 {units(e.line.available)}{" "}
                {e.line.unit}
              </small>
            </div>
          )}
          {e.kind === "demand" && (
            <>
              <label>
                新需求量（{e.line.unit}）{number("demand", true, e.line.demand)}
              </label>
              <label>
                变更原因
                <input name="note" maxLength={180} required />
              </label>
              <small>仅调整本行需求，保留既有单据、出运和到厂数量。</small>
            </>
          )}
          {e.kind === "void" && (
            <>
              <p>
                {actions[e.doc.kind]} · {e.doc.reference} ·{" "}
                {units(e.doc.amount)} {e.line.unit}
              </p>
              <label>
                作废原因
                <input name="note" required maxLength={180} />
              </label>
              <small>作废后该笔从累计量中扣除，原记录保留。</small>
            </>
          )}
          {(e.kind === "purchase" ||
            e.kind === "receive" ||
            e.kind === "issue") && (
            <>
              <label>
                {e.kind === "purchase"
                  ? "采购合同号"
                  : e.kind === "receive"
                    ? "入库单号"
                    : "出库单号"}
                <input name="reference" maxLength={180} required />
              </label>
              {date(
                e.kind === "purchase"
                  ? "采购日期"
                  : e.kind === "receive"
                    ? "入库日期"
                    : "出库日期",
                "date",
                now,
                true,
                undefined,
                now,
              )}
              <label>
                本次数量（{e.line.unit}）{number("amount")}
              </label>
              {fill && fill[1] && Number(fill[1]) > 0 && (
                <button
                  type="button"
                  className="wf-fill"
                  onClick={(ev) => {
                    const input =
                      ev.currentTarget.form?.elements.namedItem("amount");
                    if (input instanceof HTMLInputElement && fill[1]) {
                      input.value = units(fill[1]).replaceAll(",", "");
                      input.focus();
                      input.select();
                      setDirty(true);
                    }
                  }}
                >
                  {fill[0]} {units(fill[1])} {e.line.unit}
                </button>
              )}
              {e.kind === "purchase" &&
                date("预计到仓（选填）", "expected", "", false)}
              <label>
                备注（选填）
                <input name="note" maxLength={180} />
              </label>
              <small>
                {e.kind === "purchase"
                  ? "按本行实际采购合同分笔登记，预计到仓不计作入库。"
                  : e.kind === "receive"
                    ? e.line.inbound === null
                      ? "当前累计未知，本次将作为首笔入库。若已有历史入库请先核对累计。"
                      : "本次入库将加到当前累计，已计入的数量请勿重复登记。"
                    : "保存后立即扣减可用量。发运时请选择本出库单，避免重复扣量。"}
              </small>
            </>
          )}
          {e.kind === "inbound" && (
            <>
              <label>
                累计入库量（{e.line.unit}）
                {number("inbound", true, e.line.inbound || "")}
              </label>
              <small>
                用于期初或盘点修正，覆盖当前累计。分批到货请用「登记入库」。
              </small>
            </>
          )}
          {e.kind === "ship" && (
            <>
              <label>
                报关发票号
                <input name="invoice" maxLength={180} required />
              </label>
              <label>
                运输方式
                <select name="mode">
                  {["陆运", "海运", "空运", "快递", "铁路", "其他"].map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
              <div>
                {date("发运日期", "departed")}
                {date("预计到厂（选填）", "eta", "", false)}
              </div>
              <label>
                备注（选填）
                <input name="note" placeholder="路线或交接信息" />
              </label>
              <label>
                选择订单
                <select
                  value={order}
                  onChange={(ev) => setOrder(ev.target.value)}
                  required
                >
                  <option value="">选择订单</option>
                  {orders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.styleNo} · {o.salesContractNo || o.orderNo}
                    </option>
                  ))}
                </select>
              </label>
              {order && (
                <>
                  <b>出运数量</b>
                  <small>
                    只填本批数量。直发将扣减可用量，未来日期先预约。已出库请选对应单号。
                  </small>
                  {!book.lines.some(
                    (l) => l.order_id === order && canShip(l),
                  ) && <p>暂无可用数量，请先在物料追踪核对累计入库。</p>}
                  {book.lines
                    .filter((l) => l.order_id === order && canShip(l))
                    .map((l) => (
                      <div className="wm-ship-line" key={l.id}>
                        <b>
                          {l.name} · {l.variant}（{l.unit}）
                        </b>
                        {!!issues(l).length && (
                          <label>
                            出库来源
                            <select name={"src" + l.id} defaultValue="choose">
                              <option value="choose">选择出库单或直发</option>
                              {issues(l).map((d) => (
                                <option key={d.id} value={d.id}>
                                  {d.reference} · 待发 {units(d.remaining)}{" "}
                                  {l.unit}
                                </option>
                              ))}
                              {Number(l.available) > 0 && (
                                <option value="">
                                  仓内直发 · 可用 {units(l.available)} {l.unit}
                                </option>
                              )}
                            </select>
                          </label>
                        )}
                        <label>
                          {issues(l).length
                            ? "本批数量"
                            : "直发 · 可用 " +
                              units(l.available) +
                              " " +
                              l.unit}
                          {number("amt" + l.id, false)}
                        </label>
                      </div>
                    ))}
                </>
              )}
            </>
          )}
          {s && (
            <>
              {e.kind === "eta" && (
                <>
                  {date("预计到厂日", "date", s.eta || "", true, s.departed)}
                  <label>
                    备注
                    <input name="note" defaultValue={s.note} />
                  </label>
                </>
              )}
              {e.kind === "arrive" &&
                date("实际到厂日", "date", now, true, s.departed, now)}
              {e.kind === "view" && (
                <p>
                  预计到厂　{s.eta || "待补时效"}　{s.note}
                </p>
              )}
              {s.items.map((i) => {
                const l = details(i.line);
                return l ? (
                  <label className="wn-check" key={i.line}>
                    {e.kind === "arrive" && !i.arrived && (
                      <input type="checkbox" name="arrived" value={l.id} />
                    )}
                    <span>
                      {lineText(l)}
                      <small>
                        {units(i.amount)} {l.unit} ·{" "}
                        {i.arrived ? i.arrived + " 已到厂" : "待到厂"}
                      </small>
                    </span>
                  </label>
                ) : null;
              })}
            </>
          )}
          {log.length > 0 && (
            <>
              <b>近期变更</b>
              {log.map((h) => (
                <small key={h.created_at}>
                  {new Date(h.created_at).toLocaleString("zh-CN", {
                    timeZone: "Asia/Shanghai",
                  })}{" "}
                  · {h.display_name} · {actions[h.command.action]}{" "}
                  {h.command.reference} {h.command.date}{" "}
                  {h.command.amount || h.command.inbound || h.command.demand}{" "}
                  {h.command.note}
                </small>
              ))}
            </>
          )}
          {duplicate && (
            <p role="alert" id="demand-duplicate">
              可能重复录入。{duplicate.message}
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="wn-foot">
            <button className="wn-btn" type="button" onClick={cancel}>
              {e.kind === "view" ? "关闭" : "取消"}
            </button>
            {duplicate ? (
              <>
                <button
                  type="button"
                  className="wn-btn"
                  onClick={() => warn(undefined)}
                >
                  返回核对
                </button>
                <button
                  type="submit"
                  data-split
                  className="wn-btn solid"
                  aria-describedby="demand-duplicate"
                >
                  {busy ? "保存中…" : "确认分批新增"}
                </button>
              </>
            ) : (
              e.kind !== "view" && (
                <button className="wn-btn solid" type="submit">
                  {busy
                    ? "保存中…"
                    : "保存" + (e.kind === "arrive" ? "到厂记录" : "")}
                </button>
              )
            )}
          </div>
        </fieldset>
      </form>
    </Drawer>
  );
}
