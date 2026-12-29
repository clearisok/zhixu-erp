# Next 经销报价 v3.4 · 新报价版本待客户确认

2026-12-29 · [用户要求](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8173599569) · [草稿 PR #276](https://github.com/clearisok/zhixu-erp/pull/276) · [逐色匹配](color-plans.md)

新建报价版本时，所有复制的方案均待客户重新确认。旧版已确认的价格、对应的历史记录和订单实际采用依据保留。整单选择跟进不代替客户确认。

## 复现与核对

从干净的 `chore/quote-preview-design-275` 分支 `7b2c0c624781983b8902584cf94db4cd63a4ccfa` 继续。合成合同两色原确认价为 ¥31 和 ¥36。从「版本与价格」带原价定位打开「维护报价版本」并创建新版。修复前接口已返回新版两项未确认，页面返回却仍选中 V1。通过「查看报价单」进入时，切换网址还可能重新载入旧快照。

1. 从「维护报价版本」或具体方案的「查看报价单」创建新版。[基础资料](verification-confirmation/new-revision-base.png)显示新版及「待客户确认」。刷新后仍是新版。
2. 用页面返回或浏览器后退打开[版本与价格](verification-confirmation/new-revision-pending.png)，当前版两项均显示「待确认」和拟报价。[手机视图](verification-confirmation/new-revision-mobile.png)保留同一口径。切到旧版仍为已确认。
3. 新版仅重新确认素色时，彩条仍待确认。旧订单成交单价保留。未改版时查看历史价格仍保留原定位。

沿用 [新修订的确认清空规则](../../../features/QUOTE_CENTER.md)。只修复页面定位及确认状态显示，不改报价、成本、确认写入、订单跟进或数据库结构。仅用隔离模拟数据验证，待用户验收。
