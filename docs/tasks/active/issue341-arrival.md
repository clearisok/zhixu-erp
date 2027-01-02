# #341 · 出运批次实际到厂

[方案 v3](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8298272004) · [用户批准，包含独立快递](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8298319892)

2027-01-02 上海时间。用户明确批准本版和独立快递选项。

> 未报关快递允许用户确认为独立快递批次并登记实际到厂日期，其他的就按照 #341 的 v3 方案开始开发。

`feat/module-341` 从干净的 `73311721246cfbeae0c3658262a166b67f30b0f2` 开始，原工作目录不变。仅限 Next 直采总表和单合同「实际到厂」及其原有弹窗，不增看板、导航、自动确认和上游写入。本次不包含将 #341 合入 main、部署或真实业务操作。[后续批准](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8298706567)仅允许主线同步至任务分支并复测。

## 核对与回退

原有单元格的待归批和复核提示缺少动作。沿用现有链接和核对弹窗，增加原因、允许的选择、明确确认和记录回显。保留原登记及来源，未决证据仍阻止写入。单合同入口保留整票影响提示。

出运决策使用 [0086](../../../database/migrations/0086_shipment_decisions.sql) 和相应最小授权。下文的历史 0085 出运记录仅对应原候选。运单号由用户对照原单填写，系统以规范化号码防重，不请求承运商。独立快递只允许完整出库、原单唯一、无关联冲突的未报关快递。成批与签收独立，提示后补发票和范围变更。旧 0073、0076、0078 记录不重写。升级必须先在备份副本核实迁移和角色授权，不能在真实环境自动执行。退回旧版前暂停受影响票的写入，保留追加历史，旧版本不识别独立快递和意见，不能靠删除记录回退。

## 工程验证

隔离 PostgreSQL 16 迁移激活 8 项通过，包括 0084 到 0085、旧数据保留及重复执行。首轮新增接口与授权用例通过，覆盖无权、缺出库、重复运单、并发成批、范围变化、不同意见和重复签收。

在 `1d61f3c59e36a99f7af5f7949634493a8ca40ec1` 已验证后端的基础上，补充 0085 的只读签收明细 ID 投影。原发票消失后，已登记明细仍阻止二次成批。应用角色不能读取历史物料正文、签名或操作者。覆盖签收后补发票、反向撤票、预计补录冲突、缺单、单位和数量差异。变更前的 0085 仅用于本任务临时库。

隔离 Chromium 验证 1440 × 960 键盘和 390 × 844 触屏，在总表点「待归批」，返回不写入，保存等补单，单合同重新打开改选独立快递。输入核实运单后确认成批，查验无签收，另行确认到厂并刷新核对「人工登记」。另一票在选择等余量出库后模拟同步改变数量，旧窗口拒绝提交，重开后保存意见，不能签收。既有移出、恢复、只读核对及历史登记回归通过。均使用合成单据，无正式数据、承运商查询或用户验收。

## 同步与复测

