import type { Release } from "./line-types.js";
import { lineDate, pieces, states, versionName, versionTime, type ReviewData, type ReviewRow } from "./line-diff.js";

type Options = {
  kind: "changes" | "schedule";
  from: Release;
  to: Release;
  group: number;
  draft: boolean;
  data: ReviewData;
  note: string;
};

const WIDTH = 842,
  HEIGHT = 595,
  MARGIN = 26,
  SCALE = 3;
const usable = WIDTH - 2 * MARGIN;
const ink = "#192741",
  blue = "#344fc4",
  muted = "#546480",
  alert = "#a52d24";
const font = (size: number, bold = false) =>
  (bold ? "600 " : "400 ") +
  size +
  'px "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", "Heiti SC", "Heiti TC", sans-serif';
const join = (...parts: (string | undefined)[]) => parts.filter(Boolean).join("\n");
const order = (item: ReviewRow) => join(item.style + (item.urgent ? " · 加急" : ""), item.customer, item.color);
const release = (r: Release, draft = false) =>
  [versionName(r, draft), versionTime(r.time), !draft && r.name].filter(Boolean).join("  ");
const groupName = (n: number) => (n ? n + " 组" : "全部班组");

function report({ kind, from, to, group, draft, data, note }: Options) {
  const diff = kind === "changes";
  const summary = diff
    ? data.changes.length + " 项变更" + (group ? "，含调入与调出" : "")
    : data.schedule.length +
      " 段 · " +
      pieces(data.quantity) +
      (!group && data.pending ? "　未排余量 " + data.pending + " 单 · " + pieces(data.pendingQty) : "");
  const rows = diff
    ? data.changes.map((s) => ({
        cells: [
          order(s),
          s.kind,
          s.was,
          s.now,
          join(s.deadline, s.risk.replaceAll(" · ", "\n")),
          join(s.reason, s.batches) || "—",
        ],
        alert: s.alert,
      }))
    : data.schedule.map((s) => {
        const l = s.line;
        return {
          cells: [
            join(l.group + " 组", l.shortClose ? "短装结单" : states[l.state]),
            order(s),
            join(
              pieces(l.q),
              (l.estimated ? "估算" : "") + "日产 " + l.daily.toLocaleString("zh-CN"),
              l.completed || l.state !== "planned" ? "已做 " + pieces(l.completed) : "",
            ),
            join(
              l.actualStart ? "开工 " + lineDate(l.actualStart) : "交接 " + lineDate(l.start),
              l.actualEnd ? (l.state === "paused" ? "暂停 " : "完工 ") + lineDate(l.actualEnd) : "预计下线 " + lineDate(l.end),
              l.lastReport && "报工 " + lineDate(l.lastReport),
            ),
            join(s.deadline, s.risk.replaceAll(" · ", "\n")),
            join(s.reason, s.batches) || "—",
          ],
          alert: s.alert,
        };
      });
  return {
    title: diff ? "排单变更明细" : "生产排单计划",
    status: draft ? "排单草稿 · 未发布" : "生产计划 · 已保存",
    subtitle: groupName(group) + "　" + summary,
    version: (diff ? release(from) + "    →    " : "") + release(to, draft),
    note: (diff ? "目标版本说明　" : "版本说明　") + (note?.trim().replace(/\s+/g, " ") || "未填写"),
    headings: diff
      ? ["订单 / 颜色", "变更", "原排期", "新排期", "离厂与风险", "原因 / 批次"]
      : ["班组", "订单 / 颜色", "排量 / 进度", "生产日期", "离厂与风险", "原因 / 批次"],
    widths: diff ? [126, 83, 150, 150, 127, 154] : [65, 158, 109, 132, 144, 182],
    rows,
  };
}

