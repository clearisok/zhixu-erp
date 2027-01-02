"use client";
import { useState } from "react";
import { Button, Drawer } from "@/components/foundation";
import { ListOrdered } from "lucide-react";
import { dueDay, type Slot, type RankRow } from "../planning-ranking";
import "./planning-recommendations.css";

type Props = {
  all: Slot[];
  skipped: number;
  current: Slot;
  rows: RankRow[];
  source: RankRow;
  choose: (s: Slot) => void;
  auto: boolean;
  follow: () => void;
};
const fmt = (n: number) => n.toLocaleString("zh-CN");
const md = (s: string) => (s ? s.slice(5).replace("-", "/") : "待核");
const get = (rows: RankRow[], j: number | null) => (j === null ? undefined : rows.find((r) => r.j === j));
const garment = (r: RankRow) => (r.d || r.c || "款号待核") + "（" + fmt(r.q) + " 件）";
const short = (s: Slot) => s.no + " 组 · " + md(s.start);
function position(s: Slot, rows: RankRow[]) {
  const prev = get(rows, s.prev),
    next = get(rows, s.before);
  if (prev) return "接 " + garment(prev) + (next ? "" : " · 队尾");
  return next ? "排在 " + garment(next) + " 前" : "首款";
}
const between = (s: Slot, rows: RankRow[]) => short(s) + " " + position(s, rows);
const margin = (s: Slot) =>
  s.margin === null
    ? "离厂日待核"
    : s.late
      ? "晚 " + s.late + " 天"
      : s.margin
        ? "离厂前余 " + s.margin + " 天"
        : "下线当天离厂";
