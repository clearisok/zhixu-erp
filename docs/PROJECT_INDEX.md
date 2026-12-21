2026-12-21 · [本机版 v5](features/NEXT_DESK.md)在 feat/weaveops-next 的 3196 端口运行。六个工作区按订单关联报价试算、履约、采购、排单、物流和经营核算。本地台账无实时仓储同步，预估毛利不入账。见[本轮验证](tasks/active/next-flow-20261221.md)及[图文手册](../public/manual/index.html)。未部署或迁移。

2026-12-20 · [报价复核与产品建议](tasks/active/quote-review-20261220.md)已补充款式对比明细、列表与摘要排版、汇率事件历史及品牌选款流程。仅本地验收，不新增迁移。

## 报价工作台 · Junto 基线核对与本地实现

2026-12-20，`feat/quote-workspace-requests` 已完成[17 项本地开发与验证](tasks/active/quote-workspace-20261219.md)。Junto 源码与 `ab855176ee8721ed7e3e049a69850866b9be9269` 统一换行后一致。0068、0069 仅在隔离库验证，待人工验收，未发布或部署。下文保留此前记录。

# 当前工程入口

2026-12-06；本次核实main **ab855176ee8721ed7e3e049a69850866b9be9269**。当前任务：艾诺科可靠性修复（工程/隔离验证，禁止真实部署和恢复）。

1. [当前状态](CURRENT_STATE.md)、[接力](AI_HANDOFF.md)、[统一计划与检查点](tasks/active/ainuoke-reliability-20261206.md)、[Issue193](https://github.com/clearisok/zhixu-erp/issues/193)。
2. [新可靠性协议与只读审计](features/AINUOKE_SYNC_RELIABILITY.md)、[来源](features/AINUOKE_SERVER_SOURCE.md)、[IT物料](features/AINUOKE_IT_MATERIAL_SOURCE.md)、[同步审计](features/AINUOKE_SYNC_AUDIT.md)、[业务规则](BUSINESS_RULES.md)、[决定](DECISION_LOG.md)。
3. [发布守卫](features/RELEASE_BASELINE_GUARD.md)、[Git交付](tasks/active/git-delivery-resilience.md)、[产品流程](product-management/WORKFLOW.md)。
4. [Junto阶段A及旧部署恢复事实](tasks/active/junto-stage-a-20261203.md)、[监督恢复](ops/ainuoke-catalog-sync-supervisor.md)、[存储整改](tasks/active/issue174-storage-implementation.md)。
5. [此次开始前main摘要原件](tasks/completed/2026-12-06-before-ainuoke-reliability)、[历史整合](tasks/active/engineering-baseline-unification-20261202.md)。

本任务不修改Junto/Production，不部署、不恢复Worker或启用cleanup，不改原业务映射/计算/调度，不删除历史。实时接口验证只在独立会话和明确只读范围内执行。
