import type { PoolClient } from "pg";
import { effectiveOrderJoins, sourceOwnerSql } from "../sales-orders/effective-order-sql.js";
import type { DemandRow } from "./demand-contract.js";
import { colorKey } from "./tracking-index.js";
import { garmentBasis, round, type Material } from "./tracking-values.js";

type Color = { name: string; pieces: number };
export async function readMaterialColors(c: PoolClient, ids: string[]) {
  const result = new Map<string, Color[]>();
  if (!ids.length) return result;
  const { rows } = await c.query<Color & { id: string }>(`
    SELECT so.id::text id, trim(d.color_name) AS name, d.quantity::float8 AS pieces
    FROM sales_orders so ${effectiveOrderJoins(true)}
    JOIN ainuoke_sales_order_color_mirrors d ON d.sales_order_id=${sourceOwnerSql(true)}
    WHERE so.lifecycle_state<>'cancelled' AND attribution.effective_order_id=so.id AND so.id=ANY($1::uuid[])
    ORDER BY so.id,d.color_name,d.source_line_identity`, [ids]);
  for (const row of rows) {
    const group = result.get(row.id) ?? [];
    group.push(row);
    result.set(row.id, group);
  }
  return result;
}

// A bare code or name may identify one colour, never resolve two different
// full codes by their shared name. The material's own colour is not evidence.
function match(name: string, colors: Color[]) {
  const key = colorKey(name);
  if (!key || /^(通用|全部|全色|待定|待核|未定|ALL)$/u.test(key)) return;
  const exact = colors.filter((c) => colorKey(c.name) === key);
  if (exact.length) return exact.length === 1 ? exact[0] : undefined;
  const code = /^(\d{3})(?!\d)/u;
  const candidates = colors.filter((c) => {
    const other = colorKey(c.name);
    if (!other) return false;
    if (code.test(key) && code.test(other))
      return (key.length === 3 || other.length === 3) && key.slice(0, 3) === other.slice(0, 3);
    return key.replace(code, "") === other.replace(code, "");
  });
  return candidates.length === 1 ? candidates[0] : undefined;
}

export function garmentDetails(
  material: Material,
  row: DemandRow,
  colors: Color[],
  factor: (from: string) => number | null | undefined,
) {
  const selection = row.saved?.selection ?? row.recommended;
  const selected = selection?.kind === "lines" && !["changed", "review", "blocked"].includes(row.status)
    ? new Set(selection.ids) : null;
  const byColor = new Map<string, NonNullable<Material["garment"]>[number]>();
  for (const d of material.d) {
    if (selected && !selected.has(d.id)) continue;
    const evidence = d[garmentBasis];
    const gross = evidence?.gross;
    const conversion = d.requestUnit && selected && !row.issue && !material.unitMixed
      ? factor(d.requestUnit) : null;
    const usage = gross != null && conversion && Number.isFinite(gross * conversion)
      ? round(gross * conversion) : null;
    const names = evidence?.colors ?? [d.styleColor ?? ""];
    for (const name of names.length ? names : [""]) {
      const found = match(name, colors);
      const color = found?.name || name || "待核";
      const key = colorKey(color);
      const previous = byColor.get(key);
      // Multiple sizes can share one colour. Count it once and never average
      // different rates or turn a partial rate into a per-colour fact.
      if (previous) {
        if (previous.usage !== usage) previous.usage = null;
      } else {
        byColor.set(key, {
          color,
          pieces: found && Number.isSafeInteger(found.pieces) && found.pieces >= 0 ? found.pieces : null,
          usage,
        });
      }
    }
  }
  return [...byColor.values()];
}
