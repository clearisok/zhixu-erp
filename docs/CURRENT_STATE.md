# 织序 Next · 成本核算与本人会话恢复

2027-01-02 · main **1728959f396ab442df32af9f2e438147b75785d0** · [PR #345](https://github.com/clearisok/zhixu-erp/pull/345) · [同步与冲突处理授权](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8300203670) · [复测材料](tasks/active/issue335-cost.md)

主线已整合 [#349 本人会话恢复](tasks/active/issue348-recovery.md)。仅在原有个人通道、启用自动登录且站内会话有效的条件下恢复，旧确认失效后仍需本人核对。保留 [#347 上传时区](features/NEXT_EDGE.md)、[#343 登录保护](tasks/active/issue342-login.md)、[#344 补采隔离](tasks/active/issue309-domestic.md)和 [#340 附件防重](tasks/active/issue326-batch-review.md)。各自的发布与验收见[主线状态](tasks/completed/2027-01-02-345-after-349/main-CURRENT_STATE.md)。

[#335](https://github.com/clearisok/zhixu-erp/issues/335) 候选分支按本人请求号登记同步和汇率保存，复核原会话后同事务提交报告和回执。网页按原编号查询。正常退服时停止个人会话恢复，等待在途核算与请求结束后关闭数据库连接池。原核算口径、权限、读取预算和历史保留。旧现场没有持久回执，无法据此恢复未提交结果。

本轮仅同步 [#345](https://github.com/clearisok/zhixu-erp/pull/345) 和隔离复测。保留[上次状态](tasks/completed/2027-01-02-345-after-349/345-CURRENT_STATE.md)，不合入主线、不部署、不读取真实业务或发送附件。首发另需确认[独占窗口、备份与回退](features/COST_TOOL.md#托管版回执与换版保护)。
