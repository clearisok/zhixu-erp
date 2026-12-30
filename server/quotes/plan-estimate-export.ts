import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import ExcelJS from "exceljs";
import type { Pool, PoolClient } from "pg";
import type { TrustedIdentity } from "../auth/session.js";
import { requirePermission } from "../auth/permissions.js";
import { HttpError } from "../http/errors.js";
import { appendOperationLog } from "../operation-logs/repository.js";
import { conflict, exactKeys, invalid, ledgerEnabled, textField, verifiedActor } from "./fx-ledger/common.js";
import { planEstimateAction } from "./plan-estimates.js";
import { transaction } from "./repository.js";
import { planEstimateMetrics, type PlanEstimateDetail } from "../../features/quote-center/model/plan-estimate.js";
import { projectForBrowser } from "../../features/quote-center/model/exact-decimal-view.js";
import type { PriceVersion } from "../../features/quote-center/model/quote-view-model.js";
import {
  costLineAmount,
  fabricConsumption,
  fabricCostAmount,
  USD_LABOR_RMB_CONVERSION_FACTOR,
} from "../../features/quote-center/model/quote-calculations.js";

type Body = Record<string, unknown>;
async function read(c: PoolClient, actor: TrustedIdentity, body: Body) {
  if (!ledgerEnabled()) throw new HttpError(404, "not_found", "报价台账未启用");
  requirePermission(actor.permissions, "quote.export");
  exactKeys(body, ["quoteId", "revisionId", "priceVersionId", "priceId", "expectedVersion", "estimateVersion", "choice"]);
  const ref = {
    quoteId: textField(body.quoteId),
    revisionId: textField(body.revisionId),
    priceVersionId: textField(body.priceVersionId),
  };
  const { choice } = body;
  if (
    choice !== "current" &&
    choice !== "confirmed" &&
    !(typeof choice === "number" && Number.isSafeInteger(choice) && choice > 0)
  )
    invalid("请选择有效的成本记录");
  if (typeof choice === "number") requirePermission(actor.permissions, "quote.revision.view");
  if (choice === "confirmed") requirePermission(actor.permissions, "commercial.sale.view");
  // Retrieve the same scoped inputs as the dialog. The client supplies identities, never amounts.
  const data = (await planEstimateAction(c, actor, {
    action: "v5.planEstimate",
    ...ref,
    priceId: textField(body.priceId),
  })) as PlanEstimateDetail;
  if (data.version !== body.expectedVersion || data.estimateVersion !== body.estimateVersion) conflict("成本或报价已变动");
  const values =
    choice === "current"
      ? data.values
      : choice === "confirmed"
        ? data.atConfirmation
        : data.history.find((h) => h.estimateVersion === choice)?.values;
  if (!values) conflict("该估算没有留存或无法读取");
  const version = choice === "current" ? data.estimateVersion : choice === "confirmed" ? data.confirmationVersion : choice;
  const rate = choice === "current" ? data.rate : values.pricingParameters.usdCnyRate;
  const kind = choice === "current" ? "当前估算" : choice === "confirmed" ? "确认时估算" : "历史估算";
  const row = (
    await c.query(
      `SELECT q.quote_code AS code, r.metadata#>>'{baseInfo,quoteStyleNo}' AS style,
      r.metadata#>>'{baseInfo,styleName}' AS name, r.metadata->>'revisionLabel' AS revision, p.metadata->>'name' AS plan,
      EXISTS (SELECT 1 FROM quote_plan_estimates e
        WHERE e.quote_id=q.id AND e.revision_id=r.id AND e.price_version_id=p.id
          AND e.version=$4 AND e.actor_id IS NOT NULL) AS reviewed
    FROM quote_center_quotes q JOIN quote_center_revisions r ON r.quote_id=q.id
    JOIN quote_center_price_versions p ON p.quote_id=q.id AND p.revision_id=r.id
    WHERE q.id=$1 AND r.id=$2 AND p.id=$3`,
      [ref.quoteId, ref.revisionId, ref.priceVersionId, version ?? null],
    )
  ).rows[0];
  if (!row) conflict("找不到对应方案");
  return {
    ref,
    quoteVersion: data.version,
    priceId: data.priceId,
    version,
    rate,
    values,
    kind,
    reviewed: row.reviewed as boolean,
    code: String(row.code),
    style: String(row.style || row.code),
    name: String(row.name || ""),
    revision: String(row.revision || ""),
    plan: String(row.plan || ""),
  };
}
type Input = Awaited<ReturnType<typeof read>>;
async function workbook(item: Input) {
  const book = new ExcelJS.Workbook();
  book.creator = "织序";
  const sheet = book.addWorksheet("内部成本明细", {
    views: [{ state: "frozen", ySplit: 5, showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: "1:5",
    },
  });
  const m = planEstimateMetrics(item.values, item.rate);
  const values = projectForBrowser(item.values) as Pick<PriceVersion, keyof Input["values"]>;
  const { laborCurrency: currency, markupRate } = values.pricingParameters;
  const money = '"¥"#,##0.00';
  sheet.columns = [12, 21, 32, 19, 11, 14, 16, 17].map((width) => ({ width }));
  const row = (cells: (string | number | null)[], mode: "title" | "header" | "summary" | "row" = "row") => {
    const r = sheet.addRow(cells);
    r.height = mode === "title" ? 36 : 30;
    for (let i = 1; i <= 8; i++) {
      const cell = r.getCell(i);
      cell.font = {
        name: "微软雅黑",
        size: mode === "title" ? 15 : 11,
        bold: mode !== "row",
        color: { argb: mode === "title" ? "FFFFFFFF" : "FF203051" },
      };
      cell.alignment = {
        vertical: "middle",
        horizontal: typeof cell.value === "number" ? "right" : "left",
        wrapText: true,
        indent: 1,
      };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: {
          argb:
            mode === "title" ? "FF203051" : mode === "summary" ? "FFE9EEFF" : mode === "header" ? "FFEFF3F9" : "FFFFFFFF",
        },
      };
      cell.border = { bottom: { style: "thin", color: { argb: "FFE4E9F3" } } };
      if (i === 8) cell.numFmt = money;
    }
    return r;
  };
  row(["内部成本明细    " + item.style + "   " + item.name], "title");
  sheet.mergeCells("A1:H1");
  row(["报价编号", item.code, null, "报价修订", item.revision, "价格方案", item.plan]);
  sheet.mergeCells("B2:C2");
  sheet.mergeCells("G2:H2");
  row([
    "成本来源",
    item.kind + (item.version ? " · 第 " + item.version + " 版" : "") + (item.reviewed ? " · 已复核" : " · 报价带入 · 未复核"),
    null,
    "工价币种",
    currency,
    "USD/CNY",
    currency === "USD" && item.rate ? Number(item.rate) : "—",
  ]);
  sheet.mergeCells("B3:C3");
  sheet.getRow(3).height = 42;
  sheet.mergeCells("G3:H3");
  row(["成本价（含加成，人民币 / 件）", null, null, null, null, null, null, m.total ?? "待补"], "summary");
  sheet.mergeCells("A4:G4");
  row(["类别", "名称", "规格 / 计算依据", "单价（原币）", "单位", "损耗率", "含损单耗", "小计（元）"], "header");
  for (const f of values.fabrics) {
    const ready = f.segmentLengthCm != null && (f.purchaseUnit === "meter" || (f.netWidthCm != null && f.gsm != null));
    const spec = [
      f.composition,
      f.segmentLengthCm != null ? "段长 " + f.segmentLengthCm + " cm" : "",
      f.netWidthCm != null ? "净幅 " + f.netWidthCm + " cm" : "",
      f.gsm != null ? f.gsm + " g/㎡" : "",
      f.supplier,
    ]
      .filter(Boolean)
      .join(" · ");
    const r = row([
      "面料",
      f.name,
      spec,
      f.unitPrice ?? null,
      f.purchaseUnit === "meter" ? "米" : "千克",
      f.lossRate == null ? null : f.lossRate / 100,
      ready ? fabricConsumption(f) : null,
      ready && f.unitPrice != null ? fabricCostAmount(f) : null,
    ]);
    r.height = 62;
    r.getCell(6).numFmt = "0.00%";
    r.getCell(7).numFmt = "0.0000";
  }
  for (const t of values.trims) {
    const r = row([
      "辅料",
      t.name,
      [t.specification, t.supplier].filter(Boolean).join(" · "),
      t.unitPrice ?? null,
      t.unit,
      t.lossRate == null ? null : t.lossRate / 100,
      t.usage == null ? null : t.usage * (1 + (t.lossRate ?? 0) / 100),
      t.unitPrice == null || t.usage == null ? null : costLineAmount(t),
    ]);
    r.getCell(6).numFmt = "0.00%";
    r.height = 40;
  }
  row([
    "工价",
    values.labor.description || "加工费",
    currency === "USD" ? "汇率 " + (item.rate ?? "待补") + " × " + USD_LABOR_RMB_CONVERSION_FACTOR : "人民币工价",
    values.labor.value,
    currency + " / 件",
    null,
    1,
    m.laborCny,
  ]);
  for (const o of values.otherCosts) row(["其他费用", o.name, "", o.amount, "元 / 件", null, 1, o.amount]);
  const base = m.total == null ? null : (m.fabric ?? 0) + (m.trim ?? 0) + (m.laborCny ?? 0) + (m.other ?? 0);
  row(["加成前合计", null, null, null, null, null, null, base]);
  sheet.mergeCells(sheet.rowCount, 1, sheet.rowCount, 7);
  const mark = row([
    "成本加成",
    null,
    null,
    null,
    null,
    null,
    markupRate == null ? null : markupRate / 100,
    base == null || markupRate == null ? null : (base * markupRate) / 100,
  ]);
  mark.getCell(7).numFmt = "0.00%";
  sheet.mergeCells(mark.number, 1, mark.number, 6);
  row(["成本价（含加成）", null, null, null, null, null, null, m.total ?? "待补"], "summary");
  sheet.mergeCells(sheet.rowCount, 1, sheet.rowCount, 7);
  return { bytes: Buffer.from(await book.xlsx.writeBuffer()), rowCount: sheet.rowCount };
}

