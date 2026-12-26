# 织序 Next · 当前接力

2026-12-26 · main **fb20208310f30bbaad8f5cc87bfbbb313a5b869c** · [#236 单合同隔离 v6](tasks/active/issue236-next-material-recovery.md#v6-单合同格式隔离) · [同步保护](features/AINUOKE_SYNC_RELIABILITY.md) · [用户决定](https://github.com/clearisok/zhixu-erp/issues/236#issuecomment-8084691471)

[已上线的 v5](https://github.com/clearisok/zhixu-erp/issues/236#issuecomment-8084471228) 以 db13183a 保留成本核算和出运。历史部署以当时结果为准。发布前重新核实实时组合版本。

`fix/236-next-contract-isolation` 从上述干净主线开始。v6 已复现三项误停，已完成逻辑键和实际查询值的分离、逐单保留、货运隔离证据与到厂保护。下一步以同输入全矩阵复测，核对目录、应用接收、重启恢复和发布基线。工作仅到 PR，合并及上线另行授权。若发布，先更新应用，后更新采集；旧应用无法识别隔离标记。

[上次接力](tasks/completed/2026-12-26-before-contract-isolation/AI_HANDOFF.md)
