import { digest } from "./demand-exceptions.js";
import {
  documentKey,
  eligibleExpress,
  type StoredDecision,
} from "./express-batches.js";
import { batchPhase, matchContracts, type ContractLink } from "./gps-view.js";
import {
  batches,
  evidence,
  freshCapture,
  type Line,
  type Receipt,
} from "./shipment-scope.js";
import {
  reviewLine,
  shipmentReview,
  type ShipmentReview,
  type shipmentView,
} from "./shipment-review.js";

const labels = {
  express: "确认为独立快递批次",
  waitDocs: "等补单",
  wrongOwner: "归属待更正",
  waitProof: "等待补证",
  correct: "数据待更正",
  keep: "保留原记录",
  keepDate: "保留补录",
  match: "本行相符",
  waitBalance: "等余量出库",
  wrongQty: "数量待更正",
  waitUnit: "待补单位",
  wrongUnit: "单位待更正",
  keepLine: "保留本票",
  waitIssue: "等待出库",
};
type Choice = keyof typeof labels;
type View = ReturnType<typeof shipmentView>;
type Target = {
  line: string | null;
  choices: { value: Choice; label: string }[];
  selected?: string;
  history: { label: string; at: string; current: boolean }[];
};
export type DecisionIndex = Record<
  string,
  { label: string; result?: string; version: string; allowMerge: boolean }
>;
export type DecisionReview = ShipmentReview & {
  decision?: {
    version: string;
    reason: string;
    previousDate?: string;
    originals: string[];
    targets: Target[];
    token?: string;
    restriction?: string;
  };
};

function lineChoices(l: Line): Choice[] {
  const { batch: b, receiptIssue: issue } = l;
  if (issue === "待出库") return ["keepLine", "correct"];
  if (issue.includes("单位")) return ["waitUnit", "wrongUnit"];
  if (issue === "出运单数量与分配不一致") return ["wrongQty", "waitProof"];
  if (issue !== "出库与出运数量待核") return ["waitProof", "wrongOwner"];
  if (
    b.outQuantity == null ||
    !b.issueDay ||
    !b.issue ||
    l.explanation?.includes("缺可核实")
  )
    return ["waitProof", "wrongOwner"];
  if (b.outQuantity < b.qty) return ["waitBalance", "wrongQty"];
  if (b.outQuantity > b.qty || b.qty <= 0) return ["wrongQty", "waitProof"];
  return ["match", "waitProof", "correct"];
}

