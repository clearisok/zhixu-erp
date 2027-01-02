# 织序 Next · 成本核算与合同上传

2027-01-02 · main **c92caff17308eacd328d8a5668bdfb2b5a6ab998** · [PR #345](https://github.com/clearisok/zhixu-erp/pull/345) · [同步授权](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8298009984) · [复测材料](tasks/active/issue335-cost.md)

主线已包含 [#347 的上传时区修复](features/NEXT_EDGE.md)。内网读取端保留上海时区单文件只读挂载，发送前核对实际附件、本人确认和回执。保留 [#343 登录保护](tasks/active/issue342-login.md) 和 [#344 出运与领料补采隔离](tasks/active/issue309-domestic.md)，不启用补采。其他任务的上线、验收与授权见[主线原状态](tasks/completed/2027-01-02-345-after-347/main-CURRENT_STATE.md)。

[#335](https://github.com/clearisok/zhixu-erp/issues/335) 候选分支按本人请求号登记同步和汇率保存，复核原会话后同事务提交报告和回执。网页查询原编号，正常退服等待在途保存。原核算口径、权限、读取预算与历史保留。旧现场没有持久回执，无法据此恢复未提交结果。

本轮仅同步修复分支和隔离复测。保留[上次状态](tasks/completed/2027-01-02-345-after-347/345-CURRENT_STATE.md)，不合入主线、不部署、不读取真实业务或发送附件。首发另需确认[独占窗口、备份与回退](features/COST_TOOL.md#托管版回执与换版保护)。
