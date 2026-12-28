# Next 报价速览 v2 · 开发与工程验收

[需求 #275](https://github.com/clearisok/zhixu-erp/issues/275) · [原草稿 PR #276](https://github.com/clearisok/zhixu-erp/pull/276) · [批准的设计 v2](https://github.com/clearisok/zhixu-erp/blob/bee81b7542d81ffb4353542ccbb633fcb6bd3359/docs/tasks/active/issue275/README.md) · [离线交互稿](preview.html)

## Codex 转录用户决定

2026-12-28 11:17 北京时间，本次方案评审对话。[已回读的原始决定](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8137713814)

> 可以，按方案 v2 开始开发，更新原来的 PR，不要合并不要部署

本次开发沿用 `chore/quote-preview-design-275`。核实 origin/main 为 `8e18ae7e0fdfe1e87b6cefe385843f1b0d7e5e0e`。开发起点为干净的 v2 设计提交 `bee81b7542d81ffb4353542ccbb633fcb6bd3359`。用户授权既有 Next 经销报价的速览、五字简称和调价短原因及相关接口，不含人工业务验收、合并或发布。

## 从实际页面核对

使用 [实现提交 ea727136](https://github.com/clearisok/zhixu-erp/commit/ea7271363b819e83f3271e87412a693509b14319) 重新构建，以下为隔离 Chrome 的合成样例，日期、款号和金额仅用于验算。上方的 ¥30.28 来自该样例当前估算。选中「客户议价」后，表内该档含加成成本为 ¥29.59，报出价为 ¥29.60，客户确认为 ¥28.00。

![同一方案六次调价，展开历史后查看客户议价](verification/history.png)

[单版单方案](verification/quote-1440.png) · [一次调价与窄屏](verification/board-price-390.png) · [多修订多方案](verification/multi-revision.png) · [新简称保存及旧估算来源](verification/label-board.png)

[创建修订](verification/label-revision.png) · [创建价格方案](verification/label-plan.png) · [调价确认](verification/preview.png)

## 验收路径

| 操作 | 预期及已核实结果 |
| --- | --- |
| 在明细单独修改当前估算，保存后返回工作台 | 首格按保存后的估算显示到分。隔离库将 0 改为 31.20 后，四组方案与原价全部保持原值。缺估算、缺金额、无权、旧来源分别处理 |
| 新建或复制价格方案，再复制修订 | 「加绣花」与对客全名分开保存，「换面料」和原原因分类一并保存。六字拦截、五字上限、中文组词、重名区分、受限保存与客户文件隔离均已检查 |
| 调价后再追加范围 | 调价短原因仅属于该批次。修改短原因须重新预览。旧草稿可打开，手动追加重新填写，历史没有短原因时不推断 |
| 同一方案连续调价、同日替代、切换历史行 | 零、一次、三次、六次调价分别可见 1、2、4、7 行。超过三次或多组并存先显示最新档。收起后返回本组可见行。上方独立估算不随选行改变 |
| 打开报价、返回、切款和切账号 | 右下定位所选价格，左侧箭头保留原入口。返回恢复筛选、行和位置。快切时丢弃过期响应，读取失败可重试。成本可见、销售受限时定位同一方案原价。没有金额权限时保留原入口 |

## 实现边界

- [只读接口](../../../../server/quotes/fx-ledger/price-summary.ts)沿用可信会话与报价权限，只取所选报价。方案成本用当档成本加成，不计销售调整额。缺前档、成本依据冲突或无历史快照时不推算差额。完整原因、订单、原始快照和凭据不下发到速览。历史、估算、工价、销售与调价原因分开授权。
- [工作台](../../../../features/next-desk/board/quote-price-inspector.tsx)和[选择规则](../../../../features/next-desk/board/price-selection.ts)使用完整方案身份与档位 ID。沿用报价总览和原列表的会话返回机制。选择不会改默认修订、客户确认或成交。超过 500 行明确引导至完整报价，500 个方案在测试中含事务控制共 13 条 SQL。
- [简称校验](../../../../features/quote-center/model/quote-short-label.ts)、[版本命令](../../../../server/quotes/version-workflows.ts)与[调价命令](../../../../server/quotes/fx-ledger/registry.ts)共用同一字符规则。保存沿用既有 JSON 字段，无数据库迁移和历史重写。回退时恢复旧界面及读取入口，保留已写字段，不清库、不改存储键。
- 真实记录的人工验收待用户进行。各价格行只展示可证明的方案成本，历史人工估算与调价档没有一对一记录。

## 工程检查

2026-12-28 在 Node 24、隔离 PostgreSQL 16 和独立 Chrome 配置上运行。生产模式 Next 构建使用仓库现有 Next 开关，未连接线上数据。前端类型检查、ESLint、前后端构建通过。项目测试 1,146 项、报价客户端与调价单测 142 项、报价及调价数据库集成 203 项、实际 Chrome 页面 5 项均通过。使用真实临时目录运行证据路径检查，未关闭符号链接保护。测试发现的全局表格最小宽度冲突已在速览表局部修正。

[价格读取](../../../../server/integration/quote-price-summary.integration.test.ts) · [录入](../../../../server/integration/next-quote-short-label-ui.integration.test.mjs) · [调价](../../../../server/integration/next-fx-ledger-ui.integration.test.mjs) · [多次调价与重试](../../../../server/integration/next-quote-price-history-ui.integration.test.mjs) · [响应式与权限](../../../../server/integration/next-quote-workspace-ui.integration.test.mjs) · [返回](../../../../server/integration/next-quote-row-ui.integration.test.mjs)

发布基线按核实的 main 执行，17 个界面路径纳入本 PR 的 V3 影响记录，192 项基线测试通过。历史决策证据按实现提交前向绑定，原有截图未覆盖。
