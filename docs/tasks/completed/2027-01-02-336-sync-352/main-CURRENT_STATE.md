# 织序 Next · 物料详情视图

2027-01-02 · main **c8a6168f460c973108d1c5bacf983ab70b4f3233** · [PR #352](https://github.com/clearisok/zhixu-erp/pull/352) · [#351 物料视图 v1.1](tasks/active/issue351-material-views.md) · [用户文案与合并决定](https://github.com/clearisok/zhixu-erp/issues/351#issuecomment-8300220098) · [#356 逐单申购](tasks/active/issue354-material-reconciliation.md)

物料详情先显示用户自建视图，末尾为「全部列」。本机选择有效时恢复该视图，否则显示全部列。列数、字段配置、导出和单据事件不变。#352 仅获准在 CI 全部通过后合入主线，暂不部署。

主线已合入 #356，逐单申购拆合按物料核实，缺行时仅保留受影响物料的上次可信值和时间。保留[个人会话恢复规则](features/AINUOKE_API_SYNC.md)、[上传时区及个人确认](features/NEXT_EDGE.md)、登录前手册保护、合同附件防重及国内领料补采隔离。#349 的交付状态见 [#348](https://github.com/clearisok/zhixu-erp/issues/348)。

[同步前主线](tasks/completed/2027-01-02-352-sync-356/main-CURRENT_STATE.md) · [同步前 #352](tasks/completed/2027-01-02-352-sync-356/352-CURRENT_STATE.md)
