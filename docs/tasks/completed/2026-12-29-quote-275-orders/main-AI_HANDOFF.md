# 织序 Next · #289 开票记录及内网付款申请

2026-12-29 · main **94ca53624d3292407037a9c67f379b9cc71d796a** · [v1 验收与权限](tasks/active/issue289-plan-records.md) · [原 #283 接力](tasks/completed/2026-12-29-before-289/AI_HANDOFF.md)

在绑定的 `feat/module-289` 恢复时，先执行控制台 `module verify --issue 289`，核实 HEAD 和工作区。数据提交 `ed31a1c6` 及功能提交 `5d212e06` 已[核对远端](https://github.com/clearisok/zhixu-erp/issues/289#issuecomment-8171109512)。最终评审提交及门禁结果以 [Issue 记录](https://github.com/clearisok/zhixu-erp/issues/289) 为准，等待用户决定。

仅本机和隔离模拟。禁止真实登录、建单、合并或部署。#284 写入暂停仍生效，专用能力默认关闭。0081 追加开票记录和申请事件，禁止清表、释放不明占用或自动重放。实际启用须另按[内网限制](features/NEXT_EDGE.md)核准。