export async function exportPlanEstimate(pool: Pool, actor: TrustedIdentity, body: Body) {
  const input = await transaction(pool, true, (c) => read(c, actor, body));
  const { bytes, rowCount } = await workbook(input);
  const fileName =
    [
      "内部成本",
      input.style,
      input.revision,
      input.plan,
      input.kind,
      input.version ? "第" + input.version + "版" : "报价带入",
    ]
      .map((x) =>
        Array.from(x.replace(/[\\/:*?"<>|\p{Cc}]/gu, "-"))
          .slice(0, 20)
          .join(""),
      )
      .join("_") + ".xlsx";
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  await transaction(pool, false, async (c) => {
    const fresh = await verifiedActor(c, actor);
    await c.query("SELECT version FROM quote_center_quotes WHERE id=$1 FOR UPDATE", [input.ref.quoteId]);
    if (!isDeepStrictEqual(input, await read(c, fresh, body))) conflict("导出期间成本依据发生变化");
    await appendOperationLog(c, fresh, {
      module: "报价中心",
      action: "导出成本明细",
      entityType: "Export",
      entityId: input.ref.quoteId,
      quoteId: input.ref.quoteId,
      metadata: {
        workflowAction: "estimate.plan.export",
        ...input.ref,
        estimateVersion: input.version,
        quoteVersion: input.quoteVersion,
        byteSize: bytes.length,
        sha256,
      },
    });
  });
  return { bytes, rowCount, fileName, sha256 };
}
