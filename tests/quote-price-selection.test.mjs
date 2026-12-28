import assert from "node:assert/strict";
import test from "node:test";
import { boardRange, planState, priceLabel, priceSelection, toggleHistory, unitGap } from "../features/next-desk/board/price-selection.ts";
import { sourceKey } from "../features/quote-center/model/fx-ledger.ts";

function group(revisionId, priceVersionId, count) {
  const prefix = revisionId + "/" + priceVersionId;
  return {
    quoteId: "sample", revisionId, priceVersionId, current: revisionId === "now",
    revisionShortName: revisionId, shortName: "平纹",
    rows: Array.from({ length: count + 1 }, (_, i) => ({
      id: prefix + "/" + (count - i), confirmed: "0", startsOn: i === count ? null : "2026-10-01",
    })),
  };
}

test("a single plan displays zero to three adjustments with no redundant heading", () => {
  for (const count of [0, 1, 2, 3]) {
    const g = group("now", "base", count);
    const v = priceSelection([g]);
    assert.ok(v.compact);
    assert.equal(v.selected.rows.length, count + 1);
    assert.equal(v.row, g.rows[0]);
    assert.equal(priceLabel(g.rows.at(-1), g), count ? "原价" : "初报");
  }
});

test("multiple plans expand independently, collapse selects a visible price of that same plan", () => {
  const groups = [group("now", "a", 1), group("now", "b", 6), group("old", "a", 1)];
  let v = priceSelection(groups);
  assert.equal(v.display.length, 2);
  for (const entry of v.display) {
    assert.equal(entry.rows.length, 1);
    v = priceSelection(groups, toggleHistory(v, entry.key));
  }
  assert.deepEqual(v.display.map(g => g.rows.length), [2, 7]);
  v = priceSelection(groups, { ...v.state, rowId: "now/b/2", scrollTop: 91 });
  assert.equal(v.row.id, "now/b/2");
  const closed = priceSelection(groups, toggleHistory(v, sourceKey(groups[1])));
  assert.deepEqual(closed.display.map(g => g.rows.length), [2, 1]);
  assert.equal(closed.row.id, "now/b/6");
  assert.equal(closed.state.scrollTop, 91);
  assert.equal(closed.disappeared, false);
  assert.deepEqual(Object.keys(closed.state).sort(), ["expanded", "planKey", "revisionId", "rowId", "scrollTop", "selectedKey"]);
});

test("filter and return distinguish identical plan IDs in different revisions and reject unavailable rows", () => {
  const groups = ["a", "b", "c", "d", "e"].map(key => group("now", key, 0));
  const old = group("old", "a", 6);
  const pos = { revisionId: "", planKey: sourceKey(old), expanded: [sourceKey(old)], rowId: "old/a/2" };
  const v = priceSelection([...groups, old], pos);
  assert.equal(v.display.length, 1);
  assert.equal(v.row.id, "old/a/2");
  assert.equal(v.selected.group, old);
  const after = priceSelection(groups, v.state);
  assert.equal(after.state.planKey, "");
  assert.equal(after.disappeared, true);
  assert.equal(after.state.rowId, "");
  assert.equal(after.row.id, "now/a/0");
  assert.equal(priceLabel({ ...v.row, shortReason: "汇率回升" }, old), "汇率回升");
  assert.equal(priceLabel({ ...v.row, shortReason: null }, old), "未记录");
  assert.equal(priceLabel(v.row, old), "");
});

test("a new fourth adjustment while away does not hide the selection on return", () => {
  const original = priceSelection([group("now", "a", 3)], { rowId: "now/a/1" });
  const updated = priceSelection([group("now", "a", 4)], original.state);
  assert.equal(updated.disappeared, false);
  assert.equal(updated.row.id, "now/a/1");
  assert.equal(updated.selected.expanded, true);
  assert.equal(updated.selected.rows.length, 5);
});

test("board range prioritizes the current confirmed plans without mixing proposals, missing or unverifiable amounts", () => {
  assert.equal(boardRange([{price:"¥31.2",confirmed:"—"},{price:"¥32.0"}]), "¥31.20–¥32.00");
  assert.equal(boardRange([{confirmed:"¥0.00"},{price:"¥80.30"}]), "¥0.00");
  assert.equal(boardRange([{confirmed:"¥33.2"},{confirmed:"¥28.34"},{confirmed:"—"}]), "¥28.34–¥33.20");
  assert.equal(boardRange([{confirmed:"关联未核实"},{confirmed:"¥1.00"}]), "关联未核实");
  assert.equal(boardRange([{price:"—"}]), "—");
  assert.equal(boardRange(), "—");
});

test("plan state follows the latest confirmation and protects hidden values", () => {
  const g = group("now", "a", 0);
  assert.equal(planState(g), "confirmed");
  assert.equal(planState(g,true), "check");
  assert.equal(planState({...g, conflict:true}), "check");
  g.rows[0].confirmed = null;
  assert.equal(planState(g), "pending");
  delete g.rows[0].confirmed;
  assert.equal(planState(g), "hidden");
});

test("the gap is per piece, signed and never inferred from an incomplete cost", () => {
  assert.equal(unitGap("82.50",82.58), -0.08);
  assert.equal(unitGap("83.20",82.58), 0.62);
  assert.equal(unitGap("0",0), 0);
  assert.equal(unitGap("76.50",null), null);
  assert.equal(unitGap("",0), null);
  assert.equal(unitGap(undefined,0), null);
});
