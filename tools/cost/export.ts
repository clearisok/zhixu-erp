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

const money = "#,##0.00;[Red](#,##0.00);0.00";
const count = "#,##0";
const clock = (s: string) =>
  new Date(s).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
  });
// Each download describes the selected version. Opening Excel must never re-query or change its basis.
export async function exportReport(report: Report) {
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
      report.style + "   /   " + name + "     ·     人民币",
      "来源  艾诺科   |   同步 " +
        clock(report.syncedAt) +
        "   |   " +
        report.event +
        " " +
        clock(report.at) +
        "   |   已知采购金额，缺采购见待核明细",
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
      "核算件数",
      "取数依据",
      "本机操作",
      "操作时间",
      "依据",
    ],
    [36, 20, 14, 14, 14, 14, 17, 18, 24, 55],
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
    [...base, "类型", "详情"],
    [36, 20, 26, 80],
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
      b.quantity,
      b.label,
      d ? (d.confirmed ? "确认短装完结" : "撤回短装完结") : "",
      d ? clock(d.at) : "",
      d?.reason || "",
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
    for (const x of warnings(c)) addIssue([...key, x.label, x.detail]);
  }
  return book.xlsx.writeBuffer();
}
