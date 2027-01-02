# 织序 Next · 合同上传时区、附件防重与国内领料补采

2027-01-02 · main **afecb4a7e952dbd6e615905f055862c541fbae02** · [PR #347](https://github.com/clearisok/zhixu-erp/pull/347) · [整合与合并授权](https://github.com/clearisok/zhixu-erp/issues/346#issuecomment-8298892758) · [#346 上传时区](features/NEXT_EDGE.md#346--上传服务的上海时区) · [#344 国内领料补采](tasks/active/issue309-domestic.md#同步合同附件防重主线) · [#340 合同附件防重](tasks/active/issue326-batch-review.md)

`fix/346-edge-upload-timezone` 从干净的 [`d22e56e1`](https://github.com/clearisok/zhixu-erp/commit/d22e56e15c9efbd7343a64ad6da526d4a5043eba) 同步 [#344](https://github.com/clearisok/zhixu-erp/pull/344) 合入后的主线。四份文档保留双方记录，发布清单沿用主线冻结证据。按[授权](https://github.com/clearisok/zhixu-erp/issues/346#issuecomment-8298892758)在整合版本上复测，全部 CI 通过后合并。结果回链 [#346](https://github.com/clearisok/zhixu-erp/issues/346)。

[#346 独立配置发布](https://github.com/clearisok/zhixu-erp/issues/346#issuecomment-8298828060)为个人服务只读挂载上海时区文件。更新内网配置时需保留挂载。离线检查使用合成附件，禁止自动补发。实际上传由本人复核并确认。

主线保留 [#309 修订](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8297239544)的原出运保护、三端开关、接收与消费校验，沿用 [#326](https://github.com/clearisok/zhixu-erp/issues/326) 的实际附件防重、分项授权、本人确认及回执校验。

[#344 整合提交 `b7857931`](https://github.com/clearisok/zhixu-erp/commit/b785793168ec8d653ec67e0972c4e85edf5fb5d4) 已通过发布基线、构建和专项测试。此前跳过的 12 项草稿检查已补跑通过，交付脚本仅跳过 Windows 入口。详见[验证记录](tasks/active/issue309-domestic.md#同步合同附件防重主线)。

整合前原文 · [#347 分支](tasks/completed/2027-01-02-347-sync/347-AI_HANDOFF.md) · [main](tasks/completed/2027-01-02-347-sync/main-AI_HANDOFF.md) · [内网规则](features/NEXT_EDGE.md)
