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
        pending: !!result?.problem || !good,
        lines: good?.view.rows.map(line) ?? [],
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
    return { pending, lines: r?.lastGood?.tracking ?? null };
  });
}
export type MaterialIndex = ReturnType<typeof materialIndex> & {
  paused?: boolean;
  tracking?: ReturnType<typeof trackingIndex>;
};
export type MaterialReader = () => Promise<MaterialIndex>;
export const contractKeys = (index: MaterialIndex): TrialContract[] =>
  index.contracts.map(({ sourceId, contract, due }) => ({
    sourceId,
    contract,
    due,
  }));

export function materialPage(
  index: MaterialIndex,
  orders: OwnedContract[],
  id: string | null,
  q: string,
  offset: number,
  limit: number,
) {
  const text = q.trim().toLowerCase();
  const matched = index.contracts
    .filter((t) => {
      // New contracts can be followed before an ERP order exists. A partial or
      // ambiguous link must never attach source rows to another order.
      const links = orders.filter(
        (o) => o.sourceId === t.sourceId || o.contract === t.contract,
      );
      if (!links.length) return id === null;
      const [link] = links;
      return (
        links.length === 1 &&
        link.sourceId === t.sourceId &&
        link.contract === t.contract &&
        orders.filter((o) => o.id === link.id).length === 1 &&
        (id === null || link.id === id)
      );
    })
    .sort(
      (a, b) =>
        a.due.localeCompare(b.due) || a.contract.localeCompare(b.contract),
    );
  const groups = matched
    .map(({ contract, due, style, at, pending, lines }) => {
      const all = [contract, style, due].join(" ").toLowerCase().includes(text);
      const filtered = all
        ? lines
        : lines.filter((v) =>
            [v.code, v.name, v.variant, v.supply, v.suppliers]
              .join(" ")
              .toLowerCase()
              .includes(text),
          );
      return { contract, due, style, at, pending, all, filtered };
    })
    .filter((g) => g.all || g.filtered.length);
  const rows = groups.flatMap(
    ({ contract, due, style, at, pending, filtered }) =>
      filtered.map((item) => ({ contract, due, style, at, pending, item })),
  );
  return {
    checkedAt: index.checkedAt,
    paused: !!index.paused,
    stale: Date.now() - Date.parse(index.checkedAt) > 3600000,
    contracts: groups.length,
    pending: groups.filter((g) => g.pending).map((g) => g.contract),
    total: rows.length,
    rows: rows.slice(offset, offset + limit),
  };
}
export type MaterialPage = ReturnType<typeof materialPage>;
