# WeaveOps Cost V1 本机接力

<!-- dual -->
2026-12-23 · [双口径修订及明确授权](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-7986264129)。采集 `6905998e239fbe7d5d6033e883b34fbc86664113` 已核实远端，干净工作树进入计算阶段。新结构独立核对出库、美元工价与分配行，汇率重算只追加版本。11 项单测、5 项采集、类型和局部 lint 通过。只读查询曾登录超时，未落库，重新完整查询后各工厂及三种汇总范围与独立试算逐项一致。接下来验证页面与导出、历史恢复和本机整体验收。下文为原采购版验收。
<!-- end -->

2026-12-23 · [#217](https://github.com/clearisok/zhixu-erp/issues/217) · `feat/cost-tool-v1` · main `ed3537f2bb9d7d8384eb9672634cf8ebf2e0132c` · [范围与验证](tasks/active/issue217-cost-v1-20261223.md) · [原接力](tasks/completed/2026-12-23-before-issue217/AI_HANDOFF.md)

已在 Mac 独立运行并从浏览器完成真实同步、各工厂数值比对、导出回读和重启复查。[启动和规则](features/COST_TOOL.md)。仅本机保存真实结果，短装操作只用合成样本验证。待用户核实业务明细及评审，既有发布和任务保留在原接力。

仅本机，保留织序现有系统和历史。私有数据、连接配置和导出留在工作树外。未授权合并、部署或修改线上采集。
