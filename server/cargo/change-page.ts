import { beijingDate } from "../ainuoke-source/sync-schedule.js";
import { digest } from "./demand-exceptions.js";
import type { ChangeEvent, ChangeGroup } from "./change-contract.js";
import { round } from "./tracking-values.js";
export type VisibleEvent = ChangeEvent & { unread: boolean };
export function summarize(events: VisibleEvent[], onlyAnomalies: boolean) {
  const active = new Map<string, ChangeGroup>(),
    groups: ChangeGroup[] = [];
  for (const {
    id,
    at,
    evidence: v,
    order,
    contract,
    anchor,
    unread,
  } of events) {
    const day = beijingDate(Date.parse(at));
    const key = digest([
      day,
      order,
      contract,
      anchor,
      v.kind,
      v.line,
      v.parent,
      v.field,
      v.unit,
      v.segment,
    ]);
    let g = active.get(key);
    if (
      !g ||
      v.old === null ||
      g.steps.at(-1)?.after !== v.old ||
      v.flag === "缺行"
    ) {
      g = {
        id,
        day,
        field: v.field,
        order,
        contract,
        name: v.name,
        color: v.color,
        style: v.style,
        supplier: v.supplier,
        unit: v.unit,
        steps: [],
        unread: [],
        net: null,
        alert: false,
      };
      active.set(key, g);
      groups.push(g);
    }
    g.style = v.style;
    g.supplier = v.supplier;
    g.name = v.name;
    g.color = v.color;
    g.alert ||= v.flag === "回退" || v.flag === "缺行";
    g.steps.push({
      id,
      at,
      old: v.old,
      after: v.after,
      flag: v.flag,
      doc: v.doc,
      unit: v.unit,
      previousUnit: v.before?.unit ?? v.unit,
    });
    if (unread) g.unread.push(id);
    const start = g.steps[0].old;
    if (
      start !== null &&
      v.after !== null &&
      g.steps[0].previousUnit === v.unit
    )
      g.net = round(v.after - start);
  }
  return groups
    .filter((g) => !onlyAnomalies || g.alert)
    .sort(
      (a, b) =>
        b.steps.at(-1)!.at.localeCompare(a.steps.at(-1)!.at) ||
        a.id.localeCompare(b.id),
    );
}
