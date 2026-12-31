# 织序 Next · 已上传发票对账

2026-12-31 · main **43a0fc44b539f2e423fcd7d910337cacbead383d** · [#315 已上传发票发起对账](../../active/issue315-toolbox.md) · [用户授权](https://github.com/clearisok/zhixu-erp/issues/315#issuecomment-8248113395) · `feat/module-315`

原绑定初始基线 6216dd56565b7f6d896e1456b6eda8536d4f3543。恢复时 bc427c3ca8cb6e30050c2ccd3e9e11a299d7e7d7，工作区干净。核实 #318 合并树内容一致后快进至 43a0fc44b539f2e423fcd7d910337cacbead383d。决策提交 292b39490f448460eebe03fcfea82ac7b17dfa74，功能与验收提交 3c715559bb32901f275025c2b5fc903ed6e9e3cf。

在 #318 基线上完成类型检查、lint、双端构建、1168 项测试、发布清单检查和 192 项基线回归。开发期间主线另合入 #323，[用户已允许在原任务分支整合后复测](https://github.com/clearisok/zhixu-erp/issues/315#issuecomment-8248451043)。仅整合到 #315，不合并新 PR 或部署。

在上传结果勾选发票，或从对账页选择本人已上传的同一供应商发票，直接发起核对。只有有效回执和可校验原件可用。已有付款申请先回查，禁止重复建单。仅允许本人再次手动确认，经固定 192 内网保存草稿，不自动提交、送审或付款。

本次选票功能只作隔离验证，未部署、未操作真实单据，尚待现场与用户验收。见[验收记录](../../active/issue315-toolbox.md)。

[操作](../../../features/NEXT_DESK.md) · [内网权限](../../../features/NEXT_EDGE.md) · [上一阶段记录](../../completed/2026-12-31-before-315-review/AI_HANDOFF.md)
