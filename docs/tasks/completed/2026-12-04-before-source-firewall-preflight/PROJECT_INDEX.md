# 当前工程入口

2026-12-03；核实main **ab855176ee8721ed7e3e049a69850866b9be9269**；业务运行沿用190e。阶段B已接受；当前仅C审批准备，未冻结或切换，不恢复Worker/不开发v2.1 A。

1. [阶段C可执行Runbook/审批包](tasks/active/junto-stage-c-approval-20261203.md)、[准备脚本](../ops/quote-trial/junto-stage-c)、[当前状态](CURRENT_STATE.md)、[接力](AI_HANDOFF.md)、[Issue189](https://github.com/clearisok/zhixu-erp/issues/189)。
2. [阶段B恢复与验收](tasks/active/junto-stage-b-20261203.md)、[阶段A](tasks/active/junto-stage-a-20261203.md)、[运维入口](../ops/quote-trial/README.md)、[监督/恢复契约](ops/ainuoke-catalog-sync-supervisor.md)。
3. [存储v2](tasks/active/issue174-storage-implementation.md)、[附件](features/ATTACHMENTS.md)、[完整历史整合](tasks/active/engineering-baseline-unification-20261202.md)、[PR178保全](tasks/active/pr178-staging-integration-20261127.md)、[PR184修复](tasks/active/quote-attachment-upload-fix-20261202.md)。
4. [业务规则](BUSINESS_RULES.md)、[决定](DECISION_LOG.md)、[发布守卫](features/RELEASE_BASELINE_GUARD.md)、[Git交付](tasks/active/git-delivery-resilience.md)、[产品流程](product-management/WORKFLOW.md)。
5. [C之前摘要逐字原件](tasks/completed/2026-12-03-before-junto-stage-c-approval)、[B中间原件](tasks/completed/2026-12-03-before-junto-stage-b-acceptance)、[A之前原件](tasks/completed/2026-12-03-before-junto-stage-a)、[整合双侧历史](tasks/completed/2026-12-02-before-engineering-baseline)。

当前只允许只读核实/本地审批材料；正式源冻结/最终配对/全新目标/唯一writer开放待C授权。用户选择Tailscale首入口，公网及LAN域名另批；不使用含测试记录的B库切换。旧库/全部备份/fault保留、cleanup=false、不操作Production。NETWORK_DEGRADED与本地交付分开记录。

用户最终确认：本次只用Tailscale内部HTTPS；Cloudflare Tunnel配置/API/Token/DNS调整均为**NOT REQUIRED**，不再作为阻塞或请求密钥。原端通过维护隔离禁写；仍须另批阶段C正式执行。脚本033520ae的最终源码守卫PASS（13页面/68能力/0 UI改动），离线55/55；本次后续仅文档澄清。
