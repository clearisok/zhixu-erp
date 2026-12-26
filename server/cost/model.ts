import {
  normalizeAinuokeInsideOrderNo as norm,
  normalizeAinuokeSalesContractNo as bill,
} from "../../features/ainuoke-sync/source/ainuoke-garment-color-size-adapter.ts";
import { normalizeSourceUnit } from "../../features/ainuoke-material-progress/confirmed-facts.ts";
import { materialSupplyScope } from "../../features/ainuoke-material-progress/projection.ts";

import { check, integer, rounded, scaled, decimal, equal } from "./numeric.ts";
import { reconcile, type Detail, type Supplement } from "./detail.ts";
export { CostError } from "./numeric.ts";
export type Row = Record<string, string>;
export type CostMatch = {
  style: string;
  factory?: string;
  factories: number;
  quantity?: number;
};
export type Evidence = ({ schema: 1 } | Supplement) & {
  contracts: {
    order: Row;
    colors: Row[];
    materials: Row[];
    shipments: Row[];
  }[];
  purchases: Row[];
};

export const categories = ["自购面料", "自购辅料", "客供辅料"] as const;
export type Category = (typeof categories)[number];
type Purchase = {
  category: Category;
  ref: string;
  number: string;
  date: string;
  supplier: string;
  name: string;
  color: string;
  spec: string;
  quantity: string;
  unit: string;
  price: string;
  cents: number;
  difference: number;
};
type Shipment = {
  ref: string;
  number: string;
  quantity: number;
  date: string;
  registered: string;
  color: string;
};
export type FabricStatus = "待采购" | "已结束未采购" | "采购关联异常";
type Exception = {
  label: string;
  detail: string;
  fabric?: { ref: string; status: FabricStatus };
};

function fabricWarning(m: Row, item: string): Exception {
  const ref = m.id;
  const unit = normalizeSourceUnit(m.requestUnit);
  const demand =
    unit && m.TotalNum && Number(m.TotalNum) > 0
      ? item + "，申购 " + Number(m.TotalNum) + " " + unit
      : item;
  const gap = (status: FabricStatus, reason: string): Exception => ({
    label: "自购面料 · " + status,
    detail: demand + "，" + reason,
    fabric: { ref, status },
  });
  // An explicit purchase reference takes priority over the requisition state.
  const po = m.cgdh || m.unlinkedPO;
  if (po || m.cgid || m.cgmxid)
    return gap(
      "采购关联异常",
      (po ? "采购单 " + po : "采购编号 " + (m.cgmxid || m.cgid)) +
        " 未匹配到有效明细，金额未计入",
    );
  if (m.fabricPurStatus === "已采购")
    return gap("采购关联异常", "申购标为已采购，未匹配到采购明细");
  if (m.fabricPurStatus === "已结束")
    return gap("已结束未采购", "申购已结束，未查到对应采购单");
  if (m.fabricPurStatus === "未采购")
    return gap("待采购", "申购尚未结束，未查到对应采购单");
  return { label: "自购面料无采购", detail: item + "，申购状态待核" };
}
export type Decision = { confirmed: boolean; reason: string; at: string };
export type Contract = {
  id: string;
  number: string;
  style: string;
  factory: string;
  factoryName?: string;
  status: string;
  ordered: number;
  shipped: number;
  shipments: Shipment[];
  purchases: Purchase[];
  exceptions: Exception[];
  missing: Category[];
  decision?: Decision;
  detail?: Detail;
};
export type Report = {
  version: 1 | 2;
  exchangeRate?: string;
  id: string;
  at: string;
  syncedAt: string;
  style: string;
  event: string;
  contracts: Contract[];
};
export type HistoryItem = Pick<
  Report,
  "id" | "at" | "syncedAt" | "style" | "event"
>;

export function perPiece(cents: number, quantity: number) {
  return rounded(BigInt(cents), BigInt(quantity));
}
function difference(m: Row, cents: number) {
  const q = decimal(m.cgnum),
    p = decimal(m.cgprice);
  return cents - rounded(q.value * p.value * BigInt(100), q.scale * p.scale);
}
export function short(c: Contract) {
  return c.shipped > 0 && c.shipped < c.ordered;
}
export function basis(c: Contract) {
  if (c.shipped >= c.ordered) return { label: "实出", quantity: c.shipped };
  if (short(c) && c.decision?.confirmed)
    return { label: "短装完结", quantity: c.shipped };
  return { label: c.shipped ? "未出完" : "未出运", quantity: c.ordered };
}
export function warnings(c: Contract) {
  const list = [...c.exceptions];
  if (!c.detail && short(c) && !c.decision?.confirmed)
    list.unshift({
      label: "未出完",
      detail:
        "差 " +
        (c.ordered - c.shipped).toLocaleString("zh-CN") +
        " 件，按订单数量核算",
    });
  return list;
}
function classification(m: Row): Category | null {
  const method = materialSupplyScope({ supplyMethod: m.SupplyType });
  if (method === "self") return m.lx === "面料" ? "自购面料" : "自购辅料";
  if (m.lx === "辅料" && m.SupplyType === "客供") return "客供辅料";
  return null;
}
function rmb(currency: string) {
  return ["RMB", "CNY", "人民币"].includes(norm(currency));
}

