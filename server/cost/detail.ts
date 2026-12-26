import {
  normalizeAinuokeInsideOrderNo as norm,
  normalizeAinuokeSalesContractNo as bill,
} from "../../features/ainuoke-sync/source/ainuoke-garment-color-size-adapter.ts";
import { normalizeSourceUnit } from "../../features/ainuoke-material-progress/confirmed-facts.ts";
import type {
  Category,
  Contract,
  Evidence,
  FabricStatus,
  Row,
} from "./model.ts";
import { check, scaled, integer } from "./numeric.ts";

export type Supplement = {
  schema: 2;
  issues: Row[];
  labor: Row[];
  freight: {
    id: string;
    expcontractno: string;
    styleno: string;
    insideorderno: string;
    lx: string;
    feeamount?: string;
    cybillno?: string;
    yfbillno?: string;
    department: boolean;
    currencyname?: string;
    currency?: string;
  }[];
};
export type Issue = {
  ref: string;
  category: Category;
  purchase: string;
  number: string;
  warehouse: string;
  name: string;
  color: string;
  unit: string;
  quantity: string;
  surplus: string;
  domestic: boolean;
  cents: number;
  regularCents: number;
};
type Allocation = {
  ref: string;
  number: string;
  shipment: string;
  kind: string;
  department: boolean;
  micros: number | null;
};
type Work = {
  ref: string;
  number: string;
  sourceFactory: string;
  supplierShortName?: string;
  order: string;
  color: string;
  quantity: number;
  price: string;
  status: string;
};
export type Demand = {
  ref: string;
  name: string;
  color: string;
  kind: string;
  unit: string;
  bom: string;
  gross: string;
  reminder: boolean;
  fabricStatus?: FabricStatus;
  purchases: string[];
  issues: string[];
};
export type Detail = {
  issues: Issue[];
  fees: Allocation[];
  work: Work[];
  demands: Demand[];
  usdMicros: number | null;
};

export const MICRO = 1_000_000;
const tuple = (...fields: (string | number)[]) => JSON.stringify(fields);
const shortName = (v: string) => norm(v).split("(")[0];
function issueKey(lx: string, r: Row, source: boolean) {
  const factory = norm(r.insideorderno);
  const numbers = source
    ? [r.billno, r.purcontractno, r.instoreno]
    : [r.ckdh, r.cgdh, r.rkdh];
  check(factory && numbers.every(Boolean), "出库单、采购单或入库单号缺失");
  return tuple(
    lx,
    factory,
    ...numbers.map(bill),
    scaled(source ? r.num : r.OutStoreNum, MICRO),
    scaled(source ? r.totalnum : r.ckhdyc, MICRO),
    lx === "辅料" ? (source ? r.id : r.ckmxid) : "",
  );
}
function buildIssue(m: Row, r: Row, c: Contract): Issue {
  const p = c.purchases.find(
    (x) => x.ref === m.cgmxid && x.category.endsWith(m.lx),
  );
  check(
    p &&
      m.ckmxid &&
      r.id &&
      norm(r.styleno) === norm(c.style) &&
      norm(r.insideorderno) === norm(c.factory) &&
      r.status === "生效" &&
      ["RMB", "CNY", "人民币"].includes(norm(r.currencyname)),
    "出库单归属、状态或币种异常",
  );
  check(
    ["领料出库(出运)", "领料出库(国内)"].includes(r.cktype),
    "领料类型待核",
  );
  const unit = normalizeSourceUnit(r.qtyunit);
  if (!unit) {
    check(r.qtyunit == null || !r.qtyunit.trim(), "出库单位异常");
    // The verified amount is independent of the unit. An empty unit
    // prevents usage() from combining these quantities or pricing them.
    c.exceptions.push({
      label: m.lx + "缺出库单位",
      detail: r.billno + " · " + (r.cnname || p.name) + "，金额已核对，单耗待核",
    });
  }
  const extra = r.num_dyc || "0";
  check(
    scaled(r.num, MICRO) + scaled(extra, MICRO) === scaled(r.totalnum, MICRO),
    "含多余仓数量不符",
  );
  return {
    ref: m.ckmxid,
    category: p.category,
    purchase: p.number,
    number: r.billno,
    warehouse: r.instoreno,
    name: r.cnname || p.name,
    color: r.cncolor || "",
    unit: unit ?? "",
    quantity: r.totalnum,
    surplus: extra,
    domestic: r.cktype === "领料出库(国内)",
    cents: scaled(r.cgamountdyc, 100),
    regularCents: scaled(r.cgamount, 100),
  };
}

function reconcileWork(c: Contract, d: Detail, colors: Row[]) {
  const prices = new Set(d.work.map((r) => scaled(r.price, MICRO)));
  const total = integer(d.work.reduce((s, w) => s + w.quantity, 0));
  if (prices.size === 1 && d.work.every((r) => r.status === "生效"))
    d.usdMicros = [...prices][0];
  else
    c.exceptions.push({
      label: "工价待核",
      detail: d.work.length
        ? "同一销售合同工价不一致或外协未生效"
        : "缺外协加工明细",
    });
  if (d.work.length && total !== c.ordered)
    c.exceptions.push({
      label: "外协数量差异",
      detail:
        "加工明细 " + total + " 件，按订单或实出件数各计一次，实际应付待核",
    });
  for (const w of d.work) {
    if (norm(w.sourceFactory) === norm(c.factory)) continue;
    const matching = colors.filter(
      (x) =>
        w.order &&
        w.color &&
        norm(x.CustomerOrderNo) === norm(w.order) &&
        norm(x.CnColor) === norm(w.color),
    );
    check(
      w.quantity > 0 &&
        matching.reduce((n, r) => n + scaled(r.SizeNum), 0) === w.quantity,
      "外协款号差异无法通过客户订单、颜色、件数核对",
    );
    c.exceptions.push({
      label: "外协款号差异",
      detail:
        w.number +
        " · " +
        w.sourceFactory +
        "，销售合同、客户订单、颜色及件数一致",
    });
  }
}

