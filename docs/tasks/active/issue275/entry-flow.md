# Next 经销报价 v3.2 · 分步录入与改版跟进

2026-12-28 北京时间 · [本轮用户要求](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8155279089) · [原确认规则](confirmation-lock.md) · [草稿 PR #276](https://github.com/clearisok/zhixu-erp/pull/276)

用户要求精简成本标题、重排明细、增加修订日期、让未确认的订单跟进新版本，并按基础资料、成本、报价的顺序录入。适用范围为启用价格台账的 Next 经销报价。仅使用本机模拟环境验证，无合并、部署或用户验收结论。

## 操作和口径

| 场景 | 本机核对方式 |
| --- | --- |
| 新建报价 | [空白草稿](verification-v32/blank-required.png)缺资料时提示具体字段。补齐款号、款名、品牌、客户业务员和数量后进入成本步骤。 |
| 新建价格方案或更新报价版本 | [基础资料](verification-v32/entry-base-1440.png)保留可复用的资料，方案数量按各自设置。进入[填写成本](verification-v32/entry-cost-1440.png)后先维护面辅料、工价、其他费用和成本加成。缺少工价等关键信息时不会进入报价。 |
| 保存成本，填写报价 | [报价](verification-v32/entry-price-1440.png)和[手机端](verification-v32/entry-price-390.png)同时显示含加成的估算总成本、报价加成、拟报价和差额。按当前方案保存，核对另一个方案不变。修订共用的基础资料仍按原规则共享。 |
| 成本明细 | [桌面](verification-v32/cost-confirmed.png)和[手机](verification-v32/cost-390.png)按面辅料、加工与费用分区。副标题保留修订和方案名。查看和内部 Excel 导出沿用只读与权限校验。 |
| 样板改小 | [工作台](verification-v32/follow-board.png)同时显示新修订跟进和实际采用的版本。[版本与价格](verification-v32/follow-prices.png)逐色显示原成交价，筛选跟进的修订也可以找到这张订单。日期取每版创建日，按北京时间显示。[窄屏](verification-v32/grouped-revisions-320.png)保持等宽标签。 |

## 实现选择和边界

- 成本首稿使用本方案的明细输入。用户选择保存成本时独立留存内估，即使两套数值相同，后续单独调报价加成也保留该次内估。进入报价时沿用首稿作为起点。允许在确认前回到成本步骤单独复核。再次打开已有草稿时按资料和复核状态继续。若进入报价前已有另一人保存新内估，先停留在成本步骤核对最新金额。首次确认仍锁整版。
- 跟进关系从各颜色所用的方案 ID 和连续修订来源推导，按最新默认修订显示。尚未采用的暂存选择可继续新版本或查看原暂存。已采用价继续执行，确认新价不会直接为订单换价。缺少方案、分支不连续、锁价、财务冻结或已结束的订单不自动跟进。此处保留既有成交、采用和冻结规则。
- 用户已指定录入顺序。首稿复用方式、恢复步骤和展示跟进时保留实际采用版本是本次实现选择，待用户核对。没有迁移旧订单或回填历史。

## 检查入口

临时 PostgreSQL 用例见 [改版跟进](../../../../server/integration/quote-order-follow-up.integration.test.ts) 和 [方案内估](../../../../server/integration/quote-plan-estimates.integration.test.ts)。Chrome 用例见 [空白报价](../../../../server/integration/next-quote-entry-blank-ui.integration.test.mjs)、[多方案](../../../../server/integration/next-quote-entry-flow-ui.integration.test.mjs)、[改版、确认和调价](../../../../server/integration/next-quote-plan-actions-ui.integration.test.mjs) 和 [窄屏日期](../../../../server/integration/next-quote-workspace-ui.integration.test.mjs)。截图来自隔离的模拟账号，供人工复核。

本轮源提交 `91073a64`。本机 TypeScript、ESLint、Server 构建、Next 生产构建和 10 项 Next Chrome 测试通过。独立 Server 构建下另验订单议价 8 项。临时 PostgreSQL 的报价相关测试 244 项，订单及权限相关测试 81 项，报价与台账单测 142 项通过。没有在共享环境运行迁移。