function matchesDocument(m: Row, p: Row | undefined): p is Row {
  return (
    !!p &&
    !!m.cgid &&
    p.purcontractid === m.cgid &&
    !!bill(p.purcontractno) &&
    bill(p.purcontractno) === bill(m.cgdh)
  );
}

function extractPurchase(
  m: Row,
  p: Row | undefined,
  category: Category,
  order: Row,
): Purchase {
  check(
    matchesDocument(m, p) &&
      norm(p.insideorderno) === norm(order.InsideOrderNo) &&
      norm(p.styleno) === norm(order.GoodsDesc) &&
      (!p.expcontractno || bill(p.expcontractno) === bill(order.BillNo)),
    "采购关联异常，采购明细未能精确匹配",
  );
  check(
    rmb(p.currencyname) && rmb(m.CurrencyName),
    "存在非人民币或缺少币种的采购明细",
  );
  check(
    equal(m.cgprice, p.price) &&
      equal(m.cgnum, p.ordernum) &&
      equal(m.goodsamount, p.goodsamount),
    "采购数量、单价或金额不一致",
  );
  const cents = scaled(m.goodsamount, 100);
  return {
    category,
    ref: m.cgmxid,
    number: m.cgdh,
    date: m.cgrq?.slice(0, 10) || "",
    supplier: m.SupplierName || "",
    name: m.cgcnname || m.CnName,
    color: m.cgcncolor || m.CnColor || "",
    spec: m.cgCnComposition || p.productspec || "",
    quantity: m.cgnum,
    unit: normalizeSourceUnit(p.qtyunit) || "",
    price: m.cgprice,
    cents,
    difference: difference(m, cents),
  };
}

