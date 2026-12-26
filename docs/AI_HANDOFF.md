# 织序 Next · 接力

2026-12-26 · main **0369a311a7228b809b0d79e70a8960d59ba3c7f8** · [#261 合并决定](https://github.com/clearisok/zhixu-erp/pull/261#issuecomment-8091312772) · [#217 线上版本](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8090946668) · [#245](https://github.com/clearisok/zhixu-erp/pull/245)

起点为干净的 `chore/261-next-cost-compatibility`，基线见上。并入 `f86f403812b7b0dc3852d7a74f59142f953bbb40` 以复核现网兼容。两个来源的共同祖先为 `4a250688645052f2eef119acda226c53dcc667db`。仅 [app-shell](../components/foundation/app-shell.tsx) 的引用冲突涉及代码，沿用 NextBrand，保留 ReceiptText 与 costingPermissions。独立核算、服务、权限及测试沿用现网提交。其余六处为状态、决策、索引、Next 使用说明和证据清单，保留双方历史。

[合并结果](https://github.com/clearisok/zhixu-erp/pull/261) 已进入主线。本候选不合并 #245，不改其他会话的分支，未触发发布。下一步见[状态](CURRENT_STATE.md)。按 [#254](https://github.com/clearisok/zhixu-erp/issues/254) 与 [#249](https://github.com/clearisok/zhixu-erp/issues/249) 复核测试和部署决定。

[整合前主线](tasks/completed/2026-12-26-before-261-cost-compat/main-AI_HANDOFF.md) · [整合前线上来源](tasks/completed/2026-12-26-before-261-cost-compat/live-AI_HANDOFF.md)
