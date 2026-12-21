2026-12-21 · [本地版 v2](features/NEXT_DESK.md)在 feat/weaveops-next 的 3196 端口使用 BoardUI 报价、履约、排单与关账界面。Cargo-GPS 备料提示只读取本机手工台账，保留服务端计算。见[验证、边界及恢复](tasks/active/next-board-20261221.md)与[图文手册](../public/manual/index.html)。未部署或迁移。

2026-12-20 · [报价复核与产品建议](tasks/active/quote-review-20261220.md)已补充款式对比明细、列表与摘要排版、汇率事件历史及品牌选款流程。仅本地验收，不新增迁移。

## 报价工作台 · Junto 基线核对与本地实现

2026-12-20，`feat/quote-workspace-requests` 已完成[17 项本地开发与验证](tasks/active/quote-workspace-20261219.md)。Junto 源码与 `ab855176ee8721ed7e3e049a69850866b9be9269` 统一换行后一致。0068、0069 仅在隔离库验证，待人工验收，未发布或部署。下文保留此前记录。

# 当前工程入口

2026-12-03；Junto阶段A的实际远端main基线 **190e452deae52f264474308458f83a41d5fe2d6e**。仅本地适配候选，未部署，不恢复Worker，不开发v2.1订单隔离。

1. [当前状态](CURRENT_STATE.md)、[接力](AI_HANDOFF.md)、[Junto阶段A任务/准入与工程结果](tasks/active/junto-stage-a-20261203.md)、[Issue189](https://github.com/clearisok/zhixu-erp/issues/189)。
2. [运维入口与Junto约束](../ops/quote-trial/README.md)、[存储v2](tasks/active/issue174-storage-implementation.md)、[监督/恢复契约](ops/ainuoke-catalog-sync-supervisor.md)、[附件](features/ATTACHMENTS.md)。
3. [完整历史整合](tasks/active/engineering-baseline-unification-20261202.md)、[PR178保全](tasks/active/pr178-staging-integration-20261127.md)、[PR184修复](tasks/active/quote-attachment-upload-fix-20261202.md)。
4. [业务规则](BUSINESS_RULES.md)、[决定](DECISION_LOG.md)、[发布守卫](features/RELEASE_BASELINE_GUARD.md)、[Git交付](tasks/active/git-delivery-resilience.md)、[产品流程](product-management/WORKFLOW.md)。
5. [此次开始前main摘要原件](tasks/completed/2026-12-03-before-junto-stage-a)、[此前历史双侧摘要](tasks/completed/2026-12-02-before-engineering-baseline)。

阶段B隔离恢复与阶段C正式迁移分别等待批准；原Staging、旧库、全部备份/fault保留，cleanup=false，不操作Production。不把Junto的硬件基本信息或本地CI当作恢复/业务验收。
