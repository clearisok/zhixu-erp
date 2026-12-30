# 织序 Next · 报价中心 v3.5

[关联订单采用新版价格](../../../tasks/active/issue275/adopt-revision.md)按本单颜色与方案预览。议价行逐一选择后可确认整单。保留历史成交，未在真实订单执行。待本机模拟验收。

[版本与价格页逐方案确认](../../../tasks/active/issue275/per-plan-confirm.md)复用工作台确认弹窗。仅当前版可确认的方案显示入口。已确认方案、历史版本及只读账号均不显示。

[新报价版本待客户确认](../../../tasks/active/issue275/revision-confirmation.md)。核对两个编辑入口、刷新和返回定位，历史确认与原成交保留。

同合同可逐色匹配多个价格版本。[操作与核对](../../../tasks/active/issue275/color-plans.md)。整单勾选只决定跟进范围，报价改版按颜色保留各自的方案。待用户在模拟环境验收。

2026-12-29 · main **67667661787497482d7fc5a32dd9eab7acb0a4cc** · [#275 选择跟进订单与成本构成](../../../tasks/active/issue275/revision-orders.md) · [草稿 PR #276](https://github.com/clearisok/zhixu-erp/pull/276)

启用台账的经销报价按[基础资料、成本和报价](../../../tasks/active/issue275/entry-header.md)录入。成本页合并含加成估算和加成前构成。更新报价版本时默认勾选所有符合条件的关联订单，未选订单停在原版。保留实际采用价格与暂存快照。整版确认保护、调价留档和只读成本导出延续。

保留主线 [#289 开票记录与申请](../../../tasks/active/issue289-plan-records.md) 的 0081 和内网专用开关默认关闭，未发布的报价估算和订单跟进分别顺延至 0082、0083。保留 [#283 出运](../../../tasks/active/issue283-outbound.md)、[#286 核算](../../../tasks/active/issue286-invoice-plan.md) 和 [#284 内网读取](../../../features/NEXT_EDGE.md)。仅本机合成数据验证，未经用户验收、合入主线或部署。

主线 [#283 历史签收](../../../tasks/active/issue283-outbound.md) 保留归档出库与当前整票双重核验，原签收不改写。主线的独立发布范围不含本 PR。

主线 [#292 物料导出](../../../tasks/active/issue292-material-page-excel.md) 按筛选和排序导出全部匹配行，沿用原权限。

[前序报价](../../../tasks/completed/2026-12-29-quote-275-confirmation/prev-CURRENT_STATE.md) · [同步主线](../../../tasks/completed/2026-12-29-quote-275-confirmation/main-CURRENT_STATE.md)
