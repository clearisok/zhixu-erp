# 织序 Next · 当前状态

2026-12-26 · main **fb20208310f30bbaad8f5cc87bfbbb313a5b869c** · [#252 发票归并、#253 跟进排序](tasks/active/issue252-shipment-merge.md) · [#248 同步保护](tasks/active/issue236-next-material-recovery.md#248-同步主线)

[#255](https://github.com/clearisok/zhixu-erp/pull/255) 已获[补录修复、复测、合并及 Junto Next 发布授权](https://github.com/clearisok/zhixu-erp/issues/255#issuecomment-8087272577)。暂未报关的原组可以核对后归入已有发票。继承原票已核实的到厂日，预计补录不算实收。列表与筛选导出统一按逾期、当日预计、暂未报关、在途、已到厂排列。未部署，Windows 验收待后续发布。

Junto Next [#244 组合发布](https://github.com/clearisok/zhixu-erp/pull/244#issuecomment-8083528062) 版本 bef995c6 的 [#242](https://github.com/clearisok/zhixu-erp/issues/242#issuecomment-8083836583) 和 [#243](https://github.com/clearisok/zhixu-erp/issues/243#issuecomment-8083836870) 已通过用户 Windows 验收并关闭。主线已合入 [#248](https://github.com/clearisok/zhixu-erp/pull/248) 的业务变化重采和故障隔离。历史部署版本见归档。

上线前重核届时应用和采集版本，保留成本核算等并行交付。验证数据库备份和恢复后再前向应用 0076 与最小授权。更新采集服务和探针前先确保 Next 目录消费端支持保留暂缺绑定，避免误判来源删除。

[同步前主线](tasks/completed/2026-12-26-before-252-sync/main-CURRENT_STATE.md) · [同步前评审](tasks/completed/2026-12-26-before-252-sync/review-CURRENT_STATE.md)
