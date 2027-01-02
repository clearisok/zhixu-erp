# 织序 Next · 同一供应商已上传发票对账

2027-01-01 · main **c6543e590498d0c4f66dc4875ee23279e9a023d4** · [PR #325](https://github.com/clearisok/zhixu-erp/pull/325) · [第二批整合授权](https://github.com/clearisok/zhixu-erp/issues/315#issuecomment-8281715690) · [已上传发票对账 v3.1](../../../tasks/active/issue315-toolbox.md)

原绑定 `feat/module-315` 从干净的 `3464c73856c3dae802e84bf17efe06b6b40aff3c` 整合上述主线。保留 #277 和第一批发布功能。在网站按当次双工具访问资格读取选票，个人服务复核原件和回执。管理模式和原内网名单模式均须单独确认收票草稿。恢复时核对 0084 授权、个人服务与站内版资源的版本，不修改真实配置。

整合提交 `14f84d325a6f80faf8d63b3030ad881718d231ef`。按两个父提交分别核实决策证据。站内版构建需使用 `weaveops-next-junto-v5`，在构建完成后启动网站回归。新旧内网模式下的直接选票、草稿确认和历史申请回查已用合成发票验证。管理模式另验证分项撤权。

本阶段仅整合与隔离验证。由整合对话核实 CI、依次完成 #325 与 #337 后统一发布，现场业务验收由用户完成。

[整合前主线](../../../tasks/completed/2027-01-01-325-sync/main-AI_HANDOFF.md) · [原分支](../../../tasks/completed/2027-01-01-325-sync/325-AI_HANDOFF.md) · [操作](../../../features/NEXT_DESK.md) · [内网授权](../../../features/NEXT_EDGE.md)
