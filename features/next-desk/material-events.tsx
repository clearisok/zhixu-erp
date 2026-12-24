import { type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { Badge } from "./boards";
import { Facts } from "./gps-details";
import { GpsTable } from "./gps-client";
import { amount } from "./gps-model";
import {
  base,
  main,
  strips,
  customer,
  spec,
  iname,
  sum,
  quantity,
  total,
  values,
  balance,
  type Material,
  type Options,
} from "../../server/cargo/tracking-values";

const tabs = [
  "需求",
  "实际需求",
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
};
export function eventFor(r: Material, col = 2): Detail {
  const tab =
    col >= 7 && col <= 20
      ? [0, 1, 2, 3, 3, 2, 3, 4, 5, 5, 5, 5, 6, 6][col - 7]
      : 7;
  return {
    id: r.id,
    tab: tabs[tab],
    source:
      col === 16 || col === 17 ? (col === 16 ? "预约出运数" : "已出运") : "",
  };
}
export function fmt(n: number | null) {
  return n === null ? "待核" : n < 0 ? "-" + amount(-n) : amount(n);
}
export const gapTone = (n: number | null) =>
  n === null ? "" : n < 0 ? "mt-deficit" : "mt-met";
function gap(n: number | null) {
  return <b className={gapTone(n)}>{fmt(n)}</b>;
}

export type Setting = { opt: Options; change: (s: Partial<Options>) => void };
export function Option({
  kind,
  opt,
  change,
}: Setting & { kind: keyof Options }) {
  const trim = kind === "trim";
  return (
    <label className="mt-ctrl">
      {trim ? "需求试算" : "出运口径"}
      <select
        value={Number(opt[kind])}
        onChange={(e) => change({ [kind]: e.target.value === "1" })}
      >
        <option value="0">{trim ? "大身已含捆条" : "按出运明细"}</option>
        <option value="1">{trim ? "大身另加捆条" : "含多余仓实物"}</option>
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
  const rows: [string, string, string, number | null, string][] = [
    ...r.d.map((t): [string, string, string, number, string] => [
      t.date,
      "需求",
      t.id,
      t.n,
      [t.way, t.part].join(" "),
    ]),
    ...r.ps.map((t): [string, string, string, number, string] => [
      t.date,
      "采购",
      t.no,
      t.n,
      t.supplier,
    ]),
    ...r.i.map((t): [string, string, string, number, string] => [
      t.date,
      "入库",
      t.no,
      t.n,
      t.buy,
    ]),
    ...r.o.map((t): [string, string, string, number | null, string] => [
      t.date,
      "出库",
      t.no,
      quantity(t, true),
      t.sid ? "含多余仓" : "未关联出运",
    ]),
  ];
  for (const t of r.b) {
    rows.push([
      t.day,
      "出运",
      t.no,
      quantity(t, opt.extra),
      [t.mode, t.inv].join(" "),
    ]);
    if (t.arr)
      rows.push([
        t.arr,
        "到厂",
        t.inv,
        quantity(t, opt.extra),
        t.src === "eta" ? "按预计日补录" : "到厂记录",
      ]);
  }
  return grid(
    "全部事件",
    ["业务日期", "环节", "单据 / 明细号", "数量（" + r.unit + "）", "依据"],
    rows
      .sort((a, b) => (a[0] || "9999").localeCompare(b[0] || "9999"))
      .map(([date, type, no, n, info]) => [
        date || "—",
        type,
        no || "—",
        fmt(n),
        info,
      ]),
  );
}
export function Events({
  r,
  items,
  day,
  detail,
  select,
  back,
  area,
  ...settings
}: Setting & {
  r: Material;
  items: Material[];
  day: string;
  detail: Detail;
  select: (t: Detail) => void;
  back: () => void;
  area: string;
}) {
  const { tab, source } = detail,
    { opt } = settings,
    v = values(r, opt, day),
    body = main(r),
    strip = strips(r),
    own = base(r);
  const actual = tab === "实际需求";
  const calc = actual
    ? body.length
      ? [...body, ...(opt.trim ? strip : [])]
      : own
    : own.length
      ? own
      : r.d;
  const n = "数量（" + r.unit + "）";
  const ships = source
    ? r.b.filter(
        (b) => b.day && (source === "已出运" ? b.day <= day : b.day > day),
      )
    : r.b;
  const demandFacts: [string, ReactNode][] = [
    ["需求", fmt(v[7]) + " " + r.unit],
    ...(body.length ? [["厂供大身", fmt(sum(body))] as [string, string]] : []),
    ...(strip.length
      ? [["单列条料", fmt(sum(strip))] as [string, string]]
      : []),
    ["实际需求", fmt(v[8])],
    ["入库数", fmt(v[10])],
    ["入库差额", gap(v[11])],
  ];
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
            value={r.id}
            onChange={(e) => select({ id: e.target.value, tab })}
          >
            {items.map((m) => (
              <option key={m.id} value={m.id}>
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
          {spec(r)} <span className="mt-unit-sep">· {r.unit}</span>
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
            onClick={() => select({ id: r.id, tab: t })}
          >
            {t}
          </button>
        ))}
      </div>
      {!!r.review.length && (
        <p className="wg-warning">{r.review.join(" · ")}</p>
      )}
      {tab === "需求" || actual ? (
        <>
          <Facts rows={demandFacts} />
          {body.length && strip.length ? (
            <div className="mt-inline">
              <Option kind="trim" {...settings} />
              <Badge tone="yellow">条料用量待核</Badge>
            </div>
          ) : strip.length && own.length && v[8] !== null ? (
            <div className="mt-inline">
              <Badge>按自购</Badge>厂供仅有条料，不替代大身用量。
            </div>
          ) : null}
          {grid(
            tab,
            [
              "申购日期 / 明细",
              "采购方式",
              "用量部位",
              n,
              "采用依据",
              "规格 / 物料编码",
              "原始备注",
            ],
            r.d.map((d) => [
              note(d.date, d.id),
              d.way,
              d.part || "—",
              fmt(d.n),
              v[actual ? 8 : 7] === null ? (
                "待核"
              ) : calc.includes(d) ? (
                <Badge>{actual ? "计入实际需求" : "计入需求"}</Badge>
              ) : (
                "对照"
              ),
              note(
                [d.g && d.g + " g/m²", d.w && d.w + " cm"]
                  .filter(Boolean)
                  .join(" · ") || r.spec,
                d.code,
              ),
              note(d.info, d.follow && "跟单 " + d.follow),
            ]),
          )}
          {actual && body.length > 0 && strip.length > 0 && v[8] !== null && (
            <div className="mt-comparegap">
              {[body, [...body, ...strip]].map((a, i) => (
                <span key={i}>
                  {i ? "大身另加捆条" : "大身已含捆条"}　{fmt(sum(a))}　入库差额{" "}
                  {gap(balance(v[10], sum(a)))}
                </span>
              ))}
            </div>
          )}
        </>
      ) : tab === "采购" ? (
        <>
          <Facts
            rows={[
              ["实际需求", fmt(v[8])],
              ["采购", fmt(v[9])],
              ["最大入库数", fmt(v[12])],
            ]}
          />
          {grid(
            tab,
            ["采购日期", "采购合同 / 明细", n, "最大入库数", "交期", "供应商"],
            r.ps.map((t) => [
              t.date,
              note(t.no, t.id),
              fmt(t.n),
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
              ["实际需求", fmt(v[8]) + " " + r.unit],
              ["入库数", fmt(v[10])],
              ["入库差额", gap(v[11])],
              ["多余仓", fmt(v[13])],
              ["入库含多余仓", fmt(r.incomplete ? null : total(r.i, true))],
            ]}
          />
          {grid(
            tab,
            [
              "入库日期",
              "入库单号 / 明细",
              n,
              "多余仓",
              "累计入库",
              "采购合同",
              "缸号 / 规格",
            ],
            r.i.map((t, i) => [
              t.date,
              note(t.no, t.id),
              fmt(t.n),
              fmt(t.e),
              fmt(sum(r.i.slice(0, i + 1))),
              t.buy,
              t.lot || r.spec,
            ]),
          )}
        </>
      ) : tab === "出库" ? (
        <>
          <Facts
            rows={[
              ["出库含多余仓", fmt(v[14]) + " " + r.unit],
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
              r.b.find((b) => b.id === t.sid)?.no || "未关联",
            ]),
          )}
        </>
      ) : tab === "出运" || tab === "到厂" ? (
        <>
          <Facts
            rows={[
              ["出运数", fmt(v[15]) + " " + r.unit],
              ["预约出运数", fmt(v[16])],
              ["已出运", fmt(v[17])],
              ["未出运", fmt(v[18])],
              ["已到厂数量", fmt(v[19])],
              ["预计到柬日期", v[20]],
            ]}
          />
          <div className="mt-inline">
            <Option kind="extra" {...settings} />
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
                  n,
                  "多余仓",
                  "运输方式",
                  "单据状态",
                ],
                ships.map((t) => [
                  t.day,
                  note(t.no, t.id),
                  t.out,
                  note(t.inv, t.orig.join(" / ")),
                  fmt(quantity(t, opt.extra)),
                  fmt(t.e),
                  t.day > day ? (
                    <Badge tone="green">已提 · {t.mode}</Badge>
                  ) : (
                    t.mode
                  ),
                  t.status || "待核",
                ]),
              )
            : grid(
                tab,
                [
                  "发票号 / 批次",
                  "出运单号",
                  "运输方式",
                  n,
                  "预计到柬日期",
                  "到厂日",
                  "到厂依据",
                ],
                ships.map((t) => [
                  note(t.inv, t.orig.join(" / ")),
                  t.no,
                  t.mode,
                  fmt(quantity(t, opt.extra)),
                  t.eta || "待核",
                  t.arr || "—",
                  t.src === "eta"
                    ? "按预计日补录"
                    : t.arr
                      ? "到厂记录"
                      : t.review
                        ? "待核"
                        : "未到厂",
                ]),
              )}
        </>
      ) : (
        timeline(r, opt)
      )}
    </div>
  );
}
