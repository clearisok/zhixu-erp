# 织序 Next · 报价中心确认保护

2026-12-28 · main **199b7a2333965ce19cd95be8d1e367ffd08efb2e** · [#275 v3.1 用户决定与实测](tasks/active/issue275/confirmation-lock.md) · [草稿 PR #276](https://github.com/clearisok/zhixu-erp/pull/276)

从 [报价中心](features/QUOTE_CENTER.md)、[估算](features/ESTIMATE_COST.md) 与 [D275-V3.1](DECISION_LOG.md) 恢复。32511bf2 在原 v3 基础上分开成本查看和编辑。先验证首笔确认锁定兄弟方案、切换确认、更新修订和追加调价，再检查内部 Excel 与订单弹窗。原始确认凭据与历史成本不回填。

仅同步主线到报价分支。保留 [#286 开票](tasks/active/issue286-invoice-plan.md) 和 [#284 内网读取](features/NEXT_EDGE.md)。0078 与 0080 独立验证，禁止在未授权环境应用。仍待本机人工验收，无合入主线或部署授权。

[原主线接力](tasks/completed/2026-12-28-quote-275-lock/main-AI_HANDOFF.md) · [原报价接力](tasks/completed/2026-12-28-quote-275-lock/quote-v3-AI_HANDOFF.md)
