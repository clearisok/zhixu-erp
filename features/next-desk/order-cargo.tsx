"use client";
import { Badge, useCargo } from "./boards";
import { useProtectedRouter } from "@/components/foundation/server-navigation-protection";
import { Card, Button } from "@/components/foundation";
import { focusLink, flag, stage, todayCN, units } from "./model";
export function OrderCargo({ id }: { id: string }) {
  const router = useProtectedRouter();
  const { data, info } = useCargo();
  const today = todayCN();
  const lines = data?.lines.filter((l) => l.order_id === id) ?? [];
  const ids = new Set(lines.map((l) => l.id));
  const batches =
    data?.shipments.filter((s) => s.items.some((i) => ids.has(i.line))) ?? [];
  return (
    <Card className="oc-server-detail-section">
      <header>
        <h2>物料与出运 · 手工台账</h2>
        <Button variant="secondary" onClick={() => router.push(focusLink(id))}>
          在跟单台处理
        </Button>
      </header>
      <div className="ow-section-body">
        {!data ? (
          info
        ) : !lines.length ? (
          "本单尚未登记物料"
        ) : (
          <div className="wn-facts">
            {["入库满足", "入库不足", "待核实", "厂供单列"].map((k) => (
              <span key={k}>
                {k}
                <b>{lines.filter((l) => flag(l) === k).length} 项</b>
              </span>
            ))}
            <span>
              待到厂明细
              <b>
                {
                  batches
                    .flatMap((s) => s.items)
                    .filter((i) => ids.has(i.line) && !i.arrived).length
                }{" "}
                行
              </b>
            </span>
          </div>
        )}
        {lines.length > 0 && (
          <div className="ow-table-scroll">
            <table aria-label="物料数量明细">
              <thead>
                <tr>
                  {[
                    "物料",
                    "单位",
                    "需求",
                    "采购",
                    "入库",
                    "出库",
                    "可用",
                    "出运",
                    "到厂",
                  ].map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.id}>
                    <td>
                      {l.name}
                      <small>{l.variant}</small>
                    </td>
                    <td>{l.unit}</td>
                    <td>{units(l.demand)}</td>
                    <td>
                      {l.supply === "自购"
                        ? l.purchased === null
                          ? "未登记"
                          : units(l.purchased)
                        : l.supply}
                    </td>
                    {[
                      l.inbound,
                      l.outbound,
                      l.available,
                      l.shipped,
                      l.arrived,
                    ].map((v, i) => (
                      <td key={i}>{units(v)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {batches.map((b) => {
          const items = b.items.filter((i) => ids.has(i.line));
          const status = stage({ ...b, items }, today);
          return (
            <details className="wb-batch" key={b.id}>
              <summary>
                <b>{b.invoice}</b>
                <span>
                  {b.mode} · {b.departed} 出运
                </span>
                <Badge
                  tone={
                    status === "全部到厂"
                      ? "green"
                      : status === "在途"
                        ? "indigo"
                        : "yellow"
                  }
                >
                  {status}
                </Badge>
              </summary>
              {items.map((item) => (
                <div className="wb-row" key={item.line}>
                  <span>
                    {lines.find((l) => l.id === item.line)?.name} ·{" "}
                    {units(item.amount)}{" "}
                    {lines.find((l) => l.id === item.line)?.unit}
                  </span>
                  <span>
                    {item.arrived
                      ? "已到 " + item.arrived
                      : b.eta
                        ? "预计 " + b.eta
                        : "待补时效"}
                  </span>
                </div>
              ))}
            </details>
          );
        })}
        <small>本地版未连接艾诺科采购流水和成衣出货。</small>
      </div>
    </Card>
  );
}
