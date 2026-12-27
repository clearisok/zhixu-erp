import type { Batch, Workbook } from "../features/next-desk/model";
import { by, type Result } from "./engine";
import { demoOrders } from "./demo-orders";
import { round, validDay, type Input, type Material } from "./model";
import { stock, type Stock, type StockEvent } from "./stock";

// Quantities on the normalized ledger have already passed date, reference,
// unit and quantity checks. Resolve a non-native amount with the same conversion
// rules as the engine; do not infer a coefficient from aggregate quantities.
function amount(m: Material, e: StockEvent, today: string) {
  if (e.unit === m.unit) return round(e.qty!);
  const facts = stock(m, [{ ...e, ref: undefined }], today, "confirmed").facts;
  return (e.kind === "ship" ? facts?.sent : facts?.received) ?? 0;
}

function batches(
  m: Material,
  pool: Stock,
  records: StockEvent[],
  line: string,
  today: string,
) {
  const deliveries: Batch[] = [];
  let arrived = 0;
  // The old Next board keys each detail by line within a card. Show receipts
  // separately under the original number and leave only the balance outstanding.
  // Receipts predating the opening snapshot still settle their original batch.
  if (pool.outstanding !== undefined) {
    const unique = [...new Map(records.map((e) => [e.id, e])).values()];
    const receipts = by(
      unique.filter((e) => e.kind === "receive" && e.ref),
      (e) => e.ref!,
    );
    for (const e of unique) {
      if (e.kind !== "ship" || !e.qty) continue;
      let left = amount(m, e, today);
      const eta =
        !e.abnormal && e.eta && validDay(e.eta) && e.eta >= e.date
          ? e.eta
          : null;
      const info = {
        mode: e.mode || "待核",
        departed: e.date,
        eta,
        version: 1,
      };
      const parts = receipts.get(e.id) ?? [];
      for (const part of parts) {
        const n = amount(m, part, today);
        if (!n) continue;
        left = round(left - n);
        arrived = round(arrived + n);
        deliveries.push({
          ...info,
          id:
            parts.length === 1 && !left
              ? e.id
              : JSON.stringify([e.id, part.id]),
          invoice: e.evidence
            ? e.invoice || "未列发票 · " + e.id
            : "模拟批次 " + e.id + " · 签收 " + part.id,
          note: e.evidence ? "副本到厂分配" : "合成到厂记录",
          items: [
            {
              line,
              arrived: part.evidence === "undated" ? "历史无日期" : part.date,
              amount: String(n),
            },
          ],
        });
      }
      if (left > 0)
        deliveries.push({
          ...info,
          id: e.id,
          invoice: e.evidence
            ? e.invoice || "未列发票 · " + e.id
            : "模拟批次 " + e.id + (parts.length ? " · 未收余量" : ""),
          note: e.evidence ? "副本出运分配" : "合成出运记录",
          items: [{ line, amount: String(left), arrived: null }],
        });
    }
  }
  // Bookings are already net of linked dispatches and physical departures.
  // The old board treats every non-future date as a departure. Withhold both
  // movement dates on an overdue booking; preserve the original plan in text.
  for (const b of pool.bookings) {
    const future = b.date > today,
      original = records.find((e) => e.id === b.id);
    deliveries.push({
      id: b.id,
      invoice: original?.evidence
        ? original.invoice || "预约未发 · " + b.id
        : future
          ? "模拟预约 " + b.id
          : "预约未发 " + b.id + " · 原定 " + b.date,
      mode: b.mode,
      departed: future ? b.date : "",
      eta: future ? (b.eta ?? null) : null,
      note: [
        "预约未发",
        b.booked,
        "计划出运 " + b.date,
        b.eta && "原预计到厂 " + b.eta,
      ]
        .filter(Boolean)
        .join(" · "),
      version: 1,
      items: [{ line, amount: String(b.qty), arrived: null }],
    });
  }
  return {
    deliveries,
    arrived: pool.outstanding === undefined ? null : arrived,
  };
}

