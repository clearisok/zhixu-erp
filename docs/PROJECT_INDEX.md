# 当前工程入口

2026-12-05：Junto正式Staging已完成直接维护迁移并成为唯一业务写入端；当前进入M5观察，禁止简单回切旧库。

1. [当前状态](CURRENT_STATE.md)、[当前恢复点](AI_HANDOFF.md)、[C完整实测](tasks/active/junto-stage-c-direct-20261204.md)、[Issue189](https://github.com/clearisok/zhixu-erp/issues/189)。
2. [运维源码](../ops/quote-trial/junto-stage-c)、[固定签名验证器](../ops/quote-trial/junto-stage-c/signed_update.py)、[固定入口](../ops/quote-trial/junto-stage-c/operator_entry.py)、[签名更新测试](../ops/quote-trial/junto-stage-c/test_signed_update.py)、[阶段B已接受恢复](tasks/active/junto-stage-b-20261203.md)、[阶段A](tasks/active/junto-stage-a-20261203.md)。
3. [运维入口](../ops/quote-trial/README.md)、[监督/恢复契约](ops/ainuoke-catalog-sync-supervisor.md)、[存储v2](tasks/active/issue174-storage-implementation.md)、[附件](features/ATTACHMENTS.md)、[工程整合](tasks/active/engineering-baseline-unification-20261202.md)、[PR178](tasks/active/pr178-staging-integration-20261127.md)、[PR184](tasks/active/quote-attachment-upload-fix-20261202.md)。
4. [业务规则](BUSINESS_RULES.md)、[决定D203](DECISION_LOG.md)、[发布守卫](features/RELEASE_BASELINE_GUARD.md)、[Git交付](tasks/active/git-delivery-resilience.md)、[产品流程](product-management/WORKFLOW.md)。
5. [切换前摘要原字节](tasks/completed/2026-12-05-before-junto-formal-cutover-summary)、[补充组修复前](tasks/completed/2026-12-04-before-sudo-group-repair)、[直接维护之前](tasks/completed/2026-12-04-before-direct-maintenance)、[旧围栏失败历史](tasks/active/junto-stage-c-root-firewall-preflight-20261204.md)、[旧C审批候选](tasks/active/junto-stage-c-approval-20261203.md)、[更早摘要](tasks/completed/2026-12-04-before-source-firewall-preflight)。

业务固定190e452d，工程main此前核实ab855176；不自动升级。旧端/演练数据保全，两端Worker停止、cleanup=false，T2艾诺科追平另批。临时源端sudo已撤销；私密备份/证据/签名私钥不进入Git。NETWORK_DEGRADED仅本地checkpoint；不触碰Production/DNS/Cloudflare，不改Issue174/PR176，不关闭Issue189。
