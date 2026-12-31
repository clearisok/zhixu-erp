# Next 采购入库差净数 · Refs #330

[现有功能改进 v1](https://github.com/clearisok/zhixu-erp/issues/330) · 2026-12-31 北京时间 20:32–20:33 · Codex 转录用户决定，来源为本次物料详情对话。

> 采购入库差的提现方式有问题，我需要一个数，不需要余多少，欠多少这种表达方式，请将两者相加

已说明 [W24](issue254-weaveops-ok.md) 原先欠余并列。用户看过「欠 10、余 3 显示 -7，单据明细和催料判断仍逐单保留」的对照后确认如下。

> 确认，列表、小计、合计和 Excel 都显示净数

干净分支 `fix/330-purchase-receipt-net` 起点和已核对的远端 main 均为 `96773d5bcf346ccc9d6b24c7f087faa8a5fd4726`。本次只改物料详情的采购入库差展示、排序和导出。未更改账户、业务数据、采集和权限。没有本轮合并、部署或验收授权。

## 复核

在隔离数据库用合成订单和本机 Chrome 打开物料追踪 → 物料详情 → 入库。截图来自当前改动，页脚标记为提交前的基线版本。

1. [逐单核对](issue330-images/purchase-orders.png)中，两单采购量分别为 60、25，净入库分别为 68、15。保留差额 8 和 -10。
2. [列表](issue330-images/list.png)中，采购入库差为 83 − 85 = -2。多余仓 1 计入实物 84，需求入库差仍为 3。可点开采购入库差查看两张采购单。排序以带符号净数为准。
3. IN-4 本款 12 行小计为 -91。[筛选合计](issue330-images/totals.png)中 48 行为 4,329 − 4,785 = -456。按原单位分列，保留待核和无采购单提示。
4. 切到全部 26 列，下载 Excel 回读全部 48 行，采购入库差单元格均为数值，合计 -456。正负相抵得 0 时仍是数字。未知不补零。

[计算和排序测试](../../../server/integration/next-quantities.test.mjs) · [Chrome 与 Excel 回读](../../../server/integration/next-ledger-viewport-ui.integration.test.mjs) · [改动范围](../../release/ui-changes/issue330-net-receipts.json)。本轮不修改需求入库差和按采购单催料的业务判断。

## 工程验证

实现提交 `202070dfa3b7d71b1ef6847671d587e29b1a17dc` 已核实远端一致。macOS、Node 24.24、Chrome 和隔离 PostgreSQL。类型检查、ESLint、默认和 Next 前端构建、服务端构建均通过。默认测试 1,168 项、发布回归 192 项、专项 47 项分别通过，无跳过，套件存在重叠。以主线 `96773d5bcf346ccc9d6b24c7f087faa8a5fd4726` 运行源码门禁通过，覆盖两个界面文件。

```sh
WEAVEOPS_DRILL_EVIDENCE=1 node --import tsx --test --test-concurrency=1 server/integration/{next-quantities.test,next-tracking-index.test,next-tracking.integration.test,next-follow-up.integration.test,next-field-groups.integration.test,next-group-scope.integration.test,material-field-groups.integration.test,next-ledger-viewport-ui.integration.test}.mjs
```
