# 织序 Next · 首次建单保存与回查

2026-12-30 · main **79ced2a95990bfb4aeb9077ef556b0b69c08f6ae** · [#289 v2.6 首次建单保存与回查](../../../tasks/active/issue289-first-save.md) · [授权](https://github.com/clearisok/zhixu-erp/issues/289#issuecomment-8215900620)

[#319 已上线](https://github.com/clearisok/zhixu-erp/issues/289#issuecomment-8215763938)。本次修复只让付款申请明细的报关金额匹配原值或按两位小数四舍五入后的值。开票上限和待应付仍按原值核对。本人明确确认的新申请才可保存电汇与分摊，自动回读核实。已有回执和占用不变。

隔离验证通过。CI 全通过后按授权合并，备份并演练恢复，排空后更新内网个人执行服务、Next 个人服务及应用。只对原单人名单开放，不拿真实单据试写。实际新单验收待本人后续办理。[上阶段](../../../tasks/completed/2026-12-30-before-289-first-save/CURRENT_STATE.md)
