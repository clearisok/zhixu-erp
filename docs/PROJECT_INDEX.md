# 当前工程入口

2026-12-06；当前诊断main基线 **ab855176ee8721ed7e3e049a69850866b9be9269**。Junto正式业务仍190e452d，订单中心性能只读诊断，未实施优化或部署。

1. [当前状态](CURRENT_STATE.md)、[接力](AI_HANDOFF.md)、[订单性能实测/方案v1](tasks/active/order-center-performance-20261205.md)、[脱敏计时与执行计划](tasks/active/order-center-performance-20261205.evidence.json)、[Issue192](https://github.com/clearisok/zhixu-erp/issues/192)。
2. [订单中心](features/ORDER_CENTER.md)、[Server持久化](features/SALES_ORDER_PERSISTENCE.md)、[来源读取](features/AINUOKE_SERVER_SOURCE.md)、[登录](features/SERVER_LOGIN.md)、[权限](features/PERMISSIONS.md)。
3. Junto迁移/M5继续读[Issue189最新检查点](https://github.com/clearisok/zhixu-erp/issues/189#issuecomment-7433818433)、[Draft PR191](https://github.com/clearisok/zhixu-erp/pull/191)；本分支不修改其运维源码/观察计划。[阶段A历史](tasks/active/junto-stage-a-20261203.md)、[运维入口](../ops/quote-trial/README.md)、[监督/恢复契约](ops/ainuoke-catalog-sync-supervisor.md)。
4. [业务规则](BUSINESS_RULES.md)、[决定](DECISION_LOG.md)、[发布守卫](features/RELEASE_BASELINE_GUARD.md)、[Git交付](tasks/active/git-delivery-resilience.md)、[产品流程](product-management/WORKFLOW.md)。
5. [本轮前摘要原件](tasks/completed/2026-12-06-before-order-performance)、[12月3日前摘要](tasks/completed/2026-12-03-before-junto-stage-a)、[完整历史整合](tasks/active/engineering-baseline-unification-20261202.md)、[存储v2](tasks/active/issue174-storage-implementation.md)。

不启动Worker，不请求艾诺科，不改cleanup，不写业务数据，不执行migration/索引/配置，不升级正式190e，不改Production/DNS/Cloudflare，不影响M5。优化后数据与三场景各5次浏览器验收未完成，不用基础SQL计时冒充完整页面验收。
