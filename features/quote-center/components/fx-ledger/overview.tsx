"use client";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useProtectedRouter } from "@/components/foundation/server-navigation-protection";
import { AppShell, Button, Card, PageContainer, Modal } from "@/components/foundation";
import { useServerSession } from "@/features/server-auth";
import { quoteListReturn, readQuoteBoard } from "../../server/quote-board-return";
import { QuoteOrderPricingDialog } from "../quote-order-pricing";
import { sourceKey } from "../../model/fx-ledger";
import type { FxOverview, OrderProposal, PriceSummary } from "../../model/fx-ledger";
import { ReviewDialog } from "./review";
import { eventName, Facts, Grid, Loading, money, period, rate, status, useLedger } from "./shared";

function matches(p: PriceSummary, o: OrderProposal) {
  return (
    p.revisionId === o.revisionId &&
    o.lines.some((l) => l.priceVersionId === p.priceVersionId && l.priceId === p.price.id)
  );
}
export function PriceOverview({ id }: { id: string }) {
  const query = useSearchParams(),
    router = useProtectedRouter(),
    session = useServerSession();
  const { value: data, ...load } = useLedger<FxOverview>("overview", { quoteId: id });
  const [picked, pick] = useState(query.get("row")),
    [basis, show] = useState<PriceSummary>(),
    [order, inspect] = useState(query.get("order") || "");
  // Without sales access the inspector only sees the live plan. Locate
  // the base of that exact group without encoding an FX row in the link.
  const back = readQuoteBoard(session, query)?.position;
  const price = !session.hasPermission("commercial.sale.view") && back?.selectedId === id ? back.price : undefined;
  const baseKey = price?.rowId && price.selectedKey;
  const selected = picked ?? (baseKey && data?.prices.find(p =>
    !p.price.startsOn && sourceKey(p) === baseKey)?.price.id) ?? "";
  const focusRow = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    if (data && (query.get("row") || baseKey)) focusRow.current?.scrollIntoView({ block: "nearest" });
  }, [data, query, baseKey]);
  const [exporting, setExporting] = useState(""),
    [result, tell] = useState("");
  const canExport = (
    ["quote.export", "quote.cost.view", "commercial.sale.view", "commercial.labor.view"] as const
  ).every((x) => session.hasPermission(x));
  async function download(p: PriceSummary) {
    if (!data || exporting) return;
    setExporting(p.price.id);
    tell("");
    try {
      const { customerExport, downloadCustomerFile } = await import("../../server/customer-export-client");
      const { revisionId, priceVersionId, price } = p;
      const latest = Math.max(...data.prices.filter((x) => x.revisionId === revisionId).map((x) => x.price.seq));
      const output = {
        revisionId,
        latest,
        choices: price.seq ? [{ priceVersionId, priceId: price.id, seq: price.seq }] : [],
      };
      const file = await customerExport(id, {
        expectedVersion: data.version,
        revisionId,
        priceVersionIds: [priceVersionId],
        output,
      });
      downloadCustomerFile(file);
      tell([file.fileName + " 已生成", ...file.warnings].join(" · "));
    } catch {
      tell("导出未完成，请刷新并核对所选版本与价格。");
    } finally {
      setExporting("");
    }
  }
  const [term, setTerm] = useState(query.get("find") || ""),
    [commercial, manage] = useState(false);
  const list = quoteListReturn(session, query, id);
  const scope = list.split("?")[1];
  const detail = "/quote-center/detail?id=" + encodeURIComponent(id) + (scope ? "&" + scope : "");
  const versions = new Map(data?.prices.map((p) => [p.revisionId, p.revision]));
  const [scopeId, setScope] = useState(query.get("group") || "");
  const current = data?.prices.find((p) => p.price.id === selected);
  const orders =
    data?.orders.filter(
      (o) =>
        (current ? matches(current, o) : !scopeId || o.revisionId === scopeId) &&
        o.number.toLowerCase().includes(term.trim().toLowerCase()),
    ) ?? [];
  const find = order ? data?.orders.find((o) => o.id === order) : null;
  function open(p?: PriceSummary) {
    const params = new URLSearchParams();
    if (selected) params.set("row", selected);
    if (term) params.set("find", term);
    if (scopeId) params.set("group", scopeId);
    const before = detail + "&prices=1&" + params.toString();
    window.history.replaceState(window.history.state, "", before);
    params.set("fromPrices", "1");
    if (p) {
      params.set("revision", p.revisionId);
      params.set("plan", p.priceVersionId);
      if (p.price.seq) params.set("frozen", p.price.id);
    }
    router.push(detail + "&" + params.toString());
  }
  function closeOrder() {
    inspect("");
    if (query.get("order")) {
      const url = new URL(window.location.href);
      url.searchParams.delete("order");
      window.history.replaceState(window.history.state, "", url.pathname + url.search);
    }
  }
  return (
    <AppShell
      title="报价版本与价格"
      backTarget={{ href: list, label: "返回报价中心" }}
      headerActions={
        data && (
          <>
            {data.canSeeOrders && (
              <Button variant="secondary" onClick={() => manage(true)}>
                议价与改配
              </Button>
            )}
            <Button onClick={() => open()}>{data.canEdit ? "维护报价版本" : "查看当前报价"}</Button>
          </>
        )
      }
    >
      <PageContainer className="qc-fx fx5 fx5-page">
        {!data ? (
          <Loading {...load} />
        ) : (
          <>
            <Card>
              <div className="fx5-bar">
                <h2>{data.style || data.quoteCode}</h2>
                <span>
                  {data.brand}　{data.quoteCode}
                </span>
                <span className="fx5-end">
                  {versions.size} 个版本　{data.prices.length} 条价格
                </span>
              </div>
              {result && <p role="status">{result}</p>}
              {(selected || (baseKey && picked === null)) && !current && <p role="alert">该价格已变化或不可见，请重新选择。</p>}
              <Grid
                label="报价版本与价格"
                heads={[
                  "报价版本",
                  "面料价格",
                  "辅料价格",
                  "工价",
                  "其他费用",
                  "汇率",
                  "成衣报价",
                  "客人确认价",
                  "当前采用订单",
                  "操作",
                ]}
              >
                {data.prices.map((p) => {
                  const selectedNow = p.price.id === selected,
                    n = data.orders.filter((o) => matches(p, o)).length;
                  const label = p.revision + " · " + p.name;
                  const choose = () => {
                    setScope("");
                    pick(selectedNow ? "" : p.price.id);
                  };
                  return (
                    <tr
                      key={p.price.id}
                      ref={selectedNow ? focusRow : undefined}
                      className="fx5-selectable"
                      data-selected={selectedNow}
                      onClick={(e) => {
                        if (!(e.target as HTMLElement).closest("button")) choose();
                      }}
                    >
                      <td>
                        <Button
                          variant="text"
                          aria-pressed={selectedNow}
                          aria-label={label + " 汇率 " + rate(p.price.rate) + " 筛选订单"}
                          onClick={choose}
                        >
                          {p.revision} · {p.name}
                        </Button>
                      </td>
                      <td>{money(p.fabric)}</td>
                      <td>{money(p.trim)}</td>
                      <td>{p.labor === null ? "—" : p.currency + " " + money(p.labor)}</td>
                      <td>{money(p.other)}</td>
                      <td>{rate(p.price.rate)}</td>
                      <td>{money(p.price.quoted)}</td>
                      <td>
                        <b>{money(p.price.confirmed)}</b>
                      </td>
                      <td>
                        {data.canSeeOrders ? (
                          <Button variant="text" aria-pressed={selectedNow} onClick={choose}>
                            {n} 单
                          </Button>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        <Button variant="text" onClick={() => open(p)}>
                          查看报价单
                        </Button>
                        <Button variant="text" onClick={() => show(p)}>
                          价格依据
                        </Button>
                        {canExport && !p.archived && (
                          <Button
                            variant="text"
                            aria-label={label + " 导出客户报价 " + p.price.rate}
                            disabled={!!exporting}
                            onClick={() => void download(p)}
                          >
                            {exporting === p.price.id ? "生成中" : "导出"}
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </Grid>
            </Card>
            {data.canSeeOrders && (
              <Card>
                <div className="fx5-bar">
                  <h3>关联订单 · {orders.length}</h3>
                  {versions.size > 1 && (
                    <select
                      aria-label="按报价版本筛选订单"
                      className="qc-control"
                      value={current?.revisionId ?? scopeId}
                      onChange={(e) => {
                        pick("");
                        setScope(e.target.value);
                      }}
                    >
                      <option value="">全部版本</option>
                      {[...versions].map(([id, name]) => (
                        <option key={id} value={id}>
                          {name} · {data.orders.filter((o) => o.revisionId === id).length} 单
                        </option>
                      ))}
                    </select>
                  )}
                  {current && (
                    <Button variant="text" onClick={() => pick("")}>
                      {current.revision} · {current.name} · 汇率 {rate(current.price.rate)}　清除筛选 ×
                    </Button>
                  )}
                  <input
                    aria-label="查找关联订单"
                    className="qc-control fx5-end"
                    placeholder="搜索订单号"
                    value={term}
                    onChange={(e) => setTerm(e.target.value)}
                  />
                </div>
                <Grid
                  label="当前采用订单"
                  heads={[
                    "订单号",
                    "版本 / 方案",
                    "颜色与数量",
                    "计价交期",
                    "采用汇率",
                    "客人确认价",
                    "实际成交价",
                    "整单金额",
                    "状态",
                    "操作",
                  ]}
                  empty="当前范围没有关联订单"
                >
                  {orders.map((o) => {
                    const lines = o.lines.filter((l) => !current || l.priceId === current.price.id);
                    const version = data.prices.find((v) => v.revisionId === o.revisionId)?.revision;
                    return (
                      <tr key={o.id}>
                        <td>
                          <Button variant="text" onClick={() => inspect(o.id)}>
                            {o.number}
                          </Button>
                        </td>
                        <td>
                          {lines.map((l) => (
                            <div key={l.colorId ?? "whole"}>
                              {version} · {l.name}
                            </div>
                          ))}
                        </td>
                        <td>
                          {lines.map((l) => (
                            <div key={l.colorId ?? "whole"}>
                              {l.colorName || "整单"} × {l.quantity || "—"}
                            </div>
                          ))}
                        </td>
                        <td>{o.date.day || "—"}</td>
                        <td>
                          {lines.map((l) => (
                            <div key={l.colorId ?? "whole"}>
                              {l.priceId ? (
                                <Button variant="text" onClick={() => pick(l.priceId!)}>
                                  {rate(l.rate)}
                                </Button>
                              ) : (
                                rate(l.rate)
                              )}
                            </div>
                          ))}
                        </td>
                        <td>
                          {lines.map((l) => (
                            <div key={l.colorId ?? "whole"}>{money(l.basis)}</div>
                          ))}
                        </td>
                        <td>
                          {lines.map((l) => (
                            <div key={l.colorId ?? "whole"}>{money(l.before)}</div>
                          ))}
                        </td>
                        <td>{money(o.before)}</td>
                        <td>{status(o)}</td>
                        <td>
                          <Button variant="text" onClick={() => inspect(o.id)}>
                            {o.pending || o.needsBasis || o.date.pending ? "复核" : "查看"}
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </Grid>
              </Card>
            )}
            {basis && (
              <Modal
                open
                title={basis.revision + " · " + basis.name + " · 价格依据"}
                className="qc-fx fx5"
                onClose={() => show(undefined)}
              >
                <Facts
                  items={[
                    ["来源", basis.batchSeq ? eventName(basis.batchSeq) : "原报价"],
                    ["适用成衣交期", period(basis.price.startsOn, basis.until)],
                    ["确认日", basis.price.confirmedOn || "—"],
                    ["汇率", rate(basis.price.rate)],
                    ["客人确认价", money(basis.price.confirmed)],
                    ...(basis.evidence ? [["确认依据", basis.evidence] as [string, string]] : []),
                  ]}
                />
                {basis.conflict && <p role="alert">{basis.conflict}</p>}
              </Modal>
            )}
            {find && <ReviewDialog orderId={find.id} quoteId={id} onClose={closeOrder} onSaved={load.reload} />}
            {order && !find && <p role="alert">此订单的报价来源已变化，请重新选择。</p>}
            {commercial && (
              <QuoteOrderPricingDialog
                key={session.user?.id}
                quoteId={id}
                open
                onClose={() => {
                  manage(false);
                  load.reload();
                }}
              />
            )}
          </>
        )}
      </PageContainer>
    </AppShell>
  );
}
