# 织序 Next · 同步记录 v1

2026-12-29 · main **84a18c28d0ba4a124453b9472b9901b3e534f0f5** · [#298 同步记录 v1 本机验收](tasks/active/issue298-sync-audit.md)

[同步审计](features/AINUOKE_SYNC_AUDIT.md)增加待应用保护、导出范围确认、快捷筛选与键盘焦点恢复。仅在本机用隔离样例验收，保留正式登录与双权限。Safari 已核对跨页文件与详情返回。补充结果播报、按钮业务名称及跳到分页。自动语音可能被打断，可从查询和已选的仅失败开关复核总数。多尺寸修复涵盖两视图的操作列、切换定位、触控输入和手机详情宽度。详见[复测步骤](tasks/active/issue298-sync-audit.md#多尺寸复测)。待用户验收。未合并或发布到共享环境。

[PR #299](https://github.com/clearisok/zhixu-erp/pull/299) 已在独立分支依次对齐报价与订单更新。保留双方发布证据和[两份 UI 文件的影响记录](release/ui-changes/issue298-sync-audit.json)。按本页顶部的 main 执行发布检查，验收限本机隔离实例。

## 主线订单详情与分色分码

[PR #301](https://github.com/clearisok/zhixu-erp/pull/301) 已合入主线。以下为 [#300](https://github.com/clearisok/zhixu-erp/issues/300) 的历史范围。

[内网公共采集](features/NEXT_EDGE.md)在原租约内独立读取订单分色分码。通过目录与分色双读、签名交接及原订单刷新事务逐单核对。[分批与恢复说明](tasks/active/issue300-orders.md)区分更新、未变与待核。恢复任务先检查清单指纹、当前阶段、未决签名包和已确认回执。按来源 ID 和合同号核对，拒绝跨阶段或过期证据。

[合并及部署授权](https://github.com/clearisok/zhixu-erp/issues/300#issuecomment-8180775905)要求先完成隔离测试及配对备份恢复验证。工程验证、线上启用、实际覆盖及人工验收分别由 Issue 记录。发布前已核实 [PR #297](https://github.com/clearisok/zhixu-erp/pull/297) 对应的应用。

[前序版本、证据及限制](tasks/completed/2026-12-29-quote-275-v36/AI_HANDOFF.md)

实现与 D300 证据 `aba7a6b290462bfdc3416c62f1a1baef6005c3e0`。合成环境验证覆盖重复交接、异常保留、人工交期保护、分阶段恢复和自动调度。
