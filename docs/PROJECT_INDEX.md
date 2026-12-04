> 2026-12-04最新恢复点：243bc896基础的签名更新器候选准备完成，Windows/Linux各103断言通过；源端非特权验签/完整白名单/不可变依赖/visudo候选PASS。新代码尚未root安装；原五服务/LAN正常、Worker停止/queued5/cleanup=false，无正式备份、目标或切换。用户已明确批准准备完毕后一次认证安装及门禁通过后续C；后续只用sudo -n。旧停止点与认证限制是历史，以下保留背景。

# 当前工程入口

2026-12-04；阶段B已接受，直接维护迁移已批准；最新尝试已中止并恢复旧端。当前禁止再次停写，阻塞是既有受限operator没有root修复写入动作，不是防火墙或Cloudflare。

1. [当前状态](CURRENT_STATE.md)、[当前恢复点](AI_HANDOFF.md)、[C直接维护实测](tasks/active/junto-stage-c-direct-20261204.md)、[运维源码](../ops/quote-trial/junto-stage-c)、[Issue189](https://github.com/clearisok/zhixu-erp/issues/189)。
2. [阶段B已接受恢复](tasks/active/junto-stage-b-20261203.md)、[阶段A](tasks/active/junto-stage-a-20261203.md)、[运维入口](../ops/quote-trial/README.md)、[监督/恢复契约](ops/ainuoke-catalog-sync-supervisor.md)。
3. [存储v2](tasks/active/issue174-storage-implementation.md)、[附件](features/ATTACHMENTS.md)、[工程整合](tasks/active/engineering-baseline-unification-20261202.md)、[PR178](tasks/active/pr178-staging-integration-20261127.md)、[PR184](tasks/active/quote-attachment-upload-fix-20261202.md)。
4. [业务规则](BUSINESS_RULES.md)、[决定D203](DECISION_LOG.md)、[发布守卫](features/RELEASE_BASELINE_GUARD.md)、[Git交付](tasks/active/git-delivery-resilience.md)、[产品流程](product-management/WORKFLOW.md)。
5. [此前摘要原字节](tasks/completed/2026-12-04-before-sudo-group-repair)、[直接维护之前](tasks/completed/2026-12-04-before-direct-maintenance)、[旧围栏失败（保留历史，不执行）](tasks/active/junto-stage-c-root-firewall-preflight-20261204.md)、[旧C审批候选](tasks/active/junto-stage-c-approval-20261203.md)、[更早摘要](tasks/completed/2026-12-04-before-source-firewall-preflight)。

main此前核实ab855176ee8721ed7e3e049a69850866b9be9269；固定业务190e452d，不自动升级。受限sudo已装，原端五服务/LAN正常并唯一writer；两端Worker停止、cleanup=false。修复候选本地86项通过，未安装到源端root目录；最新授权允许一次认证安装签名更新器与精确apply授权；不扩大通用root权限。Production/DNS/Cloudflare不动，不覆盖演练，旧数据/备份/fault完整保留。NETWORK_DEGRADED不重复push；不混入Issue174/PR176。
