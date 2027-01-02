# 织序 Next · 成本核算与合同金额核对

2027-01-02 · main **ae6a0f6d4de2e338ad9b414a281687bae7191e86** · [PR #345](https://github.com/clearisok/zhixu-erp/pull/345) · [同步与冲突处理授权](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8298009984) · [复测材料](tasks/active/issue335-cost.md)

主线已合入 [#355 合同金额核对与统一确认](tasks/active/issue353-contract-queue.md)。扫描件与主单金额可比时才显示差额。复核只把差异单据加入当前批次，仍需本人确认，并按单据复查附件和回执。重连后旧确认失效。

保留 [#352 物料详情视图](tasks/active/issue351-material-views.md)。物料详情先列用户自建视图，末尾为「全部列」。本机选择有效时恢复，否则显示全部列。列数、个人配置、导出和单据事件不变。

此前已合入 [#356 逐单物料拆合与缺失隔离](tasks/active/issue354-material-reconciliation.md)。能唯一核实、单位相同且数量守恒的拆合按变更后明细计一次。缺行无法核实时，只保留受影响物料的上次有效值和时间。其余已核实的物料继续更新。保留 [#349 会话恢复](tasks/active/issue348-recovery.md)、[#347 上传时区](features/NEXT_EDGE.md)及既有的登录、补采和防重规则。各自发布与验收见[主线状态](tasks/completed/2027-01-02-345-after-355/main-CURRENT_STATE.md)。

[#335](https://github.com/clearisok/zhixu-erp/issues/335) 候选分支按本人请求号登记同步和汇率保存，复核原会话后同事务提交报告和回执。网页按原编号查询。正常退服时停止个人会话恢复，等待在途核算与请求结束后关闭数据库连接池。原核算口径、权限、读取预算和历史保留。旧现场没有持久回执，无法据此恢复未提交结果。

本轮仅同步 [#345](https://github.com/clearisok/zhixu-erp/pull/345) 和隔离复测。保留[上次状态](tasks/completed/2027-01-02-345-after-355/345-CURRENT_STATE.md)，不合入主线、不部署、不读取真实业务或发送附件。首发另需确认[独占窗口、备份与回退](features/COST_TOOL.md#托管版回执与换版保护)。
