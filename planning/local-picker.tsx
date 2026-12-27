import { useState } from "react";
import { Drawer } from "../components/foundation/drawer";
import { Button } from "../components/foundation/button";
import type { Portfolio } from "./local-catalog";
const stamp = (at: string) =>
  new Date(at).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
export function LocalPicker({
  source,
  dirty,
}: {
  source: Portfolio;
  dirty: boolean;
}) {
  const [open, toggle] = useState(false);
  const [keys, select] = useState(source.selected),
    [split, setSplit] = useState(source.split),
    [q, search] = useState(""),
    [only, filter] = useState(false);
  const formal = source.input.version.startsWith("NEXT-");
  const list = source.catalog;
  const visible = list.filter(
    (c) =>
      (!only || keys.includes(c.key)) &&
      [c.contract, c.style, c.brand, ...c.colors.map((t) => t.name)]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  const picked = list.filter((c) => keys.includes(c.key));
  const count = picked.reduce((n, c) => n + c.lines, 0);
  const limit =
    keys.length > 12
      ? "一次最多选 12 份合同"
      : count > 500
        ? "物料超过 500 行，请减少合同"
        : split &&
            picked.reduce((n, c) => n + c.lines * c.colors.length, 0) > 1000
          ? "分色后超过 1,000 行用量，请减少合同"
          : split && picked.reduce((n, c) => n + c.colors.length, 0) > 100
            ? "分色后超过 100 行，请减少合同"
            : "";
  function apply(defaults = false) {
    const url = new URL("/production-scheduling", location.origin);
    if (formal) url.searchParams.set("plan", "1");
    url.searchParams.set("view", "0");
    if (!defaults)
      url.searchParams.set("set", picked.map((c) => c.key).join(","));
    if (!defaults && split) url.searchParams.set("split", "1");
    location.assign(url.href);
  }
  return (
    <>
      <Button
        variant="secondary"
        onClick={() => {
          select(source.selected);
          setSplit(source.split);
          search("");
          filter(false);
          toggle(true);
        }}
      >
        选单试排 · {source.selected.length}
      </Button>
      <Drawer
        open={open}
        className="wn-drawer local-picker"
        eyebrow={
          (formal ? "Next 只读试排 · " : "本机只读副本 · ") + source.input.today
        }
        title="选择试排合同"
        onClose={() => toggle(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => apply(true)}>
              恢复推荐组合
            </Button>
            <Button disabled={!!limit || !keys.length} onClick={() => apply()}>
              试排 {keys.length} 份合同
            </Button>
          </>
        }
      >
        <details>
          <summary>
            试算依据　订单 {stamp(source.orderAt)} · 物流{" "}
            {stamp(source.cargoAt)}
          </summary>
          <p>
            按合同与来源编号匹配。仅列交期在快照日及之后的可见合同，快照时间为北京时间。各合同的物流核对时间见下表。
          </p>
          <p>
            {formal ? "试排不扣除在制计划。" : "副本无有效在制排单。"}
            按全单未完工试算，三组初始各 1,000
            件/工作日，交期前预留两天。工序与提前期按物料名称和类别推定。
          </p>
          <p>
            单耗由快照需求反推。假设到厂累计均未领用，额外库存为零。工厂实盘和实际消耗未知。无日期到厂只计入快照日余额，国内入库、出库和采购仅有合计。超期未到不抵料。
          </p>
          <p>
            分色按真实件数比例试分合同用料。出运建议仅用于比较，不生成发货单。
          </p>
          <a href="/manual/index.html" target="_blank" rel="noreferrer">
            打开试排说明
          </a>
        </details>
        <div className="local-search">
          <div className="tools">
            <input
              type="search"
              value={q}
              onChange={(e) => search(e.target.value)}
              aria-label="查找合同"
              placeholder="合同、款号、品牌、颜色"
            />
            <button aria-expanded={only} onClick={() => filter(!only)}>
              仅已选
            </button>
            <button
              onClick={() => {
                select([]);
                filter(false);
              }}
            >
              清空选择
            </button>
          </div>
          <div className="tools">
            <label>
              <input
                type="checkbox"
                checked={split}
                onChange={(e) => setSplit(e.target.checked)}
              />{" "}
              分色试排
            </label>
            <span>{split ? "按各色件数比例试分用料" : "按合同汇总用料"}</span>
          </div>
          <div className="local-count" aria-live="polite">
            可试排 {list.filter((c) => !c.issue).length} / {list.length}　已选{" "}
            {keys.length} / 12　物料 {count} 行
          </div>
          {!!limit && (
            <div role="alert" className="alert">
              {limit}
            </div>
          )}
          {dirty && (
            <div className="amber">
              {formal
                ? "重新选单后将清除当前页的试算和对比方案。"
                : "重新试排将清除未保存的修改，已保存的方案按合同组合和粒度保留。"}
            </div>
          )}
        </div>
        {!visible.length && <p>没有符合条件的合同</p>}
        {visible.map((c) => {
          const active = keys.includes(c.key);
          return (
            <label
              key={c.key}
              className="local-option"
              data-selected={active}
              aria-disabled={!!c.issue}
            >
              <input
                type="checkbox"
                aria-label={c.contract + " " + c.style}
                checked={active}
                disabled={!!c.issue || (!active && keys.length >= 12)}
                onChange={() =>
                  select(
                    active ? keys.filter((k) => k !== c.key) : [...keys, c.key],
                  )
                }
              />
              <span>
                <strong>{c.style}</strong>　{c.contract}　{c.brand}
                <small>
                  {c.colors
                    .map((t) => t.name + " " + t.qty.toLocaleString("zh-CN"))
                    .join(" · ")}
                </small>
                <small>
                  {c.issue ? (
                    <span className="amber">{c.issue}</span>
                  ) : (
                    <>
                      {c.lines} 项物料 ·{" "}
                      {c.pending ? (
                        <span className="amber">{c.pending} 项待核</span>
                      ) : (
                        "单位与来源齐全"
                      )}
                      {c.available > 0 && "　" + c.available + " 项国内有余量"}
                    </>
                  )}
                  {c.checkedAt && "　核对 " + stamp(c.checkedAt)}
                </small>
              </span>
              <span>
                <strong>{c.qty.toLocaleString("zh-CN")} 件</strong>
                <small>{c.due}</small>
              </span>
            </label>
          );
        })}
      </Drawer>
    </>
  );
}
