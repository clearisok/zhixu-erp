# 织序 Next · 国内领料补采与合同附件防重

2027-01-02 · main **73311721246cfbeae0c3658262a166b67f30b0f2** · [PR #344](https://github.com/clearisok/zhixu-erp/pull/344) · [#309 修订授权](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8297239544) · [批量补采](../../../tasks/active/issue309-domestic.md#同步合同附件防重主线) · [#340 合同附件防重](../../../tasks/active/issue326-batch-review.md)

国内领料补采只在原出运全部读取和核验后进行。补采不可用时，可信原出运和本轮空证据一起发布，未证实明细继续待核。保留原始出库、成本、报价和月度核对。沿用原预算，补采默认关闭。[上次补采回退](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8288015563)与本次开发复测分开记录。

主线已含 #340。面辅料合同按实际附件防重，仅唯一有效主单、附件明确为空且通过本人权限与确认检查时允许上传。发送前再查，保留原有回执核验，附件不明或已存在时拦截。

[整合提交 `b7857931`](https://github.com/clearisok/zhixu-erp/commit/b785793168ec8d653ec67e0972c4e85edf5fb5d4) 已通过发布基线、构建和专项测试。此前跳过的 12 项草稿检查已补跑通过，交付脚本仅跳过 Windows 入口。

本次只做分支整合和隔离复测。#309 由整合方核实 CI 后负责合并、发布和只读样本核对，业务验收由用户完成。#340 的发布和实际附件核对见 [#326](https://github.com/clearisok/zhixu-erp/issues/326)。

[原主线](../../../tasks/completed/2027-01-02-344-sync/main-CURRENT_STATE.md) · [原分支](../../../tasks/completed/2027-01-02-344-sync/344-CURRENT_STATE.md) · [内网规则](../../../features/NEXT_EDGE.md)
