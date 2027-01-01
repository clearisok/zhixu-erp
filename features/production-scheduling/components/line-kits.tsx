"use client";
import { factoryDate } from "../line-board-display";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { shortSpec, materialFamilies, labelSeries } from "../line-kit-display";
import { Box } from "lucide-react";
import { Button, Drawer } from "@/components/foundation";
import {
  colorView,
  describeKit,
  kitTiming,
  measure,
  pieces,
  primaryFabric,
  selectColor,
  supported,
  type KitColor,
  type KitContract,
  type KitData,
  type KitItem,
  type Phase,
} from "../line-kits";
import { type Seed, type Line } from "../line-types";
import { shortDate as md, period } from "../planning-options";
import { dueDay } from "../planning-ranking";
import { validDate } from "../planning-stock";
import "./line-kits.css";

type Tab = "到柬与齐套" | "到料批次" | "手工试算" | "排单依据";
type Props = {
  row: Seed;
  slot?: Line;
  qty: number;
  split: boolean;
  trial: boolean;
  manual: ReactNode;
  basis: ReactNode;
  locked: boolean;
  busy: boolean;
  dirty: boolean;
  close: () => void;
  save: () => void;
  history: () => void;
  alert: ReactNode;
};
const fmt = (x: number) => x.toLocaleString("zh-CN", { maximumFractionDigits: 6 });
const rate = (m: KitItem) => (m.rate ? m.rate.toLocaleString("zh-CN", { maximumSignificantDigits: 7 }) : "—");
const labels: Record<string, string> = { Sea: "海运", Land: "陆运", "Land quickly": "快陆", Express: "快递", Air: "空运" };
const hour = (s?: string) =>
  s
    ? new Date(s).toLocaleTimeString("zh-CN", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", hour12: false })
    : "";
const note = (r: Seed) =>
  [...new Set([r.firstCut, r.auxiliary, r.fabric].filter((t) => t && /欠|差|未到|缺|等|待下单/.test(t)))].join(" · ");
const risk = (m: KitItem) => m.reason || m.expired > 0 || m.open > 0 || !m.received || (m.need && m.received < m.need);

const listTabs: Tab[] = ["到柬与齐套", "到料批次", "手工试算", "排单依据"];

export function KitDrawer(p: Props) {
  const { row: r, slot: s } = p;
  const [data, store] = useState<KitData>(),
    [error, fail] = useState(""),
    [attempt, retry] = useState(0);
  const [tab, go] = useState<Tab>("到柬与齐套"),
    [choice, pick] = useState(0);
  const [custom, edit] = useState(""),
    [assume, late] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    fetch("/api/v1/production-scheduling/lines/kits?order=" + r.j, {
      cache: "no-store",
      credentials: "same-origin",
      signal: abort.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(res.status === 403 ? "暂无查看物料追踪的权限" : "物料快照读取失败");
        const next = await res.json();
        if (!abort.signal.aborted) store(next);
      })
      .catch((e) => {
        if (!abort.signal.aborted) fail(e.message || "读取失败");
      });
    return () => abort.abort();
  }, [r.j, attempt]);
  const contract = data?.contracts[choice],
    due = dueDay(r),
    start = s?.start || custom;
  const daily = s?.daily || r.p;
  const change = (next: Tab) => {
    go(next);
  };
  return (
    <Drawer
      className="fl-drawer lk-drawer"
      title={r.d + " · " + r.c}
      eyebrow="物料与排单依据"
      open
      onClose={p.close}
      footer={
        <>
          <Button variant="secondary" disabled={p.busy} onClick={p.history}>
            进度与历史
          </Button>
          {tab === "手工试算" || p.dirty ? (
            <Button disabled={!p.dirty || p.locked} onClick={p.save}>
              暂存物料假设
            </Button>
          ) : (
            <Button disabled={p.busy} onClick={p.close}>
              关闭
            </Button>
          )}
        </>
      }
    >
      <div className="lk-frame">
        {p.alert}
        <div className="lk-meta">
          <b>{pieces(p.qty)}</b>
          <span>{s ? (p.trial ? "试排 · " : "") + s.group + " 组 · " + period(s.start, s.end) : "待排"}</span>
          <span>日产 {fmt(daily)} 件</span>
          <span>{due ? md(due) + " 离厂" : "离厂待核"}</span>
        </div>
        <div className="lk-tabs" role="group" aria-label="物料视图">
          {listTabs.map((t) => (
            <button key={t} aria-label={t} aria-pressed={t === tab} onClick={() => change(t)}>
              {t}
              {t === "手工试算" && p.dirty ? " •" : ""}
            </button>
          ))}
        </div>
        <div className="lk-content" key={tab}>
          {tab === "手工试算" ? (
            <>{p.manual}</>
          ) : tab === "排单依据" ? (
            p.basis
          ) : error ? (
            <div className="lk-empty">
              {error}
              <button
                onClick={() => {
                  fail("");
                  retry(attempt + 1);
                }}
              >
                重试
              </button>
            </div>
          ) : !data ? (
            <div className="lk-empty" role="status">
              正在读取合同物料…
            </div>
          ) : !contract ? (
            <div className="lk-empty">
              <Box />
              <h3>{data.missing.length ? "合同缺少可核实的物料快照" : "尚未关联合同"}</h3>
              <p>
                {r.contract || r.color}　{data.asOf} 快照
              </p>
              <p>到柬数量、可做件数和在途量待核。</p>
              <button onClick={() => go("手工试算")}>按现料和续料试算 →</button>
              {!!(r.fabric || r.firstCut || r.auxiliary) && (
                <p>排单备注　{[r.fabric, r.firstCut, r.auxiliary].filter(Boolean).join(" · ")}</p>
              )}
            </div>
          ) : (
            <>
              <div className="lk-source">
                {data.contracts.length > 1 ? (
                  <select
                    aria-label="选择销售合同"
                    value={choice}
                    onChange={(e) => {
                      pick(+e.target.value);
                      late(false);
                    }}
                  >
                    {data.contracts.map((c, i) => (
                      <option key={c.contract} value={i}>
                        {c.contract} · {pieces(c.qty)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <strong>
                    {contract.contract}　{r.color || "按合同颜色"}
                  </strong>
                )}
                <span>
                  正式 Next · {data.asOf.replaceAll("-", "/")} {hour(data.captured)}
                </span>
              </div>

              {r.kit?.allocation ? (
                <p className="lk-callout">{r.kit.allocation}</p>
              ) : (
                (data.missing.length > 0 ||
                  p.split ||
                  data.shared.includes(contract.contract) ||
                  data.contracts.length > 1 ||
                  contract.qty !== p.qty ||
                  !!s?.completed) && (
                  <p className="lk-callout">
                    按该合同 {pieces(contract.qty)} 测算。
                    {data.missing.length ? "未覆盖 " + data.missing.join("、") + "。" : ""}
                    未扣其他排段、领用或已完成用量，需核实本段分配。
                  </p>
                )
              )}
              {!s?.start && tab === "到柬与齐套" && (
                <label className="lk-date">
                  假设交接日
                  <input
                    type="date"
                    aria-label="假设交接日"
                    value={custom}
                    min={factoryDate()}
                    max="9999-12-30"
                    onChange={(e) => edit(e.target.value)}
                  />
                </label>
              )}
              <KitPanel
                key={contract.contract}
                c={contract}
                data={data}
                row={r}
                q={p.qty}
                start={validDate(start) && start >= factoryDate() ? start : s?.start || ""}
                daily={daily}
                split={
                  p.split ||
                  !!s?.completed ||
                  data.contracts.length > 1 ||
                  data.shared.includes(contract.contract) ||
                  !!data.missing.length
                }
                batches={tab === "到料批次"}
                assume={assume}
                change={late}
              />
            </>
          )}
        </div>
      </div>
    </Drawer>
  );
}

type Panel = {
  c: KitContract;
  data: KitData;
  row: Seed;
  q: number;
  start: string;
  daily: number;
  split: boolean;
  batches: boolean;
  assume: boolean;
  change: (v: boolean) => void;
};
function KitPanel({ c, data, row, q, start, daily, split, batches, assume, change }: Panel) {
  const [color, focus] = useState(() => selectColor(c, row.color || ""));
  const [phase, setPhase] = useState<Phase>("上线");
  const items = useMemo(() => describeKit(c, data.asOf), [c, data.asOf]);
  const views = (stage: Phase, scenario = false) => c.colors.map((r, i) => colorView(items, r, i, stage, scenario));
  const swatches = views("面料"),
    sew = views("上线");
  const idx = c.colors.map((_, i) => i).filter((i) => color < 0 || color === i);
  const garments = idx.reduce((n, i) => n + c.colors[i].qty, 0);
  const rows = items.filter((m) => color === -1 || !m.colors.length || m.colors.includes(color));
  const chosen = views(phase, assume);
  const active = idx.map((i) => chosen[i]);
  const target = color < 0 || c.colors.length === 1 ? q : Math.min(q, garments);
  const status = kitTiming(active, start, daily, target);
  const uncertain = status.uncertain || !!note(row) || split || target !== q || q !== garments;
  const allocation = row.kit?.allocation;
  const canCheck = !allocation && status.now !== null && !!start && !!status.finish;
  const missingReceipt = (view: (typeof sew)[number]) =>
    view.relevant.some((m) => !m.received && !m.forecast.length && !(assume && m.expired));
  const blocked = active.some((v) => v.now === 0 && missingReceipt(v));
  const unverified = !!allocation || blocked || !!(row.kit?.issue && phase === "上线" && !assume);
  const kitIssue = allocation ? "共用合同分配待核，仅预留产能" : phase === "上线" && !assume ? row.kit?.issue : "";
  const warning = canCheck && (status.gap || status.atStart! < status.need);
  const expired = rows.filter((m) => m.expired > 0);
  const fabric = primaryFabric(rows);

  const blocker = active
    .map((v, i) => {
      const { count, bottleneck } = v.limitAt(status.gap || start);
      return { item: bottleneck, ratio: (count ?? 0) / c.colors[idx[i]].qty };
    })
    .filter((v) => v.item && v.ratio < 1)
    .sort((a, b) => a.ratio - b.ratio)[0]?.item;
  const otherLimit = blocker && blocker !== fabric && status.gap ? blocker : null;
  const mainQty =
    fabric && !fabric.reason
      ? idx
          .filter((i) => fabric.colors.includes(i))
          .reduce((n, i) => n + (supported(fabric, c.colors[i], fabric.received) ?? 0), 0)
      : null;
  const next = fabric?.forecast.map((l) => l.eta).sort()[0];
  const unresolved = new Set(active.flatMap((v) => v.unknown.map((m) => m.name)));

  const [filter, filterBy] = useState("全部"),
    [text, search] = useState("");
  const filtered = rows
    .filter(
      (m) =>
        (filter === "全部" || (filter === "需核实" && risk(m)) || (filter === "有在途" && m.open > 0) || m.phase === filter) &&
        [m.name, m.color, m.spec, m.sizes, m.way].join("").toLowerCase().includes(text.trim().toLowerCase()),
    )
    .sort((a, b) => Number(b === otherLimit) - Number(a === otherLimit));
  const currentColor = color >= 0 ? c.colors[color] : null;
  const first = canCheck && status.atStart! < status.need;
  const cap = swatches.filter((_, i) => idx.includes(i));
  const cutting = kitTiming(cap, start, daily, target);

  const one = c.colors.length === 1;
  const sewing = sew[0];
  const sewingUnknown = one && (sewing.missingFabric || (sewing.now === 0 && missingReceipt(sewing)));
  const cuttingUnknown = cap.some((v) => v.now === 0 && v.relevant.some((m) => !m.received && !m.forecast.length));
  const compact = filter === "全部" && !text.trim();
  const packing = compact ? filtered.filter((m) => m.phase === "包装") : [];
  const visible = compact ? filtered.filter((m) => m.phase !== "包装" && m !== fabric) : filtered;
  const materials = (list: KitItem[]) =>
    materialFamilies(list).map((group) => {
      const m = group[0];
      if (group.length === 1) return <Material key={m.id} m={m} color={currentColor} c={c} />;
      const labels = new Set(
        group.map(
          (item) => item.reason || (!item.received && !item.forecast.length ? (item.imputed ? "仅预计补录" : "到料待核") : ""),
        ),
      );
      const common = labels.size === 1 ? [...labels][0] : "";
      const series = labelSeries(m);
      const unit = series ? " 项" : " 码";
      const familyRisk = group.filter(risk).length;
      return (
        <details key={"family" + m.id} className="lk-item lk-family">
          <summary>
            <div className="lk-pair">
              <strong>
                {series || m.name} · {m.color} · {group.length}
                {unit}
              </strong>
              <span className={familyRisk ? "lk-warn" : ""}>
                {common || (familyRisk ? familyRisk + unit + "待核" : "查看明细")}
              </span>
            </div>
            {!series && <div className="lk-spec">{group.map((item) => shortSpec(item.spec)).join(" / ")}</div>}
          </summary>
          {group.map((item) => (
            <Material key={item.id} m={item} color={currentColor} c={c} nested={!series} />
          ))}
        </details>
      );
    });
  const palette = (
    <div className="lk-palette">
      <h3>
        按成衣色测算 <span>件</span>
      </h3>
      {c.colors.length > 1 && (
        <button className="lk-link" onClick={() => focus(-1)} aria-pressed={color === -1}>
          全部颜色
        </button>
      )}
    </div>
  );
  return (
    <>
      {c.issue && <p className="lk-callout">{c.issue}，仅显示原始记录。</p>}
      {batches ? (
        <BatchList items={items} />
      ) : (
        <>
          <section className="lk-feature">
            <div className="lk-pair">
              <strong>{fabric ? [fabric.name, fabric.color].filter(Boolean).join(" · ") : "面料记录待补"}</strong>
              {fabric && (
                <span className="lk-spec">
                  {fabric.rate ? "单耗 " + rate(fabric) + " " + (fabric.unit || "单位待核") + "/件" : "单耗待核"}
                </span>
              )}
            </div>
            {fabric && (
              <div className="lk-summary">
                <div>
                  已核到柬<b>{fabric && fabric.unit ? measure(fabric.received, fabric) : "待核"}</b>
                </div>
                <div>
                  已发未签收<b>{fabric && fabric.unit ? measure(fabric.open, fabric) : "待核"}</b>
                </div>
                <div>
                  面料可裁上限<b>{cuttingUnknown ? "待核" : pieces(cutting.now)}</b>
                </div>
              </div>
            )}
            {fabric && ((mainQty !== null && mainQty !== cutting.now) || fabric.undated > 0 || fabric.expired > 0) && (
              <div className="lk-hint">
                {mainQty !== null && mainQty !== cutting.now ? "　仅按该料可做 " + pieces(mainQty) : ""}
                {fabric.undated > 0 ? "　到厂日未登记" : ""}
                {fabric.expired > 0 && (
                  <span className="lk-warn">
                    　{md(fabric.transit.find((l) => l.state === "过期待核")!.eta)} 预计到柬，逾期待核
                  </span>
                )}
              </div>
            )}
            {fabric && fabric.imputed > 0 && (
              <div className="lk-hint lk-warn">
                另有 {measure(fabric.imputed, fabric)} 按预计日补录，未计入签收。
                {mainQty !== null &&
                  idx.length === 1 &&
                  "若属实，该料支持 " + pieces(supported(fabric, c.colors[idx[0]], fabric.received + fabric.imputed)) + "。"}
              </div>
            )}
            {next && fabric && (
              <div className="lk-hint">
                下批预计 {md(next)} 到柬　
                {measure(
                  fabric.forecast.filter((l) => l.eta === next).reduce((n, l) => n + (l.qty || 0), 0),
                  fabric,
                )}
              </div>
            )}
            {idx.length > 1 && fabric && <div className="lk-hint">到柬量为上列单项，件数按所选颜色分别配齐后合计。</div>}
            {fabric && <Material key={fabric.id} m={fabric} c={c} color={currentColor} featured />}
          </section>
          {!one && (
            <>
              {palette}
              <div className="lk-colors">
                <div className="lk-color">
                  <span>颜色</span>
                  <span>合同量</span>
                  <span>可裁</span>
                  <span>上线上限</span>
                  <span>含预计</span>
                </div>
                {c.colors.map((r, i) => {
                  const valid = !sew[i].missingFabric;
                  const n = (v: number | null) => (v == null ? "待核" : fmt(v));
                  const pending = (stage: (typeof sew)[number]) =>
                    stage.now === 0 && stage.relevant.some((m) => !m.received && !m.forecast.length);
                  return (
                    <button key={r.name + i} className="lk-color" aria-pressed={color === i} onClick={() => focus(i)}>
                      <b>{r.name}</b>
                      <span>{fmt(r.qty)}</span>
                      {!valid || pending(swatches[i]) ? (
                        <span className="lk-unresolved">到料待核</span>
                      ) : (
                        <>
                          <span>{n(swatches[i].now)}</span>
                          {pending(sew[i]) ? (
                            <span className="lk-unresolved">上线待核</span>
                          ) : (
                            <>
                              <b>
                                {n(sew[i].now)}
                                {sew[i].unknown.length > 0 && !!sew[i].now ? "*" : ""}
                              </b>
                              <span>{n(sew[i].possible)}</span>
                            </>
                          )}
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
              <div className="lk-hint">
                按最少可做数取上限，未扣领用。
                {sew.some((v) => !v.missingFabric && v.unknown.length && v.now) ? "* 仍有未核料。" : ""}
                含预计仅计日期有效的已发批次。
              </div>
            </>
          )}
          <section className="lk-connection">
            <div className="lk-pair">
              <h3>
                {assume ? "假设到料 · " : ""}
                {phase === "上线" && !assume && row.kit?.shortage
                  ? "供料缺口"
                  : unverified
                    ? "物料待核"
                    : warning
                      ? first
                        ? "首批不足"
                        : "有断料风险"
                      : !canCheck
                        ? "衔接待核"
                        : uncertain
                          ? "已核物料可衔接"
                          : "预计可衔接"}
              </h3>
              <div className="lk-mode">
                {(["面料", "上线", "包装"] as const).map((v) => (
                  <button key={v} onClick={() => setPhase(v)} aria-pressed={phase === v}>
                    {v === "面料" ? "裁剪" : v === "包装" ? "含包装" : "上线"}
                  </button>
                ))}
              </div>
            </div>
            {color >= 0 && c.colors.length > 1 && (
              <p className="lk-hint">
                按 {c.colors[color].name} 单独生产 {pieces(target)} 试算，未分配同合同其他排段。
              </p>
            )}
            <p>
              前三天需 <b>{pieces(status.need)}</b>
              {!allocation && one && phase === "上线" && !assume && !sewingUnknown && (
                <>
                  {" "}
                  · {sewing.unknown.length ? "已核项上限" : "现料可上线"} <b>{pieces(sewing.now)}</b>
                  {!sewingUnknown && sewing.possible !== sewing.now && (
                    <>
                      {" "}
                      · 含预计 <b>{pieces(sewing.possible)}</b>
                    </>
                  )}
                </>
              )}
              {canCheck &&
                (!unverified || status.atStart! > 0) &&
                (!one || assume || phase === "包装" || status.atStart !== (phase === "面料" ? cutting.now : sewing.now)) && (
                  <>
                    {" "}
                    · 交接时可做 <b>{pieces(status.atStart)}</b>
                  </>
                )}
              {!start ? " · 选择交接日可推算缺料日" : ""}
            </p>
            {phase === "上线" && !assume && row.kit?.shortage && <p className="lk-danger">{row.kit.shortage}</p>}
            {unverified && (!fabric?.imputed || kitIssue !== fabric.name + "仅预计日补录") && (
              <p className="lk-warn">{kitIssue || "到料记录不全，暂无法核算可做件数"}</p>
            )}
            {!unverified && canCheck && status.gap && (
              <p className="lk-danger">
                {md(status.gap)} 预计缺 {pieces(status.short)}
                {blocker && !otherLimit ? " · " + blocker.name : ""}
                {status.covered! < target ? "，整批还差 " + pieces(target - status.covered!) : ""}
              </p>
            )}
            {!unverified && otherLimit && (
              <p className="lk-warn">
                受限于 {[otherLimit.name, otherLimit.color].filter(Boolean).join(" · ")}　单耗 {rate(otherLimit)}{" "}
                {otherLimit.unit}/件，已到 {measure(otherLimit.received, otherLimit)}。
                {otherLimit.name === fabric?.name ? "同名料分项核算，需确认能否通用。" : ""}
              </p>
            )}
            {!unverified && !status.gap && canCheck && (
              <p>
                按已知批次可覆盖至 {md(status.finish)} 下线。{first ? "首批未达到三天用量。" : ""}
              </p>
            )}
            {!allocation && status.steps.some((s) => s.qty > (status.now ?? 0)) && (
              <p>
                预计补料后　
                {status.steps
                  .filter((s, i) => s.qty > (i ? status.steps[i - 1].qty : (status.now ?? 0)))
                  .map((s) => md(s.date) + " 可做 " + pieces(s.qty))
                  .join(" · ")}
              </p>
            )}
            {(unresolved.size > 0 || note(row)) && (
              <p className="lk-warn">
                {[...unresolved].slice(0, 3).join("、")}
                {unresolved.size > 3 ? "等 " + unresolved.size + " 类待核" : unresolved.size ? "待核" : ""}
                {note(row) ? (unresolved.size ? " · " : "") + "工厂备注　" + note(row) : ""}
              </p>
            )}
            {assume && !allocation && (
              <p className="lk-sim">若逾期料均可用，已核项可做 {pieces(status.now)}。到厂记录及排期不变。</p>
            )}
            {!!expired.length && (
              <label className="lk-assume">
                <input type="checkbox" checked={assume} onChange={(e) => change(e.target.checked)} />
                试算逾期未签收的 {expired.length} 项物料已到厂
              </label>
            )}
          </section>
          <div className="lk-pair lk-lines">
            <h3>
              {compact && fabric ? "其他物料" : "物料明细"}{" "}
              <span>
                {visible.length + packing.length}
                {!compact && filtered.length !== rows.length ? " / " + rows.length : ""} 项
              </span>
            </h3>
            <select aria-label="筛选物料" value={filter} onChange={(e) => filterBy(e.target.value)}>
              {["全部", "面料", "上线", "包装", "有在途", "需核实"].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </div>
          {rows.length > 7 && (
            <input
              className="lk-search"
              aria-label="搜索物料"
              value={text}
              onChange={(e) => search(e.target.value)}
              type="search"
              placeholder="搜索物料、尺码或料色"
            />
          )}
          {materials(visible)}
          {!!packing.length && (
            <details className="lk-packing">
              <summary>
                包装物料 · {packing.length} 项
                {packing.some(risk) && (
                  <span className="lk-warn">　{packing.every(risk) ? "全部" : packing.filter(risk).length + " 项"}待核</span>
                )}
              </summary>
              {materials(packing)}
            </details>
          )}
          {!filtered.length && <p className="lk-hint">没有符合条件的物料</p>}
          <div className="lk-end">可做件数未扣领用。分码用量按合同占比估算，共用料按适用色量分摊。</div>
        </>
      )}
    </>
  );
}

function Material({
  m,
  c,
  color,
  nested = false,
  featured = false,
}: {
  m: KitItem;
  c: KitContract;
  color: KitColor | null;
  nested?: boolean;
  featured?: boolean;
}) {
  const applicable = color ? [color] : m.colors.map((i) => c.colors[i]);
  const sum = (n: number) =>
    m.reason || !applicable.length ? null : applicable.reduce((a, r) => a + (supported(m, r, n) || 0), 0);
  return (
    <details className={featured ? "lk-fabric-proof" : "lk-item"}>
      {featured ? (
        <summary>单耗依据与出运明细{m.reason && <span className="lk-warn"> · {m.reason}</span>}</summary>
      ) : (
        <summary>
          <div className="lk-pair">
            <strong>{nested ? shortSpec(m.spec) : [m.name, m.color].filter(Boolean).join(" · ")}</strong>
            {!nested && m.spec && <small className="lk-spec">{shortSpec(m.spec)}</small>}
            <span className={m.reason ? "lk-warn" : ""}>
              {m.reason ||
                (!m.received && !m.forecast.length
                  ? m.imputed
                    ? "仅补录 " + measure(m.imputed, m)
                    : "到料待核"
                  : "可做 " + pieces(sum(m.received)))}
            </span>
          </div>
          {(m.received > 0 || m.open > 0 || m.reason) && (
            <div className="lk-numbers">
              {m.received > 0 || m.open > 0 ? (
                <>
                  <span>
                    到柬 <b>{measure(m.received, m)}</b>
                  </span>
                  <span>
                    在途 <b>{measure(m.open, m)}</b>
                  </span>
                </>
              ) : (
                <span>{m.imputed > 0 ? "补录 " + measure(m.imputed, m) : m.way || m.phase}</span>
              )}
              <span>
                单耗 <b>{rate(m)}</b>
              </span>
            </div>
          )}
        </summary>
      )}
      <div className="lk-evidence">
        {featured && m.spec && <p>{shortSpec(m.spec)}</p>}
        <p>
          {[m.phase === "面料" ? "裁剪" : m.phase, m.way].filter(Boolean).join(" · ")}　适用成衣色　
          {m.colors.map((i) => c.colors[i].name).join("、") || "未确认"}　{m.how}
        </p>
        <p>
          合同需求　{m.need != null ? measure(m.need, m) : "待核"}　适用 {pieces(m.applicable || null)}
        </p>
        {m.rate > 0 && (
          <p>
            {m.source}　{rate(m)} {m.unit || "单位待核"}/件
          </p>
        )}
        {m.bom?.net != null && (
          <p>
            原单净耗 {fmt(m.bom.net)}　损耗率 {m.bom.loss == null ? "待核" : fmt(m.bom.loss) + "%"}
          </p>
        )}
        {!featured && m.imputed > 0 && (
          <p className="lk-warn">
            按预计日补录{m.received > 0 || m.open > 0 ? " " + measure(m.imputed, m) : ""}，未计入实收和在途。
          </p>
        )}
        {m.outbound != null && (
          <p>
            出库记录 {measure(m.outbound, m)} · 出运分配{" "}
            {measure(
              m.lots.reduce((n, l) => n + (l.qty ?? 0), 0),
              m,
            )}
            ，不重复相加。
          </p>
        )}
        {!m.reason && m.open > 0 && <p>未签收批次全部到齐可做 {pieces(sum(m.received + m.open))}。</p>}
        {m.reserved > 0 && <p>计划发运 {measure(m.reserved, m)}，未计入在途。</p>}
        {!m.lots.length && <p>没有可核对的出运批次，未计到厂量。</p>}
        {m.lots.map((l, i) => (
          <Delivery key={i} l={l} m={m} />
        ))}
      </div>
    </details>
  );
}
type Lot = KitItem["lots"][number];
function Delivery({ m, l }: { m: KitItem; l: Lot }) {
  return (
    <div className="lk-lot">
      <div>
        <b>{l.qty != null ? measure(l.qty, m) : "数量待核"}</b> · {labels[l.mode] || l.mode} ·{" "}
        {l.date ? md(l.date) + " 发" : "发运日待核"}
        <small>{l.invoice}</small>
      </div>
      <div className={l.state === "已记到厂" ? "lk-good" : l.state === "预计到柬" ? "" : "lk-warn"}>
        {l.state === "已记到厂" ? (l.undated ? "已到厂 · 未记日" : md(l.arrived) + " 到厂") : l.state}
        {l.eta && <small>预计 {l.eta.replaceAll("-", "/")}</small>}
      </div>
    </div>
  );
}
function BatchList({ items }: { items: KitItem[] }) {
  const buckets = ["未签收", "已到厂", "预计补录", "待发运", "待核"];
  const groups = items.flatMap((m) =>
    m.lots.map((l) => ({
      m,
      l,
      key:
        l.state === "已记到厂"
          ? "已到厂"
          : l.state === "预计日补录"
            ? "预计补录"
            : l.state === "计划发运"
              ? "待发运"
              : l.state === "待核"
                ? "待核"
                : "未签收",
    })),
  );
  const [bucket, set] = useState(() => buckets.find((k) => groups.some((t) => t.key === k)) || buckets[0]);
  const shown = groups.filter((t) => t.key === bucket).sort((a, b) => (a.l.eta || "9999").localeCompare(b.l.eta || "9999"));
  return (
    <div className="lk-transit">
      <div className="lk-mode">
        {buckets.map((k) => (
          <button key={k} aria-pressed={k === bucket} onClick={() => set(k)}>
            {k} {groups.filter((t) => t.key === k).length}
          </button>
        ))}
      </div>
      <p className="lk-hint">合同全部颜色 · 预计补录不计入签收</p>
      {shown.map(({ m, l }, i) => (
        <div key={i} className="lk-delivery">
          <b>{[m.name, m.color].filter(Boolean).join(" · ")}</b>
          <span className="lk-spec"> {shortSpec(m.spec)}</span>
          <Delivery m={m} l={l} />
        </div>
      ))}
      {!shown.length && <div className="lk-empty">快照内无此类批次</div>}
    </div>
  );
}
