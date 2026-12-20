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
} from "./model";
import { write } from "./data";
export type Editor =
  | { kind: "line" | "ship"; order?: string }
  | { kind: "inbound"; line: Line }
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
  saved: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [dirty, setDirty] = useState(false);
  const guard = useRef(false),
    receipt = useRef({ key: "", requestId: "" });
  const s = "batch" in e ? e.batch : undefined,
    now = todayCN();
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
    (h) => h.item_id === (s?.id || (e.kind === "inbound" ? e.line.id : "")),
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
    if (e.kind === "inbound")
      Object.assign(body, { id: e.line.id, version: e.line.version });
    if (s) Object.assign(body, { id: s.id, version: s.version });
    if (e.kind === "ship") {
      body.items = book.lines
        .filter((l) => form.get("amt" + l.id))
        .map((l) => ({
          line: l.id,
          version: l.version,
          amount: form.get("amt" + l.id),
        }));
      for (const key of Object.keys(body))
        if (key.startsWith("amt")) delete body[key];
    }
    if (e.kind === "arrive") {
      body.lines = form.getAll("arrived");
      if (!form.has("arrived")) return setError("请勾选已到厂的明细");
      if (!confirm("确认登记所选明细到厂？提交后将保留记录，不能直接撤回。"))
        return;
    }
    const key = JSON.stringify(body);
    if (receipt.current.key !== key)
      receipt.current = { key, requestId: crypto.randomUUID() };
    guard.current = true;
    setBusy(true);
    setError("");
    try {
      await write({ ...body, requestId: receipt.current.requestId });
      saved();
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
          : e.kind === "inbound"
            ? lineText(e.line)
            : "手工跟进记录 · 不回写艾诺科"
      }
      onClose={cancel}
    >
      <form onSubmit={submit} onChange={() => setDirty(true)}>
        <fieldset disabled={busy}>
          {e.kind === "line" && (
            <>
              <label>
                正式订单
                <select name="order" required defaultValue={order}>
                  <option value="">选择订单</option>
                  {orders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.styleNo} · {o.salesContractNo || o.orderNo}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                物料名称
                <input name="name" maxLength={180} required />
              </label>
              <label>
                规格与颜色（选填）
                <input name="variant" maxLength={180} />
              </label>
              <div>
                <label>
                  供料方式
                  <select name="supply">
                    <option>自购</option>
                    <option>客供</option>
                    <option>厂供</option>
                  </select>
                </label>
                <label>
                  供应商
                  <input name="supplier" required />
                </label>
              </div>
              <div>
                <label>需求量{number("demand")}</label>
                <label>
                  单位
                  <input name="unit" required placeholder="米、条、枚" />
                </label>
              </div>
              <label>累计入库（选填）{number("inbound", false)}</label>
            </>
          )}
          {e.kind === "inbound" && (
            <>
              <p>
                需求 {units(e.line.demand)} {e.line.unit}　已登记出运{" "}
                {units(e.line.sent)} {e.line.unit}
              </p>
              <label>
                累计入库量（{e.line.unit}）
                {number("inbound", true, e.line.inbound || "")}
              </label>
              <small>填写截至目前的总量，不重复累加。</small>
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
                {date("出库日期", "departed")}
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
                  <small>只填本批出运的物料，其余留空。</small>
                  {!book.lines.some(
                    (l) => l.order_id === order && Number(l.available) > 0,
                  ) && <p>暂无可用数量，请先在物料追踪核对累计入库。</p>}
                  {book.lines
                    .filter(
                      (l) => l.order_id === order && Number(l.available) > 0,
                    )
                    .map((l) => (
                      <label key={l.id}>
                        {l.name} · {l.variant}（可用 {units(l.available)}{" "}
                        {l.unit}）{number("amt" + l.id, false)}
                      </label>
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
                  {h.command.date || h.command.inbound} {h.command.note}
                </small>
              ))}
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="wn-foot">
            <button className="wn-btn" type="button" onClick={cancel}>
              {e.kind === "view" ? "关闭" : "取消"}
            </button>
            {e.kind !== "view" && (
              <button className="wn-btn solid" type="submit">
                {busy
                  ? "保存中…"
                  : "保存" + (e.kind === "arrive" ? "到厂记录" : "")}
              </button>
            )}
          </div>
        </fieldset>
      </form>
    </Drawer>
  );
}
