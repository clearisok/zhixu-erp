import { Fragment, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { StatusTag } from "../components/foundation/status-tag";
import { evaluate } from "./compare.ts";
import { type Result } from "./engine.ts";
import { type Input } from "./model.ts";
import { completion, orderMaterials } from "./order-decision.ts";
import { Grid, fmt } from "./views.tsx";

export function Outcome({ label }: { label: string }) {
  return (
    <StatusTag
      tone={
        label === "可按期完成"
          ? "success"
          : label === "缺料风险" || label === "预计逾期"
            ? "danger"
            : "warning"
      }
    >
      {label}
    </StatusTag>
  );
}
export function marginText(days?: number) {
  return days == null
    ? "—"
    : days === 0
      ? "无余量"
      : days < 0
        ? "晚 " + Math.abs(days) + " 天"
        : "提前 " + days + " 天";
}
type Candidate = { name: string; input: Input; result: Result };
export function OrderComparison({
  choices,
  load,
}: {
  choices: Candidate[];
  load: (p: Input) => void;
}) {
  const [expanded, toggle] = useState<number>();
  return (
    <Grid
      extra="decision-grid comparison-grid"
      labels={[
        "方案",
        "预计完成",
        "缺口",
        "预计完工",
        "交期余量",
        "结论",
        "操作",
      ]}
    >
      {choices.map(({ name, input, result }, i) => {
        const s = result.summary[0],
          t = completion(s, input.orders[0].due);
        const selected = expanded === i;
        const v = selected ? evaluate(input, result) : null;
        const gaps = selected
          ? orderMaterials(input, result).filter((x) => x.first)
          : [];
        return (
          <Fragment key={i}>
            <tr className={!i ? "comparison-now" : ""}>
              <td>
                <button
                  className="comparison-toggle"
                  aria-expanded={selected}
                  onClick={() => toggle(selected ? undefined : i)}
                >
                  {selected ? <ChevronDown /> : <ChevronRight />}
                  <span>{name}</span>
                </button>
              </td>
              <td>
                {s.incomplete ? "待核" : fmt(s.ship)} / {fmt(s.plan)}
              </td>
              <td className={t.missing ? "alert" : ""}>{fmt(t.missing)}</td>
              <td>{t.finish ?? (t.missing ? "未齐套" : "—")}</td>
              <td>{marginText(t.margin)}</td>
              <td>
                <Outcome label={t.label} />
              </td>
              <td>
                <div className="tools">
                  {i ? (
                    <button
                      onClick={() => {
                        toggle(undefined);
                        load(input);
                      }}
                    >
                      载入
                    </button>
                  ) : (
                    "当前"
                  )}
                </div>
              </td>
            </tr>
            {v && (
              <tr className="comparison-details">
                <td colSpan={7}>
                  <div>
                    {input.policy} · {input.shipping.strategy}　首次缺料{" "}
                    {v.first ?? "—"}　整日停工 {v.stopped} 组日　加急 {v.urgent}
                    　模拟运费 {v.cost == null ? "未知" : fmt(v.cost)}
                  </div>
                  {gaps.map(({ m, gap, deadline }) => (
                    <div key={m.id}>
                      {m.color} {m.name} · {m.spec}　
                      {gap ? "缺 " + fmt(gap) + " " + m.unit : "需核对用料时点"}
                      　最晚到厂 {deadline}
                    </div>
                  ))}
                  {input.events
                    .filter((e) => e.fromDomestic)
                    .map((e) => (
                      <div key={e.id}>
                        {input.materials.find((m) => m.id === e.material)?.name}
                        　{fmt(e.qty)} {e.unit}　{e.mode}　模拟到厂 {e.date}
                      </div>
                    ))}
                </td>
              </tr>
            )}
          </Fragment>
        );
      })}
    </Grid>
  );
}
