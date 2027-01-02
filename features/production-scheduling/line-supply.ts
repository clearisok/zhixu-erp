import { factoryDate } from "./line-board-display.js";
import { evaluate, gateName, type Gate } from "./line-readiness.js";
import { type Plan, type Seed } from "./line-types.js";
import { demand, nextStockQty, stockQty, supplyFloor, validDate, whole, workday } from "./planning-stock.js";

type Arrival = { date: string; stage: "到货" | "部分" | "到全"; approximate: boolean };
type Notes = Pick<Seed, "fabric" | "auxiliary" | "firstCut">;
export type Supply = {
  date: string;
  reference: string;
  flags: string[];
  note: string;
  gate?: Gate;
  status: string;
  confirmed: boolean;
  full: boolean;
  source: string;
};

// The following Sunday rolls into 2029, outside the handoff window.
export const SUPPLY_LIMIT = "9999-12-30";
const pad = (n: number) => String(n).padStart(2, "0");
const partial = /部分|首批|头缸|一色|单色|到\s*\d+\s*(?:件|米|匹|[kK])/;
const complete = /到全|到齐|全到|齐套|全部到|到完/;
const dispatch = /^(?:左右|预计|前后)?(?:装|发|寄|出运|陆运|海运|空运|开船|上船|开裁|裁|上线)/;
const datePattern = /(?<![\dA-Za-z])(?:(20\d{2})[年./-])?(\d{1,2})[月./-](\d{1,2})(?:号|日)?(?![\dA-Za-z])/g;

// The exercise spans a December handoff. Infer a year only inside this season.
// A shipment, first cut, style code or a month alone never sets a usable date.
export function readSupply(r: Notes) {
  const flags = new Set<string>();
  const events: Arrival[] = [];
  const all = [r.fabric, r.auxiliary, r.firstCut].map((s) => (s || "").normalize("NFKC").replace(/\s+/g, ""));
  const text = all.join("，");
  if (/欠(?!意见)|差(?:客供|洗标|辅料|面料)|等版料|缺(?:料|面|辅|里)|待补/.test(text)) flags.add("欠料待核");
  if (/待下单|未下单/.test(text)) flags.add("采购待下单");
  if (/待确认|欠意见|等批色|待批色/.test(text)) flags.add("待确认");
  if (/指定的缸号|指定的PO|先上|先裁|一色/.test(text)) flags.add("分色待核");

  for (const [field, value] of all.entries()) {
    if (!value) continue;
    if (/\d{1,2}月(?:上旬|中旬|下旬|底|初|中|份|左右|到|$)|\d+\s*[-~至]\s*\d+月(?!\d)/.test(value)) flags.add("月份待核");
    for (const m of value.matchAll(datePattern)) {
      const i = m.index!;
      const left =
        value
          .slice(0, i)
          .split(/[,，、;；/]/)
          .at(-1) || "";
      const right = value.slice(i + m[0].length).split(/[,，、;；/]/)[0];
      if (/^(?:个月|月|款|个|天|周|码|号款|色号|件|米|公斤)/.test(right)) continue;
      if (dispatch.test(right) || (/(?:装运|发货|出运|寄出|开裁|首床|上线)$/.test(left) && !right.includes("到"))) continue;
      if (/款号|色号|编号|合同|订单号|[Pp][Oo]号?/.test(left) && !/预计|到货/.test(left)) continue;
      // First-cut notes count only when they explicitly describe a material arrival.
      const arrival = /^(?:左右|前后|预计)?(?:面辅?料|辅料|洗标|里料|全部)?(?:到|可用|齐套|入库)/.test(right);
      if (field === 2 && !arrival) continue;
      const color = /^(?:紫|蓝|红|白|黑|灰|绿|黄|棕|米|粉)色/.test(right);
      if (
        !arrival &&
        !color &&
        !/(?:预计|预估|到货|到厂|到料|可用|交货|面辅?料|辅料|里料|齐套)(?:日期|时间|约|:|为)?$/.test(left)
      )
        continue;
      const month = Number(m[2]);
      const year = m[1] || String(Number(factoryDate().slice(0, 4)) + (month < 10 ? 1 : 0));
      const date = year + "-" + pad(month) + "-" + pad(Number(m[3]));
      if (!validDate(date) || date > SUPPLY_LIMIT) {
        flags.add("日期待核");
        continue;
      }
      const stage =
        complete.test(right) || /(?:到全|到齐|全到)$/.test(left)
          ? "到全"
          : color || partial.test(right) || /(?:部分|首批|头缸)$/.test(left)
            ? "部分"
            : "到货";
      events.push({ date, stage, approximate: /左右|前后|大概|约/.test(left + right) });
    }
  }
  events.sort((a, b) => a.date.localeCompare(b.date));
  const last = events.at(-1);
  const reference = last?.date || "";
  if (new Set(events.map((e) => e.date)).size > 1) flags.add("分批到料");
  if (last?.stage === "部分" || (!events.length && /仅到部分|部分已到|到部分|头缸已到/.test(text))) flags.add("仅部分到料");
  if (last?.approximate) flags.add("日期约数");
  if (!events.length && /装|发货|出运|陆运|寄出/.test(text) && !/待下单/.test(text)) flags.add("到厂日待核");
  return { reference, events, flags: [...flags] };
}

