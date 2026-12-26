# Next 出运批次 · Refs #252 · Refs #253

2026-12-26 上海时间。本次 Codex 对话审批卡，Codex 转录用户决定。开发并提交同一个 PR 评审，无合并或上线授权。不触及现网及其他分支。feat/252-shipment-merge 起点为已刷新核实的干净 origin/main 88c4dec6efb6e1f364c8f106a5f4f80c87c01bf2。

- [#253 v1-A 对照](https://github.com/clearisok/zhixu-erp/issues/253#issuecomment-8083919534) · [原决定](https://github.com/clearisok/zhixu-erp/issues/253#issuecomment-8083937546)。「批准 #253 v1-A，逾期 → 当日预计 → 暂未报关等待处理 → 在途 → 已到厂，开发并提交评审」。
- [#252 v1 预览](https://github.com/clearisok/zhixu-erp/issues/252#issuecomment-8083913886) · [原决定](https://github.com/clearisok/zhixu-erp/issues/252#issuecomment-8083937296)。「批准 #252 v1，归入已有发票，开发并提交评审」。仅暂未报关原组，已有发票核对后签入，保留到厂依据，不回写来源。

## 第一阶段 · 跟进优先

只排序筛选产生的副本，先排完整结果再分页。保留状态、快照业务日和已有导出列。Node 24.24.0 运行 node --import tsx --test server/integration/direct-freight.test.mjs 的 12 项以及 npm run typecheck 通过。涵盖重排、缺日期、同日不同编号、跨页和导出顺序。回退只需还原列表比较器及其调用。