export function calculate(e: Evidence, previous: Contract[] = []): Contract[] {
  check(
    (e.schema === 1 || e.schema === 2) && e.contracts.length,
    "没有可核算的合同",
  );
  const style = norm(e.contracts[0].order.GoodsDesc);
  const index = new Map(e.purchases.map((p) => [p.category + p.id, p]));
  check(index.size === e.purchases.length, "采购明细编号重复");
  const ids = new Set<string>(),
    bills = new Set<string>(),
    shipIds = new Set<string>(),
    used = new Set<string>();
  const contracts = e.contracts.map(
    ({ order: o, colors, materials, shipments: raw }) => {
      const id = o.id,
        number = bill(o.BillNo),
        factory = norm(o.InsideOrderNo);
      check(
        id &&
          number &&
          factory &&
          style &&
          norm(o.GoodsDesc) === style &&
          !bills.has(number) &&
          !ids.has(id),
      );
      ids.add(id);
      bills.add(number);
      const ordered = scaled(o.Num);
      check(o.QtyUnit === "件" && ordered > 0, "缺少有效订单件数");
      check(
        colors.length &&
          colors.every((r) => bill(r.BillNo) === number) &&
          colors.reduce((n, x) => n + scaled(x.SizeNum), 0) === ordered,
        "订单与色码合计不一致",
      );
      const exceptions: Exception[] = [];
      function flag(label: string, detail: string) {
        exceptions.push({ label, detail });
      }
      if (o.Status !== "生效")
        flag(
          "合同状态",
          (o.Status || "未标明") +
            (e.schema === 2 ? "，只计算采购口径" : "，已纳入核算"),
        );
      const shipments = raw
        .map((s) => {
          check(
            s.id &&
              !shipIds.has(s.id) &&
              s.billno &&
              bill(s.ExpContractNo) === number &&
              norm(s.insideorderno) === factory &&
              norm(s.GoodsNo) === style &&
              s.QtyUnit === "件",
            "出运明细重复、单位异常或归属不一致",
          );
          shipIds.add(s.id);
          if (!s.outdate) flag("缺出运日期", s.billno + "，已按登记数量计入");
          return {
            ref: s.id,
            number: s.billno,
            quantity: scaled(s.Num),
            date: s.outdate?.slice(0, 10) || "",
            registered: s.FDate?.slice(0, 10) || "",
            color: s.CnColor || "",
          };
        })
        .sort((a, b) => a.ref.localeCompare(b.ref));
      const shipped = integer(shipments.reduce((n, s) => n + s.quantity, 0));
      const broken = new Map<string, Row>();
      const purchases = new Map<string, Purchase>(),
        demands = new Map<string, Row>(),
        linked = new Set<string>();
      for (const m of materials) {
        check(
          m.id &&
            ["面料", "辅料"].includes(m.lx) &&
            m.ExpContractID === id &&
            bill(m.ExpContractNo) === number &&
            norm(m.insideorderno) === factory &&
            norm(m.styleno) === style,
        );
        const demand = m.lx + m.id;
        const old = demands.get(demand);
        check(
          !old || old.SupplyType === m.SupplyType,
          "同一需求存在多个供料方式",
        );
        demands.set(demand, m);
        const category = classification(m);
        const key = m.lx + m.cgmxid;
        const po = m.cgmxid ? index.get(key) : undefined;
        if (
          e.schema === 2 &&
          category === "自购面料" &&
          !matchesDocument(m, po) &&
          (m.cgmxid || m.cgid || m.cgdh || m.unlinkedPO)
        ) {
          check(!m.ckmxid, "采购关联异常，已出库面料缺少可核对的采购明细");
          broken.set(demand, m);
          continue;
        }
        if (!m.cgmxid) {
          check(!m.cgid && !m.cgdh && !m.goodsamount, "采购缺失明细编号");
          continue;
        }
        if (!category) continue;
        linked.add(demand);
        const line = extractPurchase(m, po, category, o);
        const seen = purchases.get(key);
        if (seen) {
          check(
            JSON.stringify(line) === JSON.stringify(seen),
            "同一采购明细出现冲突",
          );
          continue;
        }
        check(!used.has(key), "采购明细跨合同，需核实分摊");
        used.add(key);
        purchases.set(key, line);
        if (!line.unit) flag("缺采购单位", line.number + " · " + line.name);
        if (!line.cents)
          flag("零金额", line.number + " · " + category + " · " + line.name);
        if (line.difference)
          flag(
            "单据金额差异",
            line.number +
              " · " +
              line.name +
              "，单据比数量乘单价" +
              (line.difference > 0 ? "高" : "低") +
              (Math.abs(line.difference) / 100).toFixed(2) +
              " 元，采用单据金额",
          );
      }
      const missing: Category[] = [];
      for (const [k, m] of demands) {
        const category = classification(m);
        const item =
          [m.CnName, m.CnColor].filter(Boolean).join(" · ") +
          "（需求 " +
          m.id +
          "）";
        if (!category)
          flag((m.SupplyType || "未知供料") + m.lx + "未计入", item);
        else if (!linked.has(k) || broken.has(k)) {
          if (e.schema === 2 && category === "自购辅料") continue;
          missing.push(category);
          if (e.schema === 2 && category === "自购面料")
            exceptions.push(fabricWarning(broken.get(k) ?? m, item));
          else flag(category + "无采购", item);
        }
      }
      if (!materials.length) flag("缺物料明细", "没有可核算的面辅料");
      const contract: Contract = {
        id,
        number: o.BillNo,
        style: o.GoodsDesc,
        factory: o.InsideOrderNo,
        status: o.Status || "未标明",
        ordered,
        shipped,
        shipments,
        purchases: [...purchases.values()],
        exceptions,
        missing,
      };
      if (e.schema === 2) {
        if (o.factory?.trim()) contract.factoryName = o.factory.trim();
        return contract;
      }
      const prior = previous.find((c) => c.id === id);
      if (
        prior?.decision &&
        prior.number === contract.number &&
        prior.factory === contract.factory &&
        prior.style === contract.style &&
        prior.ordered === ordered &&
        JSON.stringify(prior.shipments) === JSON.stringify(shipments)
      )
        contract.decision = prior.decision;
      else if (prior?.decision?.confirmed)
        flag("短装确认失效", "订单或出运依据已变更，按最新数据重算");
      return contract;
    },
  );
  if (e.schema === 2) reconcile(e, contracts);
  return contracts;
}

export const measures = [...categories, "自购合计", "含客供合计"] as const;
export type Measure = (typeof measures)[number];
export function summarize(contracts: Contract[]) {
  const sum = (pick: (c: Contract) => number) =>
    integer(contracts.reduce((n, c) => n + pick(c), 0));
  const lines = contracts.flatMap((c) => c.purchases);
  function total(group: readonly Category[]) {
    const selected = lines.filter((p) => group.includes(p.category));
    return selected.length
      ? integer(selected.reduce((n, p) => n + p.cents, 0))
      : null;
  }
  const amounts: Record<Measure, number | null> = {
    自购面料: total(["自购面料"]),
    自购辅料: total(["自购辅料"]),
    客供辅料: total(["客供辅料"]),
    自购合计: total(["自购面料", "自购辅料"]),
    含客供合计: total(categories),
  };
  const labels = new Set(contracts.map((c) => basis(c).label));
  return {
    ordered: sum((c) => c.ordered),
    shipped: sum((c) => c.shipped),
    quantity: sum((c) => basis(c).quantity),
    amounts,
    basis: labels.size === 1 ? [...labels][0] : "分合同",
    missing: sum((c) => c.missing.length),
    warnings: sum((c) => warnings(c).length),
  };
}
export function byFactory(contracts: Contract[]) {
  const groups = new Map<string, Contract[]>();
  for (const c of contracts) {
    const key = norm(c.factory);
    groups.set(key, [...(groups.get(key) || []), c]);
  }
  return [...groups.values()].sort(([a], [b]) =>
    a.factory.localeCompare(b.factory, "zh-CN", { numeric: true }),
  );
}
