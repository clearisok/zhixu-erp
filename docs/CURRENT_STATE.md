# 织序 Next · 合同金额核对与待上传清单

2027-01-02 · main **c8a6168f460c973108d1c5bacf983ab70b4f3233** · [#353 合同金额与统一确认](tasks/active/issue353-contract-queue.md) · [v1 用户授权](https://github.com/clearisok/zhixu-erp/issues/353#issuecomment-8299718091)

[合同批次](features/NEXT_DESK.md)显示扫描件、艾诺科主单和差额。缺失时不计算。复核只加入当前批次，直接通过和人工复核的单据由本人核实清单后统一确认，按 D326-F 逐份复查附件和回执。重连、重启、重新核对和版本变更后旧复核失效。

保留 [#347 上传时区](features/NEXT_EDGE.md)、[#343 登录与手册](tasks/active/issue342-login.md)、[#344 补采隔离](tasks/active/issue309-domestic.md)和 [#340 附件防重](tasks/active/issue326-batch-review.md)。相关发布、开关和用户验收独立记录。

保留 [#349 个人会话恢复](tasks/active/issue348-recovery.md) 和登录保护。本人启用且站内会话有效时可自动恢复或按需重连，暂停、解绑和停用均不恢复。恢复连接后需重新核对，旧的复核、上传和草稿确认不随连接恢复。接收端与内网个人端的发布由 [#348](https://github.com/clearisok/zhixu-erp/issues/348) 单独跟踪。

保留 [#356 逐单物料核对](https://github.com/clearisok/zhixu-erp/pull/356) 的完整报表拆合判定和缺失隔离，沿用已验证的旧行和时间，发布与真实核对见 [#354](https://github.com/clearisok/zhixu-erp/issues/354)。本次合同流程不改同步和采集。

[合并与发布记录](https://github.com/clearisok/zhixu-erp/issues/353) · [同步前主线原文](https://github.com/clearisok/zhixu-erp/blob/c8a6168f460c973108d1c5bacf983ab70b4f3233/docs/CURRENT_STATE.md) · [同步前分支原文](https://github.com/clearisok/zhixu-erp/blob/fc73f1c2d0c5ae087fe2d888a50119d3382f5933/docs/CURRENT_STATE.md)
