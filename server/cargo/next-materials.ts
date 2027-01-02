import { reviewFactory } from "../ainuoke-source/factory-review.js";
import { hasCurrentLines, visibleLines } from "../ainuoke-source/material-reconciliation.js";
import { materialProgress } from "./material-progress.js";
import { beijingDate } from "../ainuoke-source/sync-schedule.js";
import type { TrackingEvidence } from "../ainuoke-source/material-units.js";
import type {
  LiveState,
  TrialContract,
} from "../ainuoke-source/material-trial.js";
import type { ProgressRow } from "../../features/ainuoke-material-progress/projection.js";
import type { MaterialFlow } from "../../features/ainuoke-material-progress/business-facts.js";
import type { OwnedContract } from "./contract-scope.js";

function line(r: ProgressRow) {
  const d = r.demand;
  const flow = (kind: MaterialFlow) => {
    const value = r.business?.flows[kind];
    return {
      state: value?.state ?? "incomplete",
      quantity: value?.quantity ?? null,
      unit: value?.unit ?? null,
    };
  };
  return {
    type: d.materialType,
    code: d.materialCode,
    name: d.materialName,
    variant: [d.materialColor, d.specification].filter(Boolean).join(" · "),
    supply: d.supplyMethod,
    suppliers: [
      ...new Set(r.purchases.map((p) => p.supplier).filter(Boolean)),
    ].join("、"),
    need: d.requiredQuantity,
    unit: r.unit,
    unitStatus: r.unitStatus,
    purchase: flow("purchase"),
    inbound: flow("inbound"),
    outbound: flow("outbound"),
    shipment: flow("shipment"),
  };
}

// Never serialize prices, user names, full events, source keys or session evidence into the app.
export function materialIndex(state: LiveState) {
  return {
    checkedAt: state.checkedAt,
    review: state.review,
    contracts: state.active.map((t) => {
      const result = state.results.get(t.sourceId),
        good = result?.lastGood;
      return {
        ...t,
        style: good?.view.order.styleNo ?? "",
        at: good?.at ?? null,
        pending: !!result?.problem || !good || !hasCurrentLines(good),
        lines: good ? visibleLines(good).map((v) => line(v.row)) : [],
      };
    }),
  };
}
// The v1 index remains byte-compatible. Keep derived evidence alongside it,
// bound to the same manifest, in the same active-contract and line order.
export function trackingIndex(state: LiveState) {
  return state.active.map((t) => {
    const r = state.results.get(t.sourceId);
    const pending = !r
      ? "还未轮到采集"
      : r.problem === "trial_empty_report"
        ? "物料报表为空"
        : r.problem === "trial_missing_demand"
          ? "本次缺少历史需求"
          : r.problem || !r.lastGood
            ? "本次采集未通过核对"
            : null;
    const good = r?.lastGood;
    const held = good?.reconciliation?.held;
    if (good && held?.length) {
      const rows = visibleLines(good);
      const split = rows.length - held.length;
      return {
        pending,
        lines: rows.map((l): TrackingEvidence => l.proof ?? {
          unit: null, reasons: ["等待下一轮核实单位"], issued: null,
          sent: null, reserved: null, shipments: 0,
        }),
        heldAt: rows.map((l, i) => i < split ? null : l.at),
      };
    }
    return { pending, lines: good?.tracking ?? null };
  });
}
export type MaterialIndex = ReturnType<typeof materialIndex> & {
  paused?: boolean;
  continuity?: import("../edge/continuity.js").Continuity;
  tracking?: ReturnType<typeof trackingIndex>;
};
export type MaterialReader = () => Promise<MaterialIndex>;
export const contractKeys = (index: MaterialIndex): TrialContract[] =>
  index.contracts.map(({ sourceId, contract, due }) => ({
    sourceId,
    contract,
    due,
  }));

export const liveFilters = [
  "all",
  "chase",
  "follow",
  "check",
  "covered",
  "other",
  "factory",
] as const;
export type LiveFilter = (typeof liveFilters)[number];
const ranks = { chase: 0, follow: 1, check: 2, other: 3, covered: 4 };

function followLine(
  item: ReturnType<typeof line>,
  proof: TrackingEvidence | undefined,
  hold: string[],
) {
  const reasons = [...hold, ...(proof?.reasons ?? ["等待下一轮核实单位"])];
  const { purchase, inbound } = item;
  const unit = proof?.unit ?? null;
  const sent = proof?.sent ?? null;
  const self = item.supply === "自购";
  if (!reasons.length) {
    if (
      !unit ||
      purchase.state !== "known" ||
      purchase.unit !== unit ||
      purchase.quantity === null ||
      purchase.quantity <= 0
    )
      reasons.push("采购数量或单位待核");
    if (
      inbound.state !== "empty" &&
      (inbound.state !== "known" ||
        inbound.unit !== unit ||
        inbound.quantity === null)
    )
      reasons.push("入库数量或单位待核");
    if (item.shipment.state !== "empty" && sent === null)
      reasons.push("出运分配或日期待核");
  }
  const valid = !reasons.length;
  // A verified, complete empty receipt set is zero *recorded* receipts. Keep
  // original nullable quantities intact and label this case in both views.
  const noReceipt = valid && inbound.state === "empty";
  const metrics = materialProgress({
    valid: valid && self,
    need: item.need,
    purchase: purchase.quantity,
    inbound: noReceipt ? 0 : inbound.quantity,
    supply: item.supply,
    sent: sent ?? 0,
  });
  const status = !valid
    ? "check"
    : !self
      ? "other"
      : metrics.chase
        ? "chase"
        : metrics.stocked || metrics.dispatched
          ? "covered"
          : "follow";
  return {
    ...metrics,
    status,
    unit,
    reasons,
    noReceipt,
    sent,
    issued: proof?.issued ?? null,
    reserved: proof?.reserved ?? null,
    shipments: proof?.shipments ?? null,
  } as const;
}

