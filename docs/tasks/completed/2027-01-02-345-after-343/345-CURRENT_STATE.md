# 织序 Next · 成本核算、领料补采与合同附件防重

2027-01-02 · main **afecb4a7e952dbd6e615905f055862c541fbae02** · [PR #345](https://github.com/clearisok/zhixu-erp/pull/345) · [同步授权](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8298009984) · [复测材料](tasks/active/issue335-cost.md)

主线已含 [#344](tasks/active/issue309-domestic.md)。国内领料补采在原出运完整核实后按候选款号合批。可选证据不足时，可信原出运可独立发布，未证实的记录继续待核，补采仍默认关闭。[#340](tasks/active/issue326-batch-review.md) 保留实际附件核对、本人确认和回执校验。相关发布与验收记录见[主线原状态](tasks/completed/2027-01-02-345-after-344/main-CURRENT_STATE.md)。

[#335](https://github.com/clearisok/zhixu-erp/issues/335) 候选分支按本人请求号登记同步和汇率保存，复核原会话后同事务提交报告和回执。网页查询原编号，正常退服等待在途保存。原核算口径、权限、读取预算与历史保留。旧现场没有持久回执，无法据此恢复未提交结果。

本轮仅同步修复分支和隔离复测，保留[上次状态](tasks/completed/2027-01-02-345-after-344/345-CURRENT_STATE.md)。不合入主线、不部署、不启用补采或进行真实业务读取。首发另需确认[独占窗口、备份与回退](features/COST_TOOL.md#托管版回执与换版保护)。
