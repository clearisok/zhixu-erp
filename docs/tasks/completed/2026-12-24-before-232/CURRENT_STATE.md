# 织序 Next · 物料跟进 A · #230

2026-12-24 · main **24e2190c860a8686ef065b9d6a421c5fc7166a7d** · [范围、验证与回退](tasks/active/issue230-follow-up.md) · [此前状态](tasks/completed/2026-12-24-before-230-a/CURRENT_STATE.md)

[已记录的 V5 发布](https://github.com/clearisok/zhixu-erp/issues/226#issuecomment-8034460791)与本次开发分开。feat/230-material-follow-up 在物料详情增加「跟进」，可按供应商或物料查缺口、追溯事件、预览单家催料清单。沿用 V5 生效需求及单据明细，批次到厂与需求覆盖分开。见 [D230-A](DECISION_LOG.md) 和 [Next 功能](features/NEXT_DESK.md)。

A 已通过工程和发布基线检查，实机材料来自隔离环境的合成订单。过期、来源或采购责任不明时禁止生成催料文案。上游 HTTP 风险仍在。没有新来源、自动发送、迁移或部署。下一步评审并等待用户验收。B 至 D 保留在 [#230](https://github.com/clearisok/zhixu-erp/issues/230)，未获实施授权。
