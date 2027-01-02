# 织序 Next · 本人会话恢复与登录保护

2027-01-02 · main **c92caff17308eacd328d8a5668bdfb2b5a6ab998** · [PR #349](https://github.com/clearisok/zhixu-erp/pull/349) · [#348 会话恢复](../../../tasks/active/issue348-recovery.md) · [主线同步](https://github.com/clearisok/zhixu-erp/issues/348#issuecomment-8299069054) · [合并与发布授权](https://github.com/clearisok/zhixu-erp/issues/348#issuecomment-8298866738)

[登录首屏和手册](../../../tasks/active/issue342-login.md)继续在站内会话核验后开放工作台和手册。保留 [#344 国内领料补采故障隔离](../../../tasks/active/issue309-domestic.md)和 [#340 合同附件防重](../../../tasks/active/issue326-batch-review.md)。

保留 [#347 合同上传的上海时区](../../../features/NEXT_EDGE.md)和面辅料附件离线验证。本人已启用自动登录且织序会话有效时，服务重启后通过 192 内网恢复个人会话。本人核对时可按需重连。保留登录限频，暂停、解绑或停用的账号不恢复。只刷新状态不登录。上传和付款单草稿仍需本人核对并独立确认，旧确认不会随重连生效。

合并部署须等本轮集成与 CI 全部通过，之后只读核查个人会话。实际发布回执与用户验收以 [#348](https://github.com/clearisok/zhixu-erp/issues/348) 为准。

同步前的[主线状态](../../../tasks/completed/2027-01-02-349-sync-347/main-CURRENT_STATE.md)和[主线接力](../../../tasks/completed/2027-01-02-349-sync-347/main-AI_HANDOFF.md) · 同步前的[分支状态](../../../tasks/completed/2027-01-02-349-sync-347/349-CURRENT_STATE.md)和[分支接力](../../../tasks/completed/2027-01-02-349-sync-347/349-AI_HANDOFF.md)
