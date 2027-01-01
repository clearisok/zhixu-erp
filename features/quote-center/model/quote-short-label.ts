/** Shared by Next's version forms, price ledger and trusted command validators. */
const graphemes = new Intl.Segmenter("zh-CN", { granularity: "grapheme" });

export function shortLabelLength(value: string): number {
  let count = 0;
  for (const part of graphemes.segment(value.trim().normalize("NFC"))) {
    if (part.segment) count++;
  }
  return count;
}

/** Preserve meaningful emoji joiners and variation selectors inside a visible
 * cluster. Never silently remove controls, trim a long label or split an IME unit. */
export function normalizeShortLabel(value: unknown): string {
  if (typeof value !== "string" || /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\uFEFF]/u.test(value)) return "";
  const label = value.trim().normalize("NFC");
  let count = 0;
  for (const { segment } of graphemes.segment(label)) {
    if (++count > 5) return "";
    if (/^\p{Zs}$/u.test(segment)) continue;
    if (!/[\p{L}\p{N}\p{P}\p{S}]/u.test(segment)) return "";
    const text = segment.replace(/\p{Extended_Pictographic}[\uFE0E\uFE0F]?\p{Emoji_Modifier}?\u200D(?=\p{Extended_Pictographic})/gu, "")
      .replace(/[\uFE0E\uFE0F]/gu, "");
    if (/[\p{Cf}\p{Default_Ignorable_Code_Point}]/u.test(text)) return "";
  }
  return label;
}
