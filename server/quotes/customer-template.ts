import ExcelJS from "exceljs";
import JSZip from "jszip";
import type { Pool, PoolClient } from "pg";
import { readFile } from "node:fs/promises";
import type { TrustedIdentity } from "../auth/session.js";
import { requirePermission } from "../auth/permissions.js";
import { HttpError } from "../http/errors.js";
import { parseQuoteExportTemplateLayout } from "../../features/quote-center/export/quote-export-template-layout.js";
import { appendOperationLog } from "../operation-logs/repository.js";
import { cleanBuiltinTemplate } from "./builtin-template.js";
import { transaction } from "./repository.js";

export async function templateBytes(pool: Pool | PoolClient, junto = false): Promise<Buffer> {
  const saved = (await pool.query("SELECT content FROM quote_customer_templates ORDER BY id DESC LIMIT 1")).rows[0]?.content;
  if (saved != null) return saved;
  const builtin = await readFile("templates/quote-export-template-v1.xlsx");
  return junto ? Buffer.from(await cleanBuiltinTemplate(builtin)) : builtin;
}
export async function setTemplate(pool: Pool, actor: TrustedIdentity, content: unknown) {
  requirePermission(actor.permissions, "settings.template.edit");
  const invalid = new HttpError(400, "template_invalid", "请上传仅有一张母版、保留必需标题和区域的空白 .xlsx 模板");
  if (typeof content !== "string" || content.length > 2000000) throw invalid;
  const bytes = Buffer.from(content, "base64");
  try {
    const zip = await JSZip.loadAsync(bytes);
    let size = 0;
    for (const f of Object.values(zip.files)) {
      if (f.dir) continue;
      size += (f as unknown as { _data: { uncompressedSize: number } })._data.uncompressedSize;
      if (
        !Number.isSafeInteger(size) ||
        size > 12000000 ||
        /vbaProject|externalLinks|embeddings|xl\/media|comments/i.test(f.name)
      )
        throw invalid;
    }
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(Uint8Array.from(bytes).buffer);
    const sheet = book.worksheets[0];
    if (book.worksheets.length !== 1 || sheet.state !== "visible" || sheet.rowCount > 500 || sheet.columnCount > 256)
      throw invalid;
    parseQuoteExportTemplateLayout(sheet);
    sheet.eachRow((row) =>
      row.eachCell((cell) => {
        if (
          cell.hyperlink ||
          cell.note ||
          typeof cell.value === "number" ||
          (cell.formula && !/^(SUM|IF)\([A-Z0-9,:+*()=" ]+\)$/i.test(cell.formula))
        )
          throw invalid;
      }),
    );
  } catch {
    throw invalid;
  }
  await transaction(pool, false, async (c) => {
    const result = await c.query(
      "INSERT INTO quote_customer_templates(content,actor_id) VALUES ($1,$2) RETURNING id",
      [bytes, actor.internalUserId],
    );
    await appendOperationLog(c, actor, {
      module: "报价中心",
      action: "设为默认模板",
      entityType: "Template",
      entityId: String(result.rows[0].id),
      beforeData: null,
      afterData: null,
    });
  });
}
