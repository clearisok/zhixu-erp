# 织序 Next · 报价工作台待办

2026-12-30 · main **6216dd56565b7f6d896e1456b6eda8536d4f3543** · [#275 v3.10](tasks/active/issue275/quote-tasks-v310.md) · `feat/quote-tasks-275` · [用户授权](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8212371889)

跟进中的方案工作台按当前查询范围统计六类待办。筛选后再分页，每款仅展示一条提示。成交订单按颜色匹配，负差额取同方案的确认价减含加成成本价，未确认不显示差额。权限不足时不返回该项计数或提示。沿用原确认、采用和汇率处理流程，没有数据库或写入规则变更。

功能提交 `7f3ff997`。[隔离验证与截图](tasks/active/issue275/quote-tasks-v310.md#验证)使用模拟资料，Next 报价浏览器 14 项和 Server 报价界面 89 项通过。发布前仍需独立授权和人工验收。本次只创建 PR，未合并、未部署。全范围统计按批读取，正式环境大数据量延迟尚未验证。历史订单批量关联不在本次范围。

[上次交接和主线整合](tasks/completed/2026-12-30-before-quote-275-v310/CURRENT_STATE.md)保留 #289 建单检查、#311 标志及 #275 报价恢复的记录。
