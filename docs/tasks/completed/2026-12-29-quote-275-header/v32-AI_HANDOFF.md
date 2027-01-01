# 织序 Next · 报价中心分步录入

2026-12-28 · main **199b7a2333965ce19cd95be8d1e367ffd08efb2e** · [#275 v3.2 分步录入与改版跟进](tasks/active/issue275/entry-flow.md) · [草稿 PR #276](https://github.com/clearisok/zhixu-erp/pull/276)

从 [报价中心](features/QUOTE_CENTER.md)、[估算](features/ESTIMATE_COST.md) 与 [D275-V3.2](DECISION_LOG.md) 恢复。[v3.1](tasks/active/issue275/confirmation-lock.md) 已分开成本查看和编辑。91073a64 在 adc8a0f7 基础上验证新建、复制与恢复流程，两种加成独立，改版订单跟进新版并沿用原成交。原始确认凭据与历史成本不回填。

仅同步主线到报价分支。保留 [#286 开票](tasks/active/issue286-invoice-plan.md) 和 [#284 内网读取](features/NEXT_EDGE.md)。0078 与 0080 独立验证，禁止在未授权环境应用。仍待本机人工验收，无合入主线或部署授权。

[原主线接力](tasks/completed/2026-12-28-quote-275-lock/main-AI_HANDOFF.md) · [原报价接力](tasks/completed/2026-12-28-quote-275-lock/quote-v3-AI_HANDOFF.md)
