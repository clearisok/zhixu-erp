"use client";
import { useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Button } from "@/components/foundation";
import { Checkbox } from "@/components/foundation/checkbox";
import { sourceKey, type FxDraft, type PriceOption, type FxDesk, type FxSearch } from "../../model/fx-ledger";
import { Grid, Loading, rate, useLedger } from "./shared";

type Props = {
  brands: FxDesk["brands"];
  draft: FxDraft;
  options: Map<string, PriceOption>;
  change: (add: PriceOption[], remove: string[]) => void;
};
export function Transfer({ brands, draft, options, change }: Props) {
  const [brand, select] = useState(""),
    [term, search] = useState(""),
    [inside, find] = useState(""),
    [offset, page] = useState(0);
  const [left, mark] = useState(new Map<string, PriceOption>()),
    [right, check] = useState(new Set<string>());
  const result = useLedger<FxSearch>("search", {
    brandIds: brand ? [brand] : [],
    offset,
    term,
    startsOn: draft.startsOn,
    appendTo: draft.appendTo,
  });
  const chosen = new Set(draft.lines.map(sourceKey));
  const available = result.value?.items.filter((o) => !chosen.has(sourceKey(o))) ?? [];
  const visible = available.filter((o) => !o.conflict);
  const moved = draft.lines.filter((l) => {
    const o = options.get(sourceKey(l));
    return (
      !inside ||
      [o?.style, o?.brand, o?.quoteCode, o?.name, o?.revision].join(" ").toLowerCase().includes(inside.toLowerCase())
    );
  });
  function toggle(items: PriceOption[], on: boolean) {
    const m = new Map(left);
    items.forEach((o) => (on ? m.set(sourceKey(o), o) : m.delete(sourceKey(o))));
    mark(m);
  }
  function unselect(keys: string[], on: boolean) {
    const s = new Set(right);
    keys.forEach((k) => (on ? s.add(k) : s.delete(k)));
    check(s);
  }
  const quoteCount = new Set(draft.lines.map((l) => l.quoteId)).size;
  const count = new Set([...draft.lines, ...left.values()].map((l) => l.quoteId)).size;
  const label = (o: PriceOption) => [o.brand, o.style, o.revision, o.name].join(" ");
  const cells = (o: PriceOption) => (
    <>
      <td>
        {o.brand}
        <small>{o.quoteCode}</small>
      </td>
      <td>
        <b>{o.style || "未填款号"}</b>
        <small>
          {o.revision} · {o.name}
        </small>
      </td>
      <td>{o.conflict ?? rate(o.previous.rate)}</td>
    </>
  );
  return (
    <div className="fx5-transfer">
      <section aria-label="可选报价">
        <div className="fx5-bar">
          <h3>可选报价</h3>
          <span>匹配 {result.value?.total ?? "—"} 张</span>
        </div>
        <div className="fx5-bar">
          <select
            className="qc-control"
            aria-label="筛选品牌"
            value={brand}
            onChange={(e) => {
              select(e.target.value);
              page(0);
            }}
          >
            <option value="">全部品牌</option>
            {brands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <input
            aria-label="搜索报价"
            className="qc-control"
            placeholder="品牌、款号或报价号"
            value={term}
            onChange={(e) => {
              search(e.target.value);
              page(0);
            }}
          />
        </div>
        {!result.value ? (
          <Loading {...result} />
        ) : (
          <Grid
            label="可选报价方案"
            heads={[
              <Checkbox
                key="all"
                aria-label="全选本页"
                disabled={!visible.length}
                checked={!!visible.length && visible.every((o) => left.has(sourceKey(o)))}
                onChange={(e) => toggle(visible, e.target.checked)}
              />,
              "品牌 / 报价号",
              "款号 / 方案",
              "汇率 / 状态",
            ]}
            empty="本页无可选方案"
          >
            {available.map((o) => (
              <tr key={sourceKey(o)} data-selected={left.has(sourceKey(o))}>
                <td>
                  <Checkbox
                    disabled={!!o.conflict}
                    checked={left.has(sourceKey(o))}
                    aria-label={"选择 " + label(o)}
                    onChange={(e) => toggle([o], e.target.checked)}
                  />
                </td>
                {cells(o)}
              </tr>
            ))}
            {result.value.unavailable
              .filter((o) => !chosen.has(sourceKey(o)))
              .map((o) => (
                <tr key={sourceKey(o)}>
                  <td>
                    <Checkbox disabled checked={false} aria-label={o.style + " " + o.reason} />
                  </td>
                  <td>
                    {o.brand}
                    <small>{o.quoteCode}</small>
                  </td>
                  <td>
                    <b>{o.style || "未填款号"}</b>
                    <small>
                      {o.revision} · {o.name}
                    </small>
                  </td>
                  <td>{o.reason}</td>
                </tr>
              ))}
          </Grid>
        )}
        <div className="qc-fx-pages">
          <Button size="compact" variant="text" disabled={!offset} onClick={() => page(offset - 10)}>
            上一页
          </Button>
          {1 + offset / 10} / {Math.max(1, Math.ceil((result.value?.total ?? 0) / 10))}
          <Button
            variant="text"
            size="compact"
            disabled={offset + 10 >= (result.value?.total ?? 0)}
            onClick={() => page(offset + 10)}
          >
            下一页
          </Button>
        </div>
      </section>
      <div className="fx5-move">
        <Button
          disabled={!left.size || count > 25}
          onClick={() => {
            change([...left.values()], []);
            mark(new Map());
          }}
        >
          移入{left.size ? " " + left.size : ""} <ArrowRight size={15} />
        </Button>
        <Button
          variant="secondary"
          disabled={!right.size}
          onClick={() => {
            change([], [...right]);
            check(new Set());
          }}
        >
          <ArrowLeft size={15} /> 移出{right.size ? " " + right.size : ""}
        </Button>
        {count > 25 && <p role="alert">一次最多 25 张报价</p>}
      </div>
      <section aria-label="已选报价">
        <div className="fx5-bar">
          <h3>已选报价</h3>
          <span>
            {quoteCount} / 25 张 · {chosen.size} 个方案
          </span>
        </div>
        <input
          aria-label="搜索已选报价"
          className="qc-control"
          placeholder="在已选报价中查找"
          value={inside}
          onChange={(e) => find(e.target.value)}
        />
        <Grid
          label="已选报价方案"
          heads={[
            <Checkbox
              key="all"
              disabled={!moved.length}
              aria-label="全选已选报价"
              checked={!!moved.length && moved.every((o) => right.has(sourceKey(o)))}
              onChange={(e) => unselect(moved.map(sourceKey), e.target.checked)}
            />,
            "品牌 / 报价号",
            "款号 / 方案",
            "汇率",
          ]}
          empty="尚未移入报价"
        >
          {moved.map((l) => {
            const k = sourceKey(l),
              o = options.get(k);
            return (
              <tr key={k} data-selected={right.has(k)}>
                <td>
                  <Checkbox
                    aria-label={"移出 " + (o ? label(o) : l.priceVersionId)}
                    checked={right.has(k)}
                    onChange={(e) => unselect([k], e.target.checked)}
                  />
                </td>
                {o ? cells(o) : <td colSpan={3}>来源已失效，请移出后重选</td>}
              </tr>
            );
          })}
        </Grid>
      </section>
    </div>
  );
}
