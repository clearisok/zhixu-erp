# 织序 Next · 成本核算与登录保护

2027-01-02 · main **4ecbfdbb3f5131225794f95832bf8d9ac76d48d9** · [PR #345](https://github.com/clearisok/zhixu-erp/pull/345) · [同步授权](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8298009984) · [复测材料](tasks/active/issue335-cost.md)

主线已含 [#343](tasks/active/issue342-login.md)。根网址按可信会话选择入口，登录前不显示工作台或操作指导，手册和图片需有效会话。保留 [#344](tasks/active/issue309-domestic.md) 原出运与领料补采隔离、[#340](tasks/active/issue326-batch-review.md) 实际附件防重及本人确认。补采仍默认关闭。部署与验收记录见[主线原状态](tasks/completed/2027-01-02-345-after-343/main-CURRENT_STATE.md)。

[#335](https://github.com/clearisok/zhixu-erp/issues/335) 候选分支按本人请求号登记同步和汇率保存，复核原会话后同事务提交报告和回执。网页查询原编号，正常退服等待在途保存。原核算口径、权限、读取预算与历史保留。旧现场没有持久回执，无法据此恢复未提交结果。

本轮仅同步修复分支和隔离复测。保留[上次状态](tasks/completed/2027-01-02-345-after-343/345-CURRENT_STATE.md)，不合入主线、不部署、不启用补采或进行真实业务读取。首发另需确认[独占窗口、备份与回退](features/COST_TOOL.md#托管版回执与换版保护)。
