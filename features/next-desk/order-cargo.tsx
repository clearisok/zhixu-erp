"use client";
import { useState, useEffect } from "react";
import { Card } from "@/components/foundation";
import { type Cargo, flag } from "./model";
export function OrderCargo({ id }: { id: string }) {
  const [data, setData] = useState<Cargo | null>(),
    [failed, error] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    fetch("/api/v1/cargo", {
      signal: c.signal,
      credentials: "same-origin",
      cache: "no-store",
    })
      .then(async (r) => {
        if (!r.ok) throw Error("read");
        const x = await r.json();
        if (!c.signal.aborted) setData(x);
      })
      .catch(() => {
        if (!c.signal.aborted) error(true);
      });
    return () => c.abort();
  }, [id]);
  const lines = data?.lines.filter((l) => l.order_id === id) ?? [];
  const ids = new Set(lines.map((l) => l.id));
  const batches =
    data?.shipments.filter((s) => s.items.some((i) => ids.has(i.line))) ?? [];
  return (
    <Card className="oc-server-detail-section">
      <header>
        <h2>物料与出运 · 手工台账</h2>
      </header>
      <div className="ow-section-body">
        {failed ? (
          "读取失败，请刷新核对"
        ) : !data ? (
          "读取中…"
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
        <small>本地版未连接艾诺科采购流水和成衣出货。</small>
      </div>
    </Card>
  );
}
