# 织序 Next · 上传批次核对 v1.1

2027-01-01 · main **167548f30e04b045d135deea4c160fa00f01c7f0** · [PR #337](https://github.com/clearisok/zhixu-erp/pull/337) · [第二批整合授权](https://github.com/clearisok/zhixu-erp/issues/326#issuecomment-8282516402) · [批次核对 v1.1](../../../tasks/active/issue326-batch-review.md)

原绑定 `feat/module-326` 从干净的 `f4efaba1e1ab56cf470508e6cb8958d0c9b6724a` 整合上述主线。上传页先保留双工具选票条件，再按上传权限显示手动模式。批次只读核对、同供应商选票与个人服务的供方提示各自独立，保留现有分项授权、权限撤销、重连复核与草稿防重。

复测时先构建默认版，再构建 `weaveops-next-junto-v5` 和服务端。站内回归使用 Junto 测试开关、隔离 PostgreSQL 16、临时账号和模拟上游。结果回链 [#326](https://github.com/clearisok/zhixu-erp/issues/326)。整合对话核实 CI 后合并并统一部署，须配套升级网站与个人服务，现场验收由用户完成。

[整合前主线](../../../tasks/completed/2027-01-01-337-sync/main-AI_HANDOFF.md) · [原分支](../../../tasks/completed/2027-01-01-337-sync/337-AI_HANDOFF.md) · [操作](../../../features/NEXT_DESK.md) · [内网授权](../../../features/NEXT_EDGE.md)
