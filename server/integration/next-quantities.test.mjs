import assert from "node:assert/strict";
import { test } from "node:test";
import { trackingPage } from "../cargo/tracking-page.ts";
import { adviceExport, exportFields, trackingExport } from "../cargo/tracking-export.ts";
import { trackingTotals } from "../cargo/tracking-totals.ts";
import { purchaseReceipts, values } from "../cargo/tracking-values.ts";

const opt = { trim: false, extra: false, flat: true, page: 0, sort: -1, q: "", advice: false };
const day = "2026-12-26";
const purchase = (id, no, n, unit = "米") => ({ id, no, n, unit, supplier: "甲" });
const receipt = (id, buy, n, e = 0, unit = "米") => ({ id, no: "IN-" + id, buy, n, unit, e });
function sample(id = 1, changes = {}) {
  return {
    id: String(id), order: "o", contract: "示例", name: "斜纹布", kind: "面料",
    style: "AX-" + (id % 3), spec: "150", unit: "米", color: "深蓝", brand: "样品",
    d: [{ id: String(id), way: "自购", n: 841 }],
    demand: { quantity: 841, status: "confirmed" },
    ps: [purchase("p" + id, "PO" + id, 846)], i: [receipt("i" + id, "PO" + id, 843.4, 2)],
    o: [], b: [], incomplete: false, review: [], ...changes,
  };
}
const nums = (r, extra = false) => values(r, { ...opt, extra }, day);
test("Shipping advice exports every task on the material, including held and unmatched issues", () => {
  const r = sample(1, {
    b: [{ id: "held", n: 10, e: 1, unit: "米", mode: "陆运", outbound: "waiting",
      date: "2026-12-25", day: "", eta: "2027-01-04" }],
    o: [{ id: "out", sid: "", n: 3, e: 0 }],
  });
  const start = "2027-01-20";
  const data = trackingPage({ day }, [{ id: "o", tracks: [{ items: [1] }] }],
    { ...opt, advice: true }, [{ order: "o", start, color: null }], () => [r]);
  assert.equal(data.total, 1);
  assert.equal(data.adviceCount, 3);
  const items = [{ r, start: data.items[0].start }];
  const { rows, suffixes } = adviceExport(items, opt, day, data.canPlan);
  assert.deepEqual(rows.map(row => row.slice(4)), [
    [830.4, start, "2027-01-13", "建议 · 海运", day, "2027-01-13"],
    [10, start, "2027-01-13", "已提 · 陆运", "2026-12-25", "2027-01-04"],
    [3, start, "2027-01-13", "已出库待核", "—", "—"],
  ]);
  assert.deepEqual(suffixes, [2, 3, 4].map(row => ({ row, col: 5, text: "米" })));
  const hidden = adviceExport(items, { ...opt, extra: true }, day, false).rows;
  assert.deepEqual(hidden.map(row => row[4]), [831.4, 11, 3]);
  assert.deepEqual(hidden[0].slice(5), ["—", "—", "无排单权限", "—", "—"]);
  assert.deepEqual(hidden[1].slice(5), ["—", "—", "已提 · 陆运", "2026-12-25", "2027-01-04"]);
});

