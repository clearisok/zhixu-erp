# 织序 Next · 报价中心分步录入与订单跟进

2026-12-29 · main **94ca53624d3292407037a9c67f379b9cc71d796a** · [#275 v3.4 选择跟进订单](tasks/active/issue275/revision-orders.md) · [v3.3 常驻页头与三页切换](tasks/active/issue275/entry-header.md) · [v3.2 分步录入与改版跟进](tasks/active/issue275/entry-flow.md) · [草稿 PR #276](https://github.com/clearisok/zhixu-erp/pull/276)

页头使用 QuotePageActions 和 QuoteEntryFlow。切页保留草稿，生效规则沿用分步复核。按「订单按 V2 计价」核对实际采用价。

从 [报价中心](features/QUOTE_CENTER.md)、[估算](features/ESTIMATE_COST.md) 与 [D275-V3.2](DECISION_LOG.md) 恢复。[v3.1](tasks/active/issue275/confirmation-lock.md) 已分开成本查看和编辑。91073a64 在 adc8a0f7 基础上验证新建、复制与恢复流程，两种加成独立，改版订单跟进新版并沿用原成交。原始确认凭据与历史成本不回填。

保留 [#283 出运核对](tasks/active/issue283-outbound.md)、[#286 开票](tasks/active/issue286-invoice-plan.md) 和 [#284 内网读取](features/NEXT_EDGE.md)。出运保留主线 0078，未发布的报价内估移至 0081。旧报价演练库保持隔离。无合入主线或部署授权。

[前序报价](tasks/completed/2026-12-29-quote-275-header/v32-AI_HANDOFF.md) · [同步主线](tasks/completed/2026-12-29-quote-275-header/main-AI_HANDOFF.md)
