# 织序 Next · 当前状态

2026-12-26 · main **fb20208310f30bbaad8f5cc87bfbbb313a5b869c** · [飞书想法逐项对照 #254](tasks/active/issue254-next-ideas.md) · [当前接力](AI_HANDOFF.md)

## 本次评审

整合 [#249 第一批](tasks/active/issue249-next-workspace.md) 和 [#254](https://github.com/clearisok/zhixu-erp/issues/254)。报价保存、图片、成本及目标价、价格方案与对比，物料合计、按采购单入库差、含余实物及出运明细，标志、收起和退出均有隔离验收记录。关账月份可只读核对价格，车间可查登记历史与同月试算，跨月仅待核。没有变更账本、货币换算、业务授权或真实数据。成本核算沿用 [独立 #245](https://github.com/clearisok/zhixu-erp/pull/245) 的评审，不在本分支重复引入。

飞书视图的 34 条均有对应入口及实拍。第一批 5 条，本轮优化 12 条，新增只读 2 条，复核既有行为 14 条，另核验独立成本系统 1 条。C2 和 W25 共用实物入库。原表未回写，[整体验收与限制](tasks/active/issue254-next-ideas.md#g--整体验收)保留测试及分支依据。

## 主线与后续

主线已含 [#244](https://github.com/clearisok/zhixu-erp/pull/244) 和 [#248](https://github.com/clearisok/zhixu-erp/pull/248)，保留 [v5 同步保护](features/AINUOKE_SYNC_RELIABILITY.md)。应用与采集需分别核实，保留最近成功数据及原采集记录。新增物料列使用后需由可识别新键的版本读取，禁止降级覆盖个人组。本轮未访问生产系统，未合入主线或部署。用户验收与部署另行决定。

[主线原状态及运行记录](tasks/completed/2026-12-26-before-254-review/main-CURRENT_STATE.md) · [第一批状态](tasks/completed/2026-12-26-before-254-review/ideas-CURRENT_STATE.md) · [接续前版本](tasks/completed/2026-12-26-before-254/CURRENT_STATE.md)
