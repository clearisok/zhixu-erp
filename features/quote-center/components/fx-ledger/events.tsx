"use client";
import { useState } from "react";
import { Button, Modal } from "@/components/foundation";
import type { FxDraft, FxBatch, FxDesk, FxSearch, OrderProposal } from "../../model/fx-ledger";
import { normalizeShortLabel } from "../../model/quote-short-label";
import type { FxHistory } from "../../model/fx";
import { sourceKey } from "../../model/fx-ledger";
import { Results } from "../fx-dialog";
import { useLedger, Grid, Loading, day, eventName, money, rate, OrderLines, Facts, type Props } from "./shared";
import { ReviewDialog } from "./review";
import { EventForm } from "./form";
const distinct = (items: string[]) => [...new Set(items)].join("、");
function fresh(batch?: FxBatch): FxDraft {
  return {
    id: crypto.randomUUID(),
    version: 0,
    rate: batch ? String(Number(batch.rate)) : "",
    startsOn: batch?.startsOn ?? "",
    shortReason: "",
    reason: "",
    lines: [],
    ...(batch ? { appendTo: batch.eventId } : {}),
  };
}
function Legacy() {
  const [offset, page] = useState(0);

  const [rows, set] = useState<{ rows: FxHistory[]; more: boolean }>(),
    [err, error] = useState("");
  async function get(n: number) {
    try {
      const { workspaceRequest } = await import("../price-records");
      const data = await workspaceRequest<{ rows: FxHistory[]; more: boolean }>("fx-event", {
        action: "history",
        offset: n,
      });
      set(data);
      page(n);
      error("");
    } catch {
      error("读取旧事件失败");
    }
  }
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget.open && !rows) void get(0);
      }}
    >
      <summary>旧版汇率事件</summary>
      {err ? (
        <p role="alert">
          {err}
          <Button onClick={() => get(offset)}>重试</Button>
        </p>
      ) : !rows ? (
        <p>读取中…</p>
      ) : (
        <>
          {rows.rows.length ? (
            rows.rows.map((h) => (
              <details className="qc-fx-event" key={h.id}>
                <summary>
                  {day(h.date)}　{h.actor}　{rate(h.rate)}　{distinct(h.changes.map((x) => x.style))}
                </summary>
                <Results data={h} />
              </details>
            ))
          ) : (
            <p>暂无旧版记录</p>
          )}
          <div className="qc-fx-pages">
            <Button variant="text" disabled={!offset} onClick={() => get(Math.max(0, offset - 10))}>
              上一页
            </Button>
            <Button variant="text" disabled={!rows.more} onClick={() => get(offset + rows.rows.length)}>
              下一页
            </Button>
          </div>
        </>
      )}
    </details>
  );
}
export function EventDialog({ onClose, onSaved }: Props) {
  const list = useLedger<FxDesk>("desk", {});
  const [id, open] = useState(""),
    [draft, form] = useState<FxDraft>(),
    [notice, show] = useState("");
  const detail = useLedger<FxBatch[]>("detail", { eventId: id }, !!id);
  const [order, review] = useState<OrderProposal>();
  const resume = useLedger<FxSearch>(
    "search",
    {
      quoteIds: [...new Set(draft?.lines.map((l) => l.quoteId))],
      appendTo: draft?.appendTo,
      startsOn: draft?.startsOn,
    },
    !!draft?.lines.length,
  );
  function saved(msg: string, batch?: string) {
    form(undefined);
    show(msg);
    list.reload();
    open(batch ?? "");
    if (batch) {
      detail.reload();
      onSaved();
    }
  }
  if (draft && list.value) {
    if (draft.lines.length && !resume.value)
      return (
        <Modal open title="读取草稿" onClose={() => form(undefined)}>
          <Loading {...resume} />
        </Modal>
      );
    return (
      <EventForm
        key={draft.id}
        initial={draft}
        brands={list.value.brands}
        saved={saved}
        back={() => form(undefined)}
        options={new Map(resume.value?.items.map((o) => [sourceKey(o), o]))}
      />
    );
  }
  const first = detail.value?.[0];
  return (
    <Modal
      open
      title={first ? eventName(first.seq) + " · 汇率调整详情" : "汇率事件"}
      className="qc-fx fx5"
      onClose={onClose}
      footer={
        <>
          {id ? (
            <>
              <Button
                variant="secondary"
                onClick={() => {
                  open("");
                  show("");
                }}
              >
                返回列表
              </Button>
              <Button disabled={!first || list.value?.readOnly} onClick={() => form(fresh(first))}>
                追加品牌和款号
              </Button>
            </>
          ) : (
            <>
              <Button variant="secondary" onClick={onClose}>
                关闭
              </Button>
              <Button disabled={!list.value || list.value.readOnly} onClick={() => form(fresh())}>
                新增汇率调整
              </Button>
            </>
          )}
        </>
      }
    >
      {notice && <p role="status">{notice}</p>}
      {list.value?.readOnly && <p role="status">汇率写入已暂停，可查阅已生效记录。</p>}
      {!list.value ? (
        <Loading {...list} />
      ) : id ? (
        !first ? (
          <Loading {...detail} />
        ) : (
          <>
            <Facts
              items={[
                ["目标汇率", rate(first.rate)],
                ["成衣交期起始日", first.startsOn],
                ["批次", detail.value!.length],
              ]}
            />
            {detail.value!.map((batch, i) => (
              <section className="fx5-batch" key={batch.id}>
                <h3>
                  {i ? "追加 " + i : "首次生效"}　{batch.shortReason || "未记录"}　{batch.actor} · {day(batch.at)}
                </h3>
                <p>
                  {batch.brands
                    .map((b) => b.name + (b.enabled ? " " + rate(b.before) + " → " + rate(b.after) : " 默认汇率不变"))
                    .join("　")}
                  {batch.reason !== batch.shortReason && <>　{batch.reason}</>}
                </p>
                <Grid
                  label="已生效报价方案"
                  heads={[
                    "品牌 / 款号",
                    "版本 / 方案",
                    "原汇率",
                    "实际差额",
                    "报出价",
                    "客人确认价",
                    "确认日",
                    "凭据编号",
                  ]}
                >
                  {batch.changes.map((l) => (
                    <tr key={sourceKey(l)}>
                      <td>
                        {l.brand} · {l.style}
                      </td>
                      <td>
                        {l.revision} · {l.name}
                      </td>
                      <td>{rate(l.before.rate)}</td>
                      <td>{money(l.delta)}</td>
                      <td>{money(l.after.quoted)}</td>
                      <td>{money(l.after.confirmed)}</td>
                      <td>{l.after.confirmedOn}</td>
                      <td>{l.evidence}</td>
                    </tr>
                  ))}
                </Grid>
                {batch.excluded.length > 0 && (
                  <details>
                    <summary>本批未确认 · {batch.excluded.length} 个方案</summary>
                    <ul>
                      {batch.excluded.map((l) => (
                        <li key={sourceKey(l)}>{l.label}</li>
                      ))}
                    </ul>
                  </details>
                )}
                {batch.orders.length > 0 && (
                  <>
                    <h3>
                      订单采用 · {batch.selected.length} / {batch.orders.length}
                    </h3>
                    {batch.orders.map((p) => (
                      <details key={p.id} className="qc-fx-event">
                        <summary>
                          <b>{p.number}</b>
                          {p.date.day}　{batch.selected.includes(p.id) ? "已采用" : p.reason || "本次未选"}
                          <small>{money(p.delta)} 元</small>
                        </summary>
                        <OrderLines order={p} />
                        <Button size="compact" variant="secondary" onClick={() => review(p)}>
                          查看当前价格并复核
                        </Button>
                      </details>
                    ))}
                  </>
                )}
              </section>
            ))}
            {order && (
              <ReviewDialog
                orderId={order.id}
                quoteId={order.quoteId}
                onClose={() => review(undefined)}
                onSaved={onSaved}
              />
            )}
          </>
        )
      ) : (
        <>
          <Grid
            label="汇率事件列表"
            heads={["调整单", "品牌", "款号", "目标汇率", "成衣交期起始日", "方案数", "经办人", "操作"]}
            empty="暂无汇率事件"
          >
            {[
              ...list.value.drafts.map((d, i) => (
                <tr key={d.id}>
                  <td>
                    草稿 {i + 1}
                    {d.appendTo ? " · 追加" : ""}
                  </td>
                  <td colSpan={2} className="fx5-wrap">
                    {normalizeShortLabel(d.shortReason) || "调价原因待完善"}
                    {d.reason && <small>{d.reason}</small>}
                  </td>
                  <td>{rate(d.rate)}</td>
                  <td>{d.startsOn || "—"}</td>
                  <td>{d.lines.length}</td>
                  <td>本人</td>
                  <td>
                    <Button variant="text" disabled={list.value?.readOnly} onClick={() => form(d)}>
                      继续编辑
                    </Button>
                  </td>
                </tr>
              )),
              ...list.value.events.map((e) => (
                <tr
                  className="fx5-selectable"
                  key={e.eventId}
                  onClick={() => {
                    open(e.eventId);
                    show("");
                  }}
                >
                  <td>
                    <Button variant="text">{eventName(e.seq)}</Button>
                  </td>
                  <td className="fx5-wrap">{distinct(e.brands)}</td>
                  <td className="fx5-wrap">{distinct(e.styles)}</td>
                  <td>{rate(e.rate)}</td>
                  <td>{e.startsOn}</td>
                  <td>{e.count}</td>
                  <td>{e.actor}</td>
                  <td>
                    <Button variant="text">详情</Button>
                  </td>
                </tr>
              )),
            ]}
          </Grid>
          <Legacy />
        </>
      )}
    </Modal>
  );
}
