# 织序 Next · 上传批次核对与已上传发票对账

2027-01-01 · main **167548f30e04b045d135deea4c160fa00f01c7f0** · [PR #337](https://github.com/clearisok/zhixu-erp/pull/337) · [第二批整合授权](https://github.com/clearisok/zhixu-erp/issues/326#issuecomment-8282516402) · [批次核对 v1.1](../../../tasks/active/issue326-batch-review.md)

批次报告可直接点「重新核对本批」。有手动上传权限时显示「手动确认上传」。单一供方名称疑似漏一字时并列显示扫描结果和主单并突出差异，仍须本人核实原件。过期结果须重查，标记与附件矛盾时仍拦截。核对不发送附件。

保留 [#325 已上传发票对账](../../../tasks/active/issue315-toolbox.md)。双工具访问资格允许从本人有效回执选择同一供应商的发票。合同发票上传与收票建草稿各自独立授权，限本人通过指定 192 内网手动确认，已有申请只回查，不送审、不付款。[#277 订单同步](../../../features/AINUOKE_SYNC_RELIABILITY.md) 的完整绑定、来源归属和人工交期保护不变。

本次仅整合、隔离验证和提交分支。整合对话在远端检查全部通过后负责合并并统一部署，用户验收。未处理真实单据。

[整合前主线](../../../tasks/completed/2027-01-01-337-sync/main-CURRENT_STATE.md) · [原分支](../../../tasks/completed/2027-01-01-337-sync/337-CURRENT_STATE.md) · [操作](../../../features/NEXT_DESK.md) · [内网权限](../../../features/NEXT_EDGE.md)
