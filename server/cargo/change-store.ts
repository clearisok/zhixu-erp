import type { PoolClient } from "pg";
import type { ChangeEvent } from "./change-contract.js";
import { anchorFor, uniqueSupplier } from "./change-facts.js";
import { digest } from "./demand-exceptions.js";
import type { DemandRow, SavedDemand } from "./demand-contract.js";
import type { Material } from "./tracking-values.js";

export async function appendChanges(
  c: PoolClient,
  binding: string,
  events: ChangeEvent[],
) {
  for (let i = 0; i < events.length; i += 500)
    await c.query(
      `
 INSERT INTO material_change_events (id,binding,sales_order_id,source_id,contract,anchor,occurred_at,evidence)
 SELECT id,$1,"order","sourceId",contract,anchor,at,evidence FROM jsonb_to_recordset($2::jsonb)
 AS x(id text,"order" uuid,"sourceId" text,contract text,anchor text,at timestamptz,evidence jsonb)
 ON CONFLICT (id) DO NOTHING`,
      [binding, JSON.stringify(events.slice(i, i + 500))],
    );
}
// Called inside the existing V5 transaction, after its optimistic version check.
export async function recordDecision(
  c: PoolClient,
  binding: string,
  sourceId: string,
  m: Material,
  row: DemandRow,
  value: SavedDemand | null,
) {
  const {
    rows: [d],
  } = await c.query(
    `SELECT d.id, d.created_at at, u.display_name author
 FROM material_demand_decisions d JOIN app_users u ON u.id=d.actor_id
 WHERE sales_order_id=$1 AND demand_key=$2 AND version=$3`,
    [row.orderId, row.key, row.version + 1],
  );
  const prior = row.saved;
  const unit = value?.unit ?? prior?.unit ?? m.unit;
  const anchor = anchorFor(sourceId, m);
  const proof = {
    style: m.style,
    kind: m.kind,
    spec: m.spec,
    name: m.name,
    color: m.color,
    supplier: uniqueSupplier(m),
    unit,
    doc: "V5 · 第 " + (row.version + 1) + " 版",
    date: "",
    buy: row.purchaseNos.join(" / "),
    line: row.key,
    parent: m.d.map((x) => x.id).join(" / "),
    author: d.author,
    basis: value?.label ?? "撤销人工确认",
  };
  await appendChanges(c, binding, [
    {
      id: digest(["decision", d.id]),
      at: d.at.toISOString(),
      order: row.orderId,
      sourceId,
      contract: m.contract,
      anchor,
      evidence: {
        ...proof,
        field: "人工确认",
        flag: !value ? "撤销" : prior ? "更正" : "确认",
        old: prior?.quantity ?? null,
        after: value?.quantity ?? null,
        ...(prior
          ? { before: { ...proof, unit: prior.unit, basis: prior.label } }
          : {}),
        segment: d.id,
      },
    },
  ]);
}