// Wrap by measured glyph width, including mixed CJK, Latin and unbroken codes.
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const lines: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    let current = "";
    const append = (fragment: string) => {
      if (current && ctx.measureText(current + fragment).width > width) {
        lines.push(current.trimEnd());
        current = "";
      }
      current += current ? fragment : fragment.trimStart();
    };
    // Keep dates, thousands separators, units and style codes together where possible.
    for (const word of para.match(/[0-9A-Za-z]+(?:[-,./:][0-9A-Za-z]+)*(?: *[天件组段])?|./gu) || []) {
      if (ctx.measureText(word).width <= width) append(word);
      else for (const ch of word) append(ch);
    }
    lines.push(current);
  }
  return lines;
}

type Block = { cells: string[][]; height: number; alert: boolean };
function paginate(ctx: CanvasRenderingContext2D, content: ReturnType<typeof report>) {
  ctx.font = font(9.5);
  const meta = [content.version, content.note].flatMap((s) => wrap(ctx, s, usable - 3));
  const top = 60 + meta.length * 14;
  const available = HEIGHT - 46 - top - 24;
  const step = 13,
    padding = 12,
    limit = Math.floor((available - padding) / step);
  if (limit < 2) throw new Error("版本信息过长");
  const pages: Block[][] = [[]];
  let occupied = 0;
  ctx.font = font(9.5);
  for (const row of content.rows) {
    const lines = row.cells.map((s, i) => wrap(ctx, s, content.widths[i] - 16));
    const count = Math.max(...lines.map((x) => x.length));
    // Ordinary rows never split across pages. Oversize feedback may occupy
    // more than one page, so repeat the order identity on continuation pages.
    for (let offset = 0; offset < count; offset += limit) {
      const cells = lines.map((list, i) => {
        const part = list.slice(offset, offset + limit);
        if (offset && !part.length && (i === 0 || (i === 1 && content.headings[0] === "班组"))) {
          return [list[0], "（续）"];
        }
        return part;
      });
      const height = Math.max(1, ...cells.map((x) => x.length)) * step + padding;
      if (occupied && occupied + height > available) {
        pages.push([]);
        occupied = 0;
      }
      pages[pages.length - 1].push({ cells, height, alert: row.alert });
      occupied += height;
    }
  }
  // Keep a short final page from carrying just one isolated order.
  const lastPage = pages.at(-1)!,
    previousPage = pages.at(-2);
  if (previousPage && lastPage.length === 1 && previousPage.length >= 4) {
    let used = lastPage[0].height;
    while (lastPage.length < 3 && previousPage.length > 2) {
      const next = previousPage[previousPage.length - 1];
      if (used + next.height > available) break;
      lastPage.unshift(next);
      previousPage.pop();
      used += next.height;
    }
  }
  return { pages, meta, top, step };
}

function drawPage(
  ctx: CanvasRenderingContext2D,
  content: ReturnType<typeof report>,
  layout: ReturnType<typeof paginate>,
  index: number,
) {
  const { pages, top, meta, step } = layout;
  const text = (s: string, x: number, y: number, size = 9.5, color = ink, bold = false, right = false) => {
    ctx.font = font(size, bold);
    ctx.fillStyle = color;
    ctx.textAlign = right ? "right" : "left";
    ctx.fillText(s, x, y);
  };
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = blue;
  ctx.fillRect(MARGIN, 19, 3, 17);
  text(content.title, MARGIN + 10, 34, 17, ink, true);
  text(content.subtitle, MARGIN + 150, 33, 11, blue, true);
  text(content.status, WIDTH - MARGIN, 33, 10.5, muted, true, true);
  meta.forEach((s, i) => text(s, MARGIN, 52 + i * 14, 9.5, muted));
  ctx.fillStyle = "#eaf0fb";
  ctx.fillRect(MARGIN, top, usable, 24);
  let x = MARGIN;
  content.headings.forEach((name, i) => {
    text(name, x + 7, top + 16, 10, "#2b436b", true);
    x += content.widths[i];
  });
  let y = top + 24;
  pages[index].forEach((block, i) => {
    x = MARGIN;
    if (i % 2) {
      ctx.fillStyle = "#f7f9fc";
      ctx.fillRect(x, y, usable, block.height);
    }
    block.cells.forEach((column, j) => {
      column.forEach((s, k) =>
        text(s, x + 7, y + 15 + k * step, 9.5, j === 4 && block.alert ? alert : j === 5 ? muted : j === 0 ? blue : ink),
      );
      x += content.widths[j];
    });
    y += block.height;
    ctx.fillStyle = "#e3e8f1";
    ctx.fillRect(MARGIN, y - 0.6, usable, 0.6);
  });
  ctx.fillStyle = "#d5dfef";
  ctx.fillRect(MARGIN, HEIGHT - 34, usable, 0.8);
  text("按下线日与离厂日粗估，未计后整。分批按末批提示，订单预计批次不代表本段分配。", MARGIN, HEIGHT - 17, 9, muted);
  text("第 " + (index + 1) + " / " + pages.length + " 页", WIDTH - MARGIN, HEIGHT - 17, 9, muted, false, true);
}

