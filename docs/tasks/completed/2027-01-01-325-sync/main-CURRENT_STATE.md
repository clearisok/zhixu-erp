# 织序 Next · 订单同步 v1

2027-01-01 · main **004fc4c17340f001ca15f0937df0213dfd1f7aad** · [PR #277 · 订单同步 v1](https://github.com/clearisok/zhixu-erp/pull/277) · [整合与发布授权](https://github.com/clearisok/zhixu-erp/issues/273#issuecomment-8280533037) · [验证范围](../../active/issue273-source.md)

[单合同同步](../../../features/AINUOKE_SYNC_RELIABILITY.md)按当前有效订单复查完整绑定，保留首次故障和历史快照。已核实来源的单合同双读与 Next 订单明细共用 1,400 行目录上限，人工入口仍为 1,000 行。保留原有归属、可信尺码与人工交期保护。未扩大批量或采集权限，未恢复历史任务。

[第一批已发布](https://github.com/clearisok/zhixu-erp/issues/274#issuecomment-8279882796)。第二批先整合 #277，再依次处理 #325 和 #337。三项分别通过 CI 并合入后再统一部署到 Next，业务验收由用户完成。

[上次主线](../../completed/2027-01-01-277-main/CURRENT_STATE.md) · [原分支](../../completed/2027-01-01-277-pr/CURRENT_STATE.md)
