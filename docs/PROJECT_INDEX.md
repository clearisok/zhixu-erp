# 当前工程入口

2026-12-21 · [艾诺科 ERP 数据请求指南](AINUOKE_DATA_REQUESTS.md) 汇总合同、分色、物料、成衣出货和货款申请报表的请求与核对方法。调研基线 `ab855176ee8721ed7e3e049a69850866b9be9269`。

2026-12-03；Junto阶段A的实际远端main基线 **190e452deae52f264474308458f83a41d5fe2d6e**。仅本地适配候选，未部署，不恢复Worker，不开发v2.1订单隔离。

1. [当前状态](CURRENT_STATE.md)、[接力](AI_HANDOFF.md)、[Junto阶段A任务/准入与工程结果](tasks/active/junto-stage-a-20261203.md)、[Issue189](https://github.com/clearisok/zhixu-erp/issues/189)。
2. [运维入口与Junto约束](../ops/quote-trial/README.md)、[存储v2](tasks/active/issue174-storage-implementation.md)、[监督/恢复契约](ops/ainuoke-catalog-sync-supervisor.md)、[附件](features/ATTACHMENTS.md)。
3. [完整历史整合](tasks/active/engineering-baseline-unification-20261202.md)、[PR178保全](tasks/active/pr178-staging-integration-20261127.md)、[PR184修复](tasks/active/quote-attachment-upload-fix-20261202.md)。
4. [业务规则](BUSINESS_RULES.md)、[决定](DECISION_LOG.md)、[发布守卫](features/RELEASE_BASELINE_GUARD.md)、[Git交付](tasks/active/git-delivery-resilience.md)、[产品流程](product-management/WORKFLOW.md)。
5. [此次开始前main摘要原件](tasks/completed/2026-12-03-before-junto-stage-a)、[此前历史双侧摘要](tasks/completed/2026-12-02-before-engineering-baseline)。

阶段B隔离恢复与阶段C正式迁移分别等待批准；原Staging、旧库、全部备份/fault保留，cleanup=false，不操作Production。不把Junto的硬件基本信息或本地CI当作恢复/业务验收。
