# Next 出运批次物料明细 · Refs #242 · Refs #243

2026-12-25 上海时间。main 03c8d6c7837263493ac75c5a12eb166724d8cc61，新分支 feat/242-arrival-items，起始工作区干净。已验收旧版的 [Junto Next 部署记录](https://github.com/clearisok/zhixu-erp/pull/241#issuecomment-8055624099) 保留。下列两项仅开发并提交同一份评审，不含合并、部署、真实业务写入或新增采集。

## 方案与批准

- [#242 v1 线框和范围](https://github.com/clearisok/zhixu-erp/issues/242) · [决定](https://github.com/clearisok/zhixu-erp/issues/242#issuecomment-8055987219)。Codex 转录本次对话原话「批准 #242 v1，按预览逐行显示本批数量和单位，开发并提交评审。」原先常显合同号，改为点击合同数展开，主区域固定表头，逐行列款号、品名、颜色、数量和单位，日期、风险和整批操作保留。
- [#243 v1 列表对照](https://github.com/clearisok/zhixu-erp/issues/243) · [决定](https://github.com/clearisok/zhixu-erp/issues/243#issuecomment-8056062782)。Codex 转录本次对话原话「批准 #243 v1，和 #242 一起提交评审」。在关联合同后新增关联物料，前两种品名加总种数，限两行，点开看全部分配。单合同查看只列该合同。

## 确认到厂

[弹窗](../../../features/next-desk/batch-arrival.tsx) 使用[明细表](../../../features/next-desk/shipment-items.tsx)和现有 GPS 批次明细接口。确认不传 orderId，防止单合同视角遗漏整票。读取期间、失败、快照时间不符、合同集合或行数不一致、签名变化均不能提交。重试会重新读取。原 POST 仅提交批次、签名和日期，服务器继续按 D238 复核。

[真实 Chrome 回归](../../../server/integration/direct-freight-ui.integration.test.mjs) 用隔离 PostgreSQL 16 和合成数据，在 1440 及 390 像素验证 2 份合同 371 行，数量与单位逐行保留，合同展开、滚动固定表头、取消均正常。从单合同进入，模拟读取失败和重试返回旧快照，提交仍禁用。重新打开后验证日期限制和整批写入。运行方式沿用 [#237](issue237-next-ledger-focus.md)。实际业务验收待用户决定，回退只需还原应用，已登记事实不动。
