# 织序 Next · 开票需求与手动上传

2026-12-31 · main **43a0fc44b539f2e423fcd7d910337cacbead383d** · [#289 双入口](../../../tasks/active/issue289-existing-pp.md) · [#315 合同和发票](../../../tasks/active/issue315-toolbox.md) · [整合授权](https://github.com/clearisok/zhixu-erp/issues/289#issuecomment-8247405228)

[主线 #318](https://github.com/clearisok/zhixu-erp/pull/318) 已合入。[#315 的独立发布记录](https://github.com/clearisok/zhixu-erp/issues/315#issuecomment-8247486744)核实同一基线已上线，仅为指定本人启用合同和发票手动上传。保留防重，不自动补传旧批次。收票对账建单仍关闭，真实单据回执待用户验收。开票需求按单独授权发布。

[PR #323](https://github.com/clearisok/zhixu-erp/pull/323) 仅同步主线及隔离复测。内网开票专用开关生效时，所有登录用户可选表格或本人草拟 PP。原单整单核平，经本人确认才更新并回查，不签发生成许可。上限设置仍限管理员。未验证真实 ERP 权限与单据。合并及上线另需授权。

[上阶段开票需求](../../../tasks/completed/2026-12-31-before-323-sync/289-CURRENT_STATE.md) · [主线手动上传](../../../tasks/completed/2026-12-31-before-323-sync/main-CURRENT_STATE.md)