test("The same line can cover need and still be short against its PO. Physical quantity does not rewrite net balances", () => {
  const v = nums(sample());
  assert.deepEqual([v[11], v[22], v[23]], [2.4, -2.6, 845.4]);
  for (const [n, e, physical] of [[1238,30,1268], [1954,14.9,1968.9], [2168,12.6,2180.6]]) {
    const r = sample(1, { i: [receipt("i", "PO1", n, e)], o: [{ id: "a", n, e }] });
    for (const extra of [false, true]) {
      const f = nums(r, extra);
      assert.equal(f[10], n);
      assert.equal(f[23], physical);
      assert.equal(f[14], physical);
      assert.equal(f[17], 0);
      assert.equal(f[19], 0);
    }
  }
});
test("Each PO retains its own lines and returns while the displayed difference nets both signs", () => {
  const r = sample(1, {
    ps: [purchase("1","A",55), purchase("2","A",45), purchase("3","B",80)],
    i: [receipt("1","A",100,2), receipt("2","A",-10), receipt("3","B",85,4)],
  });
  const result = purchaseReceipts(r);
  assert.deepEqual(result.orders, [
    { no:"A", ordered:100, received:90, physical:92 },
    { no:"B", ordered:80, received:85, physical:89 },
  ]);
  assert.deepEqual([result.short, result.over, nums(r)[22]], [10, 5, -5]);
  const a = trackingTotals([{r}], opt, day).units[0].amounts;
  assert.deepEqual([a[22].short,a[22].over,a[22].known,a[22].sum], [10,5,1,-5]);
  assert.equal(a[23].sum,181);
});
test("PO net sorts and exports as a number, including cancellation, without netting units or pending rows", () => {
  const mixed = (id, a, b, unit = "米") => sample(id, {
    unit, ps: [purchase("1", "A", 20, unit), purchase("2", "B", 20, unit)],
    i: [receipt("1", "A", a, 6, unit), receipt("2", "B", b, 3, unit)],
  });
  const rows = [mixed(1, 17, 30), mixed(2, 10, 23), mixed(3, 16.8, 23.2), mixed(4, 17, 23.5)];
  const page = trackingPage({day}, [{id:"o",tracks:[{items:[1]}]}], {...opt,sort:22},null,()=>rows);
  assert.deepEqual(page.items.map(r => nums(r)[22]), [-7, 0, 0.5, 7]);
  const items = [...rows, mixed(5, 10, 22, "码"), sample(6, {ps:[],i:[]}),
    sample(7, {i:[receipt("1","not-matched",25)]})].map(r => ({r}));
  const [meters, yards] = trackingTotals(items, opt, day).units;
  const balance = meters.amounts[22];
  assert.deepEqual([balance.sum, balance.known, balance.pending, yards.amounts[22].sum], [0.5, 4, 1, -8]);
  const sheet = trackingExport(items, exportFields("name,purchaseBalance"), opt, day);
  assert.deepEqual(sheet.rows.map(row => row.at(-1)), [7, -7, 0, 0.5, -8, "无采购单", "待核"]);
});
test("Missing extra, unknown PO, ambiguous unit, void and absent purchase are distinct", () => {
  const noExtra = nums(sample(1,{ i:[receipt("p","PO1",841,null)] }));
  assert.deepEqual([noExtra[10],noExtra[11],noExtra[22],noExtra[23]], [841,0,-5,null]);
  assert.equal(nums(sample(1,{i:[]}))[22], -846);
  for (const props of [
    { i:[receipt("r","unknown",1)] }, { i:[receipt("r","PO1",1,0,"")] },
    { i:[receipt("r","PO1",-10)] }, { unitMixed:true }, { incomplete:true },
    { ps:[purchase("a","PO1",20,"码")] }, { ps:[] },
  ]) assert.equal(nums(sample(1,props))[22],null);
  const input = [
    sample(), sample(2,{demand:{status:"changed", issue:"待确认", quantity:998}}),
    sample(3,{unit:"码", i:[], ps:[]}), sample(4,{unit:""}), sample(5,{unitMixed:true}),
    sample(6,{i:[receipt("6","PO6",1,null)]}),
  ];
  const totals = trackingTotals(input.map((r)=>({r})), opt, day);
  assert.deepEqual([totals.count,totals.missingUnit,totals.units.length],[6,2,2]);
  const [m,yd] = totals.units;
  assert.equal(m.amounts[7].pending,1);
  assert.equal(m.amounts[7].sum,1682);
  assert.equal(m.amounts[23].pending,1);
  assert.equal(m.amounts[11].short,840);
  assert.equal(m.amounts[11].over,2.4);
  assert.equal(yd.amounts[22].known,0);
  assert.equal(yd.amounts[22].pending,0);
});
test("Totals use the complete scoped query before paging, per-style subtotals never re-enter the sum", () => {
  const rows = Array.from({length: 27}, (_,i) => sample(i+1));
  rows[26].demand.status = "overseas";
  rows[25].color = "白";
  rows[25].i[0].n = 800;
  const page = (params, project=()=>rows) => trackingPage({day},
    [{id:"o",tracks:[{items:[1]}]}], {...opt,...params},null,project);
  const a = page({}), b = page({page:1,sort:22});
  assert.equal(a.items.length,25);
  assert.equal(b.items.length,1);
  assert.equal(b.totals.count,26);
  assert.deepEqual(b.totals,a.totals);
  assert.equal(a.totals.units[0].amounts[10].sum,21885);
  assert.equal(a.totals.units[0].amounts[22].sum,-111);
  assert.equal(page({sort:23}).items[0].id,"26");
  assert.equal(page({overseas:true}).totals.count,27);
  assert.equal(page({q:"白"}).totals.count,1);
  assert.equal(page({review:true}).totals.count,0);
  const g = page({flat:false});
  assert.equal(Object.keys(g.subtotals).length,2);
  assert.equal(g.subtotals["AX-2"].count,9);
  assert.equal(g.subtotals["AX-2"].units[0].amounts[22].sum, 8 * -2.6 + (800 - 846));
  assert.deepEqual(g.totals,a.totals);
  assert.equal(page({},()=>undefined).totals,null);
  assert.equal(page({advice:true}).totals,null);
  assert.equal(page({},()=>[]).totals.count,0);
});

test("Continuous grouped material reads bound a large style while keeping complete headers, totals and stable order", () => {
  const groups = ["A","B"].map((contract, i) => ({
    id: contract, tracks: [{ items: [1], data: Array.from({ length: 31 }, (_, j) =>
      sample(i * 31 + j, { contract, order: contract, style: j === 30 ? "AX-1" : "AX-2" }),
    ) }],
  }));
  const query = (page, scroll, flat = false) => trackingPage({ day }, groups,
    { ...opt, page, flat, scroll }, null, t => t.data);
  const full = query(0, false);
  assert.equal(full.total, 2);
  assert.equal(full.items.length, 62);
  const parts = [0, 1, 2].map(page => query(page, true));
  assert.deepEqual(parts.map(r => r.items.length), [25, 25, 12]);
  assert.deepEqual(parts.flatMap(r => r.items), full.items);
  assert.equal(parts[0].total, 62);
  assert.deepEqual(parts[0].totals, full.totals);
  assert.equal(parts[1].totals, null);
  assert.deepEqual(parts[0].subtotals["AX-2"], full.subtotals["AX-2"]);
  assert.equal(parts[0].subtotals["AX-2"].count, 60);
  assert.deepEqual(parts[0].headings["AX-2"].map(o => o.contract), ["A", "B"]);
  assert.deepEqual(parts[0].contracts, full.contracts);
  assert.deepEqual(parts[1].headings, {});
  assert.deepEqual(parts[2].subtotals["AX-1"], full.subtotals["AX-1"]);
  for (let i = 0; i < 3; i++) assert.deepEqual(query(i, true, true).items, query(i, false, true).items);
});
