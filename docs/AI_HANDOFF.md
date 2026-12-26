# 织序 Next · 当前接力

2026-12-26 · main **88c4dec6efb6e1f364c8f106a5f4f80c87c01bf2** · [Next #236 v5](tasks/active/issue236-next-material-recovery.md#v5-业务变化与故障隔离) · [同步保护](features/AINUOKE_SYNC_RELIABILITY.md)

[PR #244](https://github.com/clearisok/zhixu-erp/pull/244) 已合入主线，保留 [#242 与 #243 出运物料核对](tasks/active/issue242-shipment-items.md) 的访问范围和验收记录。11:26 上海时间只读核对 Junto Next，应用挂载 94d6b292，独立采集仍为 [#247](https://github.com/clearisok/zhixu-erp/pull/247) 的 d26efb00，均健康。目录 718 份、物料 24/24 份和 686 行、货运九表。

fix/236-next-business-sync 从干净 090dcc29 开始。工程 13ec8397、证据 9c97bdda 已送达。按[用户决定](https://github.com/clearisok/zhixu-erp/issues/236#issuecomment-8083502948)在原分支同步 88c4dec6，冲突仅限三份共享摘要。6da5bab0 保留双方代码和原始记录，单侧文档补充合并见证。核实同步后的 [PR #248](https://github.com/clearisok/zhixu-erp/pull/248) 和 [#236](https://github.com/clearisok/zhixu-erp/issues/236)。无本版合并或发布授权。

上线前须重新对照届时应用和主线版本，保留其他并行交付。原应用可能把暂缺误标为来源删除，须先升级兼容的 Next 目录消费端，再更新采集服务和探针。不得覆盖现有业务数据、配置、历史或暂停证据。

[同步前主线](tasks/completed/2026-12-26-before-248-sync/main-AI_HANDOFF.md) · [同步前评审](tasks/completed/2026-12-26-before-248-sync/review-AI_HANDOFF.md)
