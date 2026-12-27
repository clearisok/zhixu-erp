import { beijingDate, validDateOnly } from "../ainuoke-source/sync-schedule.js";
import { digest } from "./demand-exceptions.js";
import { batchPhase } from "./gps-view.js";
import { transitDays } from "./direct-freight.js";
import type { GpsSnapshot } from "./gps-source.js";
import { batches, type Linked, type Line } from "./shipment-scope.js";

export type TransitCalendar = {
  // A missing key is outside the calendar. An explicit null is a pending ETA.
  dates: Record<string, string | null>;
  revision: string;
  freshFor: number;
  history: boolean;
};
type Sample = { id: string; departed: string; arrived: string; days: number };

function reliable({ owner, track, item, batch: b }: Line, day: string) {
  return (
    owner &&
    track.active &&
    !track.failed &&
    !item.stale &&
    !item.blocked &&
    !item.unitConflict &&
    !item.excluded &&
    !item.review &&
    !!b.invoice &&
    !b.unresolved &&
    !b.mergeConflict &&
    !b.undated &&
    Number.isFinite(b.qty) &&
    b.qty > 0 &&
    validDateOnly(b.issueDay) &&
    validDateOnly(b.day) &&
    b.issueDay <= b.day &&
    b.day <= day
  );
}

// Receipts copy tracks for this request only. Restore the full source catalogue
// around those copies so an unmatched contract can never shrink a shared ticket.
export function transitScope(
  s: GpsSnapshot,
  linked: Linked,
  user: string,
  history: boolean,
  receipts: ReadonlySet<string>,
  now = Date.now(),
  collect = false,
) {
  const projected = new Map(linked.flatMap((o) => o.tracks.map((t) => [t.track, t] as const)));
  const orders = s.orders.map((t) => projected.get(t.track) ?? t);
  const day = beijingDate(now);
  const age = now - Date.parse(s.capturedAt);
  const freshFor = Number.isFinite(age) && age >= -60000 && age <= 3600000 ? 3600001 - age : 0;
  const dates: TransitCalendar["dates"] = {};
  const samples = new Map<string, Sample[]>();
  const basis: unknown[] = [user, s.day, s.capturedAt, day, history];
  for (const [id, lines] of batches({ ...s, orders }, linked, () => true)) {
    if (s.incompleteBatches?.has(id) || !lines.every((l) => reliable(l, s.day))) continue;
    const members = lines.map((l) => l.batch),
      first = members[0];
    if (
      !members.every((b) => b.invoice === first.invoice && b.day === first.day && b.eta === first.eta) ||
      !members.some((b) => b.issueDay === first.day) ||
      (first.eta !== null && (!validDateOnly(first.eta) || first.eta < first.day!))
    )
      continue;
    const mode = first.issueMode;
    const departed = first.issueDay!;
    const arrived = first.arrived;
    if (arrived) {
      if (
        !history ||
        !mode ||
        !transitDays.has(mode) ||
        !validDateOnly(arrived) ||
        arrived < departed ||
        arrived > day ||
        !(first.arrivalSource === "manual" || (first.arrivalSource === "recorded" && arrived <= s.day)) ||
        !members.every(
          (b) =>
            !b.review &&
            b.issueMode === mode &&
            b.issueDay === departed &&
            b.arrived === arrived &&
            b.arrivalSource === first.arrivalSource,
        )
      )
        continue;
      if (collect) {
        const list = samples.get(mode) ?? [];
        list.push({
          id,
          departed,
          arrived,
          days: (Date.parse(arrived) - Date.parse(departed)) / 86400000,
        });
        samples.set(mode, list);
      }
    } else {
      if (receipts.has(id) || members.some((b) => b.arrived || b.arrivalSource)) continue;
      if (first.eta) {
        if (members.some((b) => b.review) || batchPhase(members, s.start, s.day) === "历史未核实")
          continue;
      } else {
        if (!members.every((b) => b.review && b.missingEtaOnly)) continue;
        // Ignore only the isolated missing-ETA reason for the archive cutoff.
        if (
          batchPhase(
            members.map((b) => ({ ...b, review: false })),
            s.start,
            s.day,
          ) === "历史未核实"
        )
          continue;
      }
      dates[id] = first.eta;
    }
    basis.push([
      id,
      first.invoice,
      first.eta,
      arrived,
      first.arrivalSource,
      lines.map(({ owner, item, batch: b }) => [
        owner,
        item.id,
        b.id,
        b.issueDay,
        b.issueMode,
        b.qty,
        b.mergedFrom,
      ]),
    ]);
  }
  const calendar: TransitCalendar = { dates, revision: digest(basis), freshFor, history };
  return { calendar, samples, day };
}

function median(rows: Sample[]) {
  if (!rows.length) return null;
  const values = rows.map((s) => s.days).sort((a, b) => a - b);
  return (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2;
}

export function transitTimes({ calendar, samples, day }: ReturnType<typeof transitScope>) {
  const methods = Array.from(transitDays, ([mode, reference]) => {
    const all = samples.get(mode) ?? [];
    all.sort(
      (a, b) =>
        b.arrived.localeCompare(a.arrived) ||
        b.departed.localeCompare(a.departed) ||
        a.id.localeCompare(b.id),
    );
    const recent = all.slice(0, 10);
    return {
      mode,
      reference,
      count: all.length,
      median: median(all),
      recentMedian: median(recent),
      recent,
    };
  }).filter((m) => m.mode !== "Air" || m.count);
  return { day, revision: calendar.revision, methods };
}
export type TransitTimes = ReturnType<typeof transitTimes>;
