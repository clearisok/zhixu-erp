# 织序 Next · 国内领料补采与合同附件防重

2027-01-02 · main **73311721246cfbeae0c3658262a166b67f30b0f2** · [PR #344](https://github.com/clearisok/zhixu-erp/pull/344) · [#309 修订授权](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8297239544) · [批量补采](tasks/active/issue309-domestic.md#同步合同附件防重主线) · [#340 合同附件防重](tasks/active/issue326-batch-review.md)

本轮从干净的 `feat/module-309` · `f6e86e1079a898512e8c88023413dc3e9de217c9` 合入上列主线。保留 #309 原出运保护和 #340 现行附件防重、分项授权、本人确认及回执校验。按两侧实际父提交保留历史证据，决策日志冻结在本轮整合提交。

复测包含模拟上游、临时数据库、Next 浏览器、独立工具断网测试，见[验证记录](tasks/active/issue309-domestic.md#同步合同附件防重主线)。保留三端开关及原接收和消费校验。

本次只做分支整合和隔离复测。#309 由整合方核实 CI 后负责合并、发布和只读样本核对，业务验收由用户完成。#340 的发布和实际附件核对见 [#326](https://github.com/clearisok/zhixu-erp/issues/326)。

[原主线](tasks/completed/2027-01-02-344-sync/main-AI_HANDOFF.md) · [原分支](tasks/completed/2027-01-02-344-sync/344-AI_HANDOFF.md) · [内网规则](features/NEXT_EDGE.md)
