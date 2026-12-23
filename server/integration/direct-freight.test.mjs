import { test } from "node:test";
import assert from "node:assert/strict";
import { projectFreight, invoiceNumber } from "../cargo/direct-freight.ts";
import {
  matchContracts,
  gpsOverview,
  gpsShipment,
  gpsMaterials,
  verifyGpsPhases,
} from "../cargo/gps-view.ts";
import {
  shipmentMatches,
  receipt,
} from "../../features/next-desk/gps-model.ts";
import { gpsSample } from "./gps-fixture.mjs";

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
  const archive = gpsSample();
  Object.assign(archive.orders[0].items[0].batches[0], {
    invoice: "TEST-CX-A",
    issue: "OUT0",
    dispatch: "SHIP0",
    arrived: "2026-12-19",
    review: false,
  });
  const make = () =>
    verifyGpsPhases(
      projectFreight(
        {
          contracts,
          at: "2026-12-23T16:00:00Z",
          materials: data("6087051", materials),
          invoices: data("6087119", invoices),
        },
        archive,
      ),
    );
  const project = () => {
    const s = make(),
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
  return { project, materials, invoices, archive };
}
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
  const { project, invoices } = sample();
  invoices[0].invoiceno = "OTHER";
  invoices.splice(1, 1);
  const { groups, s } = project();
  assert.deepEqual(groups.map((g) => g.unresolved).sort(), [
    "ambiguous",
    "missing",
  ]);
  assert.ok(groups.every((g) => g.confirmed === 0 && g.phase === "待复核"));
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
