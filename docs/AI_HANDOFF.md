# 织序 Next · 开票需求与手动上传

2026-12-31 · main **43a0fc44b539f2e423fcd7d910337cacbead383d** · [#289 双入口](tasks/active/issue289-existing-pp.md) · [#315 合同和发票](tasks/active/issue315-toolbox.md) · [整合授权](https://github.com/clearisok/zhixu-erp/issues/289#issuecomment-8247405228)

[主线 #318](https://github.com/clearisok/zhixu-erp/pull/318) 已合入，保留本人手动确认与防重，不自动补传旧批次。上传、收票对账、开票需求分别授权。正式站进度见 [#315](https://github.com/clearisok/zhixu-erp/issues/315)。

[PR #323](https://github.com/clearisok/zhixu-erp/pull/323) 仅同步主线及隔离复测。内网开票专用开关生效时，所有登录用户可选表格或本人草拟 PP。原单整单核平，经本人确认才更新并回查，不签发生成许可。上限设置仍限管理员。未验证真实 ERP 权限与单据。合并及上线另需授权。

从 `feat/module-289` 的 `296d92f140b2113a84af4b95761c2f7f45f58c24` 整合。按[本机验收说明](tasks/active/issue289-existing-pp.md#隔离验收)只使用合成资料，核对两侧权限和浏览器回执。

[上阶段开票需求](tasks/completed/2026-12-31-before-323-sync/289-AI_HANDOFF.md) · [主线手动上传](tasks/completed/2026-12-31-before-323-sync/main-AI_HANDOFF.md)