export function materialPage(
  index: MaterialIndex,
  orders: Pick<OwnedContract, "id" | "sourceId" | "contract" | "due" | "cancelled">[],
  id: string | null,
  q: string,
  offset: number,
  limit: number,
  filter: LiveFilter = "all",
  now = Date.now(),
) {
  const today = beijingDate(now);
  const expired = (at: string | null) =>
    !at ||
    !Number.isFinite(Date.parse(at)) ||
    now - Date.parse(at) > 3600000 ||
    Date.parse(at) > now + 60000;
  const stale = expired(index.checkedAt);
  const text = q
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .split(/\s+/u)
    .filter(Boolean);
  const match = (fields: unknown[]) => {
    const joined = fields.join(" ").normalize("NFKC").toLowerCase();
    return text.every((t) => joined.includes(t));
  };
  const counts = {
    all: 0,
    chase: 0,
    follow: 0,
    check: 0,
    other: 0,
    covered: 0,
  };
  let factoryCount = 0;
  const pendingDetails: { contract: string; reason: string }[] = [];
  const groups = index.contracts
    .flatMap((t, i) => {
      const { contract, due, style, at, pending, lines } = t;
      // Keep the manifest ordinal until *after* identity and access checks.
      const links = orders.filter(
        (o) => o.sourceId === t.sourceId || o.contract === contract,
      );
      const [link] = links;
      if (link?.cancelled) return [];
      if (
        !link
          ? id !== null
          : links.length !== 1 ||
            link.sourceId !== t.sourceId ||
            link.contract !== contract ||
            orders.filter((o) => o.id === link.id).length !== 1 ||
            (id !== null && link.id !== id)
      )
        return [];
      const check = index.tracking?.[i];
      const reason = check?.pending ?? (pending ? "本次采集待核" : null);
      const hold = reason
        ? [reason]
        : index.paused
          ? ["采集暂停"]
          : stale || expired(at)
            ? ["物料记录已超过一小时未核对"]
            : [];
      const all = match([contract, style, due]);
      const days = (Date.parse(due) - Date.parse(today)) / 86400000;
      const aligned =
        check?.lines?.length === lines.length ? check.lines : undefined;
      const peers =
        aligned?.flatMap((p) =>
          p.demand?.factory ? [p.demand.factory] : [],
        ) ?? [];
      const rows = lines.flatMap((item, j) => {
        const proof = aligned?.[j];
        const heldAt = check?.heldAt?.[j];
        const blockers = heldAt ? ["本物料缺少历史需求，待核对", ...hold] : hold;
        const fabric = item.type === "fabric" && item.supply === "厂供";
        const record = fabric ? proof?.demand?.factory : undefined;
        const factory = record
          ? reviewFactory(record, peers, blockers.length > 0)
          : undefined;
        if (
          !all &&
          !match([
            contract,
            style,
            due,
            item.code,
            item.name,
            item.variant,
            item.supply,
            item.suppliers,
            factory?.purpose,
            record?.current.remark,
          ])
        )
          return [];
        if (fabric) factoryCount++;
        const progress = followLine(item, proof, blockers);
        counts.all++;
        counts[progress.status]++;
        return [
          {
            contract,
            due,
            style,
            days,
            at: heldAt ?? at,
            pending: pending || !!heldAt,
            item,
            demand: proof?.demand,
            factory,
            progress,
            position: j,
          },
        ];
      });
      if (!all && !rows.length) return [];
      if (reason) pendingDetails.push({ contract, reason });
      else if (rows.some((r) => r.pending))
        pendingDetails.push({ contract, reason: "部分物料缺少历史需求，已保留上次有效记录" });
      const visible = rows
        .filter((r) =>
          filter === "factory"
            ? r.item.type === "fabric" && r.item.supply === "厂供"
            : filter === "all" || r.progress.status === filter,
        )
        .sort((a, b) => ranks[a.progress.status] - ranks[b.progress.status]);
      if (!visible.length && filter !== "all") return [];
      return [
        {
          contract,
          due,
          rows: visible,
          rank: visible.length
            ? ranks[visible[0].progress.status]
            : ranks.check,
        },
      ];
    })
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        a.due.localeCompare(b.due) ||
        a.contract.localeCompare(b.contract),
    );
  const rows = groups.flatMap((g) => g.rows);
  return {
    checkedAt: index.checkedAt,
    paused: !!index.paused,
    ...(index.continuity ? { continuity: index.continuity } : {}),
    stale,
    contracts: groups.length,
    counts,
    factoryCount,
    pending: pendingDetails.map((v) => v.contract),
    pendingDetails,
    total: rows.length,
    rows: rows.slice(offset, offset + limit),
  };
}
export type MaterialPage = ReturnType<typeof materialPage>;
