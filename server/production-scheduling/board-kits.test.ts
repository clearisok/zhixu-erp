import assert from "node:assert/strict";
import { test } from "node:test";
import { attachKits } from "../../features/production-scheduling/line-projection.ts";
import { describeKit, lotState, type KitLot, type KitContract } from "../../features/production-scheduling/line-kits.ts";
import type { Seed } from "../../features/production-scheduling/line-types.ts";
import { evaluate } from "../../features/production-scheduling/line-readiness.ts";
const asOf = "2026-12-30";
const lot: KitLot = {
  qty: 800,
  extra: 0,
  date: "2026-12-01",
  eta: "2026-12-11",
  arrived: "",
  origin: "eta",
  mode: "Land",
  undated: false,
  review: false,
  invoice: "",
};
const black = { name: "黑色", qty: 1000 };
const example: KitContract = {
  contract: "contract",
  qty: 1000,
  colors: [black],
  issue: "",
  materials: [
    {
      name: "平纹布",
      way: "自购",
      kind: "面料",
      color: "黑色",
      unit: "米",
      spec: "布",
      issue: "",
      need: 1050,
      bom: { net: 1, gross: 1.05, loss: 5, applicable: 1000, garment: "黑色" },
      demandState: "auto",
      outbound: 810,
      lots: [lot],
    },
  ],
};
const seed = { refs: [{ con: "contract", so: "s" }], j: 1, d: "A", c: "客户", color: "黑色", q: 1000, p: 250 } as Seed;
const evidence = (c: KitContract, r = seed) => attachKits([r], new Map([[c.contract, c]]), asOf)[0].kit;
const verdict = (c: KitContract) => evaluate(evidence(c), 250, 1000, undefined, false, "").kind;

test("预计日历史补录不算签收、不算在途，已确认签收另计", () => {
  const c = structuredClone(example);
  c.materials[0].lots.push({ ...lot, qty: 250, origin: "manual", arrived: "2026-12-23" });
  const m = describeKit(c, asOf)[0];
  assert.deepEqual([m.imputed, m.received, m.open, m.expired], [800, 250, 0, 0]);
  assert.equal(verdict(c), "review");
  assert.equal(lotState({ ...lot, origin: "", waiting: true }, asOf), "计划发运");
});
test("出库出运不叠加，取宽松上界不足净用时才明确净用差额", () => {
  assert.match(evidence(example).shortage, /净用差 190 米/);
  const c = structuredClone(example);
  c.materials[0].outbound = 1010;
  assert.equal(verdict(c), "review");
  c.materials[0].outbound = 810;
  c.materials[0].lots[0].extra = 300;
  assert.equal(verdict(c), "review");
});
test("分 PO 标签和同名需求分项不把整单重复算缺口", () => {
  const c = structuredClone(example);
  const label = { ...c.materials[0], name: "洗标", kind: "辅料", unit: "个", spec: "POA" };
  c.materials.push(label, { ...label, spec: "POB" });
  c.materials[0].lots = [{ ...lot, origin: "manual", arrived: "2026-12-21", qty: 1100 }];
  assert.equal(verdict(c), "review");
  assert.match(evidence(c).issue, /分配待核/);
});
test("无收发、数量不符或缺少单证不判定缺料", () => {
  const c = structuredClone(example);
  c.materials[0].lots = [];
  assert.equal(verdict(c), "review");
  assert.equal(evidence(example, { ...seed, q: 1010 }).shortage, "");
  c.materials[0].lots = [{ ...lot, review: true }];
  assert.equal(verdict(c), "review");
});
test("同合同总数相等时仍核对分色，正常拆批和未识别颜色不虚构差额", () => {
  const c = {
    ...example,
    colors: [
      { name: "822深灰色", qty: 600 },
      { name: "250白色", qty: 400 },
    ],
  };
  const kits = (a: number, b: number, color: string) =>
    attachKits(
      [
        { ...seed, q: a, color: "822色" },
        { ...seed, j: 2, q: b, color },
      ],
      new Map([[c.contract, c]]),
      asOf,
    );
  assert.match(kits(600, 400, "深灰色")[0].kit.allocation!, /多 400 件/);
  assert.ok(kits(600, 400, "白色").every((r) => !r.kit.allocation));
  assert.ok(kits(300, 300, "深灰色").every((r) => !r.kit.allocation));
  const unknown = kits(600, 500, "待定")[1].kit.allocation!;
  assert.match(unknown, /多 100 件/);
  assert.doesNotMatch(unknown, /白色 少|深灰色 多/);
});

