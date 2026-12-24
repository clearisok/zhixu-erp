"use client";
import type { Cargo } from "./model";

export function materialRange(
  edition: Cargo["edition"],
  query: { get(name: string): string | null },
) {
  if (edition?.direct || !edition?.trialOrders || query.get("materialRange") === "all")
    return null;
  return new Set(edition.trialOrders);
}

export function MaterialRange({
  all,
  change,
}: {
  all: boolean;
  change: (all: boolean) => void;
}) {
  return (
    <div className="wn-tabs" role="group" aria-label="物料合同范围">
      <button type="button" aria-pressed={!all} onClick={() => change(false)}>
        试用合同
      </button>
      <button type="button" aria-pressed={all} onClick={() => change(true)}>
        全部合同
      </button>
    </div>
  );
}
