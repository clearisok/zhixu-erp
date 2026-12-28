# Next 经销报价 v3 · 价格与成本

[需求与设计](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8138955817) · [用户决定](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8143778389) · [原草稿 PR #276](https://github.com/clearisok/zhixu-erp/pull/276) · [v2 历史验证](implementation.md)

## Codex 转录用户决定

2026-12-28 北京时间，报价中心本机 Next 评审对话。

> 可以，按现在本机 Next 预览的 v3 方案开始开发，更新原来的 PR，不要合并不要部署

> 允许仅同步 main 到 PR 分支，解决冲突

沿用 chore/quote-preview-design-275。开始时工作区干净，远端与本地均为 670c1669ad203eab1a008b569885a2ff14f80135。原基线 8e18ae7e0fdfe1e87b6cefe385843f1b0d7e5e0e。授权仅更新原 PR 及单向同步主线，未授权将 PR 合入主线、运行真实迁移、发布或替用户验收。

## 核验范围

- 当前主推修订按是否确认分区。列表显示款式图、价格和确认状态。工作台取消交期选择，查看最新档。旧版仍有订单采用才提醒。原报价、调价历史和在用订单可追溯。
- 每个方案从自己的报价用料和工价带入独立估算。修改成本不改报价。复核历史、报价依据及确认时点区分显示。不把旧整单估算分摊到新方案。内部汇总先按同一方案求差额。对客文件不输出内部核价信息。
- 确认价、凭据和估算版本留档。纯议价不动估算。改汇重算本方案内部美元工价。可暂存后再次确认，正式调价保留原报出价和旧成交。品牌、订单逐色议价和财务冻结继续沿用原流程。
- 迁移 0078 只追加两张表与保护约束。仅在隔离库验证。若需回退，先暂停新写入并核对已采用的价格与估算，保留新增记录，不执行删表或回滚业务数据。当前无正式环境变更。

## 实际页面与复核步骤

使用本机 Next 生产模式构建、隔离 PostgreSQL 16 和 Chrome，以下为合成款式。金额均按每件人民币展示。测试账号权限不同，财务视图没有确认操作。

| 操作 | 页面核验 |
| --- | --- |
| [改版](verification-v3/current-revision.png) 后选择 PT-042 | 只显示当前修订的两个待确认方案。[全部记录](verification-v3/grouped-revisions.png) 可回查早期价格。 |
| [确认一个方案](verification-v3/v3-partial.png) | 基础价格确认 ¥45.20，估算 ¥44.57，差额 +¥0.63。加厚款保持待确认，仍能独立点击 [确认价格](verification-v3/v3-confirm-390.png)。 |
| SK-222 [填写确认依据](verification-v3/v3-confirm.png) | 先查看 [低价提示](verification-v3/v3-low-price.png)，再确认 ¥48.50。保存当时估算 ¥41.41。 |
| [复核内部工价](verification-v3/v3-cost.png) | 美元工价改为 2.60，内估变为 ¥43.80，原报出价 ¥41.40 和确认时估算保持原值。 |
| [单独议价](verification-v3/v3-negotiation.png) 和 [改汇试算](verification-v3/v3-adjust.png) | 只议价时内估不变。汇率由 6.70 变为 6.60，内估变为 ¥43.49。保留原报出价，确认价拟改为 ¥48.20。 |
| [暂存后重新打开](verification-v3/v3-resume.png) | 刷新后补齐依据再确认。[最新差额](verification-v3/v3-confirmed.png) 为 +¥4.71。[留档记录](verification-v3/v3-history.png) 分别保留 ¥41.41 和 ¥43.49。 |
| [查看连续六次调价](verification-v3/history-overview.png) | 核对同日替代、适用期和历史采用。完成、取消的订单保留关联，不计入在用。检查窄屏 [工作台](verification-v3/board-price-390.png) 和 [版本页](verification-v3/overview-390.png)。 |

## 工程验证与边界

- 开发提交 [5ef42a07](https://github.com/clearisok/zhixu-erp/commit/5ef42a07f1507f2c627e48a2122f8111ebf65d87)。同步提交 [ba732d51](https://github.com/clearisok/zhixu-erp/commit/ba732d51c67383934b34b17471944cc927b98e8a) 的另一个父提交为已核实的 main 4871ecec678c479374ebb7461e16a636ed0c9265。保留两条决策历史和旧版截图。后续复核修正了无简称时的修订标题，隐藏未变化的报出价差额。
- Node 24 类型检查、ESLint、Next 生产模式构建、服务端构建、项目测试 1,152 项、报价和汇率单测 142 项、隔离集成 234 项、Chrome 页面回归 6 组通过。发布基线独立运行 192 项通过，与项目测试有重叠。按上述 main 检查 V3 影响清单共 25 个界面文件。
- 覆盖同方案 ID 跨修订隔离、权限不足、并发版本、暂存及恢复、来源变化、人民币工价、旧美元内估不能误用人民币换算占位值、关联订单、客户文件和内部导出。币种更改时须在成本明细重新带入并核对。完整价格历史保留工作台 500 条保护，超限从版本页查看。
- 仅本地工程核验。真实客户、生产数据迁移、实际岗位验收和部署均未执行。
