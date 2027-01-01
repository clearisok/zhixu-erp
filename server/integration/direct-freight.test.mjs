import { applyArrivals } from "../cargo/batch-arrivals.ts";
import { transitScope, transitTimes } from "../cargo/transit-times.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { projectFreight, invoiceNumber } from "../cargo/direct-freight.ts";
import {
  matchContracts,
  gpsOverview,
  gpsDetail,
  gpsShipment,
  gpsMaterials,
  verifyGpsPhases,
} from "../cargo/gps-view.ts";
import {
  shipmentMatches,
  compareShipments,
  shipmentTitle,
  shipmentFields,
  receipt,
} from "../../features/next-desk/gps-model.ts";
import { batches, evidence } from "../cargo/shipment-scope.ts";
import { digest } from "../cargo/demand-exceptions.ts";
import { materialsByTrack } from "../cargo/tracking-index.ts";
import { gpsSample, withShipmentLedger } from "./gps-fixture.mjs";

const data = (report, rows) => ({
  report,
  fields: Object.keys(rows[0]),
  rows: rows.map(Object.values),
});
function sample(dates = ["08", "08"], numbers = ["TEST-CX-A", "TEST-CX-B"]) {
  const contracts = [
    ["670", "DEMO-670", "TEST"],
    ["222", "DEMO-222", "DEMO"],
  ];
  const materials = dates.map((day, i) => ({
    ExpContractNo: contracts[i][1],
    id: i + 1,
    lx: "面料",
    CnName: "A",
    QtyUnit: "千克",
    TotalNum: 12,
    cgmxid: 4 + i,
    cgnum: 12,
    rkmxid: i + 1,
    rknum: 12,
    ckmxid: i + 1,
    ckdh: "OUT" + i,
    ckrq: "2026-12-" + day,
    OutStoreNum: 12,
    cymxid: i + 1,
    cydh: "SHIP" + i,
    cyrq: "2026-12-08",
    CYNum: 12,
    TransType: "Land quickly",
  }));
  const invoices = numbers.map((invoiceno, i) => ({
    ckbillno: "OUT" + i,
    cybillno: "SHIP" + i,
    lx: "面料",
    invoiceno,
  }));
  invoices.push({ ...invoices[0], invoiceno: "TEST-CX-B" });
  const declarations = data(
    "6086020",
    [...new Set([...numbers, "TEST-CX-B"])].map((InvoiceNo, i) => ({
      BillNo: "D" + i,
      InvoiceNo,
    })),
  );
  const archive = gpsSample();
  Object.assign(archive.orders[0].items[0].batches[0], {
    invoice: "TEST-CX-A",
    issue: "OUT0",
    dispatch: "SHIP0",
    arrived: "2026-12-19",
    review: false,
  });
  const make = (isolated, verified) =>
    verifyGpsPhases(
      projectFreight(
        {
          contracts,
          isolated,
          at: "2026-12-23T16:00:00Z",
          ...(verified === true
            ? withShipmentLedger(data("6087051", materials))
            : verified || { materials: data("6087051", materials) }),
          invoices: data("6087119", invoices),
          declarations,
        },
        archive,
      ),
    );
  const project = (isolated, verified = false) => {
    const s = make(isolated, verified),
      linked = matchContracts(
        s,
        contracts.map(([sourceId, contract]) => ({
          sourceId,
          contract,
          id: sourceId,
        })),
      );
    return { s, linked, groups: gpsOverview(s, linked).shipments };
  };
  return { project, materials, invoices, archive, declarations };
}
test("Transit calendar counts the latest date once and admits only isolated missing ETAs", () => {
  const data = sample(["09","10"]);
  const prior = data.archive.orders[0].items[0].batches[0];
  prior.arrived = null;
  function calendar({s,linked}=data.project(undefined, true)) {
    return transitScope(s,linked,"viewer",true,new Set(),Date.parse(s.capturedAt),true);
  }
  assert.deepEqual(calendar(data.project()).calendar.dates, {}); // no shipment ledger
  const {s,linked,groups:[g]} = data.project(undefined, true);
  assert.deepEqual(calendar().calendar.dates, {[g.id]:"2026-12-18"});
  assert.deepEqual(calendar({s,linked:linked.slice(0,1)}).calendar.dates,{});
  s.incompleteBatches = new Set([g.id]);
  assert.deepEqual(calendar({s,linked}).calendar.dates,{});
  data.materials[1].TransType = "Unknown";
  assert.deepEqual(calendar().calendar.dates,{[g.id]:null});
  prior.arrived = "2026-12-08";
  assert.deepEqual(calendar().calendar.dates,{});
  prior.arrived = null;
  data.materials[1].ckrq = null;
  assert.deepEqual(calendar().calendar.dates,{});
});

