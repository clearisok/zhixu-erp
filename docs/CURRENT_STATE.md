# 织序 Next · 同步记录 v1

2026-12-29 · main **a0ca346c84418e0a444461283f17dd93f3e1c1e3** · [#298 同步记录 v1 本机验收](tasks/active/issue298-sync-audit.md)

[同步审计](features/AINUOKE_SYNC_AUDIT.md)增加待应用保护、导出范围确认、快捷筛选与键盘焦点恢复。仅在本机用隔离样例验收，保留正式登录与双权限。Safari 已核对跨页文件与详情返回。补充结果播报、按钮业务名称及跳到分页。自动语音可能被打断，可从查询和已选的仅失败开关复核总数。多尺寸修复涵盖两视图的操作列、切换定位、触控输入和手机详情宽度。详见[复测步骤](tasks/active/issue298-sync-audit.md#多尺寸复测)。待用户验收。未合并或发布到共享环境。

## 主线报价中心 v3.6 更新

[范围与验证](tasks/active/issue275/quote-prices-v36.md) · [原需求 #275](https://github.com/clearisok/zhixu-erp/issues/275)

[报价中心](features/QUOTE_CENTER.md)统一[成本价](features/ESTIMATE_COST.md)、报价、确认价和单件差额。单件差额仅用客户确认价减含加成成本价。填写报价合并金额与构成。普通保存和上传期间可继续编辑、切换页签。v3.6.1 在保存成功后自动续存等待期间的修改，单独上传仍需手动保存表单。[版本页](features/QUOTE_FX_LEDGER.md)补充确认与采用信息，删除前检查整份报价的确认和订单记录。

保留[逐色跟进与整单采用](tasks/active/issue275/adopt-revision.md)及[订单成交来源](features/ORDER_BUSINESS_SOURCE.md)。沿用原台账启用范围和数据库结构。无新增迁移。主线已合入 [PR #297](https://github.com/clearisok/zhixu-erp/pull/297)。[合并前记录](https://github.com/clearisok/zhixu-erp/blob/a0ca346c84418e0a444461283f17dd93f3e1c1e3/docs/CURRENT_STATE.md)保留原基线、验证范围及 [PR #276 发布记录](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8176498279)。

[前序基线、主线功能及历史验证](tasks/completed/2026-12-29-quote-275-v35/CURRENT_STATE.md)
