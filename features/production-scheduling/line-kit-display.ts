import type { KitItem } from "./line-kits.js";

// Only de-duplicate identical, separately delimited labels (e.g. size + same size).
export function shortSpec(spec: string) {
  const parts = spec.split(/\s+·\s+/u).map((part) => part.trim());
  return parts.length > 1 && parts.every((part) => part === parts[0]) ? parts[0] : spec;
}

// Keep each size and each numbered care label independently inspectable.
export function labelSeries(m: KitItem) {
  return m.name.match(/^(洗标（成分唛）)\d+$/u)?.[1];
}
export function materialFamilies(items: KitItem[]) {
  const families = new Map<string, KitItem[]>();
  const output: KitItem[][] = [];
  for (const m of items) {
    const size = m.sizes?.trim();
    const series = labelSeries(m);
    if (!series && (!size || /[,，、;]/.test(size) || shortSpec(m.spec) !== size)) {
      output.push([m]);
      continue;
    }
    const key = JSON.stringify([
      series ? "labels" : "sizes",
      series || m.name,
      series ? size : null,
      m.color,
      m.phase,
      m.kind,
      m.way,
      m.unit,
      m.colors,
      m.bom?.garment,
    ]);
    const family = families.get(key);
    if (family) family.push(m);
    else {
      const first = [m];
      families.set(key, first);
      output.push(first);
    }
  }
  // A repeated size may stand for different POs or uses. Keep each line separate.
  return output.flatMap((group) =>
    new Set(group.map((m) => (labelSeries(m) ? m.name : m.sizes?.trim()))).size === group.length
      ? [group]
      : group.map((m) => [m]),
  );
}
