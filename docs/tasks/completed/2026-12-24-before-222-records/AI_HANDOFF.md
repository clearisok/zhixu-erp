# 织序 Next · 物料需求确认 V5 · #226

2026-12-24 · main **143e1c96a5da268cd12363daf880fdd8382be89e** · [用户决定、验证和回退](../../../tasks/active/issue226-demand.md) · [V4 历史状态](../../../tasks/completed/2026-12-24-before-226-v5/CURRENT_STATE.md)

分支 feat/226-effective-demand。用户批准开发和验证。Next 当前发布记录为 #227 的 bb442f27，V5 尚未合并、部署或人工验收。沿用现有艾诺科直采，不写回来源。原核对入口保留。

[D226-V5](../../../DECISION_LOG.md) 适用于 Next 物料追踪。在有效订单下持续保存人工选择，申购依据变更后保留原值并提示复核。两项经用户核实的历史采购量只匹配原物料。跨合同、不同完整款号不联动。无法换算的物料保留原行。

恢复时核对 [Issue #226](https://github.com/clearisok/zhixu-erp/issues/226)、任务分支、远端 HEAD 及检查记录。[此前接力](../../../tasks/completed/2026-12-24-before-226-v5/AI_HANDOFF.md) 保留 V4 的历史证据。禁止将新副本初始化脚本用于在运行的 Next。保留 0071 及已确认历史。

工程版本 bfe98bf2cc3017a22263eb1eaf7dbe50bd9baf9d 已核实送达，发布证据绑定到该提交。隔离测试及构建见任务记录。下一步通过 PR 审查，部署与业务验收需另行记录。
