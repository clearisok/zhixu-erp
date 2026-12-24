import { test } from "node:test";
import assert from "node:assert/strict";
import {
  copyPreview,
  groupId,
  matchOrders,
  nameError,
} from "../features/next-desk/order-group-matching.ts";

const orders = [
  { id: "a", contract: "C-1", style: "P-01", factoryStyle: "F-1" },
  { id: "b", contract: "C-2", style: "P-01", factoryStyle: "F-2" },
  { id: "c", contract: "C-3", style: "P-02", factoryStyle: "P-02" },
];

test("order group paste matches exact identifiers, not prefixes, across three columns", () => {
  const input = " c-1\tC-1\r\nf-1，F-2,  p-02；C-;P-0  ";
  assert.deepEqual(matchOrders(orders, input, new Set()), {
    found: ["a", "b", "c"],
    existing: [],
    ambiguous: [],
    missing: ["C-", "P-0"],
  });
});

test("an existing member does not resolve a multi-order style to a single candidate", () => {
  assert.deepEqual(matchOrders(orders, "c-1 P-01 unknown", new Set(["a"])), {
    found: [],
    existing: ["C-1"],
    ambiguous: ["P-01（C-1、C-2）"],
    missing: ["UNKNOWN"],
  });
});

test("copy preview deduplicates within and across groups, preserving every source", () => {
  const groups = [
    { id: "1", name: "甲", ids: ["a", "b"] },
    { id: "2", name: "乙", ids: ["b", "c"] },
    { id: "3", name: "丙", ids: ["a"] },
  ];
  const original = structuredClone(groups);
  const members = new Set(["a"]);
  assert.deepEqual(copyPreview(groups, ["1", "2"], members), {
    additions: ["b", "c"],
    duplicates: 2,
    total: 3,
  });
  assert.deepEqual(groups, original);
  assert.deepEqual([...members], ["a"]);
});

test("group names are trimmed, compared in normalized case and counted by code point", () => {
  const check = (...names) => nameError(names.map((name, i) => ({ id: String(i), name, ids: [] })));
  assert.equal(check("  "), "请输入订单组名称");
  assert.equal(check(" ＳＳ ", "ss"), "订单组名称重复");
  assert.equal(check("  " + "🧵".repeat(40)), "");
  assert.match(check("🧵".repeat(41)), /40/);
  assert.match(check("a\x00b"), /无效/);
  assert.match(check("a\ud800"), /无效/);
  assert.equal(check(), "");
});

test("local HTTP sessions can create distinct version 4 group IDs", () => {
  const original = Object.getOwnPropertyDescriptor(crypto, "randomUUID");
  Object.defineProperty(crypto, "randomUUID", { value: undefined, configurable: true });
  try {
    const first = groupId();
    assert.match(first, /^[\da-f]{8}-(?:[\da-f]{4})-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
    assert.notEqual(groupId(), first);
  } finally {
    if (original) Object.defineProperty(crypto, "randomUUID", original);
    else delete crypto.randomUUID;
  }
});