function effect(s: Pick<Slot, "changed" | "added" | "worse">) {
  if (!s.changed) return "后单不改期";
  const risk = [s.added ? "新增晚交 " + s.added + " 段" : "", s.worse ? "再延误 " + s.worse + " 段" : ""].filter(Boolean);
  return s.changed + " 段改期，" + (risk.join("，") || "未增加已知晚交");
}
function style(s: Slot) {
  if (s.cuts) return "打断同款连做";
  if (s.adjacent) return "相邻同款或同系列";
  if (s.matching) return "组内有同款";
  if (s.family) return "组内有同系列";
  return s.sameClient ? "同客户，款式待核" : "无同款记录";
}
function status(s: Slot) {
  return s.material.tone === "bad"
    ? "供料有缺口"
    : s.late
      ? "本单可能晚交"
      : s.added || s.worse
        ? "后单晚交增加"
        : s.material.tone === "muted" ||
            !s.support ||
            s.fallback ||
            s.margin === null ||
            s.unknown ||
            s.batchRisk ||
            s.stockRisk ||
            s.overlap
          ? "建议先核实"
          : "可试排";
}
export function caveat(s: Slot, rows: RankRow[] = [], { brief = false } = {}) {
  const parts = [];
  if (s.fallback) {
    const lead = get(rows, s.lead);
    const name = lead && s.lead !== s.prev ? "在排的 " + garment(lead) : "前款";
    parts.push(name + "按日产推算可能 " + md(s.fallback.start) + " 才上线");
  }
  if (s.cuts) parts.push("打断同款连做");
  if (s.overlap) parts.push("当前排期有重叠");
  if (!s.support && !brief) parts.push("跨款日产待核");
  if (s.refDaily && s.daily > s.refDaily) parts.push("试排日产高于组内参考");
  if (s.unknown && !brief) parts.push(s.unknown + " 段缺离厂日");
  if (s.batchRisk) parts.push(s.batchRisk + " 段分批交付风险上升");
  if (s.stockRisk) parts.push(s.stockRisk + " 段供料待核");
  return parts.join(" · ");
}
function ChoiceNotes({ s, rows, source }: { s: Slot; rows: RankRow[]; source: RankRow }) {
  const next = get(rows, s.before),
    lead = get(rows, s.lead),
    f = s.fallback;
  const affected = rows.filter((r) => s.affected.includes(r.j)).sort((a, b) => a.seq - b.seq);
  const due = dueDay(source);
  const risks = [
    s.unknown && s.unknown + " 段离厂待核",
    s.batchRisk && s.batchRisk + " 段分批风险增加",
    s.stockRisk && s.stockRisk + " 段物料待核",
  ].filter(Boolean);
  return (
    <div className="fr-notes">
      <div>
        <b>
          {md(s.end)} 下线 · {due ? ((source.batches?.length ?? 0) > 1 ? "末批 " : "") + md(due) + " 离厂" : "离厂日待核"}
        </b>
        <p>
          {effect(s)}
          {s.changed > 0 && "，最长顺延 " + s.maxShift + " 天"}。{s.lateDays > 0 && "后单延误合计增加 " + s.lateDays + " 天。"}
          {risks.length > 0 && risks.join("，") + "。"}
        </p>
        {affected.length > 0 && (
          <details key={s.gid + "-" + s.before}>
            <summary>查看晚交增加的 {affected.length} 段</summary>
            {affected.map((r) => (
              <p key={r.j}>
                {md(r.start)} 上线 · {garment(r)}
                {r.c && " · " + r.c}
              </p>
            ))}
          </details>
        )}
      </div>
      <div>
        <b>首三天需备 {fmt(s.material.need)} 件</b>
        <p>
          {s.material.detail || s.material.label}。
          {!s.material.detail && s.material.deadline && "续料需在 " + md(s.material.deadline) + " 开工前可用，数量待核。"}
          {[source.firstCut, source.fabric, source.auxiliary].some((x) => x && /等|未到|欠|缺/.test(x)) && "请核实待料情况。"}
        </p>
      </div>
      <div>
        <b>
          {style(s)} · 日产按 {fmt(s.daily)} 件试算
        </b>
        <p>
          {s.refDaily
            ? "同款或同系列 " + s.support + " 段，日产中位数 " + fmt(s.refDaily) + " 件。"
            : "组内没有同款或同系列的可靠日产。"}
          {s.minDaily !== null && "按期" + (next ? "且不挤后单" : "") + "需日产至少 " + fmt(s.minDaily) + " 件。"}
        </p>
      </div>
      <div className={f || s.overlap ? "fr-watch" : ""}>
        <b>{f ? "上线可能推迟" : s.overlap ? "当前排期有重叠" : "后款安排"}</b>
        <p>
          {next ? md(next.start) + " 上线的后款为 " + garment(next) + "。" : "已排在队尾。"}
          {s.overlap && "请核实重叠排段的产能。"}
        </p>
        {f && (
          <p>
            {lead && s.lead !== s.prev ? garment(lead) : "前款"}按日产推算，若 {md(f.start)} 才上线，本单 {md(f.end)} 下线，
            {effect(f)}。
          </p>
        )}
      </div>
    </div>
  );
}
export function Recommendations({ all, skipped, current, source, rows, choose, auto, follow }: Props) {
  const [open, show] = useState(false),
    [mode, setMode] = useState<"best" | "all" | "group">("best");
  const [inspect, select] = useState<Slot>();
  const top = all[0],
    active = top === current;
  if (!top) return null;
  const best = all.filter((s, i) => all.findIndex((o) => o.gid === s.gid) === i);
  const list = mode === "best" ? best : mode === "group" ? all.filter((s) => s.gid === current.gid) : all;
  const point = inspect && all.includes(inspect) ? inspect : top;
  const onTime = all.filter((s) => s.margin !== null && !s.late);
  const noHarm = onTime.filter((s) => !s.added && !s.worse && !s.unknown && !s.batchRisk && !s.stockRisk);
  const blocker = all.every((s) => s.material.tone === "bad");
  const untouched = onTime.filter((s) => !s.changed);
  const reason =
    top.margin === null
      ? "离厂日待核，先比较后单变动"
      : !onTime.length
        ? "所有位置都赶不上离厂日，首选预计晚 " + top.late + " 天"
        : top.late && onTime.every((s) => s.added || s.worse)
          ? "若本单按期，后单至少增加 " +
            Math.min(...onTime.map((s) => s.lateDays)) +
            " 天延误。首选本单晚 " +
            top.late +
            " 天，" +
            effect(top)
          : !top.changed && !top.late
            ? "有 " + untouched.length + " 个位置可按期且不改动后单"
            : "首选" + margin(top) + "，" + effect(top);
  function compare() {
    select(active ? top : current);
    setMode("best");
    show(true);
  }
  return (
    <>
      <div className="fr-inline" data-testid="recommendations">
        <button type="button" className="fr-open" onClick={compare}>
          <ListOrdered />
          对比 {best.length} 组
        </button>
      </div>
      <Drawer
        open={open}
        className="fr-drawer"
        title={"插单对比 · " + garment(source)}
        onClose={() => show(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => show(false)}>
              关闭
            </Button>
            <Button
              onClick={() => {
                if (point === top) follow();
                else choose(point);
                show(false);
              }}
            >
              {point === top ? "跟随推荐" : "试排"} {short(point)} 上线
            </Button>
          </>
        }
      >
        <div className="fr-panel">
          <p className="fr-total">
            {current.material.detail && current.material.tone !== "good" ? "产能试算" : auto ? "自动推荐" : "当前试排"} ·{" "}
            {short(current)} 上线。{blocker && "所有位置均有供料缺口，请核对现料与续料。"}
            {best.length} 组共 {all.length} 个可选位置{skipped > 0 && "，跳过 " + skipped + " 个受限位置"}。
            {dueDay(source) ? onTime.length + " 个可按期，其中 " + noHarm.length + " 个未增加后单晚交风险。" : ""}
          </p>
          <p className="fr-reason">
            <b>推荐依据</b>
            {reason}。
          </p>
          <div className="fr-picks">
            <button type="button" aria-pressed={point === top} onClick={() => select(top)}>
              首选 · {short(top)}
            </button>
            {!active && (
              <button type="button" aria-pressed={point === current} onClick={() => select(current)}>
                当前试排 · {short(current)}
              </button>
            )}
          </div>
          <section className="fr-detail" aria-live="polite">
            <div className="fr-title">
              <h3>{between(point, rows)}</h3>
              <span>{status(point)}</span>
            </div>
            {caveat(point, rows) && <p className="fr-watch">{caveat(point, rows)}</p>}
            <ChoiceNotes s={point} source={source} rows={rows} />
          </section>
          <div className="fr-modes">
            <div className="fr-switch" role="group" aria-label="推荐比较范围">
              {(["best", "all", "group"] as const).map((k) => (
                <button type="button" key={k} aria-pressed={k === mode} onClick={() => setMode(k)}>
                  {k === "best" ? "各组首选" : k === "all" ? "全部位置" : current.no + " 组"}
                </button>
              ))}
            </div>
            <span>选中位置查看依据</span>
          </div>
          <div className="fr-list" key={mode}>
            <table aria-label="插入位置比较">
              <thead>
                <tr>
                  <th>组别 / 接哪款</th>
                  <th>上线 → 下线</th>
                  <th>后单影响</th>
                  <th>款式 / 物料</th>
                </tr>
              </thead>
              <tbody>
                {list.map((s) => (
                  <tr
                    key={s.gid + "-" + s.before}
                    aria-selected={point === s}
                    onClick={(e) => {
                      select(s);
                      e.currentTarget.closest(".qc-drawer-body")?.scrollTo({ top: 0 });
                    }}
                  >
                    <td>
                      <button type="button" aria-label={between(s, rows)}>
                        {s.no} 组 {s === top ? "· 首选" : s === current ? "· 试排中" : ""}
                        <small>{position(s, rows)}</small>
                      </button>
                    </td>
                    <td>
                      {md(s.start)} → {md(s.end)}
                      <small className={s.late ? "fr-red" : ""}>{margin(s)}</small>
                    </td>
                    <td>
                      {s.changed ? s.changed + " 段改期" : "后单不改期"}
                      <small className={s.added || s.worse ? "fr-red" : ""}>
                        {s.added || s.worse
                          ? [s.added ? "新增 " + s.added : "", s.worse ? "加重 " + s.worse : "", "+" + s.lateDays + " 天"]
                              .filter(Boolean)
                              .join(" · ")
                          : s.unknown
                            ? "离厂日待核"
                            : s.batchRisk
                              ? "分批风险增加"
                              : s.stockRisk
                                ? "物料待核"
                                : s.tight
                                  ? "下线当天离厂"
                                  : s.changed
                                    ? "未增加晚交"
                                    : ""}
                      </small>
                    </td>
                    <td>
                      {style(s)}
                      <small className={s.material.tone === "bad" ? "fr-red" : ""}>
                        {s.material.label}
                        {s.fallback ? " · 核上线" : ""}
                      </small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <details>
            <summary>查看排序依据</summary>
            <p>
              先避开已知供料缺口，再比较本单与后单合计新增的晚交段数、延误天数。接着比较原有晚交是否加重、分批交付、物料、当天离厂和重叠风险。风险相近时再看同款连做和改期范围。各组按同一输入日产试算。
            </p>
          </details>
        </div>
      </Drawer>
    </>
  );
}