test("Only verified whole tickets with one original day, mode and receipt enter the medians", () => {
  function view(data,mutate,verified = true) {
    const {s,linked} = data.project(undefined, verified);
    mutate?.(s.orders.flatMap(o=>o.items.flatMap(i=>i.batches)));
    const scope = transitScope(s,linked,"viewer",true,new Set(),Date.parse(s.capturedAt),true);
    return transitTimes(scope).methods.reduce((n,row)=>n+row.count,0);
  }
  assert.equal(view(sample(["09","09"])),1);
  assert.equal(view(sample(["09","09"]), undefined, false), 0); // unverified recorded receipt
  assert.equal(view(sample(["09","09"]), lines => {
    for (const line of lines) line.arrived = line.issueDay;
  }),1);
  for (const invalid of [{issueDay:"2026-11-31",day:"2026-11-31"},{eta:"2026-12-32"},{qty:Infinity}])
    assert.equal(view(sample(["09","09"]), lines => {
      for (const line of lines) Object.assign(line, invalid);
    }),0);
  assert.equal(view(sample()),0); // pre-cutoff ETA
  assert.equal(view(sample(["09","10"])),0);
  for (const override of [{issueMode:"Sea"},{arrived:null},{arrived:"2026-12-01"},
    {arrived:"2026-12-22"},{arrivalSource:"manual"},{review:true},{mergeConflict:true},{undated:true}])
    assert.equal(view(sample(["09","09"]),b=>Object.assign(b[1],override)),0);
  for (const n of [0,1,9,10,11]) {
    const samples = new Map([["Sea",Array.from({length:n},(_,i)=>({
      id:String(i),departed:"2026-01-01",arrived:"2026-01-"+String(i+1).padStart(2,"0"),days:i,
    }))]]);
    const sea=transitTimes({samples,calendar:{revision:"test"},day:"2026-12-27"}).methods[0];
    assert.equal(sea.count,n);
    assert.equal(sea.median,n?(n-1)/2:null);
    assert.equal(sea.recentMedian,n>10?5.5:sea.median);
    assert.equal(sea.recent.length,Math.min(n,10));
  }
});

