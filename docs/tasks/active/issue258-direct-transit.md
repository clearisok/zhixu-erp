# Next 独立出运页只显示艾诺科 · Refs #258

## v1-A · 用户决定

2026-12-26 17:54 上海时间，Codex 转录本次对话中的[用户批准](https://github.com/clearisok/zhixu-erp/issues/258#issuecomment-8090183199)，对应[界面对照和方案 v1-A](https://github.com/clearisok/zhixu-erp/issues/258#issuecomment-8088345347)。

> 批准 #258 v1-A，出运批次只显示艾诺科，手工台账旧链接转到物流调度，开发并提交评审。

分支 `feat/258-transit-direct` 从已核实的干净 origin/main `4a250688645052f2eef119acda226c53dcc667db` 开始。仅开发与 PR 评审。合并、Junto Next 发布及 Windows 业务验收分别记录。

## 界面和导航 · V3

| 场景 | 原行为 | v1-A |
| --- | --- | --- |
| 直采版出运批次 | 页头「艾诺科 / 手工台账」 | 去掉整组按钮，保留刷新、同步时间、延迟提醒和快照日 |
| 侧栏或移动主导航 | 可继承其他页面的手工来源 | 仅带明确选择的合同，直达艾诺科 |
| 旧手工出运链接 | 独立手工页 | 替换当前地址，进入「订单流程 → 物流调度 → 手工台账」。旧行、批次和筛选丢弃，可能需要在合同内重选批次 |
| 跟单台手工「出运台账」 | 独立手工页 | 直接打开该合同的手工物流调度 |
| 手工物流调度 | 带有「批次明细与核对」回链 | 去掉回链，保留手工批次卡片、详情及原权限下的登记 |

沿用 [D209 和 D258](../../DECISION_LOG.md)。明确 source=gps 的链接仍读取艾诺科。原 source=manual、旧行或批次定位，以及未指定来源而仅带 q 或 filter 的原手工链接进入物流调度。指定合同不可见时不扩大范围。直采读取失败或无数据不显示手工兜底。物料追踪、排单和非直采版本继续沿用原规则。没有 API、表、权限、同步或数据改动，回退仅还原页面和导航。

## 验证

- [导航单测](../../../tests/next-flow.test.mjs) 验证明示合同、编码、权限和手工来源在不同页面的传递。
- [浏览器导航](../../../server/integration/next-ledger-loading-ui.integration.test.mjs) 以隔离 PostgreSQL 和 Chrome 运行 1440 × 1000 及 390 × 844，检查旧书签、手工物流调度、主导航和来源切换。比对导航前后的整份手工台账，另测读取失败和权限边界。
- [非直采来源隔离](../../../server/integration/next-source-boundaries-ui.integration.test.mjs) 保留原手工批次入口。[直采出运](../../../server/integration/direct-freight-ui.integration.test.mjs) 复验全局和合同、归并、到厂、筛选排序与导出。[焦点恢复](../../../server/integration/next-tracking.integration.test.mjs) 复验切窗、空白点击和权限变化。
- 本地合成数据的检查结果和截图随评审提交，最终提交和远端检查回链 [#258](https://github.com/clearisok/zhixu-erp/issues/258)。后续若获授权部署，在 Windows 验收全局列表、单合同及手工历史去向，复核归并和到厂入口，不使用真实单据做试写。
