# 织序 Next · 本人手动上传隔离测试

2026-12-31 · main **529a4bafb0681fb005a3557d83c598089f59895b** · [#315 合同和发票手动上传](../../../tasks/active/issue315-toolbox.md) · [整合与隔离验收授权](https://github.com/clearisok/zhixu-erp/issues/315#issuecomment-8246369339) · `feat/module-315`

原任务提交 `967a186aecb143c4b0d7320ce226278c178ff5e4`，恢复时干净。保留主线 #317 的固定报表筛选、#319 的本人原单回查与 #320 的首次电汇分摊保存和精度校验。保留 #315 原有独立权限。仅在临时环境用合成资料测试本人手动上传，收票建单与自动上传保持关闭。未连接真实内网，未授权合并 PR 或部署。测试通过不代表本人验收。

[操作](../../../features/NEXT_DESK.md) · [权限](../../../features/NEXT_EDGE.md) · [原分支记录](../../../tasks/completed/2026-12-31-before-315-integration/315-AI_HANDOFF.md) · [主线记录](../../../tasks/completed/2026-12-31-before-315-integration/main-AI_HANDOFF.md)

整合提交 `58152a369d25485962065e97efd46ca518e53a31`。按[本机操作](../../../tasks/active/issue315-toolbox.md#本机操作)恢复测试，切勿沿用旧双入口预览。进入后续阶段前重新确认授权、PR 基线与权限范围。

本机手动上传与防重验收用例通过。单份确认和批量确认各自保留排他检查，旧自动授权不能触发本轮上传。详见[测试记录](../../../tasks/active/issue315-toolbox.md#整合验证--2026-12-31)。等待用户验收。