// The Next follow-up view has one line per sales contract and material.
// Keep unassigned pools out of each owner's stock. A hypothetical transfer
// belongs only in the planner, never in the physical shipment list.
export function demoWorkbook(p: Input, r: Result): Workbook {
  const orders = demoOrders(p);
  const book: Workbook = {
    orders,
    quotes: [],
    links: [],
    lines: [],
    shipments: [],
    history: [],
    documents: [],
  };
  const qty = (n: number | null | undefined) =>
    n == null ? null : String(round(n));
  const events = by(p.events, (e) => e.material);
  const conflicts = new Set<string>();
  for (const rows of by(p.events, (e) => e.id).values())
    if (rows.some((e) => e.material !== rows[0].material))
      for (const e of rows) conflicts.add(e.material);
  for (const o of orders) {
    const owners = new Set(
      p.orders.filter((x) => x.contract === o.salesContractNo).map((x) => x.id),
    );
    for (const m of p.materials) {
      const usage = p.usage.filter(
        (u) => owners.has(u.order) && u.material === m.id,
      );
      if (!usage.length) continue;
      const valid =
        m.contracts.length === 1 &&
        m.contracts[0] === o.salesContractNo &&
        !conflicts.has(m.id);
      const pool = valid ? r.stocks[m.id] : undefined;
      const f = pool?.facts;
      const received = f?.domesticGross;
      const demand = usage.every((u) => u.confirmed != null)
        ? round(usage.reduce((n, u) => n + u.confirmed!, 0))
        : null;
      const available =
        received == null || !f || pool?.domestic == null
          ? null
          : round(received - f.dispatched - f.sent - f.reserved);
      const id = o.id + "/" + m.id;
      const batch =
        pool && f
          ? batches(m, pool, events.get(m.id) ?? [], id, p.today)
          : null;
      if (batch) book.shipments.push(...batch.deliveries);
      book.lines.push({
        id,
        order_id: o.id,
        name: m.name,
        variant: [m.spec, m.color].filter(Boolean).join(" · "),
        supplier: m.supplier,
        supply: m.way ?? "",
        unit: m.unit,
        demand: qty(demand) ?? "0",
        purchased: valid ? qty(m.purchase) : null,
        purchase_gap:
          valid && m.purchase != null && demand != null
            ? qty(demand - m.purchase)
            : null,
        inbound: qty(received),
        gap: received == null || demand == null ? null : qty(demand - received),
        stock: available == null || !f ? null : qty(available + f.reserved),
        available: available == null || available < 0 ? null : qty(available),
        staged: qty(f?.dispatched) ?? "0",
        committed: qty(f?.reserved) ?? "0",
        outbound: f ? String(round(f.dispatched + f.sent)) : "0",
        shipped: qty(f?.sent) ?? "0",
        sent: qty(f?.sent) ?? "0",
        reserved: qty(f?.reserved) ?? "0",
        arrived: qty(batch?.arrived),
        version: 1,
      });
    }
  }
  if (p.version.startsWith("LOCAL-")) {
    // Only join allocations where the GPS group, invoice and movement agree.
    // Keep different contracts and different receipt evidence separate.
    // The ledger still holds every original allocation.
    const owners = new Map(book.lines.map((l) => [l.id, l.order_id]));
    const groups = new Map(p.events.map((e) => [e.id, e.cargoGroup]));
    const cards = new Map<string, Batch>();
    book.shipments = book.shipments.filter((b) => {
      const id = groups.get(b.id);
      if (!id) return true;
      const part = b.items[0];
      const key = JSON.stringify([
        owners.get(part.line),
        id,
        b.invoice,
        b.departed,
        b.eta,
        b.mode,
      ]);
      const first = cards.get(key);
      if (!first) {
        cards.set(key, b);
        return true;
      }
      const earlier = first.items.find((item) => item.line === part.line);
      if (earlier) {
        if (earlier.arrived !== part.arrived) return true;
        earlier.amount = String(
          round(Number(earlier.amount) + Number(part.amount)),
        );
      } else first.items.push(part);
      first.note = "副本出运分配";
      return false;
    });
  }
  return book;
}
