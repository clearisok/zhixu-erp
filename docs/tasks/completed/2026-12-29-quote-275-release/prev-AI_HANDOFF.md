# 织序 Next · 报价中心 v3.5

[逐色采用新版](../../../tasks/active/issue275/adopt-revision.md)从报价版本页、follow-up-adoption 与 color-commercial 恢复。重点核对价格确认与订单采用分离、议价选择、陈旧预览拦截和历史版本保留。仅本机模拟验收，未合并、未部署。

[逐方案确认](../../../tasks/active/issue275/per-plan-confirm.md)从 fx-ledger/overview 和工作台 price-actions 恢复。用 next-quote-color-ui 核对部分确认、取消、历史修订、只读权限与原成交价保留。

[新报价版本待客户确认](../../../tasks/active/issue275/revision-confirmation.md)。核对两个编辑入口、刷新和返回定位，历史确认与原成交保留。

2026-12-29 · [#275 同合同逐色匹配](../../../tasks/active/issue275/color-plans.md)。从 order-business-source-button、revision-orders 与 quote-orders 恢复。验证两个颜色采用不同方案、暂存、取消整单跟进和保留原成交。演示通过独立测试样例添加，通用种子和库结构不变。

2026-12-29 · main **67667661787497482d7fc5a32dd9eab7acb0a4cc** · [#275 选择跟进订单与成本构成](../../../tasks/active/issue275/revision-orders.md) · [草稿 PR #276](https://github.com/clearisok/zhixu-erp/pull/276)

启用台账的经销报价按[基础资料、成本和报价](../../../tasks/active/issue275/entry-header.md)录入。成本页合并含加成估算和加成前构成。更新报价版本时默认勾选所有符合条件的关联订单，未选订单停在原版。保留实际采用价格与暂存快照。整版确认保护、调价留档和只读成本导出延续。

[报价](../../../features/QUOTE_CENTER.md) · [内估](../../../features/ESTIMATE_COST.md) · [决策](../../../DECISION_LOG.md)。从 revision-manager-modal、revision-orders、quote-lineage 恢复，校验选中与全不选、连续改版和原成交保护。旧模拟库保持隔离，禁止直接套用新脚本。

保留主线 [#289 开票记录与申请](../../../tasks/active/issue289-plan-records.md) 的 0081 和内网专用开关默认关闭，未发布的报价估算和订单跟进分别顺延至 0082、0083。保留 [#283 出运](../../../tasks/active/issue283-outbound.md)、[#286 核算](../../../tasks/active/issue286-invoice-plan.md) 和 [#284 内网读取](../../../features/NEXT_EDGE.md)。仅本机合成数据验证，未经用户验收、合入主线或部署。

主线 [#283 历史签收](../../../tasks/active/issue283-outbound.md) 保留归档出库与当前整票双重核验，原签收不改写。主线的独立发布范围不含本 PR。

主线 [#292 物料导出](../../../tasks/active/issue292-material-page-excel.md) 按筛选和排序导出全部匹配行，沿用原权限。

[前序报价](../../../tasks/completed/2026-12-29-quote-275-confirmation/prev-AI_HANDOFF.md) · [同步主线](../../../tasks/completed/2026-12-29-quote-275-confirmation/main-AI_HANDOFF.md)
