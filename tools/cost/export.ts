import ExcelJS from "exceljs";
import {
  basis,
  byFactory,
  measures,
  perPiece,
  summarize,
  warnings,
  type Contract,
  type Report,
} from "../../server/cost/model.ts";

import {
  eligible,
  qualifies,
  factoryName,
  costStatus,
  groupWarnings,
  warningGroup,
  delta,
  demandUsage,
  compareCosts,
  type Costing,
} from "../../server/cost/summary.ts";
import { MICRO } from "../../server/cost/detail.ts";
const four = "#,##0.0000",
  six = "#,##0.0000##";
const money = "#,##0.00;[Red](#,##0.00);0.00";
const percent = "0.00%;[Red](0.00%);0.00%";
const count = "#,##0";
const clock = (s: string) =>
  new Date(s).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
  });
// Each download describes the selected version. Opening Excel must never re-query or change its basis.
export async function exportReport(report: Report) {
  const dual = report.version === 2,
    rate = report.exchangeRate || "";
  const book = new ExcelJS.Workbook();
  book.creator = "WeaveOps Cost";
  function sheet(
    name: string,
    headers: string[],
    widths: number[],
    formats: Record<number, string> = {},
  ) {
    const ws = book.addWorksheet(name, {
      views: [{ state: "frozen", xSplit: 1, ySplit: 3, showGridLines: false }],
    });
    ws.columns = headers.map((_, i) => ({ width: widths[i] ?? 18 }));
    for (const [n, fmt] of Object.entries(formats))
      ws.getColumn(Number(n)).numFmt = fmt;
    const banner = [
      report.style +
        "   /   " +
        name +
        (dual ? "     ·     人民币 / 美元" : "     ·     人民币"),
      "来源  艾诺科   |   同步 " +
        clock(report.syncedAt) +
        "   |   " +
        report.event +
        " " +
        clock(report.at) +
        (dual
          ? "   |   汇率 " +
            (rate || "待填") +
            " 元/美元，运费暂按人民币含部门承担，缺额未估填，客供单列。" +
            (report.contracts.some((c) => c.missing.includes("自购面料"))
              ? "自购面料缺项，综合成本暂计。"
              : "")
          : "   |   已知采购金额，缺采购见待核明细"),
    ];
    banner.forEach((text, i) => {
      ws.mergeCells(i + 1, 1, i + 1, Math.min(headers.length, 8));
      const cell = ws.getCell(i + 1, 1);
      cell.value = text;
      cell.font = {
        color: { argb: i ? "344464" : "FFFFFF" },
        bold: !i,
        size: i ? 10 : 14,
      };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: i ? "EDF1FB" : "22335A" },
      };
      cell.alignment = { vertical: "middle", wrapText: true, indent: 1 };
      ws.getRow(i + 1).height = i ? 34 : 30;
    });
    const header = ws.addRow(headers);
    header.height = 28;
    header.eachCell((c) => {
      c.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "4057D5" },
      };
      c.font = { color: { argb: "FFFFFF" }, bold: true };
      c.alignment = { vertical: "middle", horizontal: "center" };
    });
    ws.autoFilter = {
      from: { row: 3, column: 1 },
      to: { row: 3, column: headers.length },
    };
    return (values: (string | number | null)[], emphasize = false) => {
      const row = ws.addRow(values);
      row.height = emphasize ? 31 : 26;
      row.eachCell((c) => {
        c.alignment = { vertical: "middle", wrapText: true };
        c.font = {
          bold: emphasize,
          color: { argb: emphasize ? "243E98" : "182039" },
        };
        if (emphasize || row.number % 2 === 0)
          c.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: emphasize ? "E6EDFF" : "F4F7FB" },
          };
        if (typeof c.value === "string") {
          const w = ws.getColumn(c.col).width || 18;
          row.height = Math.min(
            390,
            Math.max(
              row.height,
              Math.ceil((c.value.length * 2) / (w - 2)) * 17,
            ),
          );
        }
      });
    };
  }
  const groups = byFactory(report.contracts);

  if (dual) {
    const warningLabels = Object.keys(groupWarnings([])).map(
      (key) => key + "待核数",
    );
    const cost = sheet(
      "双口径核算",
      [
        "款号",
        "范围",
        "口径",
        "核算件数",
        "综合成本 元/件",
        "综合成本 元",
        "面料 元",
        "自购辅料 元",
        "运费 元",
        "其中部门 元",
        "工价 美元/件",
        "工价合计 美元",
        "汇率 元/美元",
        "工价折算 元",
        "客供辅料 元",
        "客供 元/件",
        "面料单耗",
        "单耗单位",
        "运费待补",
        "合同号或说明",
        "工厂名称",
        "核算状态",
        "已知成本小计 元/件",
        "已知成本小计 元",
        "面料均价 元/单位",
        "面料单位",
        "同组采购 元/件",
        "出库减采购 元/件",
        "单件差异率",
        "同组采购 元",
        "出库减采购 元",
        "总额差异率",
        ...warningLabels,
        "待核合计",
      ],
      [
        35, 22, 14, 14, 21, 21, 20, 18, 19, 19, 17, 19, 16, 20, 20, 16, 15, 14,
        20, 34, 32, 24, 23, 22, 21, 14, 20, 21, 18, 20, 21, 18, 16, 16, 18, 21,
        16, 16,
      ],
      {
        4: count,
        5: four,
        6: money,
        7: money,
        8: money,
        9: six,
        10: six,
        11: six,
        12: six,
        13: six,
        14: money,
        15: money,
        16: four,
        17: six,
        23: four,
        24: money,
        25: six,
        27: four,
        28: four,
        29: percent,
        30: money,
        31: money,
        32: percent,
      },
    );
    const single = sheet(
      "单件构成",
      [
        "款号",
        "范围",
        "口径",
        "件数",
        "综合 元/件",
        "自购面料",
        "自购辅料",
        "运费",
        "其中部门",
        "工价 美元/件",
        "工价折算",
        "客供另列",
        "含客供参考",
        "汇率 元/美元",
        "工厂名称",
        "核算状态",
        "已知成本小计 元/件",
        "面料均价 元/单位",
        "面料单位",
        "同组采购 元/件",
        "出库减采购 元/件",
        "单件差异率",
        "运费待补",
      ],
      [
        35, 22, 14, 14, 20, 16, 16, 16, 16, 18, 16, 16, 16, 16, 32, 24, 23, 21,
        14, 20, 21, 18, 20,
      ],
      {
        4: count,
        5: four,
        6: four,
        7: four,
        8: four,
        9: four,
        10: six,
        11: four,
        12: four,
        13: four,
        14: six,
        17: four,
        18: six,
        20: four,
        21: four,
        22: percent,
      },
    );
    const fx = rate ? Number(rate) : "待填汇率";
    function summary(
      name: string,
      label: string,
      kind: string,
      x: Costing | null,
      info: string,
      scope: Contract[],
      paired: Costing | null = null,
      bold = false,
    ) {
      const key = [name, label, kind];
      const identity = [bold ? "—" : factoryName(scope), costStatus(scope)];
      if (!x) {
        cost([...key, ...Array(16).fill(null), info, ...identity]);
        single([...key, "—", info, ...Array(9).fill(null), ...identity]);
        return;
      }
      const u = x.unit,
        a = x.amount;
      const reason = !rate ? "待填汇率" : a.usd === null ? "工价待核" : "待核";
      const price = [x.usage?.price ?? "待核", x.usage?.unit ?? "—"];
      const counts = Object.values(groupWarnings(scope));
      const comparison = (
        base: number | null | undefined,
        actual: number | null,
      ) => {
        const diff = delta(base, actual);
        return [base ?? "—", diff?.difference ?? "—", diff?.rate ?? "—"];
      };
      const piece = comparison(paired?.unit.total, u.total);
      const pending = x.pending ? "暂计（仅已填）" : "—";
      cost(
        [
          ...key,
          x.quantity,
          u.total ?? reason,
          a.total ?? reason,
          a.fabric ?? x.fabricStatus ?? "待核",
          a.trim ?? "待核",
          a.freight ?? "待补",
          a.department ?? "待补",
          u.usd ?? "待核",
          a.usd ?? "待核",
          fx,
          a.labor ?? reason,
          a.customer ?? "待核",
          u.customer ?? "待核",
          x.usage?.perPiece ?? "待核",
          x.usage ? x.usage.unit + "/件" : "—",
          pending,
          info,
          ...identity,
          u.known ?? "待核",
          a.known ?? "待核",
          ...price,
          ...piece,
          ...comparison(paired?.amount.total, a.total),
          ...counts,
          counts.reduce((sum, n) => sum + n, 0),
        ],
        bold,
      );
      single(
        [
          ...key,
          x.quantity,
          u.total ?? reason,
          u.fabric ?? x.fabricStatus ?? "待核",
          u.trim ?? "待核",
          u.freight ?? "待补",
          u.department ?? "待补",
          u.usd ?? "待核",
          u.labor ?? reason,
          u.customer ?? "待核",
          u.reference ?? reason,
          fx,
          ...identity,
          u.known ?? "待核",
          ...price,
          ...piece,
          pending,
        ],
        bold,
      );
    }
    const summaryRows = compareCosts(report.contracts, rate);
    const matched = report.contracts.filter(eligible);
    for (const [scope, kind, value, contracts] of [
      ["生效且有实出", "采购", summaryRows.comparable, matched],
      ["生效且有实出", "出库", summaryRows.issue, matched],
      [
        "全部生效",
        "采购",
        summaryRows.active,
        report.contracts.filter(qualifies),
      ],
      ["全部工厂", "采购", summaryRows.purchase, report.contracts],
    ] as const) {
      const title = scope + " · " + (value?.factories || 0) + " 款";
      summary(
        report.style,
        title,
        kind,
        value,
        value
          ? "自购面辅料、已折算工价及已填运费，客供另列"
          : "无符合条件的合同",
        contracts,
        kind === "出库" ? summaryRows.comparable : null,
        true,
      );
    }
    for (const cs of groups) {
      const v = compareCosts(cs, rate),
        shipped = cs.filter(eligible),
        factory = cs[0].factory;
      summary(
        factory,
        "工厂款",
        "采购",
        v.purchase,
        cs.map((c) => c.number).join("、"),
        cs,
      );
      summary(
        factory,
        "工厂款",
        "出库",
        v.issue,
        shipped.map((c) => c.number).join("、") || "合同未生效或无成衣实出",
        shipped.length ? shipped : cs,
        v.comparable,
      );
    }
    const issued = sheet(
      "出库明细",
      [
        "工厂款号",
        "销售合同",
        "分类",
        "领料类型",
        "出库单号",
        "明细号",
        "采购单号",
        "入库单号",
        "物料",
        "颜色",
        "含多余仓数量",
        "其中多余仓",
        "单位",
        "普通仓金额",
        "含多余仓金额",
      ],
      [36, 18, 15, 14, 22, 16, 20, 22, 30, 26, 17, 16, 10, 19, 20],
      { 11: six, 12: six, 14: money, 15: money },
    );
    const demand = sheet(
      "单耗明细",
      [
        "工厂款号",
        "销售合同",
        "分类",
        "物料",
        "颜色",
        "需求号",
        "BOM 单耗",
        "BOM 总耗",
        "BOM 单位",
        "采购量",
        "采购单耗",
        "采购单位",
        "出库量",
        "出库单耗",
        "出库单位",
        "备注",
      ],
      [35, 19, 15, 29, 24, 16, 15, 16, 13, 15, 16, 12, 15, 16, 12, 20],
      { 7: six, 8: six, 10: six, 11: six, 13: six, 14: six },
    );
    const labor = sheet(
      "工价明细",
      [
        "工厂款号",
        "销售合同",
        "外协合同",
        "明细号",
        "外协原款号",
        "客户订单",
        "颜色",
        "加工件数",
        "工价 美元/件",
        "状态",
        "计价说明",
        "外协单位简称",
      ],
      [35, 19, 19, 16, 35, 20, 20, 14, 16, 14, 46, 30],
      { 8: count, 9: six },
    );
    const fees = sheet(
      "运费分配",
      [
        "工厂款号",
        "销售合同",
        "物料",
        "出运单号",
        "费用单号",
        "分配行号",
        "有承担部门",
        "分配金额 元",
        "记录情况",
      ],
      [35, 20, 14, 22, 20, 18, 16, 21, 24],
      { 8: six },
    );
    for (const c of groups.flat()) {
      const key = [c.factory, c.number],
        d = c.detail!;
      for (const i of d.issues)
        issued([
          ...key,
          i.category,
          i.domestic ? "国内" : "出运",
          i.number,
          i.ref,
          i.purchase,
          i.warehouse,
          i.name,
          i.color,
          Number(i.quantity),
          Number(i.surplus),
          i.unit || "待核",
          i.regularCents / 100,
          i.cents / 100,
        ]);
      for (const r of d.demands) {
        const { purchase: p, issue: o } = demandUsage(c, r);
        demand([
          ...key,
          r.kind,
          r.name,
          r.color,
          r.ref,
          r.bom || null,
          r.gross || null,
          r.unit || "待核",
          p?.quantity ?? null,
          p?.perPiece ?? null,
          p?.unit || "",
          o?.quantity ?? null,
          o?.perPiece ?? null,
          o?.unit || "",
          r.reminder ? "海外采购提醒" : (r.fabricStatus ?? ""),
        ]);
      }
      for (const w of d.work)
        labor([
          ...key,
          w.number,
          w.ref,
          w.sourceFactory,
          w.order,
          w.color,
          w.quantity,
          Number(w.price),
          w.status,
          d.usdMicros === null
            ? "待核"
            : "按订单或实出件数计算，不累加外协数量",
          w.supplierShortName || "待核",
        ]);
      for (const f of d.fees)
        fees([
          ...key,
          f.kind,
          f.shipment,
          f.number,
          f.ref,
          f.department ? "是" : "—",
          f.micros === null ? null : f.micros / MICRO,
          f.micros === null ? (f.number ? "缺金额" : "未见费用单") : "已计入",
        ]);
    }
  } else
    for (const unit of [true, false]) {
      const add = sheet(
        unit ? "单件成本" : "采购金额",
        [
          "款号",
          "层级",
          "订单件数",
          "实出件数",
          "核算件数",
          ...measures.map((m) => m + (unit ? " (元/件)" : " (元)")),
          "缺采购需求数",
          "待核数",
        ],
        [36, 14, 14, 14, 14, 22, 22, 22, 22, 24, 17, 12],
        {
          3: count,
          4: count,
          5: count,
          6: money,
          7: money,
          8: money,
          9: money,
          10: money,
        },
      );
      function totals(cs: Contract[], all: boolean) {
        const s = summarize(cs);
        add(
          [
            all ? report.style : cs[0].factory,
            all ? "业务款" : "工厂款",
            s.ordered,
            s.shipped,
            s.quantity,
            ...measures.map((m) => {
              const a = s.amounts[m];
              return a === null
                ? "待核"
                : (unit ? perPiece(a, s.quantity) : a) / 100;
            }),
            s.missing,
            s.warnings,
          ],
          all,
        );
      }
      totals(report.contracts, true);
      for (const cs of groups) totals(cs, false);
    }
  const base = ["工厂款号", "销售合同"];
  const addBasis = sheet(
    "核算依据",
    [
      ...base,
      "状态",
      "订单件数",
      "实出件数",
      dual ? "采购分母" : "核算件数",
      dual ? "出库分母" : "取数依据",
      "本机操作",
      "操作时间",
      "依据",
      ...(dual ? ["工厂名称", "核算状态"] : []),
    ],
    [36, 20, 14, 14, 14, 14, 17, 18, 24, 55, 32, 24],
    { 4: count, 5: count, 6: count },
  );
  const addPo = sheet(
    "采购明细",
    [
      ...base,
      "分类",
      "采购单号",
      "明细 ID",
      "单据日期",
      "供应商",
      "物料",
      "颜色",
      "规格",
      "数量",
      "单位",
      "采购单价 (元)",
      "单据金额 (元)",
      "金额差异 (元)",
    ],
    [36, 20, 16, 20, 14, 17, 36, 30, 22, 28, 16, 10, 20, 20, 19],
    { 11: "#,##0.00####", 13: "#,##0.00####", 14: money, 15: money },
  );
  const addShip = sheet(
    "成衣出运登记",
    [
      ...base,
      "登记单号",
      "明细 ID",
      "登记日期",
      "出运日期",
      "颜色",
      "实出件数",
    ],
    [36, 20, 22, 15, 17, 17, 28, 16],
    { 8: count },
  );
  const addIssue = sheet(
    "待核明细",
    [...base, "类型", "详情", ...(dual ? ["待核分组", "工厂名称"] : [])],
    [36, 20, 26, 80, 18, 32],
  );
  for (const c of groups.flat()) {
    const key = [c.factory, c.number],
      d = c.decision,
      b = basis(c);
    addBasis([
      ...key,
      c.status,
      c.ordered,
      c.shipped,
      dual ? c.ordered : b.quantity,
      dual ? (eligible(c) ? c.shipped : "不适用") : b.label,
      d ? (d.confirmed ? "确认短装完结" : "撤回短装完结") : "",
      d ? clock(d.at) : "",
      d?.reason || "",
      ...(dual ? [factoryName([c]), costStatus([c])] : []),
    ]);
    for (const p of c.purchases)
      addPo([
        ...key,
        p.category,
        p.number,
        p.ref,
        p.date,
        p.supplier,
        p.name,
        p.color,
        p.spec,
        Number(p.quantity),
        p.unit || "待核",
        Number(p.price),
        p.cents / 100,
        p.difference / 100,
      ]);
    for (const s of c.shipments)
      addShip([
        ...key,
        s.number,
        s.ref,
        s.registered,
        s.date || "缺日期",
        s.color,
        s.quantity,
      ]);
    for (const x of warnings(c))
      addIssue([
        ...key,
        x.label,
        x.detail,
        ...(dual ? [warningGroup(x.label), factoryName([c])] : []),
      ]);
  }
  return book.xlsx.writeBuffer();
}
