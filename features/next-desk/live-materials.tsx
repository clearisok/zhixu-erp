"use client";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import type {
  LiveFilter,
  MaterialPage,
} from "../../server/cargo/next-materials";
import { Drawer } from "@/components/foundation";
import { Facts } from "./gps-details";
import { TrackingFilters, TrackingTable } from "./material-tracking";
import { GpsPager, useGpsQuery } from "./gps-client";
import { amount, stamp, rateText } from "./gps-model";
import type { Cargo } from "./model";

export function showLiveMaterials(
  edition: Cargo["edition"],
  query: Pick<URLSearchParams, "get" | "has">,
  order: string,
) {
  if (!edition?.materialSync) return false;
  const source = query.get("source");
  if (source) return source === "ainuoke";
  if (edition.direct) return false;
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

type Row = MaterialPage["rows"][number];
const size = 25;
const idOf = (r: Row) => JSON.stringify([r.contract, r.at, r.position]);
const lead = (r: Row) =>
  r.days < 0
    ? "交期已过 " + -r.days + " 天"
    : r.days === 0
      ? "今日交货"
      : "距交期 " + r.days + " 天";
const title = (r: Row) =>
  [r.item.name, r.item.code, r.item.variant].filter(Boolean).join(" · ") ||
  "未命名物料";
const need = (r: Row) =>
  amount(r.item.need) +
  " " +
  (r.demand
    ? (r.demand.unit ?? "单位待核")
    : (r.item.unit ??
      r.progress.unit ??
      (r.item.unitStatus === "conflict" ? "单位冲突" : "单位待核")));
function status({ progress: p, item, factory }: Row) {
  if (factory)
    return factory.ended
      ? "厂供已结束"
      : factory.suspended
        ? "厂供待核"
        : factory.difference
          ? "核料变更待核"
          : factory.purpose === "含条核料"
            ? "核料与滚条"
            : factory.purpose === "用途待核"
              ? "厂供待核"
              : factory.purpose + "待核";
  if (p.status === "other") return item.supply + "跟踪";
  if (p.status === "chase") return "自购待催";
  if (p.status === "follow") return "差额待跟进";
  if (p.status === "check") return "待核对";
  return p.dispatched ? "出运已满足" : "入库已满足";
}
function advice(r: Row) {
  const p = r.progress;
  if (p.reasons.length) return p.reasons.join(" · ");
  if (p.status === "other") return r.item.supply + "独立跟踪，不计入自购缺口。";
  if (p.chase)
    return "入库低于采购量的 99%，入库和已出运均未满足需求。请核对供应商交期。";
  if (p.dispatched) return "已出运量达到需求。到厂情况需要单独确认。";
  if (p.stocked) return "已入库数量达到需求。";
  return "入库已达到采购量的 99%，仍有需求缺口，请核对差额。";
}
function FactoryBasis({ row: r }: { row: Row }) {
  const review = r.factory,
    record = r.demand?.factory;
  if (!review || !record) return null;
  const { current: f, versions, count } = record;
  const { difference: d } = review;
  const display = (n: number | null) => (n === null ? "—" : String(n));
  return (
    <>
      <h3>厂供复核 · {review.purpose}</h3>
      <p className="wg-warning">{review.hint}</p>
      <Facts
        rows={[
          ["申购数量", need(r)],
          ["成衣数量", amount(f.pieces)],
          ["采购状态", f.purchase],
          ["单位来源", "面料申购需求"],
          ["核对时间", stamp(r.at)],
          ["单耗", display(f.perPiece)],
          ["损耗", f.loss === null ? "—" : display(f.loss) + "%"],
          ["总耗", display(f.consumption)],
          ["幅宽", f.width],
          ["克重", f.gsm],
          ["登记时间", f.created],
          ["面料成分", f.composition],
        ]}
      />
      <h3>原始备注</h3>
      <p style={{ overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>
        {f.remark || "未填写"}
      </p>
      {d && (
        <div className="wn-notice">
          同规格核料相差 {d.delta > 0 ? "+" : ""}
          {amount(d.delta)} {f.unit}（{amount(d.before)} → {amount(f.quantity)}
          ）。替代关系待确认。
        </div>
      )}
      {review.mismatch > 0 && (
        <p className="wg-warning">
          同款同色另有 {review.mismatch} 条规格不同或不完整的记录，未合并。
        </p>
      )}
      {review.related.length > 0 && (
        <>
          <h3>同规格厂供 · 独立列示</h3>
          {review.related.map((v, i) => (
            <div key={i} className="wg-allocation">
              <b>
                {v.purpose} · {amount(v.quantity)} {f.unit}
              </b>
              <p>
                {v.created} · {v.purchase}
              </p>
              <p style={{ overflowWrap: "anywhere" }}>{v.remark || "未填写"}</p>
            </div>
          ))}
        </>
      )}
      {versions.length > 0 && (
        <>
          <h3>同一明细的变更 · 共 {count} 版</h3>
          <p>以下为最近 {versions.length} 个历史版本，按首次核对时间排列。</p>
          {versions.map(({ fact: v, seen }, i) => (
            <div key={i} className="wg-allocation">
              <b>
                {amount(v.quantity)} {v.unit} · {v.purchase}
              </b>
              <p>
                {stamp(seen)} · {v.color} · 单耗 {display(v.perPiece)} · 总耗{" "}
                {display(v.consumption)}
              </p>
              <p style={{ overflowWrap: "anywhere" }}>{v.remark || "未填写"}</p>
            </div>
          ))}
        </>
      )}
      <p>
        厂供独立核对，滚条预留不追加到需求量，不抵减自购缺口。未向工厂发送通知。
      </p>
    </>
  );
}
function Basis({ row: r, close }: { row: Row; close: () => void }) {
  const { item: v, progress: p } = r;
  const gap = (n: number | null) =>
    n === null ? "—" : amount(n) + " " + p.unit;
  return (
    <Drawer
      open
      onClose={close}
      eyebrow="艾诺科 · 物料追踪"
      title="跟进依据"
      className="wn-drawer wg-drawer"
    >
      <div className="wn wg-detail">
        <h3>{title(r)}</h3>
        <p>
          {[r.contract, r.style, "交货 " + r.due, lead(r)]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {r.factory ? (
          <FactoryBasis row={r} />
        ) : (
          <>
            <h3>{status(r)}</h3>
            <p className={p.reasons.length ? "wg-warning" : undefined}>
              {advice(r)}
            </p>
            <Facts
              rows={[
                ["供料", v.supply],
                ["供应商", v.suppliers],
                ["采集时间", stamp(r.at)],
                ["需求", need(r)],
                [
                  "需求单位依据",
                  r.demand
                    ? (r.demand.problem ??
                      (v.type === "fabric" ? "面料申购需求" : "辅料申购需求"))
                    : "原快照",
                ],
                ["采购", quantity(v.purchase)],
                ["入库", p.noReceipt ? "未见入库流水" : quantity(v.inbound)],
                ["需求未入库", gap(p.demandGap)],
                ["采购未入库", gap(p.purchaseGap)],
                ["入库率（按采购）", rateText(p.rate)],
                [
                  "出库",
                  p.issued === null ? quantity(v.outbound) : gap(p.issued),
                ],
                ["出运原记录（含预约）", quantity(v.shipment)],
                ["已出运", gap(p.sent)],
                ["预约出运", gap(p.reserved)],
                ["出运记录", p.shipments === null ? "—" : p.shipments + " 笔"],
                ["到厂记录", "该报表未提供"],
              ]}
            />
            {p.unit && (
              <p>
                {`跟进参考单位为「${p.unit}」，物料报表与采购明细一致。出库和出运沿用跟进参考，原始单位保留。`}
              </p>
            )}
            {p.noReceipt && (
              <p>本次完整报表没有入库明细，按已登记入库 0 计算跟进差额。</p>
            )}
            {p.demandGap !== null && (
              <p>
                需求未入库按需求减入库计算，采购未入库按采购减入库计算。两项最低为零，预约出运不计入已出运。
              </p>
            )}
          </>
        )}
      </div>
    </Drawer>
  );
}

export function LiveMaterials({ orderId }: { orderId: string }) {
  const query = useSearchParams();
  const [q, find] = useState(query.get("q") ?? ""),
    [start, page] = useState(0),
    [filter, select] = useState<LiveFilter>("all"),
    [focus, pick] = useState("");
  const params = new URLSearchParams({
    q,
    limit: String(size),
    offset: String(start),
    filter,
  });
  if (orderId) params.set("orderId", orderId);
  const { data, retry, error } = useGpsQuery<MaterialPage>(
    "/materials?" + params,
    q ? 180 : 0,
    undefined,
    true,
    "ainuoke",
  );
  const counts = data?.counts;
  const detail = data?.rows.find((r) => idOf(r) === focus);
  return (
    <section className="wg-panel" aria-label="艾诺科物料追踪">
      <div className="wg-row wg-track-tools">
        <TrackingFilters<LiveFilter>
          active={filter}
          select={(value) => {
            page(0);
            select(value);
          }}
          choices={[
            ["all", "全部", counts?.all ?? 0],
            ["chase", "自购待催", counts?.chase ?? 0],
            ["follow", "差额待跟进", counts?.follow ?? 0],
            ["check", "待核对", counts?.check ?? 0],
            ["covered", "已满足", counts?.covered ?? 0],
            ["other", "其他跟进", counts?.other ?? 0],
          ]}
        />
        <input
          type="search"
          className="wg-input"
          value={q}
          maxLength={160}
          aria-label="搜索艾诺科物料"
          placeholder="合同、款号、物料、供应商、厂供备注"
          onChange={(e) => {
            page(0);
            find(e.target.value);
          }}
        />
      </div>
      {error ? (
        <p className="wg-pending" role="alert">
          {error}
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
          <div className="wg-track-summary">
            <small aria-live="polite">
              {data.contracts} 份合同 · {amount(data.total)} 条物料需求
            </small>
            {(!!data.factoryCount || filter === "factory") && (
              <button
                className="wn-link"
                aria-pressed={filter === "factory"}
                onClick={() => {
                  page(0);
                  select(filter === "factory" ? "all" : "factory");
                }}
              >
                {filter === "factory"
                  ? "返回全部物料"
                  : "查看厂供面料 " + data.factoryCount}
              </button>
            )}
            <small>最近核对 {stamp(data.checkedAt)}</small>
          </div>
          {filter === "factory" && (
            <div className="wn-notice">
              厂供面料按申购行列示。核料和预留需分别确认，未合并数量。
            </div>
          )}
          {data.continuity?.status === "delayed" && !data.paused && !data.stale ? (
            <div role="alert">同步延迟，最近完整更新 {stamp(data.continuity.at)}</div>
          ) : (data.paused || data.stale) && (
            <div className="wn-notice" role={data.continuity ? "alert" : "status"}>
              {data.continuity && data.continuity.status !== "ok"
                ? "同步异常" + (data.continuity.at ? "，最近完整更新 " + stamp(data.continuity.at) : "")
                : data.paused ? "采集已暂停" : "超过一小时未更新"}
              ，显示上次记录，暂停催料判断
            </div>
          )}
          {!!data.pendingDetails.length && (
            <div className="wn-notice" role="status">
              待核合同{" "}
              {data.pendingDetails
                .map((x) => x.contract + "（" + x.reason + "）")
                .join("、")}
              ，仅显示已核实的物料。
            </div>
          )}
          <TrackingTable
            label="艾诺科物料"
            rows={data.rows.map((r) => {
              const { progress: p, item: v } = r;
              return {
                id: idOf(r),
                group: {
                  id: r.contract,
                  heading: (
                    <>
                      <b>{r.contract}</b>
                      {r.style && <span>款号 {r.style}</span>}
                      <span>交货 {r.due}</span>
                      <span className={r.days <= 0 ? "wg-track-short" : ""}>
                        {lead(r)}
                      </span>
                      {r.pending && <strong>上次有效记录</strong>}
                    </>
                  ),
                },
                name: title(r),
                info: [v.supply, v.suppliers].filter(Boolean).join(" · "),
                open: () => pick(idOf(r)),
                need: need(r),
                purchase: quantity(v.purchase),
                inbound: p.noReceipt ? "未见入库" : quantity(v.inbound),
                gap: p.demandGap,
                outbound:
                  p.issued === null ? quantity(v.outbound) : amount(p.issued),
                sent:
                  p.sent !== null
                    ? amount(p.sent)
                    : v.shipment.state === "empty"
                      ? "—"
                      : "待核",
                arrival: "未提供",
                status: status(r),
                tone: r.factory
                  ? "indigo"
                  : p.chase || p.reasons.length
                    ? "yellow"
                    : p.status === "covered"
                      ? "green"
                      : "indigo",
                note: r.factory
                  ? r.factory.hint
                  : p.reasons[0] ||
                    (p.rate !== null ? "入库率 " + rateText(p.rate) : ""),
              };
            })}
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
          {detail && <Basis row={detail} close={() => pick("")} />}
        </>
      )}
    </section>
  );
}
