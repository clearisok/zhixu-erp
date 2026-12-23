import type { MaterialProgressView } from "../../features/ainuoke-material-progress/projection.js";
import { businessTransactionCounts } from "../../features/ainuoke-material-progress/business-facts.js";

// Restricted test input only. Never load this reference into the read model,
// publish tracker quantities to orders, or print contracts/amounts in CI.
export type TrackerReference = {
  demands: Record<
    string,
    {
      need: number;
      type: string;
      provide: string;
      unit: string;
      blocked: boolean;
    }
  >;
  entities: Record<
    "AP" | "BF" | "BU",
    Record<string, { d: string; q: number }>
  >;
  shipments: { bm: string; d: string; q: number }[];
};
export function compareTrialFacts(
  view: MaterialProgressView,
  reference: TrackerReference,
) {
  const demandIds = new Set(Object.keys(reference.demands));
  const refs = {
    AP: new Map(Object.entries(reference.entities.AP)),
    BF: new Map(Object.entries(reference.entities.BF)),
    BU: new Map(Object.entries(reference.entities.BU)),
  };
  const batches = new Map(
    reference.shipments.map((b) => [b.bm + "|" + b.d, b.q]),
  );
  let differences = reference.shipments.length - batches.size,
    unconfirmedDemandUnits = 0,
    review = 0;
  for (const row of view.rows) {
    const id = "D" + row.demand.sourceDetailId,
      d = reference.demands[id];
    const fabric = row.demand.materialType === "fabric";
    if (
      !d ||
      !demandIds.delete(id) ||
      d.type !== (fabric ? "面料" : "辅料") ||
      d.provide !== row.demand.supplyMethod ||
      d.need !== row.demand.requiredQuantity
    )
      differences++;
    if (d?.unit && !row.unit) unconfirmedDemandUnits++;
    if (d?.blocked || row.unverifiedEvents?.length) review++;
    for (const [kind, events] of [
      ["AP", row.purchases],
      ["BF", row.inbounds],
      ["BU", row.outbounds],
    ] as const) {
      for (const event of events) {
        const key =
          (fabric ? "FAB" : "ACC") +
          ":" +
          kind +
          ":" +
          event.relation?.sourceDetailId;
        const fact = refs[kind].get(key);
        if (!fact || fact.d !== id || fact.q !== event.quantity) differences++;
        refs[kind].delete(key);
      }
    }
    for (const event of row.shipments) {
      // Do not certify a per-demand quantity from an unallocated shared shipment.
      if (event.relation?.status !== "linked") {
        review++;
        continue;
      }
      const key = "BM" + event.relation.sourceDetailId + "|" + id;
      if (!batches.has(key) || batches.get(key) !== event.quantity)
        differences++;
      batches.delete(key);
    }
  }
  differences +=
    demandIds.size + refs.AP.size + refs.BF.size + refs.BU.size + batches.size;
  return {
    demands: view.rows.length,
    ...businessTransactionCounts(view.rows),
    differences,
    unconfirmedDemandUnits,
    review,
  };
}
