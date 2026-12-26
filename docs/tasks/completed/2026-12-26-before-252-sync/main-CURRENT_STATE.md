# 织序 Next · 当前状态

2026-12-26 · main **88c4dec6efb6e1f364c8f106a5f4f80c87c01bf2** · [Next #236 v5](tasks/active/issue236-next-material-recovery.md#v5-业务变化与故障隔离) · [同步保护](features/AINUOKE_SYNC_RELIABILITY.md)

[PR #244](https://github.com/clearisok/zhixu-erp/pull/244) 已合入主线，保留 [#242 与 #243 出运物料核对](tasks/active/issue242-shipment-items.md) 的访问范围和验收记录。11:26 上海时间只读核对 Junto Next，应用挂载 94d6b292，独立采集仍为 [#247](https://github.com/clearisok/zhixu-erp/pull/247) 的 d26efb00，均健康。目录 718 份、物料 24/24 份和 686 行、货运九表。

[#248](https://github.com/clearisok/zhixu-erp/pull/248) 仍为独立评审。临时缺席保留绑定，业务漂移自动重采，单合同异常保留最近成功值，物料整批失败告警。v4 与 v5 同输入复测中，330 条进程路径的暂停从 160 降至 69，1218 条目录路径从 581 降至 252，二者有交集。

上线前须重新对照届时应用和主线版本，保留其他并行交付。原应用可能把暂缺误标为来源删除，须先升级兼容的 Next 目录消费端，再更新采集服务和探针。不得覆盖现有业务数据、配置、历史或暂停证据。

[同步前主线](tasks/completed/2026-12-26-before-248-sync/main-CURRENT_STATE.md) · [同步前评审](tasks/completed/2026-12-26-before-248-sync/review-CURRENT_STATE.md)
