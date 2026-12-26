# 织序 Next · 当前接力

2026-12-26 · main **fb20208310f30bbaad8f5cc87bfbbb313a5b869c** · [#252 发票归并、#253 跟进排序](tasks/active/issue252-shipment-merge.md) · [#248 同步保护](tasks/active/issue236-next-material-recovery.md#248-同步主线)

feat/252-shipment-merge 从已送达的 88b8b34d 同步 #248，仅共享文档和基线冲突。合并提交 dcec7157 保留 D236-C 和 D252 的原始证据，清单追加合并后的文档校验值。[PR #255](https://github.com/clearisok/zhixu-erp/pull/255) 已获[修复、复测、合并与发布授权](https://github.com/clearisok/zhixu-erp/issues/255#issuecomment-8087272577)。同票补号须保留原预计日补录。与 #256 协调先后，发布保留现有成本核算及采集。两项需求等待 Windows 验收。

Junto Next [#244 组合发布](https://github.com/clearisok/zhixu-erp/pull/244#issuecomment-8083528062) 版本 bef995c6 的 [#242](https://github.com/clearisok/zhixu-erp/issues/242#issuecomment-8083836583) 和 [#243](https://github.com/clearisok/zhixu-erp/issues/243#issuecomment-8083836870) 已通过用户 Windows 验收并关闭。主线已合入 [#248](https://github.com/clearisok/zhixu-erp/pull/248) 的业务变化重采和故障隔离。历史部署版本见归档。

后续上线需单独授权，重核届时应用和采集版本，保留成本核算等并行交付。验证数据库备份和恢复后再前向应用 0076 与最小授权。更新采集服务和探针前先确保 Next 目录消费端支持保留暂缺绑定，避免误判来源删除。

[同步前主线](tasks/completed/2026-12-26-before-252-sync/main-AI_HANDOFF.md) · [同步前评审](tasks/completed/2026-12-26-before-252-sync/review-AI_HANDOFF.md)
