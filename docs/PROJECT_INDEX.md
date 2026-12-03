# 当前工程入口

2026-12-03；正式main与实际Staging应用代码 **190e452deae52f264474308458f83a41d5fe2d6e**。PR188已按授权普通合并并部署，仅Worker保持原来源暂停；不因应用健康宣称同步恢复。

1. [当前状态](CURRENT_STATE.md)、[接力](AI_HANDOFF.md)、[PR188合并/新鲜备份/恢复/发布验收](tasks/active/pr188-staging-release-20261203.md)。
2. [完整历史整合、64提交与五冲突](tasks/active/engineering-baseline-unification-20261202.md)、[PR178保全](tasks/active/pr178-staging-integration-20261127.md)、[PR184附件修复](tasks/active/quote-attachment-upload-fix-20261202.md)。
3. [存储v2](tasks/active/issue174-storage-implementation.md)、[同步审计](features/AINUOKE_SYNC_AUDIT.md)、[监管与恢复契约](ops/ainuoke-catalog-sync-supervisor.md)、[附件](features/ATTACHMENTS.md)。
4. [业务规则](BUSINESS_RULES.md)、[决定](DECISION_LOG.md)、[发布守卫](features/RELEASE_BASELINE_GUARD.md)、[产品流程](product-management/WORKFLOW.md)、[Git交付](tasks/active/git-delivery-resilience.md)。
5. [此前状态逐字归档](tasks/completed/2026-12-03-before-pr188-staging-release)、[更早双侧原摘要](tasks/completed/2026-12-02-before-engineering-baseline)。

本轮不开发A、不恢复Worker/清pause、不改调度或清理、不操作Production。真实浏览器全量烟测仍有原成衣未连接/坏PNG两项限制，不冒称全部PASS。
