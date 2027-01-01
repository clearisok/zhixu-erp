import { plus, type Input, type Usage, type Material } from "./model.ts";
import { defaults } from "./shipping.ts";
import type { StockEvent } from "./stock.ts";

// Deterministic, fully synthetic opening ledger. The calendar stays fixed so
// that stored scenarios and the acceptance workbook can be replayed offline.
export function sample(): Input {
  const today = "2026-12-24",
    day = (n: number) => plus(today, n);
  const p: Input = {
    today,
    updated: "2026-12-24T07:00:00+07:00",
    version: "KH-SIM-01",
    basis: "expected",
    policy: "上线优先",
    orders: [],
    groups: [],
    segments: [],
    materials: [],
    usage: [],
    events: [],
    shipping: defaults(),
  };
  for (let i = 1; i <= 15; i++)
    p.groups.push({
      id: i + "组",
      site: "金边一厂",
      workshop: i < 8 ? "一车间" : "二车间",
      type: "内部",
      priority: i,
      capacity:
        i === 1 ? 1000 : i <= 3 ? 1000 : i === 4 ? 6000 : i === 5 ? 5000 : 1200,
      week: [1, 2, 3, 4, 5, 6],
      off: [day(8)],
      on: [day(3)],
    });
  function order(
    id: string,
    style: string,
    color: string,
    qty: number,
    group: number,
    start: number,
    due: number,
    size = "M",
  ) {
    const contract = "SC-" + style.slice(2, 6);
    p.orders.push({
      id,
      contract,
      style,
      color,
      qty,
      done: 0,
      due: day(due),
      size,
      priority: group,
      internal: "SO-" + contract.slice(3),
      body: "标准",
      brand: group < 4 ? "LINDEN" : group < 7 ? "岸汀" : "MORU",
      customer: group < 4 ? "北港贸易" : "环景服饰",
      owner: group % 2 ? "林岚" : "周越",
      po: "PO-" + id,
      code: color.slice(0, 1) + "0" + group,
      shipDate: day(due - 1),
    });
    p.segments.push({
      id: "S-" + id,
      order: id,
      group: group + "组",
      start: day(start),
      qty,
      mode: "capacity",
    });
  }
  function event(
    id: string,
    kind: StockEvent["kind"],
    qty: number,
    d = 0,
    other: Partial<StockEvent> = {},
  ) {
    p.events.push({
      id: id + "-" + p.events.length,
      material: id,
      kind,
      qty,
      date: day(d),
      unit: p.materials.find((m) => m.id === id)!.unit,
      ...other,
    });
  }
  function add(
    ids: string[],
    id: string,
    name: string,
    unit: string,
    opening: number,
    domestic: number,
    gross = 1,
    stage: Usage["stage"] = "上线",
    prep = 0,
    extra: Partial<Material> = {},
  ) {
    const contracts = [
      ...new Set(ids.map((i) => p.orders.find((o) => o.id === i)!.contract)),
    ];
    p.materials.push({
      id,
      name,
      unit,
      contracts,
      supplier: unit === "米" ? "锦源织造" : "嘉禾辅料",
      kind: unit === "米" ? "面料" : "辅料",
      way: "自购",
      color:
        ids.length > 1 ? "通用" : p.orders.find((o) => o.id === ids[0])!.color,
      spec: id,
      quantum: unit === "米" ? undefined : 1,
      ...extra,
    });
    for (const order of ids) {
      const qty = p.orders.find((o) => o.id === order)!.qty;
      p.usage.push({
        order,
        material: id,
        stage,
        source: "REQ-" + order + "-" + id,
        original: qty * gross,
        confirmed: qty * gross,
        applicable: qty,
        gross,
        prep,
      });
    }
    event(id, "opening", opening);
    event(id, "domestic", domestic);
  }
  order("A1", "FT2618-KH", "黑色", 1800, 1, 0, 5);
  p.groups[0].daily = { [day(1)]: 800 };
  add(["A1"], "F01", "斜纹面料", "米", 1320, 840, 1.2, "裁剪");
  event("F01", "ship", 840, -9, { mode: "陆运", eta: day(1) });
  add(["A1"], "Z01", "黑色拉链", "条", 900, 1100);
  event("Z01", "ship", 900, -9, { mode: "陆运", eta: day(1) });
  order("B1", "FT2632-C", "黑色", 2000, 2, 0, 6);
  order("B2", "FT2632-C", "白色", 3000, 2, 0, 6);
  add(["B1"], "Z02", "防水拉链", "条", 0, 4000);
  event("Z02", "ship", 2000, -5, { mode: "快陆", eta: day(3) });
  add(["B2"], "Z03", "白色拉链", "条", 3000, 0);
  add(["B1", "B2"], "L02", "主标", "个", 5000, 0);
  order("C1", "FT2650-P", "雾蓝", 3000, 3, 1, 7);
  add(["C1"], "B03", "树脂纽扣", "颗", 12000, 0, 4, "车缝");
  add(["C1"], "T03", "吊牌", "张", 0, 3000, 1, "包装");
  p.usage.at(-1)!.offset = 3;
  event("T03", "reserve", 3000, -1, {
    mode: "陆运",
    booked: day(-3),
    eta: day(9),
  });
  order("D1", "FT2672-A", "深灰", 6000, 4, 2, 10);
  order("E1", "FT2673-A", "藏青", 5000, 5, 2, 9);
  add(["D1", "E1"], "L04", "共用洗标", "个", 10000, 1000);
  order("F1", "FT2686-B", "沙色", 10000, 6, 6, 29);
  Object.assign(p.segments.at(-1)!, {
    mode: "custom",
    daily: { [day(6)]: 2000, [day(12)]: 3000, [day(21)]: 5000 },
  });
  p.groups[5].capacity = 5000;
  add(["F1"], "F05", "防风面料", "米", 0, 10000, 1, "裁剪", 0, {
    purchaseDays: 5,
  });
  order("G1", "FT2691-D", "米白", 2400, 7, 4, 11, "XL");
  add(["G1"], "F06", "针织布", "米", 2000, 1000, 1.1, "裁剪", 2);
  p.events.at(-2)!.unit = "KG";
  order("H1", "FT2696-J", "苔绿", 2400, 8, 5, 12);
  add(["H1"], "F07", "轻薄里料", "米", 3000, 1000, 1.1, "裁剪", 2);
  event("F07", "ship", 500, -12, { mode: "陆运", eta: day(-2) });
  event("F07", "lock", 120);
  order("J1", "FT2702-S", "烟粉", 3200, 9, 7, 17, "S");
  add(["J1"], "Z08", "隐形拉链", "条", 1200, 2000, 1, "上线", 3, {
    spec: "36 cm",
  });
  event("Z08", "plan", 2000, 6);
  order("K1", "FT2706-W", "墨绿", 3600, 10, 8, 18);
  add(["K1"], "L09", "尺码标", "个", 3600, 0);
  order("M1", "FT2710-Y", "海蓝", 1600, 11, 12, 19);
  add(["M1"], "P10", "包装纸箱", "箱", 50, 30, 1 / 20, "包装");
  return p;
}
