# 织序 Next · 合同附件防重与侧栏切换

2027-01-01 · main **d53734b2cf7525d6cdc9068258cfd668f0af7c38** · [PR #340](https://github.com/clearisok/zhixu-erp/pull/340) · [#326 v1.3 授权](https://github.com/clearisok/zhixu-erp/issues/326#issuecomment-8284523259) · [合同附件复核](tasks/active/issue326-batch-review.md) · [#338 导航](tasks/active/issue338-navigation.md)

原绑定 `feat/module-326` 从干净的 `ce9c00db90a1ee7be1ca595663590589c1b10550` 整合上述主线。保留 [#339 的侧栏保护](tasks/active/issue338-navigation.md)、[已上传发票选票](tasks/active/issue315-toolbox.md)和本人独立授权。冲突只涉及三份共享文档。

默认构建、普通 Server 的导航连续性和 Next 的侧栏与工具箱复测按顺序进行，避免共用构建目录。使用隔离数据库、浏览器、合成原件与模拟上游，检查本人手动确认、面辅料合同防重、会话变化、附件再现及读回。

CI 全部通过后合并，再核实现场是否有其他发布，备份并验证恢复路径。配套核对网站、个人服务、内网执行端。以 [v1.3](features/NEXT_EDGE.md) 为准，取消原单例外及临时文件，所有面辅料合同统一核实完整清单。只读复核，不代替用户确认或上传。发布证据回链 [#326](https://github.com/clearisok/zhixu-erp/issues/326)。

[整合前主线](tasks/completed/2027-01-01-340-sync/main-AI_HANDOFF.md) · [原分支](tasks/completed/2027-01-01-340-sync/340-AI_HANDOFF.md)
