import { PassThrough } from "node:stream";
import { setImmediate } from "node:timers/promises";
import ExcelJS from "exceljs";
import { transportTotals } from "./compare.ts";
import type { Result } from "./engine.ts";
import { round, validDay, type Input } from "./model.ts";

type Scenario = { name: string; input: Input; result: Result };
type Value = string | number | Date | null | undefined;
const basis = {
  confirmed: "仅确认库存",
  expected: "含有效在途",
  simulation: "含模拟到货",
};
const key = (a: string, b: string) => JSON.stringify([a, b]);
const date = (d?: string | null) => (d && validDay(d) ? new Date(d) : d);
const yes = (v: boolean) => (v ? "是" : "否");
const join = (items: string[]) => items.join("、");

// A blank cell means "not applicable / already counted on a sibling line".
// A null quantity is unknown. The engine's explicit zeros remain numeric.
function table(
  book: ExcelJS.stream.xlsx.WorkbookWriter,
  name: string,
  titles: string[],
  widths: Record<string, number> = {},
  frozen = 2,
) {
  const sheet = book.addWorksheet(name, {
    views: [{ state: "frozen", xSplit: frozen, ySplit: 1, zoomScale: 90 }],
    properties: { defaultRowHeight: 19 },
  });
  sheet.columns = titles.map((t) => ({
    width: widths[t] ?? Math.max(15, t.length * 2 + 5),
  }));
  const header = sheet.addRow(titles);
  header.height = 27;
  header.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
  header.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF184860" },
  };
  header.alignment = { vertical: "middle" };
  header.commit();
  let count = 1;
  return {
    add(...fields: Value[]) {
      if (fields.length > titles.length || ++count > 1_048_576)
        throw Error(name + "超出单表范围");
      const row = sheet.addRow(
        fields.map((v) => {
          if (v == null) return v === null ? "待核" : undefined;
          if (typeof v === "number") return Number.isFinite(v) ? v : "待核";
          if (v instanceof Date) return v;
          // Keep input strings literal, never give ExcelJS a formula object.
          const text = String(v);
          if (text.length > 32767)
            throw Error(name + "存在超长单元格，请缩小试算范围");
          return text;
        }),
      );
      row.eachCell((cell) => {
        const v = cell.value;
        if (v instanceof Date) cell.numFmt = "yyyy-mm-dd";
        if (typeof v === "number")
          cell.numFmt = Number.isInteger(v) ? "#,##0" : "#,##0.00######";
        if (v === "紧急" || v === "待核" || v === "预警")
          cell.font = {
            bold: true,
            color: { argb: v === "紧急" ? "FFB42318" : "FF966006" },
          };
      });
      row.commit();
    },
    finish() {
      sheet.autoFilter = {
        from: "A1",
        to: { row: count, column: titles.length },
      };
      sheet.commit();
    },
  };
}

function scenarioRow({ name, input, result }: Scenario) {
  const { rows, summary, warnings } = result;
  const urgent = new Map<string, number>();
  const materials = new Map(input.materials.map((m) => [m.id, m.unit]));
  const suggested = transportTotals(input, result);
  for (const a of suggested)
    if (a.urgent) {
      const unit = materials.get(a.material)!;
      urgent.set(unit, round((urgent.get(unit) ?? 0) + a.qty));
    }
  const known = summary.filter((s) => s.executed !== null);
  const cost =
    !suggested.length || suggested.some((a) => a.cost === null)
      ? null
      : round(suggested.reduce((n, a) => n + a.cost!, 0));
  return [
    name,
    basis[input.basis],
    input.policy,
    input.shipping.strategy,
    date(summary.flatMap((s) => (s.first ? [s.first] : [])).sort()[0]),
    known.reduce((n, s) => n + s.executed!, 0),
    summary.length - known.length,
    summary.reduce((n, s) => n + (s.ship ?? 0), 0),
    summary.filter((s) => s.ship === null).length,
    rows.filter((r) => r.executed === 0).length,
    summary.filter((s) => s.late).length,
    new Set(suggested.map((a) => a.batch)).size,
    join([...urgent].map(([unit, n]) => n + unit)) || "无",
    cost,
    warnings.length,
    date(input.today),
    input.version,
    input.updated,
    result.revision,
    result.time,
    JSON.stringify(input.shipping),
  ];
}

