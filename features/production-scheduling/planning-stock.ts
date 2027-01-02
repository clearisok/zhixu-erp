export type Stock = { qty: string; next: string; nextQty?: string };
export type Check = { detail?: string; label: string; tone: "good" | "bad" | "muted"; need: number; deadline: string };
const DAY = 86_400_000;
export const iso = (ts: number) =>
  Number.isFinite(ts) && Math.abs(ts) < 8.64e15 ? new Date(ts).toISOString().slice(0, 10) : "";
export const validDate = (s: string) => !!s && /^\d{4}-\d\d-\d\d$/.test(s) && iso(Date.parse(s)) === s;

export const whole = (n: number) => Number.isSafeInteger(n) && n > 0;
export function stockQty(raw: string) {
  const text = String(raw ?? "").trim();
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(Number(text))) return null;
  return Number(text);
}

// A dated forecast stays separate from the pieces already available.
export function nextStockQty(stock: Stock) {
  return validDate(stock?.next) ? stockQty(stock.nextQty ?? "") : null;
}

// Day zero is the first working day. Compute offsets in UTC so local time zones
// and daylight-saving transitions cannot change which day is a Sunday.
export function workday(start: string, offset: number) {
  const weekday = new Date(start).getUTCDay();
  const skips = weekday === 0 ? 1 + Math.floor(offset / 6) : Math.floor((weekday - 1 + offset) / 6);
  return iso(Date.parse(start) + (offset + skips) * DAY);
}

export function demand(q: number, daily: number, shifts: number) {
  return shifts <= 0 ? 0 : Math.min(q, Math.ceil(daily / 2) + daily * (shifts - 1));
}

export function beforeArrival(q: number, daily: number, start: string, next: string) {
  const first = workday(start, 0);
  const days = Math.max(0, (Date.parse(next) - Date.parse(first)) / DAY);
  const sundays = Math.floor((new Date(first).getUTCDay() - 1 + days) / 7);
  return demand(q, daily, days - sundays);
}

export function materialCheck(q: number, daily: number, start: string, stock: Stock): Check {
  const qty = stockQty(stock?.qty);
  const need = whole(q) && whole(daily) ? demand(q, daily, 3) : 0;
  const result = (label: string, tone: Check["tone"] = "muted", deadline = ""): Check => ({ label, tone, need, deadline });
  if (!whole(q)) return result("待补排量");
  if (!whole(daily)) return result("待补日产");
  if (!validDate(start)) return result("待补日期");
  if (qty === null) return stock?.qty?.trim() ? result("数量无效", "bad") : result("待核现料");
  if (qty >= q) return result("整段足量", "good");
  const first = demand(q, daily, 1);
  const days = qty < first ? 0 : 1 + Math.floor((qty - first) / daily);
  const deadline = workday(start, days);
  if (!validDate(deadline)) return result("待核排期");
  if (!stock.next) return qty < need ? result("首批不足", "bad", deadline) : result("待核续料", "muted", deadline);
  if (!validDate(stock.next)) return result("日期无效", "bad", deadline);
  if (stock.next > deadline) return result("续料偏晚", "bad", deadline);
  if (qty < need) return result("首批不足", "bad", deadline);
  const incoming = nextStockQty(stock);
  if (incoming === null)
    return stock.nextQty?.trim() ? result("续料数量无效", "bad", deadline) : result("日期可接", "good", deadline);
  return incoming < q - qty ? result("续料不足", "bad", deadline) : result("预计可接", "good", deadline);
}

// For a known replenishment day find the first handoff for which the opening stock
// covers the gap. Do not assume the unknown incoming quantity can cover day one.
export function supplyFloor(first: string, q: number, daily: number, stock: Stock) {
  const qty = stockQty(stock.qty);
  if (
    !validDate(first) ||
    !whole(q) ||
    !whole(daily) ||
    qty === null ||
    qty >= q ||
    !validDate(stock.next) ||
    stock.next <= first ||
    stock.next > "9999-12-31"
  )
    return first;
  // Postponing handoff can close a timing gap but cannot create missing quantity.
  const timing = { qty: stock.qty, next: stock.next };
  const initial = materialCheck(q, daily, first, timing);
  if (qty < initial.need || initial.tone !== "bad") return first;
  let low = Math.floor(Date.parse(first) / DAY),
    high = Math.floor(Date.parse(stock.next) / DAY);
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (materialCheck(q, daily, iso(middle * DAY), timing).tone === "good") high = middle;
    else low = middle + 1;
  }
  const date = workday(iso(low * DAY), 0);
  return date <= "9999-12-31" ? date : first;
}
