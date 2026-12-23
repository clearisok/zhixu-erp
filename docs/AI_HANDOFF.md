# WeaveOps Cost V1 本机接力

<!-- dual -->
2026-12-23 · [双口径修订及明确授权](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-7986264129)。计算、采集已送达 `f9c4379c789691f62c545671198e1b8d3f241451`，干净工作树进入本机页面及导出阶段。已实测展开所有工厂、单耗、手动汇率试算和恢复、出库及费用、十页导出与重启，旧记录校验无变化。1110 项测试、类型、lint、两项构建、5 项采集与两项浏览器检查通过。下一步核实发布守卫和远端，回链评审。下文为原采购版验收。
<!-- end -->

2026-12-23 · [#217](https://github.com/clearisok/zhixu-erp/issues/217) · `feat/cost-tool-v1` · main `ed3537f2bb9d7d8384eb9672634cf8ebf2e0132c` · [范围与验证](tasks/active/issue217-cost-v1-20261223.md) · [原接力](tasks/completed/2026-12-23-before-issue217/AI_HANDOFF.md)

已在 Mac 独立运行并从浏览器完成真实同步、各工厂数值比对、导出回读和重启复查。[启动和规则](features/COST_TOOL.md)。仅本机保存真实结果，短装操作只用合成样本验证。待用户核实业务明细及评审，既有发布和任务保留在原接力。

仅本机，保留织序现有系统和历史。私有数据、连接配置和导出留在工作树外。未授权合并、部署或修改线上采集。
