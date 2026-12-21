# 第七阶段 · 上线前联合验收

2026-12-21 至 22 · [#200](https://github.com/clearisok/zhixu-erp/issues/200) · [样本决定](https://github.com/clearisok/zhixu-erp/issues/200#issuecomment-7917725931) · [原状态与接力](../completed/2026-12-21-before-phase7) · [第六阶段](phase6-next-fx-20261221.md)。

Codex 转录用户决定。上海时间约 23:41 开始本次会话核对。用户原话「按照你的规划，继续第七阶段，开展上线前联合验收，重点核对真实业务口径、历史数据兼容性、权限矩阵和备份恢复能力，保留所有现有数据和开发成果，暂不部署，也不恢复自动同步。」约 23:43 补充「使用仓库已有证据，另列待签收项」。

核实 main ab855176ee8721ed7e3e049a69850866b9be9269。独立工作树 chore/phase7-prelaunch-acceptance 从 main 建立，快进至第六阶段 a7142512669089b116cd3999fa67fa99422446a7，开工干净。原工作树 feat/quote-workspace-requests 的未跟踪 docs/AINUOKE_DATA_REQUESTS.md 保持 blob 0cef81305e36a89b18261cb0fa1ef1c552abdd40。验收范围不包含更改生产行为或权限。

**结论：暂缓上线，自动同步保持关闭。** 已有业务证据、旧演示库和隔离会话支持本地工程判断。现场账号、当期合同、实际备份及恢复时限尚未签收。[查看七项待签收内容](#另列待签收项)。[本地检查点回链](https://github.com/clearisok/zhixu-erp/issues/200#issuecomment-7918168689)。

## 来源生命周期与升级边界

- [目录生命周期](../../../server/ainuoke-source/catalog-lifecycle.ts)遵守 D198。旧版 50 条分页和现行 500 条分页的目录即使账号、报表和查询条件相同，也不能直接互证合同消失。[非空升级测试](../../../server/integration/ainuoke-source-deleted-upgrade.integration.test.ts)从 0059 旧结构向前升级，原字段、行及重复次数保持，迁移本身没有追加删除事件。旧采集格式不能证明完整性。同页大小的完整双读在绑定唯一时仅新增一笔来源事件。跨页大小且合同缺失时返回 catalog_lifecycle_scope_changed，发布回滚，旧目录指针、两份订单及原生命周期保留。
- 这会阻断此类历史环境的目录发布。恢复同步前须在获准的目标上核实原始证据的分页大小、完整性与缺失合同，单独评审跨分页的向前过渡和人工核对规则。不得人工改页码、重写历史证据或把缺失当作已删除。未判断线上是否存在此情形。
- [生命周期回归](../../../server/integration/ainuoke-source-deleted.integration.test.ts)将成功路径改用已有可靠双读合成夹具。原测试使用旧格式，并假定首批必定处理全部三单、0070 协议证据表不会追加记录。现在先确认合成队列初始化完成，单独核对每次尝试新增一笔证据，原证据逐行保持。认证失败、单遍缺失、分页不完整、范围错误、物料缺失及重复请求均不能造成误删。两个文件合计 11/11 通过。全程仅 FakeSelectedTransport，未连接艾诺科，也未恢复自动同步。

## 两份旧版快照与一次时点恢复

两份既有本机 Next 演示快照均为 2026-12-21 关机副本，仅读独立临时拷贝中的 weaveops_next。文件树没有符号链接，原快照文件内容摘要在演练前后相同。未启动原库、原启动器或同步服务，未读取其他 QA 库的业务行。演示账号与岗位测试账号分开。

| 核对项目 | pre-v3 14:25:39 | pre-v5 15:10:32 |
|---|---:|---:|
| 原表数量 / 序列 | 155 / 8 | 157 / 8 |
| 数据库归档字节 | 880,331 | 888,060 |
| 有效附件 / 修订引用 / 字节 | 5 / 5 / 199,360 | 5 / 5 / 199,360 |
| 已记账迁移及唯一待执行项 | 68，0070 | 68，0070 |
| 恢复后升级及重跑 | 159 表，69 条，重跑 0 | 159 表，69 条，重跑 0 |

- 仅在私有 Unix socket 上启动旧演示库的只读副本，无 TCP。已有角色的独立临时集群内新建空白数据库，校验自定义格式归档和配对对象，单事务恢复。按[快照与对象校验](../../../server/integration/next-recovery-evidence.mjs)核对所有 public 表排序内容、行数、序列值与使用状态、附件实际字节与引用。恢复后先比对，再仅在目标副本执行 runMigrations 和本机 cargo.sql，不运行 Seed。保留原表、原账本逐条记录、原报价聚合及成交版本。仅新增 0070 两张证据表，pre-v3 另补两张手工单据相关表。每份读回 5 份报价、7 个修订、11 个方案、4 单、2 单有采用、12 行物料、4 个批次、8 笔分配。旧样本没有手工单据流水，不能用它证明新流水可恢复。
- [时点与负例](../../../server/integration/next-prelaunch.integration.test.mjs)使用另建的合成库，保存有采购、出入库、分批发运、到厂、权限和审计的完整状态。合成源库在备份后将 60 套到厂补至 100，恢复库仍为 60。158 表、8 序列及 5 个附件比对通过。截断归档、非空目标、缺失附件、同长度内容损坏分别拒绝。此项恢复使用 --no-owner --no-privileges，不据此判断基础设施账号或 ACL 可恢复。未运行真实备份脚本、生产恢复、跨机切换、对象存储写入或故障接管。没有现场 RPO、RTO 或备份新鲜度结论。

## 权限交叉核对

两份演示快照均仅有一个管理员、一个角色及 67 个权限项，不能代表现场人员。以下为四个独立测试会话对同一份合同的 HTTP 实测。√ 表示本次测试账号获准，× 表示拒绝、空集合或金额字段受限。无登录访问订单、对账、排单、关账、报价、账号管理均为 401。

| 测试岗位 | 订单 | 物料 / 历史 / 登记 | 排单读 / 编辑授权 | 报价 / 销售价 / 工价 | 年度关账读 | 用户及角色管理 |
|---|---|---|---|---|---|---|
| 跟单 | √ | √ / × / × | √ / × | × / × / × | × | × |
| 采购 | √ | √ / √ / √ | × / × | × / × / × | × | × |
| 生产排单 | √ | √ / × / × | √ / √ | × / × / × | × | × |
| 财务 | √ | × / × / × | √ / × | √ / √ / √ | √ | × |

- 同一会话撤去销售金额权限，财务仍能读工价，整单和颜色行销售金额均受限。撤去采购的读取权，即使保留编辑权，单笔核对与提交都返回 403，清单和历史为空，原行未变。排单员失去查看权后原会话读排单返回 403。另验采购只撤编辑权、跟单不可调排期及生产可按版本调整。无实际人员授权变动。
- [七个岗位预设专项](../../../server/integration/order-commercial-roles.integration.test.ts)使用另一组测试账号。按销售、工价、首次采用、切换审计的顺序，管理员为全开，管理者和财务能看两种金额和审计，但不能首次采用，报价及跟单经理可读两种金额并首次采用，生产只读工价，物控四项均无。不能将其与上述四个演练授权组合混用。D-146 仍以目标库有效角色绑定为准。

## 对照历史口径

下表中的合同编号只用于定位仓库证据。使用合成身份重建行结构、数量和关联，[三个回归用例](../../../tests/ainuoke-it-material.test.mjs)没有读取原始业务文件。不能用历史计数推断当日覆盖率，也未要求业务人员签收合成订单。

| 已有证据 | 本次核对结果 | 结论边界 |
|---|---|---|
| [11 月 7 日合同核对](ainuoke-final-supply-rules-2026-11-07.md)的 617 单中 613 单有料，4 单完整采集后确认为空 | PI2609-086／D1992 的 38 项按 30 自购和 8 厂供分列。PI2610-189 的 17 展开行归成 15 项，10 自购和 5 厂供。重复流水保留，需求不重复 | 仅复现拆分关系。不得把未读、读取失败或过期当成零需求 |
| [11 月 12 日七字段核对](material-seven-acceptance-2026-11-12.md) | 6087051 需求关联 6086405 的 1463、1220 千克和 6086408 的 12600、10500 个。采购单位只属于采购明细。未知需求单位时不计算差额和状态 | 22 与 3、340 与 29、14063 与 37 分别核对入库量与多余仓量，后者不叠加，单位未知保持空 |
| [12 月报价验收用例](quote-workspace-20261219.md)与 [D206](../../DECISION_LOG.md) | 2 × (6.7 − 6.5) × 1.13 = 0.452，采纳下调 0.45。30 / 29 调为 29.55 / 28.55。订单两色分别按协商价 40 × 28.55 + 60 × 27.55 = 2795 元 | [报价工作区测试](../../../server/integration/quote-workspace.integration.test.ts)核对同方案 ID 跨修订隔离、原价留存与重复提交，仅适用于 Server 成交来源。实际客户模板与当期订单金额待签收 |

扩展批次初跑 86/88。[关账用例](../../../server/integration/closing-frozen-month-lines.integration.test.ts)旧断言只允许 0050 后增加一项。改为逐项比对独立清单的 0051 至 0070，同时保留 0051 文件名、历史表和锁月重复行检查。[物料用例](../../../server/integration/ainuoke-it-material.integration.test.ts)保留旧协议校验，现行发布使用相同行的可靠采集模拟并等待初始批次完成，复核采购 952、入库 981、明细身份及订单不变。复测 88/88。只改测试和记录，未修改业务逻辑、迁移、权限、界面或启动配置。

联跑首轮 272/273，[归档验证](../../../server/integration/material-archive.integration.test.ts)在合成合同 3 仍排队时提前读取了空观察。初始双读预算可使三张合同按不同顺序分两批完成。将[初始批次检查](../../../server/integration/ainuoke-catalog-fixture.ts)供三组用例共用，仅在需要完整样本的用例中逐批确认队列减少且三项均成功，再执行归档、重放、单笔物料或删除判断。未修改调度器。40 个文件串行复跑 273/273，包括上述 182、88 和履约与权限恢复 3 项，未跳过。再单独重复物料及归档 5 轮，每轮 3/3。

[Chrome 实测](../../../server/integration/next-fulfillment-ui.integration.test.mjs)基于 d051616e，合成订单，1440 和 390 模拟视口。51 单中断第二页时保留首批和末页已选合同，未齐期间限制全量统计和跨单操作，重试未重读第一页。采购无权、排单读取失败和暂无在排窗口可区分，核对 100 已发、60 到厂、40 待到。财务另一演练订单为 100 件 × 29 元，试算不写入，切至无采用订单后无前单金额。五次直达中位数跟单 87、采购 64、生产 58、财务 277 毫秒，含等待岗位目标内容，受本机并行测试负载影响，无生产性能结论。

## 另列待签收项

下列岗位均未签收。记录脱敏证据编号、结论、复核人与日期，差异须保留。此表不构成部署或恢复同步授权。

| 岗位 | 待核事项 | 证据与通过条件 | 状态 |
|---|---|---|---|
| 报价与业务 | 用当期脱敏客户模板核对报价、确认价、汇率舍入和所选修订。 | 核对导出文件和预览明细。同方案跨修订无误调，旧凭证可追溯。 | 待签收 |
| 跟单与采购 | 选一份有自购和厂供、分批收货或多余仓的合同，逐行对照单据。 | 留存脱敏行号和来源时间。需求不重复，未知单位不推算，实到和待到可复核。 | 待签收 |
| 生产排单 | 对照当前计划窗口、到厂时间和短缺行，分别验证无权、读取失败、无排期。 | 记录合同与计划版本。未授权岗位不能取得排期，能区分三种提示，缺料事实保留。 | 待签收 |
| 财务 | 按颜色成交价、币种、交期年和锁定月份复算一份订单，核实未采用订单。 | 提供脱敏核对表。单价、总额、试算与正式关账区分，未采用时无前单金额。 | 待签收 |
| 权限负责人 | 对照实名岗位清单和有效授权，抽查跨岗读取、写入、导出和撤权后的原会话。 | 在受控位置留存权限差异及复核记录。敏感金额、排单和管理权限均与获批职责相符。 | 待签收 |
| 运维与数据负责人 | 核对目标迁移账本、备份时间、附件清单与恢复目标，在获准的独立空环境验证容器脚本和异机恢复。 | 记录数据库及附件比对、账号授权、可接受数据损失和恢复耗时。旧同步 0068 命中即停。 | 待签收 |
| 同步负责人 · 单独签收 | 恢复同步前核实旧目录范围、分页大小、完整性、缺失合同及失败任务。 | 记录缺失核对与过渡方案。不能互证时继续保留原目录，另行取得恢复授权。 | 待签收 |

## 验证范围及复跑

- 本地检查点 55f6505d、8d76417c、d051616e、73b4a467。最终仅文档收口。Node 24.24、PostgreSQL 16.15、pg_dump / pg_restore 16.2。没有 Docker，本机进程级测试适配仅替换 startDisposablePostgres，使用临时私有 socket 和逐例独立库，未改仓库容器入口。并行试跑遇到同集群角色创建竞争，改为串行，子进程也继承相同的隔离设置。三个临时集群均确认 shut down。原快照文件摘要复核无变化。没有把原始业务资料、库、附件或浏览器目录写入版本控制。
- npm run typecheck、npm run lint、npm run server:build、npm run build、sh scripts/next-local/build.sh 均通过。npm test 1083/1083，npm run test:release-baseline 191/191。npm run check:release-baseline -- --base-sha ab855176ee8721ed7e3e049a69850866b9be9269 通过。对 main 累计 146 个 UI 路径来自前序阶段，本阶段无 UI 或能力变更。测试集合有重叠，不累加。
- npm run test:database-ops 在启动一次性 Docker 容器时失败，容器脚本未验证。单独执行 server/db/migration-evidence.test.ts 6/6、tests/ainuoke-it-material.test.mjs 16/16。未以本机数据库演练替代容器流程或异机验收。既有 [Junto 异机恢复](https://github.com/clearisok/zhixu-erp/pull/191)与[观察记录](https://github.com/clearisok/zhixu-erp/issues/189#issuecomment-7453587898)保留原日期和限制。
- 标准环境需具备仓库依赖、Python、Docker、PG16 客户端。以下为本次 40 个文件的串行范围，均位于 server/integration。默认测试入口自行建立一次性环境，不能指定现有库。浏览器测试先运行上面的 Next 构建，再用 Chrome 和 WEAVEOPS_DRILL_TIMING=1 运行 next-fulfillment-ui.integration.test.mjs，未连外部数据源。

```sh
node --import tsx --test --test-concurrency=1 \
  server/integration/migration-activation.integration.test.ts \
  server/integration/quote-history.integration.test.ts \
  server/integration/quote-version-workflows.integration.test.ts \
  server/integration/quote-attachments.integration.test.ts \
  server/integration/order-commercial-source.integration.test.ts \
  server/integration/order-commercial-adoption.integration.test.ts \
  server/integration/order-sale-adjustment.integration.test.ts \
  server/integration/quote-workspace.integration.test.ts \
  server/integration/production-scheduling-upgrade.integration.test.ts \
  server/integration/material-arrivals-upgrade.integration.test.ts \
  server/integration/garment-target-upgrade.integration.test.ts \
  server/integration/logistics-resources-upgrade.integration.test.ts \
  server/integration/order-tracking-upgrade.integration.test.ts \
  server/integration/garment-collection-upgrade.integration.test.ts \
  server/integration/garment-shipment-upgrade.integration.test.ts \
  server/integration/ainuoke-catalog-upgrade.integration.test.ts \
  server/integration/ainuoke-source-deleted-upgrade.integration.test.ts \
  server/integration/ainuoke-source-deleted.integration.test.ts \
  server/integration/rbac-activation.integration.test.ts \
  server/integration/team-access.integration.test.ts \
  server/integration/user-lifecycle.integration.test.ts \
  server/integration/commercial-rbac.integration.test.ts \
  server/integration/commercial-read-surfaces.integration.test.ts \
  server/integration/commercial-amount-exposure-audit.integration.test.ts \
  server/integration/commercial-terms-security.integration.test.ts \
  server/integration/order-commercial-roles.integration.test.ts \
  server/integration/cargo-reconciliation.integration.test.ts \
  server/integration/order-material-security-audit.test.ts \
  server/integration/quote-export.integration.test.ts \
  server/integration/quote-batch-export.integration.test.ts \
  server/integration/closing-annual-read.integration.test.ts \
  server/integration/closing-frozen-month-lines.integration.test.ts \
  server/integration/closing-month-financial.integration.test.ts \
  server/integration/order-tracking.integration.test.ts \
  server/integration/material-archive.integration.test.ts \
  server/integration/material-history.integration.test.ts \
  server/integration/ainuoke-it-material.integration.test.ts \
  server/integration/order-material-http.test.ts \
  server/integration/next-fulfillment.integration.test.mjs \
  server/integration/next-prelaunch.integration.test.mjs
```

REMOTE DELIVERY 待处理。本机缺少 pwsh 与 gh，未推送、创建 PR、调整 Project、合并或关闭 Issue。后续在符合交付协议的环境中核实 main 和分支精确 SHA，再走独立代码交付。没有更改 Next 本机入口、业务库、部署环境、自动同步或清理策略。
