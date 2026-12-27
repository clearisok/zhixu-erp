import type { Input, Material } from "./model";
import type { Flow } from "./engine";

// Run one hypothetical receipt against the current expected view. Switching
// basis without isolating the scenario would also activate unrelated drafts.
export function trialArrival(p: Input, m: Material, gap: Flow) {
  if (
    p.basis !== "expected" ||
    m.contracts.length !== 1 ||
    gap.material !== m.id ||
    gap.deadline < p.today ||
    !gap.shortage ||
    gap.shortage < 0 ||
    gap.shortage > 1000000
  )
    return null;
  const next = structuredClone(p);
  next.basis = "simulation";
  delete next.autoTransport;
  for (const material of next.materials) delete material.supplements;
  next.events = next.events.filter((e) => e.kind !== "plan");
  let n = p.events.length;
  while (p.events.some((e) => e.id === "ARR-" + n)) n++;
  next.events.push({
    id: "ARR-" + n,
    material: m.id,
    kind: "plan",
    date: gap.deadline,
    qty: gap.shortage,
    unit: m.unit,
  });
  return next;
}