test("shipment names are distinct and bounded within the current contract scope", () => {
  const { project, materials } = sample();
  materials[0].CnName = "A";
  materials[1].CnName = "B";
  const { s, linked } = project();
  const names = () => gpsOverview(s, linked).shipments[0].materialPreview;
  assert.deepEqual(names(), { names: ["A", "B"], count: 2 });
  assert.deepEqual(gpsDetail(s, linked[0], false).shipments[0].materialPreview,
    { names: ["A"], count: 1 });
  assert.deepEqual(gpsDetail(s, linked[1], false).shipments[0].materialPreview,
    { names: ["B"], count: 1 });
  const items = linked[0].tracks[0].items;
  items.push(...[" C ", "D", " A ", ""].map(name => ({ ...items[0], name })));
  assert.deepEqual(names(), { names: ["A", "B"], count: 4 });
  assert.equal(gpsOverview({ ...s, direct: false }, linked).shipments[0].materialPreview, undefined);
});
test("same main number is atomic across orders, with preserved documents and one physical quantity", () => {
  const { project, materials, archive } = sample();
  materials[0].OutStoreNum = 5;
  materials.push({ ...materials[0], ckmxid: 3, OutStoreNum: 7 });
  const { groups, s, linked } = project();
  assert.equal(s.day, "2026-12-24");
  assert.equal(groups.length, 1);
  const [g] = groups;
  assert.deepEqual(g.invoices, ["TEST-CX"]);
  assert.deepEqual(g.originals, ["TEST-CX-A", "TEST-CX-B"]);
  assert.deepEqual(g.arrivals, ["2026-12-16"]);
  assert.equal(g.confirmed, 2);
  assert.equal(g.lines, 2);
  assert.equal(g.arrivalSource, "eta");
  assert.equal(archive.orders[0].items[0].batches[0].arrived, "2026-12-19");
  assert.equal(s.orders[0].items[0].purchase, 12);
  const detail = gpsShipment(s, linked.slice(0, 1), g.id);
  assert.equal(detail.lines.length, 1);
  assert.equal(detail.lines[0].batch.qty, 12);
  assert.match(receipt(detail.lines[0].batch), /按预计日补录/);
  assert.ok(shipmentMatches(g, new Map(), "test-cx-a"));
  assert.equal(gpsMaterials(s, linked, "all", "TEST-CX-A", 0, 20).total, 1);
  assert.equal(invoiceNumber("T-A-1"), "T-A-1");
  assert.equal(invoiceNumber("T-C"), "T-C");
});
test("latest date governs every scope, cutoff is exclusive, recorded dates carry forward", () => {
  for (const d of ["09", "10"]) {
    const { project, archive } = sample(["08", d]);
    const {
      s,
      linked,
      groups: [g],
    } = project();
    assert.deepEqual(g.eta, ["2026-12-" + (Number(d) + 8)]);
    assert.equal(g.arrivalSource, "recorded");
    assert.equal(g.confirmed, 2);
    assert.deepEqual(
      gpsShipment(s, linked.slice(0, 1), g.id).shipment.eta,
      g.eta,
    );
    archive.orders[0].items[0].batches[0].arrived = null;
    const clean = project().groups[0];
    assert.deepEqual(clean.arrivals, []);
    assert.equal(clean.confirmed, 0);
  }
});
test("different main numbers, missing invoice, and unknown lead never fabricate a receipt", () => {
  const { project, invoices } = sample(undefined, ["OTHER-CX-A", "TEST-CX-B"]);
  invoices.splice(1, 1);
  const { groups, s } = project();
  assert.deepEqual(groups.map((g) => g.unresolved).sort(), [
    "ambiguous",
    "pending",
  ]);
  assert.ok(
    groups.every(
      (g) => g.confirmed === 0 && ["待复核", "暂未报关"].includes(g.phase),
    ),
  );
  assert.equal(
    s.orders.flatMap((t) => t.items).reduce((n, d) => n + d.shipment, 0),
    24,
  );
  const part = sample();
  part.materials[1].TransType = "Unknown";
  part.archive.orders[0].items[0].batches[0].arrived = null;
  assert.equal(part.project().groups[0].phase, "待复核");
  partsIdentity();
});
test("Air adds six calendar days per issue before the invoice cutoff is applied", () => {
  const { materials, project, archive } = sample(["08", "10"]);
  materials[0].TransType = " Air ";
  materials[1].TransType = "air";
  const [group] = project().groups;
  assert.equal(group.mode, "Air");
  assert.deepEqual(group.eta, ["2026-12-16"]);
  assert.deepEqual(group.arrivals, group.eta);
  assert.equal(group.confirmed, 2);
  archive.orders[0].items[0].batches[0].arrived = null;
  materials[0].ckrq = "2026-12-11";
  assert.deepEqual(project().groups[0].eta, ["2026-12-17"]);
  assert.equal(project().groups[0].confirmed, 0);
  materials[0].ckrq = "2025-11-29";
  materials[1].ckrq = "2025-11-26";
  assert.deepEqual(project().groups[0].arrivals, ["2025-12-05"]);
});
function partsIdentity() {
  const { project, materials } = sample();
  materials[1].cymxid = materials[0].cymxid;
  assert.throws(project, /direct_shipment_identity/);
}

