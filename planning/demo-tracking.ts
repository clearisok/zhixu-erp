import {
  trackingPage,
  type TrackingResult,
} from "../server/cargo/tracking-page.ts";
import { matchContracts } from "../server/cargo/gps-view.ts";
import type { GpsSnapshot } from "../server/cargo/gps-source.ts";
import {
  lead,
  sum,
  type Material,
  type Shipment,
} from "../server/cargo/tracking-values.ts";
import type {
  DemandPanel,
  DemandSettings,
} from "../server/cargo/demand-contract.ts";
import { by, type Result } from "./engine.ts";
import { round, validDay, type Input, type Usage } from "./model.ts";
import { demoOrders } from "./demo-orders.ts";
export { demoOrders };

// Read-only V4 projection for the preview. No direct-sync snapshot,
// official command, credential or database connection participates here.
function project(p: Input, r: Result) {
  const local = p.version.startsWith("LOCAL-");
  const contracts = demoOrders(p);
  const links = contracts.map((o) => ({
    id: o.id,
    contract: o.salesContractNo!,
    sourceId: o.id,
  }));
  const owners = new Map(links.map((o) => [o.contract, o.id]));
  const orders = new Map(p.orders.map((o) => [o.id, o]));
  const uses = by(p.usage, (u) => u.material);
  const events = by(p.events, (e) => e.material);
  const conflict = new Set<string>();
  for (const rows of by(p.events, (e) => e.id).values())
    if (rows.some((e) => e.material !== rows[0].material))
      rows.forEach((e) => conflict.add(e.material));
  const projected: Material[] = [];
  for (const m of p.materials) {
    const scopes = by(
      (uses.get(m.id) ?? []).filter((u) => orders.has(u.order)),
      (u) => {
        const o = orders.get(u.order)!;
        return JSON.stringify([o.contract, o.style, o.brand, m.id]);
      },
    );
    // One material may have multiple authorized owners. The planner allows
    // consumption across them; V4 cannot display an unassigned event twice.
    const shared = scopes.size > 1 || new Set(m.contracts).size > 1;
    for (const [key, rows] of scopes) {
      const first = orders.get(rows[0].order)!;
      const owner = owners.get(first.contract);
      if (!owner) continue;
      const stock = r.stocks[m.id];
      const messages = new Set<string>();
      const issue = (s: string) => {
        messages.add(s);
      };
      if (!m.contracts.includes(first.contract)) issue("未授权使用该库存池");
      if (shared) issue("共用池未按合同或款号分配，单据数量待核");
      if (conflict.has(m.id)) issue("跨池重复单据，暂停归属");
      if (m.stale) issue("数据过期");
      if (m.review) issue(m.review);
      if (!m.unit) issue("缺少单位");
      for (const w of stock?.warnings ?? []) issue(w.reason);
      if (stock?.opening == null) issue("工厂可用量待核");
      if (stock?.domestic == null) issue("国内库存待核");
      if (stock?.transfers?.length) issue("方案已模拟调拨，追踪页仅列原始单据");
      const colors = new Set(rows.map((u) => orders.get(u.order)!.color));
      const color = colors.size === 1 ? first.color : "通用";
      const row: Material = {
        id: m.id,
        order: owner,
        style: first.style,
        contract: first.contract,
        brand: first.brand ?? "",
        name: m.name,
        kind: m.kind ?? "辅料",
        spec: m.spec ?? m.id,
        color: m.color ?? color,
        supplier: m.supplier,
        unit: m.unit,
        applicable: color,
        d: [],
        i: [],
        o: [],
        ps: [],
        b: [],
        review: [],
        unverified: false,
        incomplete:
          shared ||
          !m.contracts.includes(first.contract) ||
          stock?.domestic == null,
      };
      function request(u: Usage) {
        const order = orders.get(u.order)!;
        const id = u.source || "模拟需求-" + order.id + "-" + m.id;
        if (row.d.some((d) => d.id === id)) {
          issue("同一需求重复，待核对");
          return;
        }
        const n = u.original ?? u.confirmed;
        if (n == null || !Number.isFinite(n) || n < 0) {
          issue("缺少原始需求数量");
          return;
        }
        row.d.push({
          id,
          n,
          date: "",
          way: m.way ?? "待核",
          part: u.part ?? u.stage,
          info: [
            order.id,
            order.color,
            order.size,
            order.body,
            order.po,
            u.process,
          ]
            .filter(Boolean)
            .join(" · "),
          w: "",
          g: "",
          code: m.id,
          follow: order.owner ?? "",
          requestUnit: m.unit,
          styleColor: order.color,
          sourceColor: row.color,
          sizes: order.size,
        });
      }
      rows.forEach(request);
      const confirmed =
        rows.every(
          (u) =>
            u.confirmed != null &&
            Number.isFinite(u.confirmed) &&
            u.confirmed >= 0,
        ) &&
        new Set(rows.map((u) => u.order)).size === rows.length &&
        row.d.length === rows.length;
      if (!confirmed) issue("需求未确认或重复");
      const quantity = confirmed
        ? round(rows.reduce((n, u) => n + u.confirmed!, 0))
        : null;
      if (
        !shared &&
        !conflict.has(m.id) &&
        m.contracts.includes(first.contract)
      ) {
        const facts = events.get(m.id) ?? [];
        const unique = [...new Map(facts.map((e) => [e.id, e])).values()];
        if (
          m.purchase !== undefined &&
          Number.isFinite(m.purchase) &&
          m.purchase >= 0
        ) {
          const no = (local ? "采购合计 · " : "模拟采购-") + m.id;
          row.ps.push({
            id: no,
            no,
            n: m.purchase,
            unit: m.unit,
            date: "",
            supplier: m.supplier,
            due: m.supplierDate ?? "",
            cap: null,
          });
        }
        const valid = unique.filter((e) => {
          if (
            !["domestic", "extra", "dispatch", "ship", "receive"].includes(
              e.kind,
            )
          )
            return false;
          if (
            e.unit !== m.unit ||
            e.qty == null ||
            !Number.isFinite(e.qty) ||
            e.qty < 0 ||
            !validDay(e.date) ||
            e.date > p.today ||
            (e.contract !== undefined && e.contract !== first.contract)
          ) {
            row.incomplete = true;
            issue("单据归属、日期、数量或单位待核");
            return false;
          }
          return true;
        });
        const receipts = by(
          valid.filter((e) => e.kind === "receive"),
          (e) => e.ref ?? "",
        );
        const dispatches = new Set(
          valid.filter((e) => e.kind === "dispatch").map((e) => e.id),
        );
        for (const e of valid) {
          if (e.kind === "domestic" || e.kind === "extra") {
            if (e.kind === "extra") issue("多余仓单独保管，暂不建议出运");
            row.i.push({
              id: e.id,
              no: e.evidence === "aggregate" ? "快照合计 · " + e.id : e.id,
              date: e.evidence === "aggregate" ? "" : e.date,
              unit: e.unit,
              n: e.kind === "domestic" ? e.qty! : 0,
              e: e.kind === "extra" ? e.qty : 0,
              lot: m.id,
              buy: "",
            });
          }
          if (e.kind === "ship") {
            const parts = receipts.get(e.id) ?? [];
            let left = e.qty!;
            const base: Shipment = {
              id: e.id,
              no: e.evidence === "aggregate" ? "快照合计 · " + e.id : e.id,
              date: e.evidence === "aggregate" ? "" : e.date,
              day: e.date,
              n: left,
              e: 0,
              mode: e.mode ?? "",
              inv: e.invoice || (e.evidence ? "未列发票" : e.id),
              orig: [e.id],
              unit: e.unit,
              eta:
                !e.abnormal && e.eta && validDay(e.eta) && e.eta >= e.date
                  ? e.eta
                  : "",
              arr: "",
              src: "",
              status: e.abnormal ? "运输异常" : "已发出",
              out: e.ref && dispatches.has(e.ref) ? e.ref : "",
              count: 1,
              group: e.cargoGroup ?? e.id,
              review: !!e.abnormal,
            };
            for (const v of parts) {
              if (v.qty! > left || v.date < e.date) {
                issue("分批签收数量或日期冲突");
                row.incomplete = true;
                continue;
              }
              left = round(left - v.qty!);
              row.b.push({
                ...base,
                id: JSON.stringify([e.id, v.id]),
                n: v.qty!,
                arr: v.date,
                src: v.evidence === "undated" ? "undated" : "recorded",
                status:
                  v.evidence === "undated" ? "历史到厂（无日期）" : "已签收",
                orig: [e.id, v.id],
              });
            }
            if (left) row.b.push({ ...base, n: left });
          }
        }
        // The copy has outbound totals, not original warehouse slips.
        // Show each matched allocation once, alongside the unmatched balance.
        if (local)
          for (const b of row.b) {
            row.o.push({
              id: "OUT-" + b.id,
              no: "出库分配 · " + b.no,
              date: "",
              n: b.n,
              e: 0,
              rid: "",
              sid: b.id,
            });
          }
        const linked = by(row.b, (b) => b.out);
        for (const e of valid.filter((v) => v.kind === "dispatch")) {
          let left = e.qty!;
          for (const b of linked.get(e.id) ?? []) {
            if (b.n > left) {
              issue("出库与出运明细数量冲突");
              row.incomplete = true;
              break;
            }
            row.o.push({
              id: JSON.stringify([e.id, b.id]),
              no: e.evidence === "aggregate" ? "快照合计 · " + e.id : e.id,
              date: e.evidence === "aggregate" ? "" : e.date,
              n: b.n,
              e: 0,
              rid: "",
              sid: b.id,
            });
            left = round(left - b.n);
          }
          if (left > 0)
            row.o.push({
              id: e.id,
              no: e.evidence === "aggregate" ? "快照合计 · " + e.id : e.id,
              date: e.evidence === "aggregate" ? "" : e.date,
              n: left,
              e: 0,
              rid: "",
              sid: "",
            });
        }
        for (const b of stock?.bookings ?? []) {
          // V4 infers "sent" solely from day <= today. An unexecuted booking
          // due today or earlier must keep an unknown movement date instead.
          const future = b.date > p.today;
          if (!future)
            issue(
              `预约 ${b.id} 原定 ${b.date} 发出 ${b.qty}${m.unit}，尚未实发`,
            );
          row.b.push({
            id: b.id,
            no: b.id,
            date: b.booked ?? "",
            day: future ? b.date : "",
            n: b.qty,
            e: 0,
            mode: b.mode,
            inv: local
              ? unique.find((e) => e.id === b.id)?.invoice || "未列发票"
              : b.id,
            orig: [b.id],
            unit: m.unit,
            eta: future ? (b.eta ?? "") : "",
            arr: "",
            src: "",
            status: "预约未发",
            out: "",
            count: 1,
            group: b.id,
            review: !future,
          });
        }
      }
      row.review = [...messages];
      const blocked = row.review[0];
      row.unverified = !!blocked;
      row.demand = {
        key,
        quantity,
        issue: blocked,
        status: m.way === "海外采购" ? "overseas" : blocked ? "review" : "auto",
        reason: [
          local ? "本机副本 · 快照需求试算" : "本机模拟 · " + p.version,
          ...row.review,
        ].join(" · "),
      };
      projected.push(row);
    }
  }
  const snapshot: GpsSnapshot = {
    day: p.today,
    capturedAt: p.updated,
    start: p.today,
    phaseCounts: {},
    rules: {
      default: lead(""),
      面料: lead("面料"),
      里料: lead("里料"),
      拉链: lead("拉链"),
      纽扣: lead("纽扣"),
      唛标: lead("洗标"),
      包装: lead("包装"),
    },
    orders: links.map((o) => ({
      sourceId: o.sourceId,
      contract: o.contract,
      track: o.id,
      style: "",
      failed: false,
      active: true,
      checkedAt: p.updated,
      items: [],
      plans: [],
    })),
  };
  const resolve = (id: string) => owners.get(orders.get(id)?.contract ?? "");
  return {
    projected,
    linked: matchContracts(snapshot, links),
    resolve,
    snapshot,
  };
}

