# Next 直采出运核对 · #283 v2

2026-12-28 · [需求](https://github.com/clearisok/zhixu-erp/issues/283) · [v2 方案与交互对照](https://github.com/clearisok/zhixu-erp/issues/283#issuecomment-8144667078) · [用户批准开发及提交评审](https://github.com/clearisok/zhixu-erp/issues/283#issuecomment-8144671709) · [沿用的 v1 保护范围](https://github.com/clearisok/zhixu-erp/issues/283#issuecomment-8144063416)

控制台从已核实的 main `4871ecec678c479374ebb7461e16a636ed0c9265` 创建 `feat/module-283`。初始 HEAD 同基线，工作树干净。V3 范围仅含直采出运核对、到厂与相关明细、日历、导出、跟进和排单依据。仅批准开发、隔离测试及 PR 评审。手工台账、旧 ERP、报价和采集接口不变。

## 页面验收路径

| 场景 | 预期显示与操作 |
| --- | --- |
| 已实际出库，出运单草拟、作废或空白 | 按时效展示，在「实际到厂」主动确认。单位文字不同可核对原值 |
| 全票未出库或仅预约 | 「待出库」，等待同步，无需逐行处理，不开放签收 |
| 部分行未出库 | 在总表、单合同或整票明细点「处理待核对」。显示整票范围、异常行、原单号、数量及原因 |
| 已部分出库、重复关联、数量不符或缺少依据 | 查看差异，不能整行移出，不能签收 |
| 明确未出库的行 | 默认保留。点「移出本票」，核对剩余行数后确认。关闭或返回不会提交 |
| 移出后 | 只按剩余行重算日期和范围，查看日历、明细、导出和物料跟进。「已移出」中可以查看记录，签收前可恢复 |
| 补出库或换分配 | 旧移出不掩盖新事实，旧确认窗口失效。已签收票保留原存档，不扩大签收范围 |

在 1440 与 390 宽度下使用合成票据，分别验证桌面、触控、只读、数量差异、撤回、临时补出库和签收路径。可用 [浏览器与接口夹具](../../../server/integration/next-follow-up.integration.test.mjs) 重现。浏览器证据只含隔离环境合成资料。

## 实施与回退

- [核对与可见范围](../../../server/cargo/shipment-review.ts)按全票计算，筛选只改变列表。出库明细按类别与 ID 去重。签收依据 v3 绑定逐行出库、物料与单位，保留旧凭据，v1 仅在原归档完整核验后恢复。
- [处理接口](../../../server/cargo/shipment-action-routes.ts)复用订单归属和批次事务锁，重新读取权限、快照、历史操作和签收范围。超一小时、冲突或并发变化须刷新。移出与恢复逐次追加，包含历史的签收请求绑定操作版本。存在未恢复的移出行时先恢复再归并，保留签收前恢复能力。
- [0078](../../../database/migrations/0078_shipment_actions.sql) 单独追加处理记录，应用仅可读取回放所需列。原单、需求、库存、其他分配以及 0073、0076 历史记录保持不变。上线前须另行批准、备份并演练恢复。回退保留新增记录，暂停受影响票的签收和归并，防止旧客户端扩大处理范围。

## 工程验证 · 2026-12-28

[功能提交 063db281](https://github.com/clearisok/zhixu-erp/commit/063db28196d2db3e813762a5cc719b76c81a9f57) 与远端一致。[Issue 进展](https://github.com/clearisok/zhixu-erp/issues/283#issuecomment-8145129870)。本机 macOS、Node 24、隔离 PostgreSQL 16 和真实 Chrome。各组可能重合，不累加计数。

| 检查 | 结果 |
| --- | --- |
| `npm run typecheck`、`npm run lint`、`npm run server:build`、`npm run build` | 均通过 |
| 干净工作树运行 `sh ops/junto-next/build.sh` | 独立构建、服务端编译和提交标识核对通过 |
| `npm test` 和 `npm run test:release-baseline` | 分别通过 1146 项和 192 项，均无跳过 |
| 出运、签收和浏览器专项 | 42 项通过，包括跨合同复用、恢复后再移出、旧签名重放、角色撤权、签收后补出库与窄屏交互 |
| 物料、跟进、排单与页面联测 | 72 项通过，无跳过。物料夹具补齐关联账本并显式区分预约与实际出库，保留原库存和差额断言 |
| 迁移及权限 | 隔离库验证迁移前已存在的登记和归并保留、重复激活、不可修改及应用角色列限制。未迁移业务库 |
| `npm run check:release-baseline -- --base-sha 4871ecec678c479374ebb7461e16a636ed0c9265` | 在功能提交绑定两份文档的新版本后通过，13 页、68 项能力、9 个 UI 文件。既有证据 ID 和哈希保持原样 |

隔离复现需先构建 Next，指定临时 PostgreSQL 和 Chrome 的测试运行时。以下两组分别为出运专项和物料联测。设置 `WEAVEOPS_DRILL_EVIDENCE=1` 可保留浏览器截图，目录见各组测试输出的 `Isolated evidence`。结果摘要见本页与 Issue，原图经开发对话交付。

```sh
node --import tsx --test --test-concurrency=1 server/integration/{direct-freight.test.mjs,direct-freight-ui.integration.test.mjs,next-follow-up.integration.test.mjs}
node --import tsx --test --test-concurrency=1 server/integration/{start-follow.test.mjs,next-start-follow.integration.test.mjs,follow-up.test.mjs,follow-page.test.mjs,next-direct.integration.test.ts,next-tracking-index.test.mjs,next-tracking.integration.test.mjs,next-ledger-loading-ui.integration.test.mjs,next-ledger-viewport-ui.integration.test.mjs,material-field-groups.integration.test.mjs,direct-freight.test.mjs}
```

[Next 出运批次入口](https://next.weaveops.top/transit)仍为原发布版本。候选尚未合并、部署或由用户验收。未在真实单据执行移出、恢复、归并或签收。真实部署前还需核实当前数据与业务角色。