test("verify the full number before truncating CX and discard unknown candidates", () => {
  const p = sample(undefined, ["26DEMO-CX-A-1", "26DEMO-CX-A-2"]);
  p.invoices[2].invoiceno = "DEMO-CX-A-1";
  p.invoices.push({ ...p.invoices[0], invoiceno: "26DEMO-CX-A-2" });
  // The master contains TEST-CX-B but that cannot validate TEST-CX-A.
  p.invoices.push({ ...p.invoices[1], invoiceno: "TEST-CX-A" });
  p.declarations.rows.push(["D-new", null]);
  const {
    groups: [g],
    groups,
  } = p.project();
  assert.equal(groups.length, 1);
  assert.deepEqual(g.invoices, ["26DEMO-CX"]);
  assert.deepEqual(g.originals, ["26DEMO-CX-A-1", "26DEMO-CX-A-2"]);
  assert.equal(g.confirmed, 2);
  assert.ok(!shipmentMatches(g, new Map(), "TEST-CX"));
  assert.equal(invoiceNumber("CX-1-CX-ABC-2"), "CX-1-CX");
  assert.equal(invoiceNumber("快递123-1"), "快递123-1");
});
test("only a unique CX main number may resolve non-Express ambiguity", () => {
  const p = sample(undefined, ["补单-B", "TEST-CX-B"]);
  assert.equal(p.project().groups.length, 1);
  assert.deepEqual(p.project().groups[0].invoices, ["TEST-CX"]);
  p.invoices.push({ ...p.invoices[0], invoiceno: "OTHER-CX-A" });
  p.declarations.rows.push(["OTHER", "OTHER-CX-A"]);
  const g = p.project().groups.find((g) => g.unresolved);
  assert.equal(g.unresolved, "ambiguous");
  assert.equal(g.confirmed, 0);
  assert.equal(shipmentTitle(g), "跨票待核");
});
test("only multi-number Express groups by issue day, isolated from a real invoice with the same label", () => {
  const p = sample(undefined, ["快递1", "快递2"]);
  p.materials[0].TransType = "express";
  p.materials[1].TransType = "Express";
  p.invoices.push({ ...p.invoices[1], invoiceno: "快递1" });
  const [g] = p.project().groups;
  assert.equal(g.expressByDay, true);
  assert.equal(g.lines, 2);
  assert.equal(shipmentTitle(g), "快递2026-12-08");
  assert.deepEqual(g.arrivals, ["2026-12-12"]);
  assert.ok(shipmentMatches(g, new Map(), "快递1"));
  assert.equal(shipmentFields(g)[9], "按出库日归批");
  p.materials[1].ckrq = "2026-12-09";
  assert.equal(p.project().groups.length, 2);
  p.materials[1].ckrq = null;
  assert.equal(
    p.project().groups.find((x) => x.unresolved).unresolved,
    "ambiguous",
  );
  p.invoices.pop();
  p.invoices[1].invoiceno = "快递2026-12-08";
  p.declarations.rows.push(["DS", "快递2026-12-08"]);
  p.materials[1].ckrq = "2026-12-08";
  const both = p.project().groups;
  assert.equal(new Set(both.map((x) => x.id)).size, 2);
  assert.ok(
    both.every((x) => x.lines === 1 && shipmentTitle(x) === "快递2026-12-08"),
  );
});
test("unreported shipments stay separate, unconfirmed and searchable even with an invalid match", () => {
  const p = sample();
  p.materials[0].TransType = "EXPRESS";
  p.declarations.rows = [["D1", "UNRELATED"]];
  const { groups, s } = p.project();
  assert.deepEqual(
    groups.map(shipmentTitle).sort(),
    ["暂未报关", "未报关快递"].sort(),
  );
  for (const g of groups) {
    assert.equal(g.phase, shipmentTitle(g));
    assert.equal(g.confirmed, 0);
    assert.deepEqual(g.originals, []);
    assert.equal(g.invoices.length, 0);
    assert.equal(shipmentFields(g)[0], "");
    assert.ok(shipmentMatches(g, new Map(), g.phase));
  }
  assert.equal(
    s.orders.flatMap((o) => o.items).reduce((v, i) => v + i.shipment, 0),
    24,
  );
  p.declarations.rows.push(["D2", "TEST-CX-A"]);
  assert.ok(
    p
      .project()
      .groups.some((g) => g.invoices[0] === "TEST-CX" && !g.expressByDay),
  );
});
test("reject absent, empty, malformed and duplicate declaration identities", () => {
  for (const rows of [
    [],
    [["D", null]],
    [["", "X"]],
    [
      ["D", "X"],
      ["D", "Y"],
    ],
    [["D", 123]],
  ]) {
    const p = sample();
    p.declarations.rows = rows;
    assert.throws(p.project);
  }
  const p = sample();
  p.declarations.fields[1] = "Wrong";
  assert.throws(p.project);
});