2027-01-02 · [应用和接口](https://github.com/clearisok/zhixu-erp/commit/97e12add41980c7a5b456d8b5c48418fb9f438e8) · [开发分支同步提交](https://github.com/clearisok/zhixu-erp/commit/8d34a9890997c6e4f16e97eec8fb61e978acdf9f) · [主线](https://github.com/clearisok/zhixu-erp/commit/afecb4a7e952dbd6e615905f055862c541fbae02) · [同步授权](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8298706567)。

核对真实双亲，文档外主线 13 个文件与开发分支 26 个文件分别和来源完全一致。保留双方 927 份原证据和[主线](../completed/2027-01-02-341-sync/main-CURRENT_STATE.md)与[原分支](../completed/2027-01-02-341-sync/341-CURRENT_STATE.md)的状态、接力。两份文档的新记录均指向同步提交。没有更换历史截图。

macOS、Node 24.24、临时 PostgreSQL 16 及隔离 Chromium，构建短号 `8d34a989`。下列组有交集，各自计数。命令输出和截图保留在开发机，原图通过开发对话提供。正式 [出运批次](https://next.weaveops.top/transit) 未发布此版本。

| 验证 | 结果 |
| --- | --- |
| `npm run typecheck`、`npm run server:build`、`npm run lint`、Next 模式 `npm run build` | 通过 |
| `npm test`、`npm run test:release-baseline` | 分别 1169、192 项通过，无跳过 |
| `npm run check:release-baseline -- --base-sha afecb4a7e952dbd6e615905f055862c541fbae02` | 通过，7 个界面文件，13 个页面、68 项能力 |
| 出运、国内领料、GPS、迁移、权限与浏览器 | 76 项通过，无跳过。独立快递、重新选择、登记与部分出库留存 10 张桌面及窄屏截图 |
| 主线采集与故障隔离 | 服务端 11 项、Python 3.12 离线测试 20 项通过，无真实采集 |

先按 `scripts/next-local/build.sh` 的 Next 参数构建。使用隔离的测试运行时，以下三组分别复现专项结果。

```sh
WEAVEOPS_DRILL_EVIDENCE=1 node --import tsx --test --test-concurrency=2 server/integration/next-follow-up.integration.test.mjs server/integration/direct-freight-ui.integration.test.mjs server/integration/direct-freight.test.mjs server/integration/gps-model.test.mjs server/integration/gps.integration.test.mjs server/integration/gps-ui.integration.test.mjs server/integration/material-field-groups.integration.test.mjs server/integration/migration-activation.integration.test.ts server/integration/next-domestic.integration.test.mjs
node --import tsx --test server/integration/edge-runtime.test.ts server/integration/next-issue-tail.test.ts
(cd tools/ainuoke-bridge && python3 -B -m unittest discover -s tests -p 'test_next_issue*.py')
```

当时的候选发布前需单独确认出运迁移（原编号 0085）、应用角色最小列授权、批次和签收表的备份恢复及回退版本。未向主线合并，未部署，未操作真实单据。

## 再同步登录入口与存储回归

2027-01-02 · [同步范围](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8298706567) · 仅将 [#343 合入后的主线](https://github.com/clearisok/zhixu-erp/commit/4ecbfdbb3f5131225794f95832bf8d9ac76d48d9) 同步至 `feat/module-341`。[同步提交](https://github.com/clearisok/zhixu-erp/commit/22da0e7cda654c379c7bff12a6545dacfe9cc7bf) 父提交为 `afe8dd3b7301916b55243dab4ae7acb4079093b2` 和 `4ecbfdbb3f5131225794f95832bf8d9ac76d48d9`。文档外 15 个主线文件、26 个分支文件分别与来源一致。保留 932 条历史记录，新增两条同步证据。[主线状态](../completed/2027-01-02-341-login/main-CURRENT_STATE.md)及[同步前分支](../completed/2027-01-02-341-login/341-CURRENT_STATE.md)均有归档。

- [上一版 CI](https://github.com/clearisok/zhixu-erp/actions/runs/53248909879/job/164901370602) 的存储检查已在临时库复现。新表 `cargo_shipment_decisions` 漏列在新增表清单中，实际 182 张，清单预期 181 张。补上表名，保留严格总数、表名集合及内容校验。共享存储、空库启动和迁移检查 11 项通过。本机没有 Docker 命令，另一个 0060 选择性恢复用例由远端 CI 验证，不计入本机通过项。
- 同步后单独的文档历史占 65.08 MiB，超出测试读取器 64 MiB 单批上限。仅在测试输入按校验值首位的奇偶分为两批，合并相同内容的重复读取。按 Git 原始对象核算约 49.60 和 47.77 MiB。仍校验所有提交、路径和内容，未提高读取限制、修改历史哈希或更改发布检查脚本。
- 构建 `22da0e7c` 沿用上方出运和数据库专项，加入 `next-login-entry`、`next-help-ui`、`next-module-navigation-ui` 三个集成文件。80 项通过，包括原列上的桌面按键、手机触屏、签收与过期保护。保留新一轮 10 张合成数据截图。类型、服务端和 Next 构建、静态检查通过。项目测试 1169 项、发布基线回归 192 项均通过且无跳过。按上述主线完整 SHA 执行发布检查通过，精确覆盖 7 个 UI 文件。

## 同步上传服务时区主线

2027-01-02 · [用户授权](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8298706567) · [开发分支同步提交](https://github.com/clearisok/zhixu-erp/commit/c6601888f7f0a5c7ef29aac22efd05e2ee04bada) · [#347 主线](https://github.com/clearisok/zhixu-erp/commit/c92caff17308eacd328d8a5668bdfb2b5a6ab998)。仍只同步至 `feat/module-341`。父提交为 `b3837c975aeab159b10b1d52a087e4a6c5c3bd71` 和 `c92caff17308eacd328d8a5668bdfb2b5a6ab998`。

上一版 [服务端存储与浏览器检查](https://github.com/clearisok/zhixu-erp/actions/runs/53251885561/job/164910823973) 通过，含前次失败的表名清单和本机缺少 Docker 的选择性恢复。该版本的发布基线和团队权限两项 CI 也通过。这些结果对应 `b3837c97`。

仅 3 份共享状态文档存在文本冲突。保留[主线](../completed/2027-01-02-341-timezone/main-CURRENT_STATE.md)和[原分支](../completed/2027-01-02-341-timezone/341-CURRENT_STATE.md)的状态、接力及 934 条原证据。两份受保护的文档原文未变，追加本次同步证据。主线 3 个非文档文件、分支 28 个非文档文件与各自来源一致。复核个人服务独占的只读时区挂载、禁止创建缺失路径、Python 语法及离线上海跨年换日。未操作内网服务或真实附件。

复测 `Decisions:`、`Arrival decisions UI`、`storage v2` 共 8 项通过。应用和迁移文件无差异，浏览器复测使用前述同源 Next 构建。发布检查以 `c92caff17308eacd328d8a5668bdfb2b5a6ab998` 为基线，通过 7 个界面文件检查，发布基线回归 192 项通过，无跳过。该版 `a7ae73c7` 三项远端检查均通过，含[服务端检查](https://github.com/clearisok/zhixu-erp/actions/runs/53254597437/job/164919449923)。

## 复用主线证据读取与个人会话复测

2027-01-02 · [同步范围](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8298706567) · [#349 主线](https://github.com/clearisok/zhixu-erp/commit/1728959f396ab442df32af9f2e438147b75785d0) · [开发分支同步提交](https://github.com/clearisok/zhixu-erp/commit/d83f1ef4de66567bdb9663407f9c4955c5920c89)。双亲为 `a7ae73c7dc2b142f48224f4111eb47c7f75e6847` 与 `1728959f396ab442df32af9f2e438147b75785d0`。保留[主线](../completed/2027-01-02-341-recovery/main-CURRENT_STATE.md)、[分支](../completed/2027-01-02-341-recovery/341-CURRENT_STATE.md)的状态与接力。原有 939 条证据完整保留，两份文档各追加一条同步证据。

个人会话恢复沿用 [#348](issue348-recovery.md) 的权限及来源范围。两侧都已处理历史文档体积增长，最终采用主线 `tests/release-baseline-guard.test.mjs` 每批 64 条的原始实现，取代本分支此前按摘要分组的测试方案。所有历史条目继续逐项核验，读取上限、证据与哈希不变。22 个主线非文档文件与 27 个分支独有非文档文件分别与对应父提交相同，保留存储表清单修正。

`d83f1ef4` 类型、lint、Next 与服务端构建、项目测试 1169 项、发布回归 192 项、主线基线检查和模拟个人连接 7 项通过。出运、个人账号、登录及迁移组合测试在普通 Next 构建下通过 93 项。另 1 项 `next-personal-account-ui` 等待「验证并保存」超时。该路由仅由 Junto 构建启用，按 `ops/junto-next/build.sh` 在干净提交下使用隔离夹具重测，结果回链 [#341](https://github.com/clearisok/zhixu-erp/issues/341) 和 [PR #350](https://github.com/clearisok/zhixu-erp/pull/350)。未修改构建限制或测试断言，未连接真实账号。

## 逐单物料主线与到厂复测

2027-01-02 上海时间 · [同步授权](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8298706567) · [#356 主线](https://github.com/clearisok/zhixu-erp/commit/c8a6168f460c973108d1c5bacf983ab70b4f3233) · [同步提交](https://github.com/clearisok/zhixu-erp/commit/1c12eec6c5b80db1189a5718bb30ad21c8d4602e)。仅把 main 同步至 `feat/module-341`。双亲为 `03c163d6abd20321f28e0842ac3cfaef485554fa` 与 `c8a6168f460c973108d1c5bacf983ab70b4f3233`。保留[主线状态](../completed/2027-01-02-341-materials/main-CURRENT_STATE.md)和[开发分支状态](../completed/2027-01-02-341-materials/341-CURRENT_STATE.md)以及各自接力。9 份主线和 27 份任务独有非文档文件分别与对应父提交一致。945 条已有证据完整保留，决策日志与业务规则各追加一条同步证据。

上轮普通构建未开放个人账号页。[上一版复测记录](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8300446274)显示，使用 Junto 构建和对应开关后 94 项均通过，`03c163d6` 远端三项检查均通过，包含[存储和恢复验证](https://github.com/clearisok/zhixu-erp/actions/runs/53257762491/job/164929473366)。

本轮从干净的 `1c12eec6` 运行 `sh ops/junto-next/build.sh`，Next、服务端与构建版本校验通过。按 `WEAVEOPS_TEST_JUNTO=1` 和 `WEAVEOPS_DRILL_EVIDENCE=1` 复测上轮组合，并加入 `material-reconciliation.test.ts` 和 `next-window.test.ts`。110 项全部通过，无跳过。逐单物料拆合与缺行隔离、出运分配与出库差异、独立成批与签收分别按原单据核验。隔离 Chromium 在 1440 键盘和 390 触屏各保留 5 张出运截图。仅使用临时 PostgreSQL 16 和合成单据。

类型检查、lint、项目测试 1169 项、发布回归 192 项和以 `c8a6168f460c973108d1c5bacf983ab70b4f3233` 为基线的 7 个 UI 文件检查均通过，测试组独立计数。本轮远端 CI 随 [PR #350](https://github.com/clearisok/zhixu-erp/pull/350) 单列。未将本分支合入 main，未部署或进行真实数据写入，待人工验收。

## 验收后的主线整合

2027-01-02 · [用户验收与合并授权](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8303605330)对应 `44ecc4c65d51f81258a318149cd0b684eb0f9e19`。三项远端检查均通过。随后同步主线 `54a8dfe2decb003f8dc5237bf5b0a5f8dee9bc31` 的 #352、#355 和 #336，保留两侧状态和接力。主线 0085 为生产排单。出运 SQL 的内容与用户验收分支一致，候选文件改为 0086，更新安装清单与迁移测试。旧预览账本如已记录 0085 出运脚本，必须在执行新 SQL 之前拒绝升级，禁止覆盖账本。未执行正式库操作。

[整合提交](https://github.com/clearisok/zhixu-erp/commit/9247bfe7927bd67f64572f7bc0cf345a40047cc2)的出运 SQL 与验收版使用同一 Git blob `6464e21e1518f77dbfd04b1987ac3c2c3b36a93c`。分别与各自主线比较，出运界面、业务服务、最小权限和到厂操作测试的增删行相同。两个父提交的 973 条历史证据逐条保留。决策日志合并两侧历史，业务规则以同内容续接。

整合后在隔离 PostgreSQL 16 复测，存储、初始化和迁移共 19 项通过，涵盖旧出运 0085 预览账本拒绝升级、原账本保持不变及正式顺序的重复执行。生产排单 144 项与排单页面回执恢复 1 项通过。运行 `sh ops/junto-next/build.sh` 验证 Next、服务端和版本。出运、物料、登录、权限与迁移等 110 项通过，包含 1440 键盘及 390 触屏。类型检查、lint、项目测试 1169 项、发布回归 192 项和 7 份 UI 文件检查均通过。各组有重叠，分别计数。最终远端检查及合并回执见 [PR #350](https://github.com/clearisok/zhixu-erp/pull/350) 和 [#341](https://github.com/clearisok/zhixu-erp/issues/341)。