function handoff(s: string) {
  return validDate(s) && s >= factoryDate() && s <= SUPPLY_LIMIT ? workday(s, 0) : "";
}

// Pure order-level suggestion. Keep the date evidence even after a manual override.
// Do not allocate the same stock to concurrent segments, or infer quantities from text.
export function supply(p: Plan, r: Seed): Supply {
  const id = Math.abs(r.j);
  const parsed = readSupply(r);
  const { reference } = parsed;
  const flags = [...parsed.flags];
  const manual = p.supply?.[id];
  const confirmed =
    !!manual &&
    validDate(manual.date) &&
    manual.date >= factoryDate() &&
    manual.date <= SUPPLY_LIMIT &&
    !!manual.note?.trim() &&
    manual.note.length <= 120;
  const active = p.slots.filter((x) => x.order === id && (x.state === "planned" || x.state === "online"));
  const split = active.length > 1 || (active.length === 1 && (r.j < 0 || active[0].q < r.q));
  const stock = p.stocks[id] ?? r.stock ?? { qty: "", next: "" };
  const qty = split ? null : stockQty(stock.qty);
  const full = qty !== null && whole(r.q) && qty >= r.q;
  const next = !split && validDate(stock.next) && stock.next <= SUPPLY_LIMIT ? stock.next : "";
  const incoming = next ? nextStockQty(stock) : null;
  if (!split && stock.next && !next) flags.push("续料日期待核");
  const need = whole(r.q) && whole(r.p) ? demand(r.q, r.p, 3) : 0;
  const available = next || reference;
  let date = handoff(available);
  let source = next ? "续料" : reference ? "物料备注" : "待核实";
  let status = date ? "预计到料" : "物料待核";
  let note = "";
  if (split) flags.push("分段用量待核");
  if (qty === null) {
    flags.push("现料待核");
    if (next && incoming === null) flags.push("续料数量待核");
    if (parsed.events.at(-1)?.stage === "部分" && !next) status = "部分到料";
  } else if (full) {
    date = "";
    status = "整单足量";
    source = "现料";
  } else if (need) {
    source = next ? "续料" : "现料";
    if (qty < need) {
      status = "首批不足";
      flags.push("首批不足");
    } else if (date) {
      const floor = supplyFloor(factoryDate(), r.q, r.p, { qty: String(qty), next: available });
      date = floor > factoryDate() ? floor : "";
      status = date ? "等续料衔接" : "日期可接";
    } else {
      status = "续料待核";
    }
    if (incoming === null) flags.push(available >= factoryDate() ? "续料数量待核" : "续料待核");
    else if (incoming < r.q - qty) {
      flags.push("续料不足");
      if (qty >= need) status = "续料不足";
    } else if (status === "日期可接") status = "预计可接";
  } else {
    flags.push("排量与日产待核");
  }
  if (available && available < factoryDate() && !full && !confirmed) flags.push("参考日期已过");
  if (confirmed) {
    date = handoff(manual.date);
    source = "人工确认";
    note = manual.note.trim();
    status = "交接日已确认";
  }
  if (r.kit) {
    const unresolved = flags.find((s) => /欠料|待下单|待确认|分色待核/.test(s)) || "";
    const gate = evaluate(r.kit, r.p, r.q, p.stocks[id], split || r.kit.q !== r.q, unresolved);
    const bound = gate.floor > factoryDate() ? gate.floor : "";
    // Estimated remarks alone must not postpone a run already covered by actual batches.
    // Only a confirmed later handoff can constrain a proven continuous run.
    const fallback = confirmed || gate.kind !== "ready" ? date : "";
    const suggested = bound > fallback ? bound : fallback;
    const reasons = gate.kind === "ready" ? [] : [...new Set([gate.explain, ...flags.filter((f) => f !== "现料待核")])];
    return {
      gate,
      date: suggested,
      reference,
      flags: reasons,
      note,
      status: gateName(gate.kind),
      confirmed,
      full: gate.kind === "ready" && gate.e.now !== null && gate.e.now >= r.q,
      source: confirmed && date === suggested ? "人工确认" : bound > fallback || gate.kind === "ready" ? gate.e.source : source,
    };
  }
  return { date, reference, flags, note, status, confirmed, full, source };
}
