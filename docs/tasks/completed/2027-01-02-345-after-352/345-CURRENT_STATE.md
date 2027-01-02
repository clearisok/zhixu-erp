# 织序 Next · 成本核算与逐单物料

2027-01-02 · main **c8a6168f460c973108d1c5bacf983ab70b4f3233** · [PR #345](https://github.com/clearisok/zhixu-erp/pull/345) · [同步与冲突处理授权](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8298009984) · [复测材料](tasks/active/issue335-cost.md)

主线已合入 [#356 逐单物料拆合与缺失隔离](tasks/active/issue354-material-reconciliation.md)。能唯一核实、单位相同且数量守恒的拆合按变更后明细计一次。缺行无法核实时，只保留受影响物料的上次有效值和时间。其余已核实的物料继续更新。保留 [#349 会话恢复](tasks/active/issue348-recovery.md)、[#347 上传时区](features/NEXT_EDGE.md)及既有的登录、补采和防重规则。各自发布与验收见[主线状态](tasks/completed/2027-01-02-345-after-356/main-CURRENT_STATE.md)。

[#335](https://github.com/clearisok/zhixu-erp/issues/335) 候选分支按本人请求号登记同步和汇率保存，复核原会话后同事务提交报告和回执。网页按原编号查询。正常退服时停止个人会话恢复，等待在途核算与请求结束后关闭数据库连接池。原核算口径、权限、读取预算和历史保留。旧现场没有持久回执，无法据此恢复未提交结果。

本轮仅同步 [#345](https://github.com/clearisok/zhixu-erp/pull/345) 和隔离复测。保留[上次状态](tasks/completed/2027-01-02-345-after-356/345-CURRENT_STATE.md)，不合入主线、不部署、不读取真实业务或发送附件。首发另需确认[独占窗口、备份与回退](features/COST_TOOL.md#托管版回执与换版保护)。