test("Rows outside the catalog block signing a visible part of an invoice", () => {
  const { project, archive, materials } = sample(["10", "10"]);
  archive.orders[0].items[0].batches[0].arrived = null;
  materials[1].ExpContractNo = "MISSING";
  const {
    s,
    linked,
    groups: [group],
  } = project();
  assert.equal(group.lines, 1);
  assert.equal(
    applyArrivals(s, linked, [], "buyer")[group.id].reason,
    "合同范围待核",
  );
});

test("isolated orders cannot make a partial invoice appear received or signable", () => {
  for (const queried of [true, false]) {
    const { project, materials } = sample(["10", "10"]);
    if (!queried) materials.pop();
    const { s, linked, groups: [group] } = project(["DEMO-222"]);
    assert.equal(group.lines, 1);
    const [valid, isolated] = s.orders;
    assert.equal(isolated.failed, true);
    assert.equal(isolated.checkedAt, null);
    assert.equal(isolated.items.length, 0);
    assert.equal(valid.failed, false);
    assert.equal(valid.items[0].batches[0].arrived, null);
    assert.equal(applyArrivals(s, linked, [], "buyer")[group.id].reason, "合同范围待核");
    assert.throws(() => project(["UNKNOWN"]), /direct_contract_identity/);
  }
});

test("isolating an unrelated bill leaves a complete invoice signable", () => {
  const { project, materials, archive } = sample(["10", "10"], ["TEST-CX-A", "OTHER"]);
  archive.orders[0].items[0].batches[0].arrived = null;
  materials.pop();
  const missing = project(["DEMO-222"]);
  assert.match(applyArrivals(missing.s, missing.linked, [], "buyer")[missing.groups[0].id].reason, /依据/);
  const { s, linked, groups: [group] } = project(["DEMO-222"], true);
  assert.ok(applyArrivals(s, linked, [], "buyer")[group.id].signature);
  const lines = batches(s, linked, k => k === group.id).get(group.id);
  const saved = {group_key: group.id, fingerprint: evidence(lines).legacy(), arrived: "2026-12-21"};
  const options = applyArrivals(s, linked, [saved], "buyer");
  assert.match(options[group.id].reason, /历史/);
  assert.equal(gpsOverview(s, linked).shipments[0].phase, "待复核");
  assert.equal(gpsOverview(s, linked).shipments[0].confirmed, 0);
  assert.equal(s.orders[0].items[0].batches[0].review, false);
});

test("direct list and export prioritize follow-up across pages, with stable numeric ties", () => {
  const batch = (phase, id, date, day = "2026-12-18") => ({
    phase, id, day, invoices: [id], eta: date ? [date] : [],
    arrivals: phase === "全部到厂" && date ? [date] : [],
  });
  const rows = [
    batch("全部到厂", "old", "2026-11-20"),
    batch("全部到厂", "new", "2026-12-23"),
    batch("在途", "later", "2027-01-02"),
    batch("在途", "near", "2026-12-31"),
    batch("暂未报关", "absent", null, null),
    { ...batch("暂未报关", "a"), unassignedIssue: "OUT-10" },
    { ...batch("暂未报关", "b"), unassignedIssue: "OUT-2" },
    batch("今日预计", "today", "2026-12-26"),
    batch("逾期待核实", "INV-10", "2026-12-21"),
    batch("逾期待核实", "INV-2", "2026-12-21"),
    batch("逾期待核实", "first", "2026-12-20"),
  ];
  const expected = ["first", "INV-2", "INV-10", "today", "b", "a", "absent", "near", "later", "new", "old"];
  for (const input of [rows, [...rows].reverse()]) {
    assert.deepEqual([...input].sort(compareShipments).map(r => r.id), expected);
  }
  const fill = Array.from({length: 26}, (_, i) => batch("在途", "N" + (26-i), "2026-12-29"));
  const list = [...fill, ...rows].filter(r => r.phase !== "暂未报关").sort(compareShipments);
  const exported = list.map(shipmentFields);
  assert.deepEqual(exported.slice(24, 27).map(r => r[0]), ["N21", "N22", "N23"]);
  assert.equal(exported[0][0], "first");
  assert.equal(exported.at(-1)[0], "old");
});