import { projectKit } from "./line-kits.js";
import { allocationId, garmentBasis, type Material } from "../cargo/tracking-values.js";
import type { GpsTrack } from "../cargo/gps-source.js";
import { buildTrial } from "../../features/production-scheduling/line-batch.js";
import { factoryDate } from "../../features/production-scheduling/line-board-display.js";
import { workday } from "../../features/production-scheduling/planning-stock.js";
import type { Plan } from "../../features/production-scheduling/line-types.js";

test("到柬凭据、分色单耗与批量试排共用同一判断，历史预计日不能充当实收", () => {
  const today = factoryDate();
  const row: Seed = {
    ...seed,
    contract: "contract",
    colorPlan: { qty: 1000, parts: [black], shared: false },
    oid: "order",
    home: "empty",
    groupNo: 23,
    stock: { qty: "", next: "" },
    locked: false,
    gid: "",
    start: "",
    end: "",
    seq: 0,
    n: workday(today, 10),
  };
  const batches = [
    { id: "a", day: today, arrivalSource: "manual", arrived: today, qty: 750 },
    { id: "b", day: today, eta: workday(today, 3), qty: 250 },
  ];
  const track = { active: true, checkedAt: today, failed: false, items: [{ batches }] } as unknown as GpsTrack;
  const material = {
    name: "面料",
    kind: "面料",
    color: "黑色",
    unit: "米",
    spec: "",
    d: [{ way: "自购", [garmentBasis]: { colors: ["黑色"], pieces: 1000, loss: 0 } }],
    demand: { status: "auto", quantity: 1000 },
    garment: [{ color: "黑色", pieces: 1000, usage: 1 }],
    o: [{ n: 1000 }, { n: 250, domestic: true, sid: "" }],
    b: batches.map((b) => ({ [allocationId]: b.id, n: b.qty, unit: "米", count: true, outbound: "shipped", day: today })),
  } as unknown as Material;
  const current = () => projectKit(row, [track], () => [material]);
  const c = current();
  assert.equal(c.materials[0].outbound, 1000, "国内领料不计作到柬供料");
  assert.equal(c.materials[0].bom?.net, 1);
  const rows = attachKits([row], new Map([[c.contract, c]]), today);
  assert.equal(rows[0].kit.now, 750);
  assert.equal(evaluate(rows[0].kit, 250, 1000, undefined, false, "").kind, "ready");
  const plan: Plan = { groups: [{ groupNo: 23, home: "empty", name: "样板组" }], slots: [], urgent: [], next: 100, stocks: {} };
  const spec = { basis: "pending" as const, ids: [row.j], readyOnly: false };
  const result = buildTrial(plan, rows, spec);
  assert.equal(result.plan.slots[0].group, 23);
  assert.equal(result.plan.slots[0].q, 1000);
  batches[0].arrivalSource = "eta";
  const uncertain = attachKits([row], new Map([[c.contract, current()]]), today);
  assert.equal(uncertain[0].kit.now, 0);
  assert.equal(buildTrial(plan, uncertain, spec).plan.slots.length, 0);
  assert.equal(buildTrial(plan, uncertain, { ...spec, materialMode: "conditional" }).plan.slots.length, 1);
});
