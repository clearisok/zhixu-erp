import assert from "node:assert/strict";
import test from "node:test";
import { toolbox, toolMatches } from "../features/toolbox/catalog.ts";

const all = toolbox.map(tool => ({...tool, state: "available"}));
const paths = (text, entries = all) => toolMatches(entries, text).map(hit => hit.path);

test("站内工具使用三个固定短路径，搜索仍先定位目录", () => {
  assert.deepEqual(toolbox.map(({ id, path }) => [id, path]), [
    ["upload", "/toolbox/upload"],
    ["plan", "/toolbox/plan"],
    ["review", "/toolbox/reconcile"],
  ]);
  for (const query of ["付款资料核对", "PP", "pp", "付款申请单", "收票对账"])
    assert.deepEqual(paths(query), ["/toolbox?tool=review"]);
  assert.deepEqual(paths("发票对账", all.map((entry) => ({ ...entry, site: true }))), ["/toolbox?tool=review"]);
});

test("工具箱只按可见目录匹配，别名仅定位站内操作", () => {
  for (const query of ["发票上传", "合同上传", "上传合同"])
    assert.deepEqual(paths(query), ["/toolbox?tool=upload"]);
  assert.deepEqual(paths("发票  合同"), ["/toolbox?tool=upload", "/toolbox?tool=review"]);
  assert.deepEqual(paths("发票  合同", all.slice(0, 1)), ["/toolbox?tool=upload"]);
  assert.deepEqual(paths("对账助手"), ["/toolbox?tool=plan", "/toolbox?tool=review"]);
  assert.deepEqual(paths("对账  收票后"), ["/toolbox?tool=review"]);
  assert.deepEqual(paths("开票需求"), ["/toolbox?tool=plan"]);
  assert.deepEqual(paths("开票", all.slice(0, 1)), []);
  assert.deepEqual(paths("  "), []);
  assert.deepEqual(paths("物料对账"), []);
});

test("同组新增目录项不需要添加搜索分支，定位不携带输入", () => {
  const extra = {...all[0], id: "sample", title: "示例工具", aliases: "演练"};
  assert.deepEqual(paths("演练", [...all, extra]), ["/toolbox?tool=sample"]);
  assert.deepEqual(paths("演练"), []);
});
