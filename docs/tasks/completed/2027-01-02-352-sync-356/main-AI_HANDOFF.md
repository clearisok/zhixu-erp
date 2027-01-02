# 织序 Next · 逐单物料变更与个人会话恢复

2027-01-02 · main **1728959f396ab442df32af9f2e438147b75785d0** · [#354 逐单申购变更](../../../tasks/active/issue354-material-reconciliation.md) · [#349 会话恢复](../../../tasks/active/issue348-recovery.md) · [整合前分支](../../../tasks/completed/2027-01-02-354-sync-349/354-AI_HANDOFF.md) · [整合前主线](../../../tasks/completed/2027-01-02-354-sync-349/main-AI_HANDOFF.md)

基于已交付的 [e34b96c1](https://github.com/clearisok/zhixu-erp/commit/e34b96c1c7735043b4e5737f04ff5f122330fc4e) 整合主线。保留个人会话的内网限制、限频与手动确认，保留上海时区、登录和国内领料补采。仅对完整逐单报表识别需求拆合，无法确认的物料局部待核。多对多不按合计自动归并。发布证据测试沿用主线每组 64 条的读取规则，历史记录与逐项核验均保留。

分支 `feat/module-354` · [PR #356](https://github.com/clearisok/zhixu-erp/pull/356)。本轮复测、CI、部署和真实核对以 [#354](https://github.com/clearisok/zhixu-erp/issues/354) 的新回执为准。保留用户验收。其他模块按各自授权发布。

整合检查点 `ba175cf834c483181a0e1dcd23bdd2756946ec4e` 已核实远端一致。沿用主线 #349 的分批证据读取测试，保留全部历史记录。#354 相对主线的业务代码与整合前一致，复测和 CI 以整合后的提交为准。

发布清单同时前向登记业务规则及决策。业务规则正文和摘要未变，双亲提交作为整合凭据。
