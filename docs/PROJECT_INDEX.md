# 当前工程入口

2026-12-06：Junto为唯一业务写入端，M5首日观察已汇总（保留19异常样本），48h和人工验收继续；禁止简单回切旧库。

1. [当前状态](CURRENT_STATE.md)、[当前恢复点](AI_HANDOFF.md)、[M5当前观察与恢复门禁](tasks/active/junto-m5-20261205.md)、[C完整实测](tasks/active/junto-stage-c-direct-20261204.md)、[Issue189](https://github.com/clearisok/zhixu-erp/issues/189)。
2. [运维源码](../ops/quote-trial/junto-stage-c)、[固定签名验证器](../ops/quote-trial/junto-stage-c/signed_update.py)、[固定入口](../ops/quote-trial/junto-stage-c/operator_entry.py)、[签名更新测试](../ops/quote-trial/junto-stage-c/test_signed_update.py)、[阶段B已接受恢复](tasks/active/junto-stage-b-20261203.md)、[阶段A](tasks/active/junto-stage-a-20261203.md)。
3. [运维入口](../ops/quote-trial/README.md)、[监督/恢复契约](ops/ainuoke-catalog-sync-supervisor.md)、[存储v2](tasks/active/issue174-storage-implementation.md)、[附件](features/ATTACHMENTS.md)、[工程整合](tasks/active/engineering-baseline-unification-20261202.md)、[PR178](tasks/active/pr178-staging-integration-20261127.md)、[PR184](tasks/active/quote-attachment-upload-fix-20261202.md)。
4. [业务规则](BUSINESS_RULES.md)、[决定D203](DECISION_LOG.md)、[发布守卫](features/RELEASE_BASELINE_GUARD.md)、[Git交付](tasks/active/git-delivery-resilience.md)、[产品流程](product-management/WORKFLOW.md)。
5. [切换前摘要原字节](tasks/completed/2026-12-05-before-junto-formal-cutover-summary)、[补充组修复前](tasks/completed/2026-12-04-before-sudo-group-repair)、[直接维护之前](tasks/completed/2026-12-04-before-direct-maintenance)、[旧围栏失败历史](tasks/active/junto-stage-c-root-firewall-preflight-20261204.md)、[旧C审批候选](tasks/active/junto-stage-c-approval-20261203.md)、[更早摘要](tasks/completed/2026-12-04-before-source-firewall-preflight)。

业务固定190e452d，工程main本轮fetch核实ab855176ee8721ed7e3e049a69850866b9be9269；不自动升级。M5双端每分钟只读采样、每小时汇总已启动，24h节点已满、48h窗口未结束；本轮新配对维护获批并在约97秒完成，新包已异机复制且完成独立恢复；人工业务验收待用户。旧端/演练数据保全，两端Worker停止、cleanup=false，T2艾诺科追平另批。临时源端sudo已撤销；私密备份/证据/签名私钥不进入Git。b9907a0ef3d5f5fbd62b0a11a28efad8bdc3c3fc已精确远端送达，PR191保持Draft；本次文档增量交付另行核实；不触碰Production/DNS/Cloudflare，不改Issue174/PR176，不关闭Issue189。[M5前摘要原字节](tasks/completed/2026-12-05-before-junto-m5)。

[24h更新前摘要原字节](tasks/completed/2026-12-06-before-m5-24h-summary)；首日统计及未知归因见M5任务，不能因时长到点宣布全部通过。