export function demoTracking(
  p: Input,
  r: Result,
  params: URLSearchParams,
): TrackingResult {
  const { projected, linked, resolve, snapshot } = project(p, r);
  const id = params.get("orderId");
  const on = (k: string) => params.get(k) === "1";
  const n = Number(params.get("sort") ?? "-1"),
    page = Number(params.get("page"));
  const plans = r.summary.flatMap((s) => {
    const order = resolve(s.order);
    const o = p.orders.find((o) => o.id === s.order);
    return order && o && s.start
      ? [{ order, color: o.color, start: s.start }]
      : [];
  });
  const items = by(projected, (v) => v.order);
  return trackingPage(
    snapshot,
    id ? linked.filter((o) => o.id === resolve(id)) : linked,
    {
      q: params.get("q") ?? "",
      page: Number.isSafeInteger(page) && page >= 0 ? page : 0,
      sort: Number.isInteger(n) && (n === 1 || (n >= 7 && n <= 20)) ? n : -1,
      flat: on("flat"),
      desc: on("desc"),
      trim: on("trim"),
      extra: on("extra"),
      advice: on("advice"),
      review: on("review"),
      overseas: on("overseas"),
    },
    plans,
    (_, order) => items.get(order) ?? [],
  );
}

export function demoDemand(
  p: Input,
  r: Result,
  params: URLSearchParams,
): DemandPanel | DemandSettings | null {
  if (!params.size)
    return { rules: [], history: [], canEdit: false, canViewHistory: false };
  const row = project(p, r).projected.find(
    (t) =>
      t.order === params.get("orderId") && t.demand?.key === params.get("key"),
  );
  if (!row?.demand) return null;
  const { id, style, name, color, unit, spec, contract, order, demand } = row;
  return {
    canEdit: false,
    canViewHistory: false,
    peers: [],
    history: [],
    row: {
      ...demand,
      orderId: order,
      style,
      name,
      color,
      unit,
      spec,
      contract,
      version: 0,
      fingerprint: JSON.stringify([p.version, p.updated, id, demand.key]),
      saved: null,
      recommended:
        demand.quantity !== null && demand.quantity === sum(row.d)
          ? { kind: "lines", ids: row.d.map((d) => d.id) }
          : null,
      received: row.incomplete ? null : sum(row.i),
      purchase: row.ps.length ? sum(row.ps) : null,
      purchaseNos: row.ps.map((t) => t.no),
      choices: row.d.map((t) => ({
        id: t.id,
        date: t.date,
        way: t.way,
        part: t.part,
        info: t.info,
        n: t.n,
        unit,
        amount: t.n,
        link: "",
      })),
    },
  };
}
