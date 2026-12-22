"use client";
import { useEffect, useState } from "react";
import { ArrowUpRight, RotateCcw, FileDown } from "lucide-react";
import { useServerSession } from "@/features/server-auth";
import {
  quoteServerEditorAdapter,
  type EditableServerQuoteRecord,
} from "@/features/quote-center/server/quote-server-editor-adapter";
import { formatFinalGarmentPrice } from "@/features/quote-center/model/final-quote-format";
import { materialUsage } from "./material-usage";
import { nullablePriceVersionMetrics as metrics } from "@/features/quote-center/model/quote-presentation";
import type { PriceVersion } from "@/features/quote-center/model/quote-view-model";
import { createClosingClient } from "@/features/closing-center/server/closing-client";
import type { ClosingYear } from "@/features/closing-center/server/closing-year-projection";
import { DirectQuoteCreateButton } from "@/features/quote-center/components/quote-direct-create";
import { Heading, Find, Tools, type Context } from "./flow-tools";
import { adopted, exportRows } from "./data";
import { adoptedCnyPrice, margin, spacePath, trialBasis } from "./flow-model";
import { qurl, ourl, status, units, type Order } from "./model";
const finalPrice = (v: PriceVersion) =>
  formatFinalGarmentPrice(
    metrics(v).garmentSellingPrice,
    "",
    v.pricingParameters.fxOffset === undefined ? 1 : 2,
  );
const money = (v: number | null) =>
  v === null || !Number.isFinite(v)
    ? "—"
    : (v < 0 ? "−¥" : "¥") +
      Math.abs(v).toLocaleString("zh-CN", {
        maximumFractionDigits: 2,
        minimumFractionDigits: 2,
      });