function classify(view: View, group: string, lines: Line[], receipt?: Receipt) {
  const { snapshot: s } = view;
  const first = lines[0].batch;
  const found = (label: string, reason: string, ...choices: Choice[]) => ({
    label,
    reason,
    choices,
  });
  if (lines.some((l) => l.batch.expressConflict))
    return found(
      "快递归属待复核",
      "独立快递的原单、出库依据或发票归属已变更。请核对原签收范围。",
      "waitProof",
      "wrongOwner",
    );
  if (lines.some((l) => l.batch.mergeConflict))
    return found(
      "归并待复核",
      "原归并与当前发票、物料或到厂依据不一致。保留意见不会重新归并。",
      "keep",
      "wrongOwner",
    );
  if (first.check?.phase === "待出库")
    return found(
      lines.every((l) => l.batch.issueDay && l.batch.issueDay > s.day)
        ? "预约出运"
        : "待出库",
      "整票尚未实际出库，不能移出整票。",
      "waitIssue",
      "correct",
    );
  if (first.check?.checkCount) {
    const why = first.unresolved
      ? "同时待归批，请先核实出库明细。"
      : "请逐行核实出运分配和实际出库。";
    if (first.arrivalSource === "eta")
      return found(
        "待核对",
        "按预计日补录不证明实际收货。" + why,
        "keepDate",
        "correct",
      );
    if (first.arrived || receipt)
      return found("待核对", "原登记仍保留。" + why, "keep", "correct");
    return found("待核对", why);
  }
  if (first.unresolved === "undeclared-express") {
    if (receipt || view.freightGroups.has(group) || lines.some((l) => view.signedLines.has(l.batch.id)))
      return found(
        "快递归属待复核",
        "原明细已有到厂登记，不能重复成批或签收。",
        "keep",
        "wrongOwner",
      );
    if (eligibleExpress(s, group, lines))
      return found(
        "待归批",
        "未报关快递。核实原单与整组物料后，可按运单独立成批。",
        "express",
        "waitDocs",
        "wrongOwner",
      );
    return found(
      "待归批",
      "原单或出库依据不完整，暂不能独立成批。",
      "waitDocs",
      "wrongOwner",
    );
  }
  if (first.unresolved === "ambiguous")
    return found(
      "待归批",
      "存在多张候选发票，无法唯一归属。",
      "waitProof",
      "wrongOwner",
    );
  if (first.unresolved === "pending") {
    if (first.check?.removedCount)
      return found("已移出", "归并前需恢复已移出物料。");
    return found(
      "暂不归批",
      "没有可用发票时可先记下处理结论。",
      "waitDocs",
      "wrongOwner",
    );
  }
  if (
    first.undated ||
    (lines.some((l) => l.batch.arrived) && lines.some((l) => !l.batch.arrived))
  )
    return found(
      "到厂待复核",
      "原记录缺日期或只覆盖部分明细。",
      "keep",
      "correct",
    );
  if (receipt && !first.arrived) {
    const e = evidence(lines);
    if (
      receipt.fingerprint !== e.fingerprint &&
      receipt.fingerprint !== e.previous()
    )
      return found(
        "登记待复核",
        receipt.fingerprint === e.legacy()
          ? "历史登记缺少物料依据。"
          : "已登记，批次有变。请核对旧日期与现有范围。",
        "keep",
        "correct",
      );
  }
  if (lines.some((l) => l.batch.review)) {
    const missing = lines.some((l) => l.batch.missingEtaOnly);
    return found(
      missing ? "待补时效" : "批次待复核",
      missing
        ? "运输方式或出库日期不足，无法计算时效。"
        : "原日期或批次依据待复核。",
      "waitProof",
      "correct",
    );
  }
  if (
    !first.arrived &&
    !receipt &&
    lines.some((l) => !l.batch.issueDay || !l.batch.day || l.batch.day > s.day)
  )
    return found(
      "尚未全部出库",
      "核实出库日期和预约情况。",
      "waitIssue",
      "correct",
    );
  if (!receipt && !first.arrived) {
    const phase = batchPhase(
      lines.map((l) => l.batch),
      s.start,
      s.day,
    );
    if (phase === "历史未核实" || phase === "待补时效")
      return found(
        phase,
        phase === "历史未核实"
          ? "历史资料尚不足以核实实际到厂日期。"
          : "运输时效资料不足。",
        "waitProof",
        "correct",
      );
  }
}

