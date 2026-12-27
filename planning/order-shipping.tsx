import { ChevronRight, Info } from "lucide-react";
import { type Result } from "./engine";
import { OrderDate } from "./order-date";
import { Grid, fmt, type Focus } from "./views";
import { completion, type Item, type Dispatch } from "./order-decision";
import { marginText } from "./order-comparison";
import { Section, type Panel, qty, md, label } from "./order-panels";
export function Shipments({
  c,
  before,
  proposal,
  items,
  full,
  change,
  inspect,
}: {
  c: Panel;
  before: Result;
  proposal: Dispatch;
  items: Item[];
  full: boolean;
  change: (id: string, include: boolean, ready: string) => void;
  inspect: (focus: Focus) => void;
}) {
  const { lots, options, applied, projected, after, result } = proposal;
  const { p, r } = c;
  const rows = options
    .map((o) => ({ ...o, ...items.find((x) => x.m.id === o.id)! }))
    .sort((a, b) => a.ready.localeCompare(b.ready));
  const missing = r.advice.filter((a) => a.status !== "建议");
  const projectedEvents = p.events.filter((e) => e.fromDomestic);

  const target = result?.summary[0],
    t = target && completion(target, p.orders[0].due);
  const count = lots.length;
  const reference = projected ? before.summary[0] : r.summary[0];
  const gain =
    reference.ship != null &&
    target?.ship != null &&
    target.plan === reference.plan &&
    !reference.incomplete
      ? target.ship - reference.ship
      : 0;
  const disabled = p.basis === "confirmed";
  const delta = items.flatMap(({ m, stock }) => {
    const before = c.baseline.events.find(
      (e) => e.kind === "domestic" && e.material === m.id,
    )?.qty;
    const gross = stock.facts?.domesticGross;
    const additions = (stock.supplements ?? []).map(
      (l) => label(m) + " " + qty(l.qty, m) + " · " + l.ready + " 可发",
    );
    if (before != null && gross != null && gross > before)
      additions.unshift(label(m) + " " + qty(gross - before, m));
    return additions;
  });
  const unlinked = items.filter(
    (x) =>
      (x.first || lots.some((a) => a.material === x.m.id)) &&
      x.stock.facts?.dispatched,
  );
  return (
    <>
      <Section
        title="分批补运"
        meta={
          <span>
            {applied
              ? "已模拟到厂"
              : rows.some((x) => x.active)
                ? "假设备货后 · " + count + " 批"
                : count
                  ? count + " 批建议"
                  : "按物料用期倒排"}
          </span>
        }
      >
        {full ? (
          <button onClick={() => c.adjust(3)}>运输策略</button>
        ) : (
          <button className="text-action" onClick={() => c.go(4)}>
            出运决策
            <ChevronRight />
          </button>
        )}
      </Section>
      {disabled ? (
        <div className="order-note tools">
          当前只计已记到厂量，试算运输需计入有效在途。
          <button
            onClick={() =>
              c.edit((x) => {
                x.basis = "expected";
              })
            }
          >
            切换到含有效在途
          </button>
        </div>
      ) : (
        <>
          {!!unlinked.length && (
            <p className="order-note amber">
              <Info /> 先核对已出库未关联出运的
              {unlinked
                .map(
                  ({ m, stock }) =>
                    label(m) + " " + qty(stock.facts!.dispatched, m),
                )
                .join("、")}
              ，避免重复发运。
            </p>
          )}
          {!!delta.length && (
            <p className="order-note">
              本方案假设国内新增备货为{delta.join("、")}。
            </p>
          )}
          {!!rows.length && (
            <div className="ready-options">
              <div>
                {rows.every((i) => i.stock.domestic === 0)
                  ? "待补物料国内可发量为 0"
                  : "国内可发量不足"}
                ，
                {full ? "勾选要模拟的补料并指定可发日" : "以下按假设备货日试算"}
                。
              </div>
              {full
                ? rows.map(({ m, include, ready, qty: n, stock }) => (
                    <div className="ready-row" key={m.id}>
                      <label>
                        <input
                          type="checkbox"
                          checked={include}
                          onChange={(e) =>
                            change(m.id, e.target.checked, ready)
                          }
                        />
                        {label(m)} · 补 {qty(n, m)}
                      </label>
                      <span>国内可发 {qty(stock.domestic, m)}</span>
                      <label>
                        假设可发日{" "}
                        <OrderDate
                          aria-label={label(m) + "假设可发日"}
                          type="date"
                          min={p.today}
                          value={ready}
                          onChange={(e) => change(m.id, true, e.target.value)}
                        />
                      </label>
                      <button
                        className="text-action"
                        onClick={() => c.adjust(2, m.id)}
                      >
                        调整库存
                      </button>
                      {include && (!ready || ready < p.today) && (
                        <span className="alert">
                          请选择快照当日或之后的日期
                        </span>
                      )}
                    </div>
                  ))
                : null}
            </div>
          )}
          {projected && !applied && (
            <div className="order-note">
              下列为当前模拟到货，刷新后将按新建议重新计算。
              {projectedEvents.map((e) => (
                <div key={e.id}>
                  {label(p.materials.find((m) => m.id === e.material)!)} ·{" "}
                  {fmt(e.qty)} {e.unit} · {e.mode} · {e.date}
                </div>
              ))}
            </div>
          )}
          {count > 0 ? (
            <Grid
              extra="decision-grid freight-grid"
              labels={[
                "批次 / 物料",
                "发运量",
                "方式",
                "拟发日",
                "最晚发运",
                "预计到厂",
                "最晚到厂",
              ]}
            >
              {lots.map((a, i) => {
                const m = p.materials.find((m) => m.id === a.material)!;
                return (
                  <tr key={a.batch}>
                    <td>
                      <button
                        className="link"
                        onClick={() =>
                          inspect({ material: m.id, order: a.order, advice: a })
                        }
                      >
                        第 {i + 1} 批 · {label(m)}
                      </button>
                    </td>
                    <td>{qty(a.qty, m)}</td>
                    <td>
                      <b>{a.mode}</b>
                    </td>
                    <td>{a.depart}</td>
                    <td>{a.latest}</td>
                    <td className={a.late ? "alert" : ""}>
                      {a.eta}
                      {a.late ? (
                        <small className="alert">晚 {a.late} 天</small>
                      ) : null}
                    </td>
                    <td>{a.date}</td>
                  </tr>
                );
              })}
            </Grid>
          ) : (
            <div className="order-note tools">
              {rows.length
                ? "尚未选择补货或填写有效日期"
                : missing.length
                  ? "当前无可直接发运的新增批次"
                  : r.summary[0].first
                    ? "核对已有在途及用料日期，暂不重复建议发运"
                    : "当前无需新增补运"}
              {!full && missing.length > 0 && (
                <button onClick={() => c.go(4)}>查看出运条件</button>
              )}
            </div>
          )}
          {target && t && after && (
            <div className="decision-impact tools">
              <span>
                {applied ? "已按建议模拟到厂" : "按建议到厂后"}，
                {target.incomplete ? (
                  "仍待核"
                ) : (
                  <>
                    预计完成 <b>{fmt(target.ship)} 件</b>
                    {gain > 0
                      ? "（比" +
                        (projected ? "原排单" : "当前") +
                        "多 " +
                        fmt(gain) +
                        " 件）"
                      : ""}{" "}
                    ·{" "}
                    {t.missing
                      ? "仍缺 " + fmt(t.missing) + " 件"
                      : t.finish
                        ? md(t.finish) + " 完工 · " + marginText(t.margin)
                        : t.label}
                  </>
                )}
              </span>
              {!applied && (
                <button
                  className="qc-button-primary"
                  onClick={() => c.load(after)}
                >
                  {projected ? "刷新模拟发运" : "模拟 " + count + " 批到厂"}
                </button>
              )}
              {applied && full && (
                <button onClick={() => c.go(0)}>查看调整后排单</button>
              )}
              {applied && <button onClick={() => c.go(6)}>对比方案</button>}
            </div>
          )}
          {full && missing.length > 0 && (
            <details className="check-group">
              <summary>
                当前的待补、预约与待核明细 · {missing.length} 条
              </summary>
              {missing.map((a, i) => {
                const m = p.materials.find((m) => m.id === a.material)!;
                return (
                  <div className="check-links" key={i}>
                    <button
                      onClick={() =>
                        c.open({ order: a.order, material: m.id, advice: a })
                      }
                    >
                      {label(m)} · {qty(a.qty, m)} · {a.status} · {a.reason}　
                      {a.date}
                    </button>
                  </div>
                );
              })}
            </details>
          )}
        </>
      )}
    </>
  );
}
