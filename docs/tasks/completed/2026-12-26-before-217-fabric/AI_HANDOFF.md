# 织序 Next · 接力

2026-12-26 · main **0369a311a7228b809b0d79e70a8960d59ba3c7f8** · [#261 合并决定](https://github.com/clearisok/zhixu-erp/pull/261#issuecomment-8091312772) · [#217 线上版本](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8090946668) · [#245](https://github.com/clearisok/zhixu-erp/pull/245)

起点为干净的 `chore/261-next-cost-compatibility`，基线见上。并入 `f86f403812b7b0dc3852d7a74f59142f953bbb40` 以复核现网兼容。两个来源的共同祖先为 `4a250688645052f2eef119acda226c53dcc667db`。仅 [app-shell](../components/foundation/app-shell.tsx) 的引用冲突涉及代码，沿用 NextBrand，保留 ReceiptText 与 costingPermissions。独立核算、服务、权限及测试沿用现网提交。其余六处为状态、决策、索引、Next 使用说明和证据清单，保留双方历史。

[合并结果](https://github.com/clearisok/zhixu-erp/pull/261) 已进入主线。本候选不合并 #245，不改其他会话的分支，未触发发布。下一步见[状态](CURRENT_STATE.md)。按 [#254](https://github.com/clearisok/zhixu-erp/issues/254) 与 [#249](https://github.com/clearisok/zhixu-erp/issues/249) 复核测试和部署决定。

两父提交的合并点为 `b5545a491ee6ce60cb5fee26efef15b858b980f5`。相对共同祖先，主线有 42 个非文档改动路径，现网来源有 56 个，仅 app-shell 重叠。逐文件比对，除该文件外均保持对应来源的原始 Git 对象。代码版本与实拍均取此合并点。按 release guard 的 mergeOf 规则保留两个决策来源，未修改历史截图和哈希。

类型检查、lint、普通版和 Next 构建、服务端编译均通过。第一次全量测试在证据合并记录写入前启动，21 项文档校验失败。按合并点绑定原始文档后，重跑 1,130/1,130 通过。Next 与核算专项 88/88，成本读取合成测试 13/13，发布基线自测 192/192，主线基线校验覆盖 18 个 UI 路径。另用合成账号复核新版标志、管理员菜单、侧栏收起与展开、手机导航和撤权清屏。未使用真实来源、生产会话或线上数据库。

[整合前主线](tasks/completed/2026-12-26-before-261-cost-compat/main-AI_HANDOFF.md) · [整合前线上来源](tasks/completed/2026-12-26-before-261-cost-compat/live-AI_HANDOFF.md)
