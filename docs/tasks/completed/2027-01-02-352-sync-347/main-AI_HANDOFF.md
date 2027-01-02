# 织序 Next · 合同上传、登录与国内领料

2027-01-02 · main **4ecbfdbb3f5131225794f95832bf8d9ac76d48d9** · [PR #347](https://github.com/clearisok/zhixu-erp/pull/347) · [整合与合并授权](https://github.com/clearisok/zhixu-erp/issues/346#issuecomment-8298892758) · [#346 上传时区](../../../features/NEXT_EDGE.md#346--上传服务的上海时区) · [#343 登录与手册](../../../tasks/active/issue342-login.md) · [#344 国内领料补采](../../../tasks/active/issue309-domestic.md#同步合同附件防重主线) · [#340 合同附件防重](../../../tasks/active/issue326-batch-review.md)

`fix/346-edge-upload-timezone` 在[首轮整合](https://github.com/clearisok/zhixu-erp/issues/346#issuecomment-8298989827)后，从干净的 [`ff39aa73`](https://github.com/clearisok/zhixu-erp/commit/ff39aa73dcb67ea83851ef0003b875b4c265fa30) 继续同步 [#343](https://github.com/clearisok/zhixu-erp/pull/343) 合入后的主线。保留双方记录和主线发布证据。按[授权](https://github.com/clearisok/zhixu-erp/issues/346#issuecomment-8298892758)重新测试，最新提交全部 CI 通过后合并。结果见 [#346](https://github.com/clearisok/zhixu-erp/issues/346)。

[#346 独立配置发布](https://github.com/clearisok/zhixu-erp/issues/346#issuecomment-8298828060)为个人服务只读挂载上海时区文件。更新内网配置时需保留挂载。离线检查使用合成附件，禁止自动补发。实际上传由本人复核并确认。

保留 [D342、D309 修订与 D326-F](../../../DECISION_LOG.md)。[登录及手册](../../../features/SERVER_LOGIN.md)沿用 #343 的会话校验，历史验证和发布状态见 [#342](https://github.com/clearisok/zhixu-erp/issues/342)。主线保留 [#309 修订](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8297239544)的原出运保护、三端开关、接收与消费校验，沿用 [#326](https://github.com/clearisok/zhixu-erp/issues/326) 的实际附件防重、分项授权、本人确认及回执校验。

[首轮整合前主线](../../../tasks/completed/2027-01-02-347-sync/main-AI_HANDOFF.md) · [原修复分支](../../../tasks/completed/2027-01-02-347-sync/347-AI_HANDOFF.md)

本轮整合前原文 · [#347 分支](../../../tasks/completed/2027-01-02-347-sync-343/347-AI_HANDOFF.md) · [main](../../../tasks/completed/2027-01-02-347-sync-343/main-AI_HANDOFF.md) · [内网规则](../../../features/NEXT_EDGE.md)