test("a v2 receipt still matches its original identity, v3 also binds the warehouse detail IDs", () => {
  const { project, materials, archive } = sample(["10", "10"], ["TEST-CX-A", "OTHER"]);
  archive.orders[0].items[0].batches[0].arrived = null;
  materials.pop();
  const fresh = () => project(["DEMO-222"], true);
  const { s, linked, groups: [group] } = fresh();
  const lines = batches(s, linked, k => k === group.id).get(group.id);
  const [{ track, item, batch: b }] = lines;
  // Preserve the exact pre-upgrade JSON key order independently of the new serializer.
  const old = digest([{
    owner: "670", contract: "DEMO-670", sourceId: "670", item: item.id,
    line: b.id, issue: "OUT0", dispatch: "SHIP0", day: "2026-12-10",
    mode: b.issueMode, invoice: b.invoice, originals: b.originals, quantity: 12,
    identity: {
      version: 2, name: "A", kind: "面料", color: "", spec: "", unit: "千克",
      status: "生效", shipped: "2026-12-08",
    },
  }]);
  const current = evidence(lines);
  assert.equal(current.previous(), old);
  assert.equal(current.members[0].identity.version, 3);
  assert.equal(Object.hasOwn(current.members[0].identity, "status"), false);
  const signed = { group_key: group.id, fingerprint: old, arrived: "2026-12-21" };
  applyArrivals(s, linked, [signed]);
  assert.equal(linked[0].tracks[0].items[0].batches[0].arrived, signed.arrived);
  assert.equal(track.items[0].batches[0].arrived, null);
  const changed = fresh();
  changed.s.orders[0].items[0].color = "变更";
  assert.match(applyArrivals(changed.s, changed.linked, [signed], "buyer")[group.id].reason, /有变/);
  materials[0].ckmxid = 999;
  const reissued = fresh();
  const v3 = { ...signed, fingerprint: current.fingerprint };
  assert.match(applyArrivals(reissued.s, reissued.linked, [v3], "buyer")[group.id].reason, /有变/);
});

test("only an exact archived issuance can establish the missing v1 identity", async () => {
  const { validateArchivedReceipts } = await import("../local-edition/historical-arrivals.ts");
  const { projectMerges } = await import("../cargo/shipment-merges.ts");
  const { project, materials, archive } = sample(["10","10"], ["TEST-CX-A","OTHER"]);
  archive.orders[0].items[0].batches[0].arrived = null;
  materials.pop();
  const { s, linked, groups: [group] } = project(["DEMO-222"],true);
  const owners=linked.map(l=>({id:l.id,contract:l.contract,sourceId:l.tracks[0].sourceId}));
  const proof = evidence(batches(s, linked, k=>k===group.id).get(group.id));
  const saved = {group_key:group.id, fingerprint:proof.legacy(), capture:new Date(s.capturedAt),arrived:"2026-12-21"};
  assert.equal(validateArchivedReceipts(s,owners,[{...saved,capture:new Date(0)}]).size,0);
  assert.equal(validateArchivedReceipts(s,[],[saved]).size,0);
  // A missing or inconsistent ledger unit is not a mere difference in labels.
  for (const change of [{ unit: "" }, { unit: "米" }, { n: 11 }, { count: 0 }]) {
    const archived = project(["DEMO-222"], true).s;
    Object.assign(materialsByTrack.get(archived.orders[0])[0].b[0], change);
    assert.equal(validateArchivedReceipts(archived, owners, [saved]).size, 0);
  }
  s.arrivalProofs=validateArchivedReceipts(s,owners,[saved]);
  const {receipts} = projectMerges(s,owners,[{...saved,capture:undefined}],[]);
  assert.equal(projectMerges(s,owners,[{...saved,arrived:"2026-12-22"}],[]).receipts[0].fingerprint,proof.legacy());
  assert.equal(receipts[0].fingerprint,proof.fingerprint);
  assert.equal(saved.fingerprint,proof.legacy());
  applyArrivals(s,linked,receipts);
  assert.equal(linked[0].tracks[0].items[0].batches[0].arrived,saved.arrived);
  const changed=project(["DEMO-222"],true);
  changed.s.orders[0].items[0].name="changed";
  assert.match(applyArrivals(changed.s,changed.linked,receipts,"buyer")[group.id].reason,/有变/);
});

