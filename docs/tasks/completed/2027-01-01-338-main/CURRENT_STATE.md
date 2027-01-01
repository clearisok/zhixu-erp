# 织序 Next · 同一供应商已上传发票对账

2027-01-01 · main **c6543e590498d0c4f66dc4875ee23279e9a023d4** · [PR #325](https://github.com/clearisok/zhixu-erp/pull/325) · [第二批整合授权](https://github.com/clearisok/zhixu-erp/issues/315#issuecomment-8281715690) · [已上传发票对账 v3.1](../../../tasks/active/issue315-toolbox.md)

同时有上传与收票工具访问权限的员工可从本人已验证的上传回执勾选同一供应商的发票，无需再导入。按原件与页段复核并查询待应付，已有申请仅回查。保留主线分项授权，建单须有独立权限，由本人经指定 192 内网单独手动确认，只保存草稿，不送审、不付款。

保留第一批已发布功能以及 [#277 订单同步](../../../features/AINUOKE_SYNC_RELIABILITY.md) 对有效订单、完整绑定、来源归属和人工交期的保护。已验证来源上限 1,400 行，人工入口 1,000 行。开票需求、重连后合同复核与个人会话规则不变。

合成发票的浏览器验收通过。真实单据、既有申请占用及保存回执尚待用户核验。本阶段仅整合与隔离验证。由整合对话核实 CI、依次完成 #325 与 #337 后统一发布，现场业务验收由用户完成。

[整合前主线](../../../tasks/completed/2027-01-01-325-sync/main-CURRENT_STATE.md) · [原分支](../../../tasks/completed/2027-01-01-325-sync/325-CURRENT_STATE.md) · [操作](../../../features/NEXT_DESK.md) · [内网授权](../../../features/NEXT_EDGE.md)