/** Export the same calculation the user inspected. Never recalculate from a
 * mutable repository during export, and do not mix saved results into it. */
export async function workbook(
  input: Input,
  result: Result,
  comparisons: Scenario[],
): Promise<Buffer> {
  const stream = new PassThrough(),
    chunks: Buffer[] = [];
  stream.on("data", (chunk: Buffer) => chunks.push(chunk));
  const book = new ExcelJS.stream.xlsx.WorkbookWriter({
    stream,
    useStyles: true,
    useSharedStrings: false,
    zip: { zlib: { level: 3 } },
  });
  book.creator = "织序 Next · 本地模拟";
  const orders = new Map(input.orders.map((o) => [o.id, o]));
  const materials = new Map(input.materials.map((m) => [m.id, m]));
  const usage = new Map(input.usage.map((u) => [key(u.order, u.material), u]));
  const scope =
    (input.version.startsWith("LOCAL-")
      ? "副本试排 · 全量未完工 · 到厂未领用 · 需求反推 · "
      : "本地模拟 · ") + basis[input.basis];
  const summary = table(
    book,
    "生产物料齐套汇总",
    [
      "订单",
      "工厂款号",
      "合同号",
      "颜色",
      "组别",
      "订单数量",
      "剩余数量",
      "计划上线日期",
      "可生产数量",
      "首次缺料日期",
      "限制物料",
      "风险等级",
      "可包装数量",
      "可出运数量",
      "排单数量",
      "已完成数量",
      "计划结束日期",
      "合同交期",
      "连续生产天数",
      "停工日期",
      "恢复日期",
      "品牌",
      "客户",
      "业务员",
      "内部订单号",
      "PO",
      "尺码",
      "体型",
      "计算口径",
      "业务日期",
      "来源版本",
      "算法及规则版本",
      "来源更新时间",
      "计算时间",
      "最晚补料日期",
      "末道工序日",
    ],
    {
      工厂款号: 22,
      限制物料: 30,
      计算口径: 26,
      来源更新时间: 31,
      计算时间: 31,
    },
  );
  for (const s of result.summary) {
    const o = orders.get(s.order)!;
    const remaining = [o.qty, o.done].every(Number.isFinite)
      ? Math.max(0, o.qty - o.done)
      : null;
    summary.add(
      s.order,
      o.style,
      o.contract,
      o.color,
      join(s.groups),
      o.qty,
      remaining,
      date(s.start),
      s.executed,
      date(s.first),
      join(s.limit.map((id) => materials.get(id)?.name || id)),
      s.risk,
      s.packed,
      s.ship,
      s.plan,
      o.done,
      date(s.end),
      date(o.due),
      s.incomplete ? null : s.continuous,
      date(s.stop),
      date(s.recovery),
      o.brand,
      o.customer,
      o.owner,
      o.internal,
      o.po,
      o.size,
      o.body,
      scope,
      date(input.today),
      input.version,
      result.revision,
      input.updated,
      result.time,
      date(s.replenish),
      date(s.finish),
    );
  }
  summary.finish();

  // Arrival quantities belong to a pool, not to every competing order. Emit
  // each pool/date once, including days on which nothing was scheduled.
  const arrivals = new Map<
    string,
    { material: string; day: string; qty: number; ids: string[] }
  >();
  for (const [material, stock] of Object.entries(result.stocks)) {
    for (const a of stock.grossArrivals ?? stock.arrivals) {
      const id = key(material, a.date);
      const entry = arrivals.get(id) ?? {
        material,
        day: a.date,
        qty: 0,
        ids: [] as string[],
      };
      entry.qty = round(entry.qty + a.qty);
      entry.ids.push(a.id);
      arrivals.set(id, entry);
    }
  }
  const day = table(
    book,
    "每日生产及物料消耗",
    [
      "日期",
      "订单",
      "颜色",
      "物料",
      "单位",
      "物料编号",
      "新增到厂",
      "到厂批次",
      "计划生产数量",
      "可执行数量",
      "单耗",
      "当日需求",
      "当日消耗",
      "剩余数量",
      "缺口",
      "累计计划缺口",
      "新增补料量",
      "分配前可用",
      "其他订单已占",
      "组别",
      "排单段",
      "物料支持件数",
      "产能上限",
      "可裁剪",
      "可上线",
      "可包装",
      "可出运",
      "累计执行",
      "使用日期",
      "最晚补料日期",
      "工序",
      "单耗依据",
      "原始申购",
      "确认需求",
      "适用件数",
      "固定用量",
      "需求来源",
      "工厂可用期初",
      "合同号",
      "计算口径",
    ],
    { 物料: 22, 到厂批次: 24, 需求来源: 25, 计算口径: 26 },
  );
  let line = 0;
  for (const r of result.rows) {
    const o = orders.get(r.order)!;
    for (let i = 0; i < Math.max(1, r.flows.length); i++) {
      const f = r.flows[i],
        m = materials.get(f?.material);
      const u = usage.get(key(r.order, f?.material));
      const id = key(f?.material, r.date),
        a = arrivals.get(id);
      if (a) arrivals.delete(id);
      // Write production quantities once per segment/day, even with many BOM lines.
      const once = (v: Value) => (i === 0 ? v : undefined);
      day.add(
        date(r.date),
        r.order,
        o.color,
        m?.name,
        m?.unit,
        f?.material,
        a?.qty,
        a && join(a.ids),
        once(r.qty),
        once(r.executed),
        f?.rate,
        f?.demand,
        f?.consumed,
        f?.after,
        f?.shortage,
        f?.cumulativeGap,
        f?.gap,
        f?.before,
        f?.other,
        r.group,
        r.segment,
        once(r.supported),
        once(r.capacity),
        once(r.cut),
        once(r.launch),
        once(r.packed),
        once(r.ship),
        once(r.cumulative),
        date(f?.use),
        date(f?.deadline),
        u?.process ?? u?.stage,
        !f?.rate
          ? null
          : f.inferred
            ? "反推参考"
            : u?.gross != null
              ? "含损耗"
              : "净耗加损耗",
        u?.original,
        u?.confirmed,
        u?.applicable,
        u?.fixed,
        u?.source,
        m && result.stocks[m.id]?.opening,
        o.contract,
        scope,
      );
      if (++line % 512 === 0) await setImmediate();
    }
  }
  for (const a of arrivals.values()) {
    const m = materials.get(a.material);
    day.add(
      date(a.day),
      undefined,
      undefined,
      m?.name,
      m?.unit,
      a.material,
      a.qty,
      join(a.ids),
    );
  }
  day.finish();

  const shortage = table(
    book,
    "缺料明细",
    [
      "订单",
      "物料",
      "颜色",
      "供应商",
      "数量",
      "单位",
      "首次缺料日期",
      "最晚补料日期",
      "影响成衣数量",
      "受影响生产组",
      "生产日期",
      "新增补料量",
      "累计计划缺口",
      "物料编号",
      "规格",
      "排单段",
      "合同号",
      "计算口径",
    ],
    { 物料: 22, 供应商: 23, 计算口径: 26 },
  );
  const first = new Map<string, string>();
  for (const r of result.rows)
    for (const f of r.flows) {
      if (!f.shortage && !f.gap) continue;
      const m = materials.get(f.material)!,
        o = orders.get(r.order)!,
        id = key(o.id, m.id);
      if (!first.has(id)) first.set(id, r.date);
      shortage.add(
        r.order,
        m.name,
        o.color,
        m.supplier,
        f.shortage,
        m.unit,
        date(first.get(id)),
        date(f.deadline),
        f.affected,
        r.group,
        date(r.date),
        f.gap,
        f.cumulativeGap,
        m.id,
        m.spec,
        r.segment,
        o.contract,
        scope,
      );
    }
  shortage.finish();

  const freight = table(
    book,
    "出运建议",
    [
      "订单",
      "物料",
      "状态",
      "国内可发数量",
      "建议出运数量",
      "单位",
      "运输方式",
      "最晚出运日期",
      "预计到厂日期",
      "建议理由",
      "是否已预约",
      "预约数量",
      "待补或待核量",
      "预约日期",
      "预计出运日期",
      "预约编号",
      "出运批次",
      "是否加急",
      "最晚到厂日期",
      "最晚国内入库",
      "供应商最晚交货",
      "最晚下单日期",
      "最晚订舱日期",
      "使用日期",
      "晚到天数",
      "模拟运费",
      "物料编号",
      "供应商",
      "合同号",
      "运输策略",
      "计算口径",
    ],
    { 物料: 22, 建议理由: 60, 出运批次: 22, 供应商: 23, 计算口径: 26 },
  );
  for (const a of result.advice) {
    const m = materials.get(a.material),
      isNew = a.status === "建议",
      reserved = a.status === "预约";
    freight.add(
      a.order,
      m?.name,
      a.status,
      a.available,
      isNew ? a.qty : undefined,
      m?.unit,
      a.mode,
      date(a.latest),
      date(a.eta),
      a.reason,
      yes(reserved),
      reserved ? a.qty : undefined,
      !isNew && !reserved ? a.qty : undefined,
      date(a.booked),
      date(a.depart),
      a.booking,
      a.batch,
      a.mode ? yes(a.urgent) : undefined,
      date(a.date),
      date(a.inbound),
      date(a.supplier),
      date(a.purchase),
      date(a.bookBy),
      date(a.use),
      a.late,
      isNew ? a.cost : undefined,
      a.material,
      m?.supplier,
      orders.get(a.order)?.contract,
      input.shipping.strategy,
      scope,
    );
  }
  freight.finish();

  const compare = table(
    book,
    "情景模拟对比",
    [
      "本地方案",
      "计算口径",
      "分配策略",
      "运输策略",
      "首次缺料日期",
      "可生产件数（已知）",
      "生产待核行数",
      "可出运件数（已知）",
      "出运待核行数",
      "停工组日",
      "排单超期行数",
      "新增出运批次",
      "新增加急量",
      "新增模拟运费",
      "异常数",
      "业务日期",
      "来源版本",
      "来源更新时间",
      "算法及规则版本",
      "计算时间",
      "运输参数",
    ],
    {
      本地方案: 24,
      新增加急量: 32,
      来源更新时间: 31,
      计算时间: 31,
      运输参数: 52,
    },
  );
  for (const s of [{ name: "当前试算", input, result }, ...comparisons])
    compare.add(...scenarioRow(s));
  compare.finish();

  const alerts = table(
    book,
    "异常与待核",
    [
      "异常原因",
      "日期",
      "订单",
      "合同号",
      "工厂款号",
      "颜色",
      "组别",
      "物料",
      "物料编号",
      "单位",
      "供应商",
      "来源编号",
      "计算口径",
    ],
    {
      异常原因: 54,
      工厂款号: 22,
      物料: 22,
      供应商: 23,
      来源编号: 24,
      计算口径: 26,
    },
    1,
  );
  for (const w of result.warnings) {
    const o = w.order && orders.get(w.order),
      m = w.material && materials.get(w.material);
    alerts.add(
      w.reason,
      date(w.date),
      w.order,
      o && o.contract,
      o && o.style,
      o && o.color,
      w.group,
      m && m.name,
      w.material,
      m && m.unit,
      m && m.supplier,
      w.source,
      scope,
    );
  }
  alerts.finish();
  await book.commit();
  return Buffer.concat(chunks);
}
