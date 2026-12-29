# 织序 Next · 同步记录 v1

2026-12-29 · main **a0ca346c84418e0a444461283f17dd93f3e1c1e3** · [#298 同步记录 v1 本机验收](tasks/active/issue298-sync-audit.md)

[同步审计](features/AINUOKE_SYNC_AUDIT.md)增加待应用保护、导出范围确认、快捷筛选与键盘焦点恢复。仅在本机用隔离样例验收，保留正式登录与双权限。Safari 已核对跨页文件与详情返回。补充结果播报、按钮业务名称及跳到分页。自动语音可能被打断，可从查询和已选的仅失败开关复核总数。多尺寸修复涵盖两视图的操作列、切换定位、触控输入和手机详情宽度。详见[复测步骤](tasks/active/issue298-sync-audit.md#多尺寸复测)。待用户验收。未合并或发布到共享环境。

[PR #299](https://github.com/clearisok/zhixu-erp/pull/299) 从 `3a17dad2` 对齐上述主线。保留两侧的发布证据与[两份 UI 文件的影响记录](release/ui-changes/issue298-sync-audit.json)。发布检查以本页顶部的 main 为准。验收限本机隔离实例。

## 主线报价中心 v3.6 更新

[范围与验证](tasks/active/issue275/quote-prices-v36.md) · [原需求 #275](https://github.com/clearisok/zhixu-erp/issues/275)

[报价中心](features/QUOTE_CENTER.md)统一[成本价](features/ESTIMATE_COST.md)、报价、确认价和单件差额。单件差额仅用客户确认价减含加成成本价。填写报价合并金额与构成。v3.6.1 按[用户决定](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8178776952)在普通草稿写入成功后自动续存更新的输入。每次使用最新版本，保留同步范围选择、失败停止与冲突核对。单独上传不触发整份报价保存。[版本页](features/QUOTE_FX_LEDGER.md)补充确认与采用信息，删除前检查整份报价的确认和订单记录。

保留[逐色跟进与整单采用](tasks/active/issue275/adopt-revision.md)及[订单成交来源](features/ORDER_BUSINESS_SOURCE.md)。沿用原台账启用范围和数据库结构。无新增迁移。主线已合入 [PR #297](https://github.com/clearisok/zhixu-erp/pull/297)。[合并前记录](https://github.com/clearisok/zhixu-erp/blob/a0ca346c84418e0a444461283f17dd93f3e1c1e3/docs/AI_HANDOFF.md)保留原基线、验证范围及 [PR #276 发布记录](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8176498279)。

[前序基线、主线功能及历史验证](tasks/completed/2026-12-29-quote-275-v35/AI_HANDOFF.md)

v3.6 程序与模拟验收材料见 `bca5504c576171455624214c1484291ea6b3da3a`。自动续存与并发冲突测试见 `557d421e5d6408e10bdfb89ec139abd70baf2b52`。[界面影响清单](release/ui-changes/issue275-quote-prices-v36.json)覆盖 18 个路径。延迟保存回包后仅点击一次保存，连续修改两轮应共写三次。冲突后保留最新输入并停止。单独上传不自动提交表单。实际业务验收待用户确认。
