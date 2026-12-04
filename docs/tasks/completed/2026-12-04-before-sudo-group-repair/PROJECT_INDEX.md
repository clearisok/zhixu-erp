# 当前工程入口

2026-12-04；阶段B已接受，用户已通过D203批准直接维护迁移；当前冻结前准备，尚未切换。旧网络围栏Runbook不执行。

工程基线main **ab855176ee8721ed7e3e049a69850866b9be9269**（此前已核实，本轮未重新获取）；业务镜像仍复用190e452deae52f264474308458f83a41d5fe2d6e，不随本地运维文档自动升级。

1. [直接维护执行记录](tasks/active/junto-stage-c-direct-20261204.md)、[root/iptables/同桥真实负例报告](tasks/active/junto-stage-c-root-firewall-preflight-20261204.md)、[当前状态](CURRENT_STATE.md)、[接力](AI_HANDOFF.md)、[原C审批候选（保留历史，停止执行）](tasks/active/junto-stage-c-approval-20261203.md)、[候选工具](../ops/quote-trial/junto-stage-c)。
2. [阶段B已接受恢复](tasks/active/junto-stage-b-20261203.md)、[阶段A](tasks/active/junto-stage-a-20261203.md)、[运维入口](../ops/quote-trial/README.md)、[Issue189](https://github.com/clearisok/zhixu-erp/issues/189)、[监督/恢复契约](ops/ainuoke-catalog-sync-supervisor.md)。
3. [存储v2](tasks/active/issue174-storage-implementation.md)、[附件](features/ATTACHMENTS.md)、[工程整合](tasks/active/engineering-baseline-unification-20261202.md)、[PR178](tasks/active/pr178-staging-integration-20261127.md)、[PR184](tasks/active/quote-attachment-upload-fix-20261202.md)。
4. [业务规则](BUSINESS_RULES.md)、[决定](DECISION_LOG.md)、[发布守卫](features/RELEASE_BASELINE_GUARD.md)、[Git交付](tasks/active/git-delivery-resilience.md)、[产品流程](product-management/WORKFLOW.md)。
5. [本轮前摘要逐字原件](tasks/completed/2026-12-04-before-source-firewall-preflight)、[C之前](tasks/completed/2026-12-03-before-junto-stage-c-approval)、[B中间](tasks/completed/2026-12-03-before-junto-stage-b-acceptance)、[A之前](tasks/completed/2026-12-03-before-junto-stage-a)、[工程整合历史](tasks/completed/2026-12-02-before-engineering-baseline)。

root认证及真实SSH PASS；现有同桥围栏FAIL；真实回滚UNKNOWN。主机防火墙配置未变，临时资源已清理，70项离线断言通过。本地改动未部署，源仍唯一writer，Worker停止、cleanup=false，不操作Production。Cloudflare NOT REQUIRED；NETWORK_DEGRADED不重复push。D203已批准不使用网络围栏直接维护，使用方已通知；待受控root认证后执行停写与最新配对。旧围栏失败记录继续保留。
