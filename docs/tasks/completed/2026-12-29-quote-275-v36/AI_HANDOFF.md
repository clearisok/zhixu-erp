# 织序 Next · 报价中心 v3.6

2026-12-29 · main **676542daff0fbd03bdf0091bbaf065b951b7a935** · [#275](https://github.com/clearisok/zhixu-erp/issues/275) · 分支 `feat/quote-prices-275` · [范围与验证](../../../tasks/active/issue275/quote-prices-v36.md)

[报价中心](../../../features/QUOTE_CENTER.md)统一[成本价](../../../features/ESTIMATE_COST.md)、报价、确认价和单件差额。单件差额仅用客户确认价减含加成成本价。填写报价合并金额与构成。v3.6.1 按[用户决定](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8178776952)在普通草稿写入成功后自动续存更新的输入。每次使用最新版本，保留同步范围选择、失败停止与冲突核对。单独上传不触发整份报价保存。[版本页](../../../features/QUOTE_FX_LEDGER.md)补充确认与采用信息，删除前检查整份报价的确认和订单记录。

保留[逐色跟进与整单采用](../../../tasks/active/issue275/adopt-revision.md)及[订单成交来源](../../../features/ORDER_BUSINESS_SOURCE.md)。沿用原台账启用范围和数据库结构。无新增迁移。上次[正式 Next 发布](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8176498279)属于 [PR #276](https://github.com/clearisok/zhixu-erp/pull/276)。本次等待评审和业务验收，未合并、未部署。

[前序基线、主线功能及历史验证](../../../tasks/completed/2026-12-29-quote-275-v35/AI_HANDOFF.md)

v3.6 程序与模拟验收材料见 `bca5504c576171455624214c1484291ea6b3da3a`。自动续存与并发冲突测试见 `557d421e5d6408e10bdfb89ec139abd70baf2b52`。[界面影响清单](../../../release/ui-changes/issue275-quote-prices-v36.json)覆盖 18 个路径。延迟保存回包后仅点击一次保存，连续修改两轮应共写三次。冲突后保留最新输入并停止。单独上传不自动提交表单。实际业务验收待用户确认。
