import { type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { arrivalLabel } from "./gps-model";
import type { MaterialScope } from "./order-group-selection";
import { EventStart } from "./start-links";
import { Badge } from "./boards";
import { Facts } from "./gps-details";
import { GpsTable } from "./gps-client";
import { DemandConfirmation, type DemandDraft } from "./material-demand";
import { coverage, effectiveNeed } from "../../server/cargo/follow-coverage";
import { fmt, gapTone } from "./material-settings";
import {
  arrivalSlices,
  customer,
  domesticIssue,
  domesticMismatch,
  domesticTotal,
  fabric,
  spec,
  iname,
  sum,
  quantity,
  balance,
  purchaseReceipts,
  reservedShipment,
  sentShipment,
  values,
  type Material,
  type Options,
} from "../../server/cargo/tracking-values";

const domesticLabel = "国内领料 · 无需出运";
const tabs = [
  "需求",
  "原始申购",
  "采购",
  "入库",
  "出库",
  "出运",
  "到厂",
  "全部事件",
] as const;
export type Detail = {
  id: string;
  tab: (typeof tabs)[number];
  source?: string;
  merge?: boolean;
  draft?: DemandDraft;
};
export const materialId = (r: Material) =>
  r.demand ? r.order + "/" + r.demand.key : r.id;
export function eventFor(r: Material, col = 2): Detail {
  const tab =
    col >= 7 && col <= 20
      ? [0, 1, 2, 3, 3, 2, 3, 4, 5, 5, 5, 5, 6, 6][col - 7]
      : col === 22 || col === 23 ? 3 : 7;
  return {
    id: materialId(r),
    tab: tabs[tab],
    source:
      col === 16 || col === 17 ? (col === 16 ? "预约出运数" : "已出运") : "",
  };
}
function gap(n: number | null) {
  return <b className={gapTone(n)}>{fmt(n)}</b>;
}

export type Setting = { opt: Options; change: (s: Partial<Options>) => void };
export function Option({ opt, change }: Setting) {
  return (
    <label className="mt-ctrl">
      出运口径
      <select
        value={Number(opt.extra)}
        onChange={(e) => change({ extra: e.target.value === "1" })}
      >
        <option value="0">按出运明细</option>
        <option value="1">含多余仓实物</option>
      </select>
    </label>
  );
}
function note(first: string, last: string) {
  return (
    <>
      {first || "—"}
      {last && <small>{last}</small>}
    </>
  );
}
function grid(label: string, head: string[], body: ReactNode[][]) {
  return (
    <div className="mt-ledger">
      <GpsTable
        label={label + "明细"}
        columns={head}
        rows={body.map((row, i) => ({
          id: label + i,
          cells: row.map((c, j) => (
            <span key={j} className="mt-value">
              {c}
            </span>
          )),
        }))}
      />
    </div>
  );
}
function timeline(r: Material, opt: Options) {
  const rows: [string, string, string, number | null, string, string?][] = [
    ...r.d.map((t): [string, string, string, number, string, string?] => [
      t.date,
      "需求",
      t.id,
      t.n,
      [t.way, t.part].join(" "),
      t.requestUnit,
    ]),
    ...r.ps.map((t): [string, string, string, number, string, string?] => [
      t.date,
      "采购",
      t.no,
      t.n,
      t.supplier,
      t.unit,
    ]),
    ...r.i.map((t): [string, string, string, number, string, string?] => [
      t.date,
      "入库",
      t.no,
      t.n,
      t.buy,
      t.unit,
    ]),
    ...r.o.map((t): [string, string, string, number | null, string] => [
      t.date,
      "出库",
      t.no,
      quantity(t, true),
      domesticIssue(t) ? domesticLabel : t.sid ? "含多余仓" : "未关联出运",
    ]),
  ];
  for (const t of r.b) {
    rows.push([
      t.outbound === "waiting" ? t.date : t.day,
      t.outbound === "waiting" ? "预约出运" : "出运",
      t.no,
      quantity(t, opt.extra),
      [t.mode, t.inv].join(" "),
      t.unit,
    ]);
    for (const part of arrivalSlices(t)) if (part.arr)
      rows.push([
        part.arr,
        "到厂",
        part.inv,
        quantity(part, opt.extra),
        arrivalLabel(part.src) || "到厂记录",
        part.unit,
      ]);
  }
  return grid(
    "全部事件",
    ["业务日期", "环节", "单据 / 明细号", "数量", "依据"],
    rows
      .sort((a, b) => (a[0] || "9999").localeCompare(b[0] || "9999"))
      .map(([date, type, no, n, info, unit]) => [
        date || "—",
        type,
        no || "—",
        fmt(n) + " " + ((unit ?? r.unit) || "缺少单位"),
        info,
      ]),
  );
}
function ArrivalCoverage({ r, day }: { r: Material; day: string }) {
  const { arrived, arrivalGap, covered, expected } = coverage(r, day, "");
  const need = effectiveNeed(r);
  return (
    <div className="mt-inline">
      <span>
        已记到厂 {fmt(arrived)} / {fmt(need)} {r.unit}
        {arrivalGap === null
          ? "，缺口待核"
          : arrivalGap > 0 && "，尚差 " + fmt(arrivalGap) + " " + r.unit}
      </span>
      {covered && <span>登记覆盖日 {covered}</span>}
      {expected && <span>预计覆盖日 {expected}</span>}
    </div>
  );
}

export function Events({
  r,
  scope,
  capturedAt,
  startContext,
  refresh,
  items,
  day,
  detail,
  select,
  back,
  area,
  saved,
  ...settings
}: Setting & {
  r: Material;
  scope: MaterialScope;
  capturedAt: string;
  startContext?: { stale: boolean; scopeRevision: string };
  refresh: () => void;
  items: Material[];
  day: string;
  detail: Detail;
  select: (t: Detail) => void;
  back: () => void;
  area: string;
  saved: (message: string) => void;
}) {
  const { tab, source } = detail,
    { opt } = settings,
    po = purchaseReceipts(r),
    domestic = domesticTotal(r, opt.extra),
    v = values(r, opt, day, po);
  const unit = r.unit || (r.unitMixed ? "单位不统一" : "缺少单位");
  const n = "数量（" + unit + "）";
  const merge = r.d.length > 1 &&
    r.demand &&
    r.demand.status !== "overseas" && (
      <button
        className="wn-btn"
        onClick={() => select({ id: materialId(r), tab: "需求", merge: true })}
      >
        合并申购数
      </button>
    );
  const ships = source
    ? r.b.filter((b) => source === "已出运" ? sentShipment(b, day) : reservedShipment(b, day))
    : r.b;
  return (
    <div className="mt-events">
      <div className="mt-flex">
        <button type="button" className="wn-btn mt-back" onClick={back}>
          <ArrowLeft />
          返回{area}
        </button>
        <label className="mt-ctrl">
          切换物料
          <select
            value={materialId(r)}
            onChange={(e) => select({ id: e.target.value, tab })}
          >
            {items.map((m) => (
              <option key={materialId(m)} value={materialId(m)}>
                {[
                  m.style,
                  iname(m),
                  spec(m),
                  m.contract,
                  customer(m) ? m.d[0].id : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="mt-eventhead">
        <h2>{iname(r)}</h2>
        <span>
          {spec(r)} <span className="mt-unit-sep">· {unit}</span>
        </span>
      </div>
      <div className="wg-track-group">
        <span>{r.contract}</span>
        <span>款号 {r.style}</span>
        <span>{r.brand}</span>
        <span>{r.supplier}</span>
      </div>
      <div
        className="wg-metrics mt-events-nav"
        role="group"
        aria-label="事件类型"
      >
        {tabs.map((t) => (
          <button
            key={t}
            aria-pressed={t === tab}
            onClick={() => select({ ...detail, tab: t, source: "" })}
          >
            {t}
          </button>
        ))}
      </div>
      {!!r.review.length && (tab !== "需求" || !r.demand) && (
        <p className="wg-warning">{r.review.join(" · ")}</p>
      )}
      {tab === "需求" && r.demand ? (
        <DemandConfirmation
          key={r.demand.key}
          orderId={r.order}
          demandKey={r.demand.key}
          fabric={fabric(r)}
          merge={!!detail.merge}
          draft={detail.draft}
          edit={(draft) => select({ ...detail, draft })}
          saved={saved}
        />
      ) : tab === "原始申购" || tab === "需求" ? (
        <>
          {merge && <div className="mt-inline">{merge}</div>}
          {grid(
            tab,
            [
              "申购日期 / 明细",
              "采购方式",
              "用量部位",
              "原始数量",
              "规格 / 物料编码",
              "原始备注",
            ],
            r.d.map((d) => [
              note(d.createdAt || d.date, d.id),
              d.rawWay === "" ? "自购（原单留空）" : d.way,
              d.part || "—",
              fmt(d.n) +
                " " +
                (d.requestUnit === undefined
                  ? unit
                  : d.requestUnit || "缺少单位"),
              note(
                [r.spec, d.g && d.g + " g/m²", d.w && d.w + " cm"]
                  .filter(Boolean)
                  .join(" · "),
                d.code,
              ),
              note(d.info, d.follow && "跟单 " + d.follow),
            ]),
          )}
        </>
      ) : tab === "采购" ? (
        <>
          <Facts
            rows={[
              ["需求", fmt(v[7])],
              ["采购", fmt(v[9])],
              ["最大入库数", fmt(v[12])],
            ]}
          />
          {grid(
            tab,
            [
              "采购日期",
              "采购合同 / 明细",
              "数量",
              "最大入库数",
              "交期",
              "供应商",
            ],
            r.ps.map((t) => [
              t.date,
              note(t.no, t.id),
              fmt(t.n) + " " + (t.unit || unit),
              fmt(t.cap),
              t.due,
              t.supplier,
            ]),
          )}
        </>
      ) : tab === "入库" ? (
        <>
          <Facts
            rows={[
              ["需求", fmt(v[7]) + " " + unit],
              ["入库数", fmt(v[10])],
              ["需求入库差", r.demand?.issue || gap(v[11])],
              ["多余仓", fmt(v[13])],
              ["实物入库（含多余仓）", fmt(v[23])],
              ["实物与需求之差", r.demand?.issue || fmt(balance(v[23], v[7]))],
            ]}
          />
          {po.reason ? (
            <p className="mt-inline">采购入库差 · {po.reason}</p>
          ) : grid(
            "按采购单核对",
            ["采购单号", "采购量", "净入库", "采购入库差", "实物入库", "实物与采购之差"],
            po.orders.map((p) => [
              p.no, fmt(p.ordered), fmt(p.received), gap(balance(p.received, p.ordered)),
              fmt(p.physical), fmt(balance(p.physical, p.ordered)),
            ]),
          )}
          {grid(
            tab,
            [
              "入库日期",
              "入库单号 / 明细",
              "数量",
              "多余仓",
              "累计入库",
              "采购合同",
              "缸号 / 规格",
            ],
            r.i.map((t, i) => [
              t.date,
              note(t.no, t.id),
              fmt(t.n) + " " + (t.unit || unit),
              fmt(t.e),
              r.unitMixed ? "单位不统一" : fmt(sum(r.i.slice(0, i + 1))),
              t.buy,
              t.lot || r.spec,
            ]),
          )}
          {!!r.receiptVoids?.length && (
            <p className="mt-inline">
              已排除撤销或删除的入库明细 {r.receiptVoids.join("、")}
            </p>
          )}
        </>
      ) : tab === "出库" ? (
        <>
          <Facts
            rows={[
              ["出库含多余仓", fmt(v[14]) + " " + unit],
              ["出运数", fmt(v[15])],
            ]}
          />
          {grid(
            tab,
            [
              "出库日期",
              "出库单号 / 明细",
              n,
              "多余仓",
              "出库含多余仓",
              "入库单号",
              "出运单号",
            ],
            r.o.map((t) => [
              t.date,
              note(t.no, t.id),
              fmt(t.n),
              fmt(t.e),
              fmt(quantity(t, true)),
              r.i.find((i) => i.id === t.rid)?.no || "待核",
              domesticIssue(t) ? domesticLabel : r.b.find((b) => b.id === t.sid)?.no || "未关联",
            ]),
          )}
        </>
      ) : tab === "出运" || tab === "到厂" ? (
        <>
          <Facts
            rows={[
              ["出运数", fmt(v[15]) + " " + unit],
              ["预约出运数", fmt(v[16])],
              ["已出运", fmt(v[17])],
              ...(domestic ? [["国内领料",
                <button key="domestic" className="wn-link" aria-label="查看国内领料出库明细"
                  onClick={() => select({ ...detail, tab: "出库", source: "" })}>
                  {fmt(domestic)} {unit}
                </button>,
              ] as [string, ReactNode]] : []),
              ["未出运", fmt(v[18])],
              ["已到厂数量", fmt(v[19])],
              ["预计到柬日期", v[20]],
            ]}
          />
          {domesticMismatch(r, day) && (
            <p className="wg-warning">已出运与国内领料合计超过入库，数量待核。</p>
          )}
          {startContext?.stale ? <p className="wg-warning">快照已过期，显示上次记录，暂停风险判断。</p>
            : tab === "到厂" && <ArrivalCoverage r={r} day={day} />}
          {!startContext?.stale && r.demand && (
            <EventStart key={materialId(r)} material={r} scope={scope} capturedAt={capturedAt}
              revision={startContext?.scopeRevision} refresh={refresh} />
          )}
          <div className="mt-inline">
            <Option {...settings} />
            {source && (
              <>
                <Badge>{source}</Badge>
                <button
                  className="wn-link"
                  onClick={() => select({ ...detail, source: "" })}
                >
                  显示全部出运
                </button>
              </>
            )}
          </div>
          {tab === "出运"
            ? grid(
                tab,
                [
                  "整票出库日",
                  "出运单号 / 明细",
                  "出库单号",
                  "发票号 / 批次",
                  "数量",
                  "多余仓",
                  "运输方式",
                  "单据状态",
                ],
                ships.map((t) => [
                  t.outbound === "waiting" ? note(t.day, "本行待出库") : t.day,
                  note(t.no, t.id),
                  t.out,
                  note(t.inv, t.orig.join(" / ")),
                  fmt(quantity(t, opt.extra)) + " " + (t.unit || unit),
                  fmt(t.e),
                  reservedShipment(t, day) ? (
                    <Badge tone="green">已提 · {t.mode}</Badge>
                  ) : (
                    t.mode
                  ),
                  t.status || "—",
                ]),
              )
            : grid(
                tab,
                [
                  "发票号 / 批次",
                  "出运单号",
                  "运输方式",
                  "数量",
                  "预计到柬日期",
                  "到厂日",
                  "到厂依据",
                ],
                ships.flatMap(arrivalSlices).map((t) => [
                  note(t.inv, t.orig.join(" / ")),
                  t.no,
                  t.mode,
                  fmt(quantity(t, opt.extra)) + " " + (t.unit || unit),
                  t.eta || "待核",
                  t.arr || "—",
                  t.arr
                    ? arrivalLabel(t.src) || "到厂记录"
                    : t.outbound === "waiting" ? "待出库"
                      : t.freightHeld ? "到厂数量待核" : t.review ? "待核" : "未到厂",
                ]),
              )}
        </>
      ) : (
        <>
          {merge && <div className="mt-inline">{merge}</div>}
          {timeline(r, opt)}
        </>
      )}
    </div>
  );
}
