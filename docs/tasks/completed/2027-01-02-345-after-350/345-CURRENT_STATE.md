# 织序 Next · 成本核算回执与主线排单

2027-01-02 · main **54a8dfe2decb003f8dc5237bf5b0a5f8dee9bc31** · [PR #345](https://github.com/clearisok/zhixu-erp/pull/345) · [合并与 Next 部署授权](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8303644591) · [复测材料](tasks/active/issue335-cost.md)

主线包含 [#336 排单 R16](tasks/active/issue334-production-board.md) 及 0085、[#352 物料视图](tasks/active/issue351-material-views.md)、[#355 合同确认](tasks/active/issue353-contract-queue.md)、[#356 逐单物料](tasks/active/issue354-material-reconciliation.md)与 [#349 会话恢复](tasks/active/issue348-recovery.md)。保留[主线状态](tasks/completed/2027-01-02-345-after-336/main-CURRENT_STATE.md)。排单及物料视图暂未获准向 Next 发布，本轮不执行 0085 或修改数据库角色。

[#335](https://github.com/clearisok/zhixu-erp/issues/335) 候选分支按本人请求号登记同步和汇率保存，复核原会话后同事务提交报告和回执。网页按原编号查询。正常退服时停止个人会话恢复，等待在途核算与请求结束后关闭数据库连接池。原核算口径、权限、读取预算和历史保留。旧现场没有持久回执，无法据此恢复未提交结果。

本轮获准合并 [#345](https://github.com/clearisok/zhixu-erp/pull/345) 并仅发布核算修复。按线上实际版本构建，先检查[独占窗口、备份与回退](features/COST_TOOL.md#托管版回执与换版保护)，不发起真实采集。保留[原分支状态](tasks/completed/2027-01-02-345-after-336/345-CURRENT_STATE.md)。实际合并、发布和用户验收见 [#335](https://github.com/clearisok/zhixu-erp/issues/335)。
