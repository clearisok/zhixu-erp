# 当前工程入口

2026-12-06；本次核实main **ab855176ee8721ed7e3e049a69850866b9be9269**。当前任务：艾诺科可靠性修复（工程/隔离验证，禁止真实部署和恢复）。

1. [当前状态](CURRENT_STATE.md)、[接力](AI_HANDOFF.md)、[统一计划与检查点](tasks/active/ainuoke-reliability-20261206.md)、[Issue193](https://github.com/clearisok/zhixu-erp/issues/193)。
2. [新可靠性协议与只读审计](features/AINUOKE_SYNC_RELIABILITY.md)、[来源](features/AINUOKE_SERVER_SOURCE.md)、[IT物料](features/AINUOKE_IT_MATERIAL_SOURCE.md)、[同步审计](features/AINUOKE_SYNC_AUDIT.md)、[业务规则](BUSINESS_RULES.md)、[决定](DECISION_LOG.md)。
3. [发布守卫](features/RELEASE_BASELINE_GUARD.md)、[Git交付](tasks/active/git-delivery-resilience.md)、[产品流程](product-management/WORKFLOW.md)。
4. [Junto阶段A及旧部署恢复事实](tasks/active/junto-stage-a-20261203.md)、[监督恢复](ops/ainuoke-catalog-sync-supervisor.md)、[存储整改](tasks/active/issue174-storage-implementation.md)。
5. [此次开始前main摘要原件](tasks/completed/2026-12-06-before-ainuoke-reliability)、[历史整合](tasks/active/engineering-baseline-unification-20261202.md)。

本任务不修改Junto/Production，不部署、不恢复Worker或启用cleanup，不改原业务映射/计算/调度，不删除历史。实时接口验证只在独立会话和明确只读范围内执行。
