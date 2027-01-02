# 织序 Next · 艾诺科个人会话恢复

2027-01-02 · main **afecb4a7e952dbd6e615905f055862c541fbae02** · [#348](https://github.com/clearisok/zhixu-erp/issues/348) · [个人会话恢复 v1](https://github.com/clearisok/zhixu-erp/issues/348#issuecomment-8298339824) · [范围和隔离验收](tasks/active/issue348-recovery.md)

本轮仅开发和隔离测试。本人启用自动登录且织序会话有效时，服务重启后恢复连接。此前已连接的账号在工具实际需要时按需重连。状态刷新不登录，账号暂停、阻断或解绑时不恢复。上传和付款单草稿仍须本人核对并手动确认。没有更改正式权限、数据或生产环境。

保留 [#344 国内领料补采故障隔离](tasks/active/issue309-domestic.md)和 [#340 合同附件防重](tasks/active/issue326-batch-review.md)。[上版状态](tasks/completed/2027-01-02-348-main/CURRENT_STATE.md)与[原接力](tasks/completed/2027-01-02-348-main/AI_HANDOFF.md)保留各自发布范围。

下一步按 [#348](https://github.com/clearisok/zhixu-erp/issues/348) 核对工程证据。真实重启恢复、正式合并部署与用户验收均未执行。