const pct = (v: number | null) => (v === null ? "—" : v.toFixed(1) + "%");
function ready(v: PriceVersion) {
  return (
    v.labor.value !== null &&
    (v.pricingParameters.laborCurrency !== "USD" ||
      Number(v.pricingParameters.usdCnyRate) > 0) &&
    v.fabrics.every(
      (l) =>
        (!l.name && !l.unitPrice) ||
        (l.unitPrice !== null &&
          l.segmentLengthCm !== null &&
          (l.purchaseUnit === "meter" ||
            (l.gsm !== null && l.netWidthCm !== null))),
    ) &&
    v.trims.every(
      (l) =>
        (!l.name && !l.unitPrice) || (l.unitPrice !== null && l.usage !== null),
    ) &&
    v.otherCosts.every(
      (l) =>
        (!l.name && !l.unitPrice) ||
        l.amount !== null ||
        (l.unitPrice !== null && l.usage !== null),
    )
  );
}
function useQuote(id: string) {
  const [data, set] = useState<EditableServerQuoteRecord | null>();
  useEffect(() => {
    if (!id) return;
    let active = true;
    quoteServerEditorAdapter
      .load(id)
      .then((r) => {
        if (active && r.quote.id === id) set(r);
      })
      .catch(() => {
        if (active) set(null);
      });
    return () => {
      active = false;
    };
  }, [id]);
  return data;
}
export function Pricing(c: Context & { quoteId: string }) {
  const { book, go, cover, current, quoteId } = c;
  const [q, find] = useState("");
  const quotes = book.quotes.filter(
    (x) =>
      (!current || current.quote === x) &&
      [
        x.summary.styleName,
        x.quoteCode,
        x.summary.brandName,
        x.summary.quoteStyleNo,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  const item =
    quotes.find((x) => x.id === quoteId) ||
    (quoteId && book.partial?.quotes ? undefined : quotes[0]);
  const { hasPermission: can } = useServerSession();
  return (
    <>
      <Heading title="成本与报价">
        <button className="wn-btn" onClick={() => go("/quote-center")}>
          报价管理与对比 <ArrowUpRight />
        </button>
        <DirectQuoteCreateButton />
      </Heading>
      <div className="v5-pair v5-pricing">
        {!current && (
          <article className="v5-panel">
            <Find value={q} set={find} placeholder="款号、品牌、报价编号" />
            <div className="v5-list">
              {quotes.map((x) => (
                <button
                  key={x.id}
                  aria-pressed={item === x}
                  onClick={() => go(spacePath("pricing", "", x.id))}
                >
                  {cover(x)}
                  <span>
                    <b>{x.summary.quoteStyleNo || x.quoteCode}</b>
                    <small>{x.summary.styleName || x.summary.brandName}</small>
                  </span>
                  <small>{status(x)}</small>
                </button>
              ))}
            </div>
          </article>
        )}
        <article className="v5-panel v5-cost">
          {item ? (
            <>
              <Tools>
                <div>
                  <h2>
                    {item.summary.quoteStyleNo}　{item.summary.styleName}
                  </h2>
                  <small>
                    {item.summary.brandName} · {item.quoteCode} · 默认版本{" "}
                    {item.summary.revisionLabel}
                    {current ? " · 非成交快照" : ""}
                  </small>
                </div>
                <button className="wn-btn solid" onClick={() => go(qurl(item))}>
                  编辑与确认 <ArrowUpRight />
                </button>
              </Tools>
              {can("quote.cost.view") && can("commercial.sale.view") ? (
                <Scenario key={item.id} id={item.id} />
              ) : (
                <p>成本试算需要报价成本及销售金额权限。</p>
              )}
              {!book.partial?.orders && can("order.view") && (
                <div className="v5-related">
                  <b>已采用订单</b>
                  {c.items
                    .filter((f) => f.quote === item)
                    .map((f) => (
                      <button
                        className="wn-link"
                        key={f.order.id}
                        onClick={() => c.goStage("orders", f.order.id)}
                      >
                        {f.order.salesContractNo || f.order.orderNo} ↗
                      </button>
                    ))}
                  {!c.items.some((f) => f.quote === item) && (
                    <button
                      className="wn-link"
                      onClick={() => go("/order-center")}
                    >
                      尚未关联 · 去订单管理匹配 ↗
                    </button>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="v5-none">
              {book.partial?.quotes
                ? "报价列表尚未读全"
                : current
                  ? "订单未关联可见报价"
                  : "没有匹配报价"}
              {!book.partial?.quotes && current && (
                <button
                  className="wn-btn"
                  onClick={() => go(ourl(current.order))}
                >
                  核对成交依据
                </button>
              )}
            </div>
          )}
        </article>
      </div>
    </>
  );
}
function Scenario({ id }: { id: string }) {
  const data = useQuote(id);
  const [choice, set] = useState(""),
    [reset, bump] = useState(0);
  if (!data)
    return (
      <p>{data === null ? "报价读取失败或无权查看" : "正在核对报价版本…"}</p>
    );
  const r = data.quote.revisions.find(
    (v) => v.revisionId === data.quote.defaultRevisionId,
  );
  if (!r || !r.priceVersions.length) return <p>尚无可试算的方案</p>;
  if (r.baseInfo.quoteType === "processing")
    return <p>加工报价按工价核对，请进入编辑与确认。</p>;
  const v = r.priceVersions.find((v) => v.id === choice) || r.priceVersions[0];
  return (
    <>
      <div className="v5-plans">
        {r.priceVersions.map((x) => (
          <button
            key={x.id}
            aria-pressed={v.id === x.id}
            onClick={() => set(x.id)}
          >
            {x.name} · {units(x.quantity)} 件 <b>{"¥" + finalPrice(x)}</b>
          </button>
        ))}
      </div>
      {ready(v) ? (
        <Trial
          key={JSON.stringify([r.revisionId, v.id, reset])}
          v={v}
          reset={() => bump((n) => n + 1)}
        />
      ) : (
        <p>用料、工价或汇率信息不完整，补齐后再试算毛利。</p>
      )}
    </>
  );
}
function Trial({ v, reset }: { v: PriceVersion; reset: () => void }) {
  const base = metrics(v);
  const [edit, set] = useState<string>(),
    [diff, adjust] = useState(0),
    [fx, rate] = useState(String(v.pricingParameters.usdCnyRate ?? "")),
    [goal, target] = useState("15");
  const ok =
    v.pricingParameters.laborCurrency !== "USD" || (+fx > 0 && +fx <= 1000);
  const calc = metrics({
    ...v,
    fabrics: v.fabrics.map((x) => ({
      ...x,
      unitPrice: x.unitPrice === null ? null : x.unitPrice * (1 + diff / 100),
    })),
    pricingParameters: {
      ...v.pricingParameters,
      usdCnyRate: ok && fx ? +fx : null,
    },
  });
  const unit = ok ? calc.preMarkupTotal : null;
  const confirmed = v.confirmation?.confirmedGarmentPrice;
  const quoted = finalPrice(v);
  const { input: price, source, sale } = trialBasis(confirmed, quoted, edit);
  const { profit, rate: percent } = margin(sale, unit);
  const total =
    profit !== null && v.quantity !== null ? profit * v.quantity : null;
  const costs = [
    ["面料", calc.fabricCost],
    ["辅料", calc.trimCost],
    ["折算工价", calc.laborRmb],
    ["其他费用", calc.otherCost],
  ] as const;
  return (
    <>
      <div className="v5-basis" aria-live="polite">
        <b>
          {sale === null
            ? "请填写有效售价"
            : "按" +
              source +
              " ¥" +
              units(sale) +
              (v.quantity === null
                ? " · 方案件数待核"
                : " × 方案 " + units(v.quantity) + " 件试算")}
        </b>
        <small>
          基础报价 {quoted === "—" ? "待核" : "¥" + quoted} ·{" "}
          {confirmed == null
            ? "暂无客户确认价"
            : "客户确认价 ¥" + units(confirmed)}
        </small>
      </div>
      <div className="v5-profit">
        <div>
          <small>试算成本 / 件</small>
          <b>{money(unit)}</b>
        </div>
        <div>
          <small>毛利 / 件</small>
          <b data-neg={profit !== null && profit < 0}>{money(profit)}</b>
        </div>
        <div>
          <small>毛利率</small>
          <b data-neg={profit !== null && profit < 0}>{pct(percent)}</b>
        </div>
        <div>
          <small>整单试算毛利{total !== null && total < 0 && " · 亏损"}</small>
          <b data-neg={total !== null && total < 0}>{money(total)}</b>
        </div>
      </div>
      <div className="v5-adjust">
        <div>
          <Tools>
            <h3>单件成本</h3>
            <small>人民币</small>
          </Tools>
          {costs.map(([name, value]) => (
            <div key={name} className="v5-bar">
              <span>{name}</span>
              <i>
                <b
                  style={{
                    width:
                      unit && value
                        ? Math.min(100, (value * 100) / unit) + "%"
                        : "0%",
                  }}
                />
              </i>
              <b>{money(ok ? value : null)}</b>
            </div>
          ))}
          <small>原成本 {money(base.preMarkupTotal)} / 件</small>
        </div>
        <div>
          <Tools>
            <h3>模拟条件</h3>
            <button className="wn-link" onClick={reset}>
              <RotateCcw />
              还原
            </button>
          </Tools>
          <label>
            预期售价（元 / 件）
            <input
              type="number"
              min="0"
              step="0.01"
              value={price}
              onChange={(e) => set(e.target.value)}
            />
          </label>
          <label>
            面料单价变动 {diff > 0 ? "+" : ""}
            {diff}%
            <input
              type="range"
              min="-30"
              max="30"
              value={diff}
              onChange={(e) => adjust(+e.target.value)}
            />
          </label>
          {v.pricingParameters.laborCurrency === "USD" && (
            <label>
              美元工价汇率
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={fx}
                onChange={(e) => rate(e.target.value)}
              />
            </label>
          )}
          <label>
            目标毛利率（%）
            <input
              type="number"
              min="0"
              max="99.99"
              value={goal}
              onChange={(e) => target(e.target.value)}
            />
          </label>
          <p>
            目标售价{" "}
            <b>
              {money(
                unit !== null && goal && +goal >= 0 && +goal < 100
                  ? Math.ceil((unit / (1 - +goal / 100)) * 100) / 100
                  : null,
              )}
            </b>{" "}
            / 件
          </p>
        </div>
      </div>
      <small>
        试算只用于议价，不会改写报价。毛利按售价减加成前成本计算，目标毛利率与报价加成率分开。
      </small>
    </>
  );
}
export function Money(c: Context) {
  const { current, items, go } = c;
  const [year, set] = useState(
    (
      current?.order.contractDeliveryDate ||
      items.find((f) => f.order.contractDeliveryDate)?.order
        .contractDeliveryDate ||
      c.now
    ).slice(0, 4),
  );
  const o = current?.order;
  return (
    <>
      <Heading title="订单毛利与月度关账">
        <button
          className="wn-btn solid"
          onClick={() => go("/closing-center?year=" + year)}
        >
          管理 {year} 关账 <ArrowUpRight />
        </button>
      </Heading>
      <div className="v5-split">
        <article className="v5-panel">
          <Tools>
            <h2>
              {o
                ? (o.salesContractNo || o.orderNo) + " · 单笔预估"
                : "单笔预估"}
            </h2>
            {!current && (
              <select
                aria-label="核算订单"
                value=""
                disabled={!items.length}
                onChange={(e) => c.goStage("money", e.target.value)}
              >
                <option value="" disabled>
                  请选择核算订单
                </option>
                {items.map((f) => (
                  <option key={f.order.id} value={f.order.id}>
                    {f.order.styleNo} ·{" "}
                    {f.order.salesContractNo || f.order.orderNo}
                  </option>
                ))}
              </select>
            )}
          </Tools>
          {o ? (
            <OrderProfit key={o.id} o={o} c={c} />
          ) : (
            !items.length && <p>尚无订单</p>
          )}
        </article>
        <article className="v5-panel">
          <Tools>
            <h2>全公司关账 · 按归属年</h2>
            <div className="v5-tabs">
              <button
                aria-label="上一年"
                disabled={+year <= 2000}
                onClick={() => set(String(+year - 1))}
              >
                ‹
              </button>
              <b>{year}</b>
              <button
                aria-label="下一年"
                disabled={+year >= 2099}
                onClick={() => set(String(+year + 1))}
              >
                ›
              </button>
            </div>
          </Tools>
          <Annual key={year} year={year} />
        </article>
      </div>
    </>
  );
}
type Deal = NonNullable<Awaited<ReturnType<typeof adopted>>["current"]>;
function OrderProfit({ o, c }: { o: Order; c: Context }) {
  const [deal, set] = useState<Deal | null>(),
    [error, fail] = useState(false);
  const { hasPermission: can } = useServerSession();
  useEffect(() => {
    const a = new AbortController();
    adopted(o.id, a.signal)
      .then((r) => {
        if (!a.signal.aborted) set(r.current);
      })
      .catch(() => {
        if (!a.signal.aborted) fail(true);
      });
    return () => a.abort();
  }, [o.id]);
  return (
    <>
      {error ? (
        <p>成交版本读取失败</p>
      ) : deal === undefined ? (
        <p>正在核对成交版本…</p>
      ) : !deal ? (
        <p>该订单尚未采用成交版本。请先核对成交依据。</p>
      ) : !can("quote.view") ||
        !can("quote.cost.view") ||
        !can("commercial.sale.view") ? (
        <p>核算需要报价、成本与销售金额权限。</p>
      ) : (
        <Profit deal={deal} o={o} />
      )}
      <div className="v5-related">
        <button className="wn-link" onClick={() => c.go(ourl(o))}>
          核对成交版本 ↗
        </button>
        <button className="wn-link" onClick={() => c.goStage("orders", o.id)}>
          订单履约 ↗
        </button>
      </div>
    </>
  );
}
function Profit({ deal, o }: { deal: Deal; o: Order }) {
  const data = useQuote(deal.quoteId);
  const [extra, set] = useState("0"),
    [error, fail] = useState("");
  if (!data)
    return <p>{data === null ? "关联报价不可读取" : "正在读取成本依据…"}</p>;
  if (data.expectedVersion !== deal.quoteVersion)
    return <p>当前报价与采用时的快照版本不同，暂不估算毛利。</p>;
  const revision = data.quote.revisions.find(
    (x) => x.revisionId === deal.revisionId,
  );
  if (!revision || revision.baseInfo.quoteType === "processing")
    return <p>没有适用的成衣销售成本，请核对加工产值。</p>;
  const rows = (
    deal.lines?.length
      ? deal.lines
      : [
          {
            priceVersionId: deal.priceVersionId,
            sale: deal.sale,
            quantity: o.quantity,
            colorName: "整单",
          },
        ]
  ).map((l) => {
    const v = revision.priceVersions.find((x) => x.id === l.priceVersionId);
    const cost = v && ready(v) ? metrics(v).preMarkupTotal : null;
    const price =
      l.sale.visibility === "allowed"
        ? adoptedCnyPrice(l.sale.value.price, l.sale.value.currency)
        : null;
    return {
      name: l.colorName,
      currency: l.sale.visibility === "allowed" ? l.sale.value.currency : null,
      quantity: l.quantity === null ? null : Number(l.quantity),
      cost,
      price,
    };
  });
  const known =
    rows.every(
      (l) => l.price !== null && l.cost !== null && l.quantity !== null,
    ) &&
    o.quantity !== null &&
    rows.reduce((s, l) => s + Number(l.quantity), 0) === Number(o.quantity);
  const revenue = known
    ? rows.reduce((s, l) => s + Number(l.price) * Number(l.quantity), 0)
    : null;
  const cost = known
    ? rows.reduce((s, l) => s + Number(l.cost) * Number(l.quantity), 0)
    : null;
  const { profit, rate } = margin(
    revenue,
    cost !== null && extra && +extra >= 0 ? cost + Number(extra) : null,
  );
  return (
    <>
      <div className="v5-profit">
        <div>
          <small>成交金额</small>
          <b>{money(revenue)}</b>
        </div>
        <div>
          <small>报价成本</small>
          <b>{money(cost)}</b>
        </div>
        <div>
          <small>预估毛利{profit !== null && profit < 0 && " · 亏损"}</small>
          <b data-neg={profit !== null && profit < 0}>{money(profit)}</b>
        </div>
        <div>
          <small>毛利率</small>
          <b data-neg={profit !== null && profit < 0}>{pct(rate)}</b>
        </div>
      </div>
      <small>
        {o.styleNo} · 成交 V{deal.version} · {data.quote.quoteCode} /{" "}
        {revision.revisionLabel}
      </small>
      <div className="v5-scroll">
        <table>
          <thead>
            <tr>
              <th>颜色</th>
              <th>件数</th>
              <th>成交单价</th>
              <th>单件成本</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((l, i) => (
              <tr key={i}>
                <td>{l.name}</td>
                <td>{units(l.quantity)}</td>
                <td>
                  {l.currency && l.currency !== "CNY"
                    ? l.currency + " · 未折算"
                    : money(l.price)}
                </td>
                <td>{money(l.cost)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!known && <p>数量、价格或成本未核齐，不能汇总。</p>}
      <label className="v5-extra">
        模拟额外成本（元 / 整单，不入账）
        <input
          type="number"
          min="0"
          step="0.01"
          value={extra}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <p>
        单价显示两位小数，合计按原精度计算。成本取采用方案，未扣实际期间费用。
      </p>
      <button
        className="wn-btn"
        onClick={() =>
          exportRows("订单毛利试算", [
            ["订单", "款号", "颜色", "件数", "成交单价 CNY", "报价成本 CNY/件"],
            ...rows.map((l) => [
              o.salesContractNo || o.orderNo,
              o.styleNo,
              l.name ?? "整单",
              l.quantity ?? "待核",
              l.price ?? "待核",
              l.cost ?? "待核",
            ]),
            ["模拟额外成本", extra],
            ["预估毛利 CNY", profit ?? "待核"],
          ]).catch(() => fail("导出失败，请重试"))
        }
      >
        <FileDown />
        导出试算表
      </button>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
function Annual({ year }: { year: string }) {
  const { hasPermission: can } = useServerSession();
  const sale = can("commercial.sale.view"),
    work = can("commercial.labor.view");
  const [data, set] = useState<ClosingYear | null>();
  useEffect(() => {
    const a = new AbortController();
    const client = createClosingClient({ visibility: () => ({ sale, work }) });
    client
      .year(new URLSearchParams({ year }), () => !a.signal.aborted, a.signal)
      .then((v) => {
        if (!a.signal.aborted) set(v);
      })
      .catch(() => {
        if (!a.signal.aborted) set(null);
      });
    return () => a.abort();
  }, [year, sale, work]);
  if (!data)
    return (
      <p>
        {data === null
          ? "年度数据暂不可用，请进入关账管理核对"
          : "正在读取年度关账…"}
      </p>
    );
  const print = (
    v:
      | ClosingYear["totals"]["garmentSalesCny"]
      | ClosingYear["totals"]["processingUsd"],
  ) =>
    v.visibility === "restricted"
      ? "受限"
      : v.state === "incomplete"
        ? v.blockedPortions + " 项待核"
        : (v.amount?.decimal ?? "—");
  return (
    <>
      <small>全年度 {data.total} 个订单片段 · 数字采用关账服务返回值</small>
      <div className="v5-scroll">
        <table>
          <thead>
            <tr>
              <th>期间</th>
              <th>片段</th>
              <th>销售 CNY</th>
              <th>加工 USD</th>
            </tr>
          </thead>
          <tbody>
            {data.months.map((m) => (
              <tr key={m.month}>
                <td>{m.month}</td>
                <td>{m.portions}</td>
                <td>{m.portions ? print(m.garmentSalesCny) : "—"}</td>
                <td>{m.portions ? print(m.processingUsd) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function Proposal({ order, c }: { order: Order; c: Context }) {
  const { hasPermission: can } = useServerSession();
  const [deal, set] = useState<Deal | null>();
  const allowed = can("quote.cost.view") && can("quote.view");
  useEffect(() => {
    if (!allowed) return;
    const a = new AbortController();
    adopted(order.id, a.signal)
      .then((r) => {
        if (!a.signal.aborted) set(r.current);
      })
      .catch(() => {
        if (!a.signal.aborted) set(null);
      });
    return () => a.abort();
  }, [order.id, allowed]);
  if (!allowed) return null;
  return (
    <details className="v5-proposal">
      <summary>从成交报价核对用料</summary>
      {deal ? (
        <Suggest key={deal.id} deal={deal} order={order} c={c} />
      ) : (
        <p>{deal === null ? "缺少可用的成交版本" : "正在核对成交版本…"}</p>
      )}
    </details>
  );
}
function Suggest({ deal, order, c }: { deal: Deal; order: Order; c: Context }) {
  const data = useQuote(deal.quoteId);
  if (!data)
    return <p>{data === null ? "报价成本不可读取" : "正在读取用料…"}</p>;
  const r = data.quote.revisions.find((v) => v.revisionId === deal.revisionId);
  if (data.expectedVersion !== deal.quoteVersion || !r)
    return <p>采用时的报价版本与现有数据不一致，无法带入。</p>;
  const portions = deal.lines?.length
    ? deal.lines
    : [
        {
          quantity: order.quantity,
          priceVersionId: deal.priceVersionId,
          colorName: "",
        },
      ];
  if (
    !order.quantity ||
    portions.some((p) => !p.quantity) ||
    portions.reduce((n, p) => n + Number(p.quantity), 0) !==
      Number(order.quantity)
  )
    return <p>成交明细数量未核齐，请先核对订单。</p>;
  const suggestions = portions.flatMap((p) => {
    const v = r.priceVersions.find((x) => x.id === p.priceVersionId);
    if (!v) return [];
    return materialUsage(v, p.colorName)
      .filter((x) => x.name && x.usage > 0 && x.unit)
      .map((x) => ({
        ...x,
        source: data.quote.quoteCode + " " + r.revisionLabel + " · " + v.name,
        quantity: p.quantity,
        demand: String(Number((x.usage * Number(p.quantity)).toFixed(4))),
      }));
  });
  return (
    <>
      <small>
        按成交颜色件数和含损耗单耗试算，最多四位小数。请逐行核对库存与规格，避免重复建需求。
      </small>
      <div className="v5-scroll">
        <table>
          <thead>
            <tr>
              {[
                "物料",
                "规格与颜色",
                "单耗 × 件数",
                "建议需求",
                "本单同名行",
                "",
              ].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {suggestions.map((v, i) => {
              const same = c.current!.lines.filter((l) => l.name === v.name);
              const exact = same.some(
                (l) =>
                  l.variant === v.variant &&
                  l.supplier === v.supplier &&
                  l.unit === v.unit,
              );
              return (
                <tr key={i}>
                  <td>
                    {v.name}
                    <small>{v.supplier}</small>
                  </td>
                  <td>{v.variant}</td>
                  <td>
                    {units(v.usage.toFixed(6))} × {units(v.quantity)}
                  </td>
                  <td>
                    {units(v.demand)} {v.unit}
                  </td>
                  <td>{same.length}</td>
                  <td>
                    <button
                      className="wn-link"
                      disabled={exact || !Number(v.demand)}
                      onClick={() => {
                        if (
                          !same.length ||
                          confirm("本单已有同名物料，确认是另一项需求？")
                        )
                          c.open({
                            kind: "line",
                            order: order.id,
                            suggestion: v,
                          });
                      }}
                    >
                      {exact ? "已有同规格" : "带入需求"}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!suggestions.length && <p>无可用单耗记录</p>}
      </div>
    </>
  );
}