export function reconcile(e: Evidence & Supplement, contracts: Contract[]) {
  check(
    [e.issues, e.freight, e.labor].every(Array.isArray),
    "来源缺少出库、运费或外协表",
  );
  const owners = new Map(contracts.map((c) => [bill(c.number), c]));
  const seen = new Set<string>();
  function unique(key: string, label: string) {
    check(!seen.has(key), label);
    seen.add(key);
  }
  const issues = new Map<string, Row>();
  for (const r of e.issues) {
    const k = issueKey(r.category, r, true);
    check(!issues.has(k), "出库明细无法唯一匹配");
    issues.set(k, r);
  }
  for (const [i, c] of contracts.entries()) {
    const d: Detail = {
      issues: [],
      fees: [],
      work: [],
      demands: [],
      usdMicros: null,
    };
    c.detail = d;
    const demands = new Map<string, Demand>();
    for (const m of e.contracts[i].materials) {
      const k = tuple(m.lx, m.id);
      const spec = {
        ref: m.id,
        name: m.CnName || "",
        color: m.CnColor || "",
        kind: (m.SupplyType || "未知") + m.lx,
        unit: normalizeSourceUnit(m.QtyUnit) || "",
        bom: m.Num || "",
        gross: m.picnum || "",
      };
      const before = demands.get(k);
      if (before)
        check(
          Object.entries(spec).every(
            ([key, v]) => before[key as keyof typeof spec] === v,
          ),
          "同一需求单耗或品名冲突",
        );
      const demand: Demand = before ?? {
        ...spec,
        reminder: false,
        purchases: [],
        issues: [],
      };
      demands.set(k, demand);
      if (
        m.cgmxid &&
        !demand.purchases.includes(m.cgmxid) &&
        c.purchases.some((p) => p.ref === m.cgmxid && p.category.endsWith(m.lx))
      )
        demand.purchases.push(m.cgmxid);
      if (!m.ckmxid) continue;
      unique(tuple("issue", m.lx, m.ckmxid), "出库明细重复或跨合同");
      const key = issueKey(m.lx, m, false);
      const r = issues.get(key);
      check(r, "出库明细与申购统计不一致");
      issues.delete(key);
      d.issues.push(buildIssue(m, r, c));
      demand.issues.push(m.ckmxid);
    }
    d.demands = [...demands.values()];
    for (const x of d.demands) {
      x.reminder = x.kind === "自购辅料" && !x.purchases.length;
      if (x.kind === "自购面料") {
        const gap = c.exceptions.find((w) => w.fabric?.ref === x.ref)?.fabric;
        if (gap) x.fabricStatus = gap.status;
      }
    }
  }
  check(!issues.size, "存在未关联销售合同的出库明细");
  for (const r of e.labor) {
    const c = owners.get(bill(r.expcontractno));
    check(
      c?.detail &&
        r.id &&
        r.billno &&
        norm(c.style) === norm(r.goodsno) &&
        shortName(c.factory) === shortName(r.insideorderno),
      "外协加工归属不一致",
    );
    unique(tuple("work", r.id), "外协明细重复");
    check(
      r.currencyname === "USD" && r.qtyunit === "件",
      "外协工价必须为美元/件",
    );
    c.detail.work.push({
      ref: r.id,
      number: r.billno,
      sourceFactory: r.insideorderno,
      ...(r.suppliershortname?.trim()
        ? { supplierShortName: r.suppliershortname.trim() }
        : {}),
      order: r.customerorderno || "",
      color: r.cncolor || "",
      quantity: scaled(r.num),
      price: r.price,
      status: r.status || "未标明",
    });
  }

  for (const r of e.freight) {
    const c = owners.get(bill(r.expcontractno));
    check(
      c?.detail &&
        r.id &&
        norm(r.styleno) === norm(c.style) &&
        norm(r.insideorderno) === norm(c.factory) &&
        ["面料", "辅料"].includes(r.lx) &&
        typeof r.department === "boolean",
      "费用分配归属不一致",
    );
    unique(tuple("fee", r.id, r.yfbillno || ""), "费用分配行与费用单重复");
    check(
      [r.currencyname, r.currency].every(
        (v) => !v || ["CNY", "RMB", "人民币"].includes(norm(v)),
      ),
      "运费币种待核",
    );
    // The source emits zero placeholders without a fee document. Keep
    // real billed zeros and all filled allocations, regardless of payer.
    const v = r.feeamount ? scaled(r.feeamount, MICRO) : null;
    c.detail.fees.push({
      ref: r.id,
      number: r.yfbillno || "",
      shipment: r.cybillno || "",
      kind: r.lx,
      department: r.department,
      micros: v === 0 && !r.yfbillno ? null : v,
    });
  }
  contracts.forEach((c, i) => {
    const d = c.detail!;
    reconcileWork(c, d, e.contracts[i].colors);
    const blank = d.fees.filter((f) => f.micros === null).length;
    if (blank || !d.fees.length)
      c.exceptions.push({
        label: "运费待补",
        detail: d.fees.length
          ? blank + " 行缺费用单或金额，仅计已填金额"
          : "未见费用分配，暂未计入运费",
      });
    if (c.status === "生效" && !c.shipped)
      c.exceptions.push({
        label: "无成衣出运登记",
        detail: "合同已出清，仅按订单数计算采购成本",
      });
  });
}
