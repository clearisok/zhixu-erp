"use client";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import type { MaterialPage } from "../../server/cargo/next-materials";
import { GpsPager, GpsTable, useGpsQuery } from "./gps-client";
import { amount, stamp } from "./gps-model";
import type { Cargo } from "./model";

export function showLiveMaterials(
  edition: Cargo["edition"],
  query: Pick<URLSearchParams, "get" | "has">,
  order: string,
) {
  if (!edition?.materialSync) return false;
  const source = query.get("source");
  if (source) return source === "ainuoke";
  // Explicit legacy order, ledger and GPS links keep their original source.
  return (
    !order &&
    ![
      "gpsRisk",
      "gpsItem",
      "gpsAllocation",
      "line",
      "batch",
      "filter",
      "q",
      "materialRange",
    ].some((k) => query.has(k))
  );
}

export function useLiveSearch(active: boolean, text: string) {
  const q = text.trim(),
    enabled = active && q.length > 0 && q.length <= 160;
  const req = useGpsQuery<MaterialPage>(
    enabled ? "/materials?" + new URLSearchParams({ q, limit: "12" }) : null,
    180,
    undefined,
    true,
    "ainuoke",
  );
  return { ...req, pending: enabled && !req.data && !req.error };
}

function quantity(v: MaterialPage["rows"][number]["item"]["purchase"]) {
  switch (v.state) {
    case "empty":
      return "—";
    case "known":
      return amount(v.quantity) + " " + v.unit;
    case "mixed_units":
      return "多种单位";
    case "allocation_pending":
      return "待分摊";
    case "unit_unknown":
      return (v.quantity === null ? "" : amount(v.quantity) + " ") + "单位待核";
    case "unlinked":
      return "关联待核";
    default:
      return "数量待核";
  }
}

const size = 25;
export function LiveMaterials({ orderId }: { orderId: string }) {
  const query = useSearchParams();
  const [q, find] = useState(query.get("q") ?? ""),
    [start, page] = useState(0);
  const params = new URLSearchParams({
    q,
    limit: String(size),
    offset: String(start),
  });
  if (orderId) params.set("orderId", orderId);
  const { data, retry, error } = useGpsQuery<MaterialPage>(
    "/materials?" + params,
    q ? 180 : 0,
    undefined,
    true,
    "ainuoke",
  );
  return (
    <section className="wg-panel" aria-label="艾诺科物料追踪">
      <div className="wg-row">
        <input
          className="wg-input"
          type="search"
          value={q}
          maxLength={160}
          aria-label="搜索艾诺科物料"
          placeholder="销售合同号、款号、物料、供应商"
          onChange={(e) => {
            page(0);
            find(e.target.value);
          }}
        />
        {data && (
          <small aria-live="polite">
            {data.contracts} 份合同 · {data.total} 条物料需求
          </small>
        )}
        {data && <small>最近核对 {stamp(data.checkedAt)}</small>}
      </div>
      {error ? (
        <p className="wg-pending" role="alert">
          {error}{" "}
          <button className="wn-btn" onClick={retry}>
            重试
          </button>
        </p>
      ) : !data ? (
        <p className="wg-pending" role="status">
          正在读取艾诺科物料…
        </p>
      ) : (
        <>
          {(data.paused || data.stale) && (
            <div className="wn-notice" role="status">
              {data.paused ? "采集已暂停" : "超过一小时未更新"}
              ，显示上次核对的记录
            </div>
          )}
          {data.pending.length > 0 && (
            <div className="wn-notice" role="status">
              待核合同 {data.pending.join("、")}，仅显示已核实的物料。
            </div>
          )}
          <GpsTable
            label="艾诺科物料"
            columns={[
              "销售合同 / 交货期",
              "物料 / 规格",
              "供料 / 供应商",
              "需求",
              "采购",
              "入库",
              "出库",
              "出运",
              "采集时间",
            ]}
            rows={data.rows.map(
              ({ contract, due, style, item: r, at, pending }, i) => ({
                id: contract + "-" + i,
                cells: [
                  <div key="contract">
                    {contract}
                    <small>{[style, due].filter(Boolean).join(" · ")}</small>
                  </div>,
                  <div key="name">
                    {[r.name, r.code].filter(Boolean).join(" ")}
                    <small>
                      {[r.type === "fabric" ? "面料" : "辅料", r.variant]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </div>,
                  <div key="supply">
                    {r.supply || "待核"}
                    <small>{r.suppliers || "—"}</small>
                  </div>,
                  amount(r.need) +
                    " " +
                    (r.unit ||
                      (r.unitStatus === "conflict" ? "单位冲突" : "单位待核")),
                  quantity(r.purchase),
                  quantity(r.inbound),
                  quantity(r.outbound),
                  quantity(r.shipment),
                  <div key="time">
                    {stamp(at)}
                    {pending && <small>上次有效记录</small>}
                  </div>,
                ],
              }),
            )}
          />
          {start >= data.total && start > 0 ? (
            <button className="wn-btn" onClick={() => page(0)}>
              返回第一页
            </button>
          ) : (
            <GpsPager
              label="艾诺科物料翻页"
              total={data.total}
              start={start}
              size={size}
              set={page}
            />
          )}
        </>
      )}
    </section>
  );
}
