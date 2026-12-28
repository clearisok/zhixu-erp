import assert from "node:assert/strict";
import test from "node:test";
import { toolbox, toolMatches } from "../features/toolbox/catalog.ts";

const all = toolbox.map(tool => ({...tool, state: "available"}));
const paths = (text, entries = all) => toolMatches(entries, text).map(hit => hit.path);

test("工具箱只按可见目录匹配，别名仅定位站内操作", () => {
  for (const query of ["发票上传", "合同上传", "上传合同", "发票  合同"])
    assert.deepEqual(paths(query), ["/toolbox?tool=upload"]);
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
