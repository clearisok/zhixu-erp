import type { GpsShipmentSummary } from "../../server/cargo/gps-view";
import type { TransitCalendar } from "../../server/cargo/transit-times";

export const addDay = (date: string, days: number) =>
  new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);

export function arrivalWindow(
  rows: GpsShipmentSummary[],
  calendar: TransitCalendar,
  day: string,
  selected: string,
) {
  const end = addDay(day, 7);
  const counts = new Map<string, number>();
  const count = (key: string) => counts.get(key) ?? 0;
  const increment = (key: string) => counts.set(key, count(key) + 1);
  const list = rows.filter((row) => {
    const date = calendar.dates[row.id];
    if (date === undefined) return false;
    if (date) {
      increment(date);
      increment(date.slice(0, 7));
    }
    const quick = !date
      ? "unknown"
      : date < day
        ? "late"
        : date === day
          ? "today"
          : date <= end
            ? "next"
            : undefined;
    if (quick) increment(quick);
    return quick === selected || date === selected;
  });
  return { list, count };
}