// Package one high-resolution JPEG per A4 page. Only the content drawn on the
// canvas is included: no IDs, external resources or machine-specific PDF fonts.
function encodePdf(images: Blob[]) {
  const chunks: BlobPart[] = [];
  const offsets: number[] = [0];
  let bytes = 0;
  function write(data: string | Blob) {
    // The PDF control strings below are ASCII, so byte offsets equal length.
    bytes += typeof data === "string" ? data.length : data.size;
    chunks.push(data);
  }
  function object(id: number, header: string, stream?: Blob | string) {
    offsets[id] = bytes;
    write(id + " 0 obj\n<< " + header + " >>\n");
    if (stream) {
      write("stream\n");
      write(stream);
      write("\nendstream\n");
    }
    write("endobj\n");
  }
  write("%PDF-1.4\n");
  object(1, "/Type /Catalog /Pages 2 0 R");
  object(2, "/Type /Pages /Count " + images.length + " /Kids [" + images.map((_, i) => 3 + 3 * i + " 0 R").join(" ") + "]");
  images.forEach((jpeg, i) => {
    const page = 3 + 3 * i;
    object(
      page,
      "/Type /Page /Parent 2 0 R /MediaBox [0 0 " +
        WIDTH +
        " " +
        HEIGHT +
        "] /Resources << /XObject << /Img " +
        (page + 1) +
        " 0 R >> >> /Contents " +
        (page + 2) +
        " 0 R",
    );
    object(
      page + 1,
      "/Type /XObject /Subtype /Image /Width " +
        WIDTH * SCALE +
        " /Height " +
        HEIGHT * SCALE +
        " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " +
        jpeg.size,
      jpeg,
    );
    const command = "q " + WIDTH + " 0 0 " + HEIGHT + " 0 0 cm /Img Do Q";
    object(page + 2, "/Length " + command.length, command);
  });
  const xref = bytes;
  write("xref\n0 " + offsets.length + "\n0000000000 65535 f \n");
  for (const offset of offsets.slice(1)) write(String(offset).padStart(10, "0") + " 00000 n \n");
  write("trailer\n<< /Size " + offsets.length + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n");
  return new Blob(chunks, { type: "application/pdf" });
}

export async function createLinePdf(options: Options) {
  const content = report(options);
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH * SCALE;
  canvas.height = HEIGHT * SCALE;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("无法初始化画布");
  ctx.scale(SCALE, SCALE);
  const layout = paginate(ctx, content);
  const images: Blob[] = [];
  try {
    for (let index = 0; index < layout.pages.length; index++) {
      drawPage(ctx, content, layout, index);
      const image = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (blob) => (blob && blob.type === "image/jpeg" ? resolve(blob) : reject(new Error("无法输出排单页"))),
          "image/jpeg",
          0.95,
        ),
      );
      images.push(image);
    }
    return encodePdf(images);
  } finally {
    canvas.width = canvas.height = 1;
  }
}

export async function downloadLinePdf(options: Options) {
  const blob = await createLinePdf(options);
  const { kind, group, from, to, draft } = options;
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download =
    (kind === "changes" ? "排单变更_" + versionName(from) + "-" : "排单计划_") +
    versionName(to, draft).replace(" ", "") +
    "_" +
    groupName(group).replace(" ", "") +
    ".pdf";
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}
