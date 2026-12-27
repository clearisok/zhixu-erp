import type { GpsBatch, GpsSnapshot, GpsTrack, GpsItem } from "./gps-source.js";
import type { matchContracts } from "./gps-view.js";
import { digest } from "./demand-exceptions.js";

export type Linked = ReturnType<typeof matchContracts>;
export type Receipt = {
  group_key: string;
  fingerprint: string;
  arrived: string;
};
export type Line = {
  owner?: string;
  track: GpsTrack;
  item: GpsItem;
  batch: GpsBatch;
};
export function today() {
  return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
}

// Index the entire source before applying any contract filter. A missing or
// ambiguous owner blocks the whole invoice, even if other rows are visible.
export function batches(
  s: GpsSnapshot,
  linked: Linked,
  include: (key: string) => boolean,
) {
  const owners = new Map(
    linked.flatMap((o) => o.tracks.map((t) => [t, o.id] as const)),
  );
  const groups = new Map<string, Line[]>();
  for (const track of s.orders)
    for (const item of track.items)
      for (const batch of item.batches) {
        if (!include(batch.group)) continue;
        const lines = groups.get(batch.group) ?? [];
        lines.push({ owner: owners.get(track), track, item, batch });
        groups.set(batch.group, lines);
      }
  return groups;
}
export function evidence(lines: Line[]) {
  const members = lines
    .map(({ owner, track, item, batch: b }) => ({
      owner,
      contract: track.contract,
      sourceId: track.sourceId,
      item: item.id,
      line: b.id,
      issue: b.issue,
      dispatch: b.dispatch,
      day: b.issueDay,
      mode: b.issueMode,
      invoice: b.invoice,
      originals: b.mergedFrom ? [] : b.originals,
      quantity: b.qty,
    }))
    .sort((a, b) => a.line.localeCompare(b.line));
  return { members, fingerprint: digest(members) };
}