function prepare(
  view: View,
  group: string,
  lines: Line[],
  receipt: Receipt | undefined,
  records: StoredDecision[],
  editor?: string,
) {
  const { snapshot: s } = view;
  if (
    !lines.length ||
    s.incompleteBatches?.has(group) ||
    lines.some(
      (l) => !l.owner || l.track.failed || !l.track.active || l.item.stale,
    )
  )
    return;
  const rule = classify(view, group, lines, receipt);
  if (!rule) return;
  const key = evidence(lines);
  const first = lines[0].batch;
  const originals = new Set<string>();
  if (lines.some((l) => l.batch.mergeConflict || l.batch.expressConflict)) {
    const ids = new Set(lines.map((l) => l.batch.id));
    for (const r of view.merges) {
      if (r.target_key === group || r.source_ids.every((id) => ids.has(id)))
        originals.add(
          "原归并发票 " +
            r.invoice +
            (r.arrived ? " · 原日期 " + r.arrived : ""),
        );
    }
    for (const r of view.decisions) {
      if (r.choice === "express" && r.member_ids?.every((id) => ids.has(id))) {
        const day = view.receipts.find(
          (x) => x.group_key === r.group_key,
        )?.arrived;
        originals.add(
          "原快递运单 " +
            r.waybill +
            (day && r.group_key !== group ? " · 原登记 " + day : ""),
        );
      }
    }
  }
  if (first.unresolved === "undeclared-express" && !receipt) {
    for (const l of lines) {
      const prior = view.signedLines.get(l.batch.id);
      if (prior) originals.add("原明细已登记 " + prior.arrived);
    }
  }
  const facts = {
    group,
    originals: [...originals].sort(),
    fingerprint: key.fingerprint,
    reason: rule.reason,
    receipt: receipt && [receipt.fingerprint, receipt.arrived],
    source: first.arrivalSource,
    arrived: first.arrived,
    revision: first.check?.revision,
    lines: lines
      .map((l) => [
        l.batch.id,
        l.receiptIssue,
        l.explanation,
        l.batch.outQuantity,
        l.batch.ledgerQty,
        l.batch.unitWarning,
        l.item.need,
        l.item.purchase,
        l.item.inbound,
        l.item.outbound,
      ])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  };
  const basis = digest(facts);
  const version = digest([basis, records.at(-1)?.id]);
  const restriction = !editor
    ? "仅可查看，无处理权限"
    : !freshCapture(s)
      ? "快照已过期，等待同步后再处理"
      : undefined;
  const token = restriction
    ? undefined
    : digest(["decision", editor, s.capturedAt, version]);
  function target(line: string | null, choices: Choice[]): Target {
    const past = records.filter((r) => r.line_id === line);
    const last = past.at(-1);
    return {
      line,
      choices: choices.map((value) => ({ value, label: labels[value] })),
      selected: last?.basis === basis ? last.choice : undefined,
      history: past.map((r) => ({
        label: labels[r.choice as Choice],
        at: r.created_at,
        current: r.basis === basis,
      })),
    };
  }
  const targets: Target[] = [];
  if (rule.choices.length) targets.push(target(null, rule.choices));
  if (first.check?.checkCount)
    for (const l of lines)
      if (l.receiptIssue) targets.push(target(l.batch.id, lineChoices(l)));
  const latest = records.at(-1);
  const answered = targets.filter((t) => t.line && t.selected).length;
  const remaining = targets.filter((t) => t.line && !t.selected).length;
  const result =
    latest?.basis === basis
      ? labels[latest.choice as Choice] +
        (remaining
          ? " · 另有 " + remaining + " 行待核"
          : answered
            ? " · 已记录 " + answered + " 行意见"
            : "")
      : undefined;
  const allowMerge =
    !view.freightGroups.has(group) &&
    first.unresolved === "pending" &&
    !first.check?.phase &&
    !first.check?.removedCount &&
    !lines.some((l) => l.batch.mergeConflict || l.batch.expressConflict);
  const summary = { label: rule.label, result, version, allowMerge };
  const decision = {
    reason: rule.reason,
    previousDate: receipt?.arrived,
    originals: facts.originals,
    version,
    targets,
    token,
    restriction,
  };
  return { summary, decision, basis, facts, key, lines };
}

export function decisionIndex(view: View, owners: ContractLink[]) {
  const s = view.snapshot;
  if (!s.direct) return;
  const index: DecisionIndex = {};
  const history = new Map<string, StoredDecision[]>();
  for (const r of view.decisions) {
    if (r.choice === "express") continue;
    const group = history.get(r.group_key) ?? [];
    group.push(r);
    history.set(r.group_key, group);
  }
  const receipts = new Map(view.receipts.map((r) => [r.group_key, r]));
  for (const [group, lines] of batches(
    s,
    matchContracts(s, owners),
    () => true,
  )) {
    const p = prepare(
      view,
      group,
      lines,
      receipts.get(group),
      history.get(group) ?? [],
    );
    if (p) index[group] = p.summary;
  }
  return index;
}

export function prepareDecision(
  view: View,
  owners: ContractLink[],
  group: string,
  editor?: string,
) {
  const s = view.snapshot;
  if (!s.direct) return;
  const lines = batches(
    s,
    matchContracts(s, owners),
    (key) => key === group,
  ).get(group);
  if (!lines) return;
  const records = view.decisions.filter(
    (r) => r.group_key === group && r.choice !== "express",
  );
  const p = prepare(
    view,
    group,
    lines,
    view.receipts.find((r) => r.group_key === group),
    records,
    editor,
  );
  if (!p) return;
  const review = shipmentReview(view, group, editor);
  const detail: DecisionReview = {
    ...review,
    group,
    capturedAt: s.capturedAt,
    total: lines.length,
    lines: review?.lines ?? lines.map(reviewLine),
    decision: p.decision,
  };
  return {
    detail,
    decision: p.decision,
    facts: p.facts,
    basis: p.basis,
    fingerprint: p.key.fingerprint,
    members: p.key.members,
    documentKey: documentKey(lines[0]),
  };
}
