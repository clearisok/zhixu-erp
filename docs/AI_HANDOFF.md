# 织序 Next · 订单同步 v1

2027-01-01 · main **004fc4c17340f001ca15f0937df0213dfd1f7aad** · [PR #277 · 订单同步 v1](https://github.com/clearisok/zhixu-erp/pull/277) · [整合与发布授权](https://github.com/clearisok/zhixu-erp/issues/273#issuecomment-8280533037) · [验证范围](tasks/active/issue273-source.md)

`fix/ainuoke-p1-sync-273` 从 `3e9c773c` 合入第一批发布主线。在绑定刷新中同时保留原始采集证据与明细变更结果。与手工刷新统一订单和镜像的加锁顺序，保留并发双连接回归。复核 #300 已校验订单明细与 #273 目录容量交界、来源归属、部分失败和回滚。测试与发布结果回链 [#273](https://github.com/clearisok/zhixu-erp/issues/273)。后续工具箱分支各自复测，统一发布前核实网站、个人服务与工具箱资源及隔离恢复。

[上次主线](tasks/completed/2027-01-01-277-main/AI_HANDOFF.md) · [原分支](tasks/completed/2027-01-01-277-pr/AI_HANDOFF.md)