test("pinned v1 arrivals use actual warehouse evidence across approval and unit labels", async () => {
  const { validateArchivedReceipts } = await import("../local-edition/historical-arrivals.ts");
  const { shipmentView } = await import("../cargo/shipment-review.ts");
  const { coverage } = await import("../cargo/follow-coverage.ts");
  const { project, materials, archive } = sample(["10", "10"], ["TEST-CX-A", "OTHER"]);
  archive.orders[0].items[0].batches[0].arrived = null;
  materials.pop();
  const owners = [{ id: "670", sourceId: "670", contract: "DEMO-670" }];
  const current = (status, unit) => {
    const ledger = withShipmentLedger(data("6087051", materials));
    ledger.ledgers[6086930].rows[0].splice(-2, 2, unit, status);
    return project(["DEMO-222"], ledger).s;
  };
  const original = current("草拟", "米");
  const [key, lines] = [...batches(original, matchContracts(original, owners), () => true)][0];
  const saved = Object.freeze({
    group_key: key, fingerprint: evidence(lines).legacy(), arrived: "2026-12-21",
  });
  const pins = s => validateArchivedReceipts(s, owners, [{ ...saved, capture: new Date(original.capturedAt) }]);
  const view = (s, proofs, receipts = [saved]) => {
    s.arrivalProofs = proofs;
    const projected = shipmentView(s, owners, receipts, [], []);
    const linked = matchContracts(projected.snapshot, owners);
    applyArrivals(projected.snapshot, linked, projected.receipts);
    return { linked, row: gpsOverview(projected.snapshot, linked).shipments[0] };
  };
  for (const [status, unit] of [["草拟", "千克"], ["生效", "米"], ["", "米"], ["作废", "米"]]) {
    const proofs = pins(current(status, unit));
    assert.equal(proofs.size, 1);
    const { row, linked } = view(current("生效", unit), proofs);
    assert.deepEqual(shipmentFields(row).slice(7, 9), [saved.arrived, "全部到厂"]);
    assert.equal(row.arrivalSource, "manual");
    assert.equal(row.confirmed, row.lines);
    assert.equal(row.unitWarnings, unit === "米" ? 1 : 0);
    const lots = [];
    coverage(materialsByTrack.get(linked[0].tracks[0])[0], original.day, "", lots);
    assert.equal(lots[0].logged, unit === "千克");
    if (unit === "米") assert.equal(lots[0].reason, "单位待核");
  }
  const proofs = pins(original);
  assert.equal(view(current("草拟", "米"), proofs, []).row.confirmed, 0);
  assert.equal(pins(current("草拟", "")).size, 0);
  const mixed = current("草拟", "米");
  materialsByTrack.get(mixed.orders[0])[0].unitMixed = true;
  assert.equal(pins(mixed).size, 0);
  const missing = current("生效", "米");
  missing.incompleteBatches = new Set([key]);
  assert.equal(pins(missing).size, 0);
  assert.equal(view(current("草拟", "千克"), proofs).row.phase, "待复核");
  for (const delta of [
    { ckmxid: 999 }, { CnName: "另一物料" }, { OutStoreNum: 11 },
    { OutStoreNum: 13, CYNum: 13 }, { ckrq: "2026-12-11" },
  ]) {
    const before = { ...materials[0] };
    Object.assign(materials[0], delta);
    const { row } = view(current("草拟", "米"), proofs);
    assert.equal(row.confirmed, 0);
    assert.deepEqual(row.arrivals, []);
    if (delta.OutStoreNum) assert.equal(pins(current("草拟", "米")).size, 0);
    materials[0] = before;
  }
});

test("historical projection works with the app role's three receipt columns", async () => {
  const {historicalArrivals}=await import("../local-edition/historical-arrivals.ts");
  const granted = /^SELECT group_key, fingerprint, arrived::text FROM cargo_batch_arrivals$/;
  let reads=0,releases=0;
  const pool={connect:async()=>({
    query:async sql=>{
      if(sql.includes("cargo_batch_arrivals")){ assert.match(sql,granted);reads++ }
      return {rows:[]}
    },
    release:()=>{releases++}
  })};
  const feed={receiptPins:async()=>[[1,"stub",[]]],freight:{arrivalProof:async()=>{throw Error("missing")}}};
  assert.equal((await historicalArrivals(pool,feed,{})).size,0);
  assert.equal(reads,1);assert.equal(releases,1);
});
