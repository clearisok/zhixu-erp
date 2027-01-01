# 织序 Next · 已上传发票对账

2026-12-31 · main **a483099138238d9b3edc5bcabf2ececc1e8e5776** · [#315 已上传发票发起对账](../../active/issue315-toolbox.md) · [用户授权](https://github.com/clearisok/zhixu-erp/issues/315#issuecomment-8248113395) · `feat/module-315`

原绑定初始基线 6216dd56565b7f6d896e1456b6eda8536d4f3543。恢复时 bc427c3ca8cb6e30050c2ccd3e9e11a299d7e7d7，工作区干净。核实 #318 合并树内容一致后快进至 43a0fc44b539f2e423fcd7d910337cacbead383d。决策提交 292b39490f448460eebe03fcfea82ac7b17dfa74，功能与验收提交 3c715559bb32901f275025c2b5fc903ed6e9e3cf。

在 #318 基线上完成类型检查、lint、双端构建、1168 项测试、发布清单检查和 192 项基线回归。从 db9d4c3bac73d4f0fa2e61e9380271ccf81bd73a 的干净工作区整合 #323。保留开票需求双入口以及本人原草稿更新，开票入口不扩大收票授权。只在 #315 隔离复测，不合并新 PR 或部署。

在上传结果勾选发票，或从对账页选择本人已上传的同一供应商发票，直接发起核对。只有有效回执和可校验原件可用。已有付款申请先回查，禁止重复建单。仅允许本人再次手动确认，经固定 192 内网保存草稿，不自动提交、送审或付款。

整合提交 `485eb8fff91df94c313e5d1d67c30e574bec15f9`。1168 项测试、192 项基线回归、内网与浏览器复测通过。站内工具箱的登录和返回路径使用 Next 站内版构建。执行 `node --import tsx server/integration/toolbox-edge-preview.mjs --offline --linked` 可用两张合成发票验证。

本次选票功能只作隔离验证，未部署、未操作真实单据，尚待现场与用户验收。见[验收记录](../../active/issue315-toolbox.md)。

[操作](../../../features/NEXT_DESK.md) · [内网权限](../../../features/NEXT_EDGE.md) · [上一阶段记录](../../completed/2026-12-31-before-315-review/AI_HANDOFF.md)

[整合范围](https://github.com/clearisok/zhixu-erp/issues/315#issuecomment-8248451043) · [#323 开票需求](../../active/issue289-existing-pp.md) · [整合前主线](../../completed/2026-12-31-before-315-linked-sync/main-AI_HANDOFF.md) · [整合前选票分支](../../completed/2026-12-31-before-315-linked-sync/315-AI_HANDOFF.md)
