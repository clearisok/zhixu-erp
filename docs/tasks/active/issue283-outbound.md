# Next 直采出运核对 · #283 v3

2026-12-29 · [方案 v3](https://github.com/clearisok/zhixu-erp/issues/283#issuecomment-8170868889) · [批准开发和提交评审](https://github.com/clearisok/zhixu-erp/issues/283#issuecomment-8170869596) · [v2 正式发布](https://github.com/clearisok/zhixu-erp/issues/283#issuecomment-8170754817)

## v3 历史到厂日期

基线为 [main 94ca5362](https://github.com/clearisok/zhixu-erp/commit/94ca53624d3292407037a9c67f379b9cc71d796a)。原评审分支快进至该提交时工作树干净。只调整对早期签收原始证据的读取，沿用原有三列查询、归档绑定、完整签收身份、权限和界面。

- 无原签收不得生成日期。仅凭当前快照无法还原旧物料身份，必须先核验原始发布归档及对应批次、签收指纹和日期。
- 已核实实际出库的明细不受审批状态影响。每份出运依据的单位必须明确且与其投影一致。出运单位与其他单据单位文字不同保留提示，不推算数量。原有归并和其他版本的签收身份判断不变。
- 再以当下完整指纹校验原物料、分配和出库明细，匹配才显示原人工登记日期。缺证、数量问题、物料变更、换出库明细或范围变化仍需复核。保留原有已到厂记录，不向历史表追加、更新或删除。回退仅需还原读取逻辑。

## v3 评审验证

[实现与测试 0ec89c6e](https://github.com/clearisok/zhixu-erp/commit/0ec89c6ef5865ab121a0c6c792bcd77ab54d0d04)。基于上次发布前备份做断网隔离回放，数据库只读，未接入正式服务。前后比对整张历史签收表，记录数和全列校验值均一致。

- 指定七票均恢复原人工登记日，整票显示「全部到厂」，不再列入预计到厂日历。另两票未登记，保持「在途」且没有实际日期。
- 逐项核实单位提示。出运和入库单位不同时不计入到厂覆盖数量。仅申购单位不同且出运与入库一致时沿用原有计算。均不换算数量。
- 以隔离测试数据验证桌面和手机页面、日历与物料跟进，覆盖缺少原始依据、数量异常、换物料或出库行等不能沿用旧日期的反例。真实数据和截图未提交。
- `npm test` 通过 1146 项，`npm run test:release-baseline` 通过 192 项，出运和跟进套件分别通过 44 和 73 项，均无跳过。类型检查、静态检查、应用及服务端构建、Next 构建和基线检查通过。
- 首次静态检查误扫既有临时发布产物，在同一提交的干净源码上重跑通过。初次浏览器测试使用通用构建超时，改用 `sh ops/junto-next/build.sh` 的 Next 产物后通过。以上仅为候选验证，未合并、部署或修改历史签收。

## v2 历史方案与交付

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

## 2026-12-28 · PR #285 同步 main

[同步授权](https://github.com/clearisok/zhixu-erp/issues/283#issuecomment-8152612374)仅覆盖本分支冲突处理、复验和更新 [PR #285](https://github.com/clearisok/zhixu-erp/pull/285)。原评审提交 `a5c51dd65c1e55220401903216f54091bd612c74` 与核实的 main `a2f720e6f11da8bb74132895834deb0e66b1317f` 是[同步提交 `17b00e24`](https://github.com/clearisok/zhixu-erp/commit/17b00e24c8328b11a4ffba57b074f096aa1fe797) 的两个父提交。主线已包含 #282、#288。未向 main 合入 PR，未部署或执行真实迁移。

合并 6 份共享文档和清单。两版状态与接力见[原主线](../completed/2026-12-28-283-sync/main-CURRENT_STATE.md)与[原评审分支](../completed/2026-12-28-283-sync/review-CURRENT_STATE.md)。逐路径核对文档以外的文件，均与提供该变更的父提交完全一致。原 814 份证据保持完整。决策日志按两份历史合并，业务规则延续 D283 原文，追加两条指向此次同步提交的凭据。更新本次 UI 的基线引用，保留其余申报与历史截图。

本机在合并后的代码上复核类型、静态检查、常规构建、独立 Next 构建和服务端编译，均通过。隔离出运签收与 Chrome 42 项、跟进及台账 72 项、原入口兼容 12 项、来源连续性与迁移 39 项均通过。各组有交集，不相加。合成数据复验保留 17 张桌面与窄屏截图，构建标识为 `17b00e24`。相对上方原验证另加以下两组。

```sh
node --import tsx --test --test-concurrency=1 server/integration/{gps-model.test.mjs,gps.integration.test.mjs,gps-ui.integration.test.mjs,next-source-boundaries-ui.integration.test.mjs}
node --import tsx --test --test-concurrency=1 server/integration/{edge-policy.test.ts,edge-journal.test.ts,edge-network.test.ts,edge-runtime.test.ts,migration-activation.integration.test.ts,ainuoke-storage-v2.integration.test.ts,fresh-start.integration.test.ts}
```

第一次在绑定两条同步凭据前启动的测试读取了中间清单，决策日志存在两个末端版本，导致发布基线用例失败。保留双方原记录并绑定同步提交后，重新运行 `npm test` 全部 1146 项、`npm run test:release-baseline` 全部 192 项通过，均无跳过。未修改测试断言或门禁。对 main 执行 `npm run check:release-baseline -- --base-sha a2f720e6f11da8bb74132895834deb0e66b1317f` 通过，核对 13 页、68 项能力、9 个 UI 路径。

## 2026-12-28 · #287 合入后的第二次同步

[本次授权](https://github.com/clearisok/zhixu-erp/issues/283#issuecomment-8155238956)限于同步主线、处理冲突、复验、更新 [PR #285](https://github.com/clearisok/zhixu-erp/pull/285) 并跟进三项 CI。[同步提交 `8af55c62`](https://github.com/clearisok/zhixu-erp/commit/8af55c62941bc1f9bd7e40ecc11973f58341b857) 的两个父提交分别为原评审分支 `33295a58efa5718fa6936f54e89bb210ba51b239` 和包含 [#287](https://github.com/clearisok/zhixu-erp/pull/287) 的 main `199b7a2333965ce19cd95be8d1e367ffd08efb2e`。旧状态与接力见[主线](../completed/2026-12-28-283-sync-287/main-CURRENT_STATE.md)及[原评审分支](../completed/2026-12-28-283-sync-287/review-CURRENT_STATE.md)。

共解决 10 处文件冲突，涉及 6 份文档和清单、Next 初始化清单、3 份迁移测试与夹具。另核对自动合并的列级授权，保留两表各自的受限读写。两侧的原始迁移和业务代码均未改写。两份发布清单中的 818 条历史记录原样保留，新增 2 条绑定双亲提交的文档证据。D283 与 D286 均保留，业务规则文本不变。

[隔离升级测试](../../../server/integration/migration-activation.integration.test.ts)覆盖已执行 0078 后仅补 0080、已执行 0080 后仅补 0078。按文件集合核对待执行项和原账本整行，并比较升级前后的旧数据。两种顺序的原处理记录或开票规则保持不变，再次运行均无新增迁移。原校验和、缺文件拒绝、到厂和归并记录断言保留。

| 本地复验 | 结果 |
| --- | --- |
| 类型、静态检查、服务端编译、常规构建和干净工作树 Next 构建 | 全部通过 |
| `npm test`、`npm run test:release-baseline` | 分别通过 1146、192 项，均无跳过 |
| `npm run check:release-baseline -- --base-sha 199b7a2333965ce19cd95be8d1e367ffd08efb2e` | 通过，13 页、68 项能力、9 个 UI 路径 |
| 隔离数据库迁移、存储、空库启动与开票规则权限 | 18 项通过 |
| 出运签收、跟进台账、原入口兼容、内网边界 | 分组通过 42、72、12、22 项。套件有交集，不相加 |
| 开票与工具箱页面、分摊边界 | 3 项隔离接口与浏览器测试、5 项 Python 测试通过 |

出运截图取自 `8af55c62` 的本机构建，使用合成单据，1440 和 390 像素宽共 17 张。正式库未执行迁移，未变更运行环境或真实业务数据。上线前须另核 0078、0080 的执行情况、两组列权限、版本和配对备份适用范围。PR 合并、部署和业务验收仍须另行决定。
