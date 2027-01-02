import { SourceError } from "../ainuoke-source/contract.js";
import { validDateOnly } from "../ainuoke-source/sync-schedule.js";
import type { Dataset, Freight } from "./direct-sync.js";

// Version 1 is the compact projection in next_issues.py. It never contains
// prices, users, or records unrelated to a line in this same material report.
export type IssueEvidence = {
  version: 1;
  requestId: string;
  rows: [number, ...string[]][];
};
export const domesticEnabled = () =>
  process.env.WEAVEOPS_NEXT_DOMESTIC_ISSUES === "1";
type Owner = {
  salesContractNo: string;
  insideOrderNo?: string | null;
  styleNo?: string | null;
};
type Source = Record<string, unknown>;
const text = (v: unknown) => String(v ?? "").trim();
const date = (v: unknown) => text(v).slice(0, 10);
const key = (...v: unknown[]) => JSON.stringify(v.map(text));
const reject = (): never => {
  throw new SourceError("direct_report_invalid");
};
const decimal = (s: string) =>
  /^\d+(?:\.\d{1,8})?$/.test(s) && Number(s) <= 1e12 ? Number(s) : NaN;
export const issueKey = (kind: unknown, id: unknown) => key(kind, id);

export function checkIssueEvidence(
  data: Dataset,
  request: string,
  directory: Owner[],
) {
  const proof = data.issues;
  if (proof === undefined) return;
  if (
    !proof ||
    data.report !== "6087051" ||
    proof.version !== 1 ||
    !request ||
    proof.requestId !== request ||
    Object.keys(proof).sort().join() !== "requestId,rows,version" ||
    !Array.isArray(proof.rows) ||
    proof.rows.length > data.rows.length
  )
    reject();
  const owners = new Map(directory.map((o) => [o.salesContractNo, o]));
  const seen = new Set<number>();
  for (const row of proof.rows) {
    if (
      !Array.isArray(row) ||
      row.length !== 22 ||
      row
        .slice(1)
        .some((x) => typeof x !== "string" || x.length > 500 || x !== x.trim())
    )
      reject();
    const [
      i,
      bill,
      issue,
      report,
      id,
      no,
      day,
      status,
      receipt,
      purchase,
      factory,
      style,
      name,
      color,
      unit,
      n,
      e,
      total,
      ,
      ,
      ,
      type,
    ] = row;
    if (!Number.isSafeInteger(i) || !data.rows[i] || seen.has(i)) reject();
    seen.add(i);
    const value = (k: string) => text(data.rows[i][data.fields.indexOf(k)]);
    const owner = owners.get(bill);
    if (
      !owner ||
      !factory ||
      !style ||
      ("insideOrderNo" in owner &&
        text(owner.insideOrderNo) !==
          factory.normalize("NFKC").toUpperCase()) ||
      text(owner.styleNo) !== style.normalize("NFKC") ||
      value("ExpContractNo") !== bill ||
      value("insideorderno") !== factory ||
      value("styleno") !== style ||
      !/^[1-9]\d*$/.test(issue) ||
      issue !== value("ckmxid") ||
      !id ||
      !(
        (report === "6086913" && value("lx") === "面料") ||
        (report === "6086356" && value("lx") === "辅料" && id === issue)
      ) ||
      !no ||
      no !== value("ckdh") ||
      !purchase ||
      purchase !== value("cgdh") ||
      !receipt ||
      receipt !== value("rkdh") ||
      !name ||
      name !== value("CnName") ||
      color !== value("CnColor") ||
      !unit ||
      unit !== value("QtyUnit") ||
      !validDateOnly(date(day)) ||
      date(day) !== date(value("ckrq")) ||
      status !== "生效" ||
      type !== "领料出库(国内)" ||
      decimal(n) !== Number(value("OutStoreNum")) ||
      !(decimal(n) > 0) ||
      decimal(total) !== Number(value("ckhdyc")) ||
      Number((decimal(n) + decimal(e)).toFixed(8)) !== decimal(total) ||
      value("cymxid") ||
      value("cydh")
    )
      reject();
  }
}

// Re-establish ownership over the entire paired report, including isolated
// rows, before applying any user/contract filters or merging materials.
export function verifiedIssues(f: Freight) {
  const data = f.materials,
    evidence = data?.issues;
  const result = new Map<string, { lot: string; spec: string; size: string }>();
  if (evidence === undefined) return result;
  checkIssueEvidence(
    data,
    f.requestId,
    f.contracts.map(([, salesContractNo, styleNo]) => ({
      salesContractNo,
      styleNo,
    })),
  );
  if (!domesticEnabled() || !evidence.rows.length) return result;
  const claims = new Map<string, string>(),
    owners = new Map<string, string>();
  const blocked = new Set<string>();
  const reversed = new Set<string>();
  const receipt = (r: Source) =>
    key(r.lx, r.insideorderno, r.cgdh, r.rkdh, r.CnName, r.CnColor);
  const source = (row: unknown[]): Source =>
    Object.fromEntries(data.fields.map((k, i) => [k, row[i]]));
  const unique = (
    map: Map<string, string>,
    k: string,
    id: string,
    value: string,
  ) => {
    const old = map.get(k);
    if (old !== undefined && old !== value) {
      blocked.add(id);
      if (map === claims) blocked.add(old);
    } else map.set(k, value);
  };
  for (const row of data.rows) {
    if (!row[data.fields.indexOf("ckmxid")]) continue;
    const r = source(row),
      bill = text(r.ExpContractNo),
      id = issueKey(r.lx, r.ckmxid);
    if (
      Number(r.OutStoreNum) < 0 ||
      (Number(r.ckhdyc) < Number(r.OutStoreNum) && r.ckhdyc != null)
    )
      reversed.add(receipt(r));
    const factory = text(r.insideorderno);
    const claim = key(
      r.lx,
      factory,
      r.ckdh,
      r.cgdh,
      r.rkdh,
      r.CnName,
      r.CnColor,
      r.QtyUnit,
      r.OutStoreNum,
      r.ckhdyc,
      r.lx === "辅料" ? r.ckmxid : "",
    );
    unique(claims, claim, id, id);
    unique(
      owners,
      id,
      id,
      key(
        claim,
        bill,
        r.id,
        r.styleno,
        r.ckrq,
        r.rkmxid,
        r.cgmxid,
        r.ProductSpec,
      ),
    );
    if (
      text(r.cymxid) ||
      text(r.cydh) ||
      text(r.cyrq) ||
      Number(r.CYNum) ||
      !text(r.cgmxid) ||
      !text(r.rkmxid) ||
      !text(r.id) ||
      typeof r.OutStoreNum !== "number" ||
      typeof r.ckhdyc !== "number" ||
      f.isolated?.includes(bill)
    )
      blocked.add(id);
  }
  for (const row of evidence.rows) {
    const r = source(data.rows[row[0]]),
      id = issueKey(r.lx, r.ckmxid);
    if (!blocked.has(id) && !reversed.has(receipt(r)))
      result.set(id, { lot: row[18], spec: row[19], size: row[20] });
  }
  return result;
}
