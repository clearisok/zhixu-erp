# 织序 Next · 出运核对 v2 · 评审接力

2026-12-28 · main **199b7a2333965ce19cd95be8d1e367ffd08efb2e** · [#283 方案与验证](tasks/active/issue283-outbound.md) · [PR #285](https://github.com/clearisok/zhixu-erp/pull/285) · [同步授权](https://github.com/clearisok/zhixu-erp/issues/283#issuecomment-8155238956) · 同步前记录见[主线](tasks/completed/2026-12-28-283-sync-287/main-AI_HANDOFF.md)及[评审分支](tasks/completed/2026-12-28-283-sync-287/review-AI_HANDOFF.md)。

在已绑定的 `feat/module-283` 工作树先执行控制台 `module verify --issue 283`，再核对分支与工作区。由 `33295a58` 再次同步含 [PR #287](https://github.com/clearisok/zhixu-erp/pull/287) 的主线，沿用 #283 v2 范围。本轮只更新原 PR 并跟进 CI。未授权合并 PR、部署、操作正式库或真实单据。

保留 0078 出运处理与 0080 开票规则，按已执行版本逐项核对。两种单表历史均需保留旧数据、权限边界与迁移账本。升级前另核列授权、双端版本和 [#284 交接](features/NEXT_EDGE.md) 的配对备份适用范围。旧脚本限定原库结构，不可直接复用或放宽校验。

双亲提交 `8af55c62` 已通过[本机复验](tasks/active/issue283-outbound.md)。发布清单在原 818 条证据上新增两条指向该提交的文档版本。核对 PR #285 最新提交的三项 CI 后等待用户决定。
