import { hash } from "./contract.js";

// A note can suggest a use, never a quantity to add or an instruction to send.
export type Purpose = "核料" | "滚条预留" | "含条核料" | "用途待核";
export function factoryPurpose(text: string): Purpose {
  const note = text.normalize("NFKC").replace(/\s+/gu, "");
  const strip = /捆条|直条|横条|斜条|包条|滚条|滚边/u.test(note);
  const body = /大身|一件一方向|核料|首床|齐码|含捆条/u.test(note);
  return strip ? (body ? "含条核料" : "滚条预留") : body ? "核料" : "用途待核";
}
function clean(v: unknown) {
  return typeof v === "string"
    ? v
        .normalize("NFKC")
        .replace(/[\u0000-\u001f\u007f]/gu, " ")
        .trim()
    : "";
}
const key = (s: string) => clean(s).replace(/\s+/gu, "").toUpperCase();
const number = (n: unknown) =>
  typeof n === "number" && Number.isFinite(n) ? n : null;
export function factoryFact(
  r: Record<string, unknown>,
  unit: string,
  quantity: number,
) {
  const remark = clean(r.remark);
  const created = clean(r.createTime);
  const purchase = clean(r.PurStatus);
  if (
    !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/u.test(created) ||
    !Number.isFinite(Date.parse(created.replace(" ", "T") + "+08:00")) ||
    !["已结束", "未采购", "已采购"].includes(purchase) ||
    remark.length > 1200 ||
    /(?:password|authorization|cookie|token|凭据|密码)\s*[:=：]/iu.test(remark)
  )
    return;
  return {
    style: clean(r.StyleNo),
    name: clean(r.CnName),
    color: clean(r.CnColor),
    composition: clean(r.CnComposition),
    width: clean(r.MenFu),
    gsm: clean(r.KeZhong),
    unit,
    quantity,
    remark,
    created,
    purchase,
    pieces: number(r.StyleNum),
    perPiece: number(r.Num),
    loss: number(r.Lost),
    consumption: number(r.PicNum),
  };
}
type Fact = NonNullable<ReturnType<typeof factoryFact>>;
type Version = { fact: Fact; seen: string };
export type FactoryHistory = Record<string, Version[]>;
export type FactoryRecord = {
  current: Fact;
  versions: Version[];
  count: number;
};

// History belongs to this contract's last-good state, keyed by immutable
// fabric detail identity. A missing or unstable read cannot erase a version.
export function remember(
  history: FactoryHistory,
  id: string,
  current: Fact,
  at: string,
): FactoryRecord {
  const versions = history[id] ?? [];
  if (!versions.length || hash(versions[0].fact) !== hash(current))
    history[id] = [{ fact: current, seen: at }, ...versions];
  const all = history[id];
  return { current: all[0].fact, versions: all.slice(1, 9), count: all.length };
}
function blocked(f: Fact) {
  return (
    f.purchase === "已结束" ||
    /取消|库存|不采购|已采购/u.test(f.remark.replace(/\s+/gu, ""))
  );
}
function group(f: Fact) {
  return [f.style, f.name, f.color, f.unit].map(key);
}
function spec(f: Fact) {
  return [...group(f), ...[f.width, f.gsm, f.composition].map(key)];
}
function comparable(a: string[], b: string[]) {
  return a.every((s, i) => !!s && s === b[i]);
}
export function reviewFactory(
  record: FactoryRecord,
  peers: FactoryRecord[],
  held: boolean,
) {
  const current = record.current;
  const purpose = factoryPurpose(current.remark);
  const related = peers.filter(
    (p) => p !== record && comparable(group(current), group(p.current)),
  );
  const exact = related
    .filter((p) => comparable(spec(current), spec(p.current)))
    .map((p) => p.current)
    .sort((a, b) => b.created.localeCompare(a.created));
  const mismatch = related.length - exact.length;
  const ended = current.purchase === "已结束";
  const suspended = held || blocked(current);
  // A difference describes two source values, never an effective quantity.
  // Don't infer chronology for tied timestamps or compare a strip to a total.
  const earlier = exact.filter(
    (p) =>
      p.created < current.created &&
      factoryPurpose(p.remark) === "核料" &&
      !blocked(p) &&
      p.pieces === current.pieces,
  );
  const previous = earlier[0];
  const difference =
    !suspended &&
    purpose === "核料" &&
    current.pieces !== null &&
    current.pieces > 0 &&
    previous &&
    !exact.some((p) => p.created === current.created) &&
    earlier[1]?.created !== previous.created
      ? {
          before: previous.quantity,
          at: previous.created,
          delta: Number((current.quantity - previous.quantity).toFixed(8)),
        }
      : null;
  const hint = ended
    ? "已结束，保留原记录"
    : held
      ? "上次记录，暂缓复核"
      : blocked(current)
        ? "核对取消或供应安排"
        : purpose === "含条核料"
          ? "核对总量是否含滚条，勿重复相加"
          : purpose === "滚条预留"
            ? "核对预留用途、工厂和数量"
            : difference
              ? "核对是否替代前次核料"
              : purpose === "核料"
                ? "核对用量范围"
                : "核对原始备注";
  return {
    purpose,
    ended,
    suspended,
    hint,
    difference,
    mismatch,
    related: exact.map((p) => ({
      created: p.created,
      quantity: p.quantity,
      purpose: factoryPurpose(p.remark),
      purchase: p.purchase,
      remark: p.remark,
    })),
  };
}
