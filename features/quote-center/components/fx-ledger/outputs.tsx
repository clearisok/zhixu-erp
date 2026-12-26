"use client";
import { useEffect, useRef, useState } from "react";
import { Button, Modal, FormItem } from "@/components/foundation";
import type { FxOutput, FxOutputGroup, FxOutputItem } from "../../model/fx-ledger";
import { call, period, rate, money } from "./shared";
import type { ExportPlans } from "../quote-export-modal";

type Selection = Map<string, FxOutput>;
type Request = { groups: FxOutputGroup[]; plans?: ExportPlans };
const keyOf = (id: string, r: string) => JSON.stringify([id, r]);
export function useOutputPicker(enabled: boolean) {
  const [request, show] = useState<Request>();
  const pending = useRef<((value: Selection | null) => void) | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      pending.current?.(null);
      pending.current = null;
    };
  }, []);
  async function choose(items: FxOutputItem[], plans?: ExportPlans) {
    if (!enabled) return new Map<string, FxOutput>();
    const groups = await call<FxOutputGroup[]>("outputs", { items });
    if (!live.current) return null;
    if (!groups.length) return new Map<string, FxOutput>();
    if (plans && !groups[0].revisions.some((r) => r.plans.some((p) => p.prices.length && plans[r.id]?.includes(p.id))))
      return new Map<string, FxOutput>();
    return new Promise<Selection | null>((resolve) => {
      pending.current = resolve;
      show({ groups, plans });
    });
  }
  function finish(s: Selection | null) {
    show(undefined);
    pending.current?.(s);
    pending.current = null;
  }
  return { choose, modal: request ? <Picker {...request} finish={finish} /> : null };
}

function collect(
  groups: FxOutputGroup[],
  plans: ExportPlans | undefined,
  revisions: Map<string, string>,
  choices: Map<string, string>,
) {
  const result = new Map<string, FxOutput>();
  for (const g of groups) {
    const rid = revisions.get(g.quoteId);
    if (!plans && !rid) return null;
    for (const r of g.revisions) {
      if (plans ? !plans[r.id]?.length : r.id !== rid) continue;
      const picks: FxOutput["choices"] = [];
      for (const p of r.plans) {
        if (!p.prices.length || (plans && !plans[r.id]?.includes(p.id))) continue;
        const chosen = p.prices.find((x) => x.id === choices.get(keyOf(keyOf(g.quoteId, r.id), p.id)));
        if (!chosen) return null;
        picks.push({ priceVersionId: p.id, priceId: chosen.id, seq: chosen.seq });
      }
      result.set(plans ? r.id : g.quoteId, { revisionId: r.id, latest: r.latest, choices: picks });
    }
  }
  return result;
}
function Picker({ groups, plans, finish }: Request & { finish: (value: Selection | null) => void }) {
  const [revisions, setRevisions] = useState(new Map<string, string>());
  const [choices, setChoices] = useState(new Map<string, string>());
  const result = collect(groups, plans, revisions, choices),
    missing = result === null;
  const content = groups.map((g) => {
    const rid = revisions.get(g.quoteId) ?? "";
    return (
      <section key={g.quoteId}>
        <h3>{g.style}</h3>
        {!plans && (
          <FormItem label="报价版本" required>
            <select
              className="qc-control"
              aria-label={g.style + " 报价版本"}
              value={rid}
              onChange={(e) => setRevisions(new Map(revisions).set(g.quoteId, e.target.value))}
            >
              <option value="">选择报价版本</option>
              {g.revisions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </FormItem>
        )}
        {g.revisions
          .filter((r) => (plans ? plans[r.id]?.length : rid === r.id))
          .map((r) => {
            return (
              <div key={r.id}>
                {r.plans
                  .filter((p) => !plans || plans[r.id]?.includes(p.id))
                  .map((p) => {
                    const key = keyOf(keyOf(g.quoteId, r.id), p.id),
                      label = r.name + " · " + p.name;
                    if (!p.prices.length) return <p key={key}>{label} · 原报价</p>;
                    const chosen = p.prices.find((price) => price.id === choices.get(key));
                    return (
                      <FormItem key={key} label={label} required>
                        <select
                          className="qc-control"
                          aria-label={label + " 价格"}
                          value={chosen?.id ?? ""}
                          onChange={(e) => setChoices(new Map(choices).set(key, e.target.value))}
                        >
                          <option value="">选择适用价格</option>
                          {p.prices.map((price, i) => (
                            <option key={price.id} value={price.id}>
                              {period(price.startsOn, p.prices[i + 1]?.startsOn)}　汇率 {rate(price.rate)}　确认 ¥
                              {money(price.confirmed)}
                            </option>
                          ))}
                        </select>
                      </FormItem>
                    );
                  })}
              </div>
            );
          })}
      </section>
    );
  });
  return (
    <Modal
      open
      className="qc-fx fx5"
      title="核对报价版本与价格"
      onClose={() => finish(null)}
      footer={
        <>
          <Button variant="secondary" onClick={() => finish(null)}>
            取消
          </Button>
          <Button disabled={missing} onClick={() => finish(result)}>
            确认选价
          </Button>
        </>
      }
    >
      {content}
    </Modal>
  );
}
