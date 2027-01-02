# #335 · Next 成本核算保存与查回

## 2027-01-02 · 同步 #350 后的主线

[按合并与部署授权](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8303644591)从干净的 `fix/335-cost-receipts` · `56e4661b5625fc6b6b042fb971e72d09064e9b45` 同步 main **13c91cd360b1acc59208325679cd3ab189c7ad3c** 到 [PR #345](https://github.com/clearisok/zhixu-erp/pull/345)。仅项目索引、当前状态、接力、决策日志和发布清单有冲突。保留双方状态归档、D335、D341 和 D334 等决策和全部历史记录。主线出运和排单实现、迁移及全部截图、原分支已整合的个人会话恢复和核算实现均按各自原始 Git 对象核对。发布测试沿用主线每批 64 条的版本，UI 影响路径和原始截图未改变。

[同步提交](https://github.com/clearisok/zhixu-erp/commit/5f9c3f14351baed13e2094b4ed45282518af2366)保留 985 条已有历史证据，清单追加合并后的决策记录。物料详情视图已在其他任务中[独立发布](https://github.com/clearisok/zhixu-erp/issues/351#issuecomment-8303945681)。按实际站点 `ae6a0f6d4de2e338ad9b414a281687bae7191e86` 比较 [候选 8c164df0](https://github.com/clearisok/zhixu-erp/commit/8c164df03cf40464295de0159e3ce5d2d0fc0c83)，与本 PR 相对 main 的 16 个非文档文件补丁逐字相同。未带入排单、出运及 0085、0086，保留已发布的物料视图、合同确认及个人会话。实际合并、部署、备份与用户验收以 [#335](https://github.com/clearisok/zhixu-erp/issues/335) 的回执为准。

- Next 生产配置构建、服务端构建、版本检查、类型检查、lint、全量 1,171 项、发布回归 192 项、PR 基线解析 19 项与针对 `13c91cd360b1acc59208325679cd3ab189c7ad3c` 的发布检查通过。合并决策记录尚未登记时提前启动的额外清单测试曾报告 21 项证据链失败。补齐两侧记录后，保留全部原断言和历史证据，按最终清单复测通过。
- 隔离验证通过核算 20 项、排单 144 项、存储与迁移 10 项、排单页面 1 项、视图与出运跟进 42 项、目录同步 171 项、个人会话 14 项和站点与登录 9 项。各组有重叠。
- Next 候选单独通过原基线检查、生产构建、类型检查、lint、全量 1,171 项、发布回归 192 项、核算 20 项、物料与跟单 8 项、个人会话 14 项及登录导航 9 项。未代用户发起实际核算。

## 2027-01-02 · 同步 #336 后的主线

[按合并与部署授权](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8303644591)从干净的 `fix/335-cost-receipts` · `8c164df03cf40464295de0159e3ce5d2d0fc0c83` 同步 main **54a8dfe2decb003f8dc5237bf5b0a5f8dee9bc31** 到 [PR #345](https://github.com/clearisok/zhixu-erp/pull/345)。仅项目索引、当前状态、接力、决策日志和发布清单有冲突。保留双方状态归档、D335 和 D334 等决策和全部历史记录。主线排单实现、迁移及全部截图、原分支已整合的个人会话恢复和核算实现均按各自原始 Git 对象核对。发布测试沿用主线每批 64 条的版本，UI 影响路径和原始截图未改变。

[整合提交](https://github.com/clearisok/zhixu-erp/commit/7a603c24c862c1f80b8c8e66bb18bee9969c4522)保留 970 条原证据，清单另登记合并后的决策日志。同步未产生代码冲突。已回读 [本次授权](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8303644591)。本次仅发布核算增量，Next 原运行版本为 `816842ed490b47702c281db1bfe86ab2c58598d0`。保留 #355 的合同确认，不带入暂未部署的 #352、#336 及 0085。主线提交、实际运行版本、备份和切换结果以 [#335](https://github.com/clearisok/zhixu-erp/issues/335) 的实际回执为准。

- 类型检查、lint、Next 生产配置及服务端构建、构建标识、发布门禁通过。全量 1,171 项、发布回归 192 项、PR 基线解析 19 项、生产排单 144 项、迁移与排单页面 9 项、视图与跟进 35 项、目录同步 171 项、站点与登录 9 项通过。
- 成本读取器 17 项、Next 桥接器 49 项和 5 组关停模拟通过。原核算浏览器用例等待第二次同步输入框禁用时再次超时，日志显示 8 毫秒保存、10 毫秒查回核验。单项复跑和全套 20 项重跑均通过，未调整断言或超时。各组有重叠。全部使用隔离环境。

## 2027-01-02 · 同步 #355 后的主线

[按主线同步授权](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8298009984)从干净的 `fix/335-cost-receipts` · `19c294bf434c5a6a5551b4e674fb0140aaf0b23a` 同步 main **ae6a0f6d4de2e338ad9b414a281687bae7191e86** 到 [PR #345](https://github.com/clearisok/zhixu-erp/pull/345)。仅项目索引、当前状态、接力、决策日志和发布清单有冲突。保留双方状态归档、D335、D353、D351、D354 等决策和全部历史记录。主线的合同确认、原始截图与物料实现、原分支已整合的个人会话恢复和核算实现均按各自原始 Git 对象核对。发布测试沿用主线每批 64 条的版本，UI 影响路径和原始截图未改变。

[整合提交](https://github.com/clearisok/zhixu-erp/commit/24699ac6b7e8cbf10103720da4bc9e575a917c98)保留 951 条原证据，在清单中另登记双方决策日志合并记录。合同金额、复核和清单确认沿用主线实现，个人会话恢复和核算关停顺序保持不变。

- 类型检查、lint、Next 生产配置及服务端构建、Junto 构建标识、发布门禁通过。全量 1,171 项、发布回归 192 项、PR 基线解析 19 项、目录同步 171 项、物料视图和跟进 35 项通过。
- 合同及附件离线 40 项、工具授权及浏览器 12 项、内网权限 5 项、付款计划 15 项通过。包括金额差异、本人统一确认、同账号重连后旧确认失效。个人会话及设置 14 项、内网个人会话 7 项、站点与登录 9 项、Next 桥接器 49 项、补采和运行时 11 项、读取器 17 项、关停模拟 5 组及本机时区检查均通过。各组有重叠，全部使用隔离数据，没有真实上传。
- 核算集成首次 19/20。[原浏览器用例](../../../server/integration/costing-ui.integration.test.mjs)在第二次选择款号后等待输入框短暂禁用时超时。该次合成请求日志在 7 毫秒记录保存成功，10 毫秒记录取回核验成功。可能错过了禁用状态，无法据此确认界面时序。未调整产品、用例或超时。原用例单独复跑通过，随后完整核算集成 20/20 通过。

## 2027-01-02 · 同步 #352 后的主线

[按主线同步授权](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8298009984)从干净的 `fix/335-cost-receipts` · `c1f7373c35b7749db71320dbcdc6d717c0cd91b5` 同步 main **cf92acd162f50259092ac0ae0d02a579f26c8fda** 到 [PR #345](https://github.com/clearisok/zhixu-erp/pull/345)。仅项目索引、当前状态、接力、决策日志和发布清单有冲突。保留双方状态归档、D335、D354、D351 及 D239-P 的部分替代说明等决策和全部历史记录。主线的物料详情视图、原始截图与逐单物料实现、原分支已整合的个人会话恢复和核算实现均按各自原始 Git 对象核对。发布测试沿用主线每批 64 条的版本，UI 影响路径和原始截图未改变。

[整合提交](https://github.com/clearisok/zhixu-erp/commit/23a96e68cec0e5fc467871f14f4328c2fa759df2)保留 946 条原证据，另追加一条合并后的决策日志记录。物料详情实现、截图和发布测试与主线一致。已核对 D351 对 D239-P 的部分替代说明，以及 D335 的核算权限和保存规则。

- 类型检查、lint、Next 生产配置及服务端构建、Junto 构建标识、发布门禁通过。全量测试 1,171 项、发布回归 192 项、PR 基线解析 19 项通过。
- 物料、字段视图和跟进 35 项、目录同步 171 项、核算集成 20 项、关停模拟 5 组、个人会话及设置 14 项、内网个人会话 7 项、站点与登录 9 项通过。另通过付款计划 15 项、工具授权与浏览器 11 项、Next 桥接器 49 项、补采和运行时 11 项、离线附件 38 项及本机时区检查。各组有重叠，均为隔离验证。

成本读取器初测 17 项中，模拟子进程失败的用例在关闭输入管道时遇到一次 `BrokenPipeError`。用例和读取器与原主线相同，原套件独立连续复跑五次均为 17/17。用合成子进程先结束再交付输入，可复现该时序。另用内存模拟连接核实 [服务处理入口](../../../tools/cost/serve_next.py) 只返回一次 `source` 错误，未转发该子进程打印的结果，并释放占用。未改读取器及其测试，直接调用底层函数的用例仍可能受调度时序影响。

## 2027-01-02 · 同步 #356 后的主线

[按主线同步授权](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8298009984)从干净的 `fix/335-cost-receipts` · `6219c90011d1a686c9274dab40fa7abbbd058688` 同步 main **c8a6168f460c973108d1c5bacf983ab70b4f3233** 到 [PR #345](https://github.com/clearisok/zhixu-erp/pull/345)。仅项目索引、当前状态、接力、决策日志和发布清单有冲突。保留双方状态归档、D335 及 D354 等决策和全部历史记录。主线的逐单物料规则及实现、原分支已整合的个人会话恢复和核算实现均按各自原始 Git 对象核对。发布测试沿用主线每批 64 条的版本，UI 影响路径和原始截图未改变。

[整合提交](https://github.com/clearisok/zhixu-erp/commit/90f91b66ada6d12c86ddf0453f0060737abc08e6)保留 941 条原证据，并在后续清单中将两个父提交的决策记录关联到整合后的日志。上轮 `6219c900` 的 [source](https://github.com/clearisok/zhixu-erp/actions/runs/53257714743/job/164929321726)、[team-access](https://github.com/clearisok/zhixu-erp/actions/runs/53257714744/job/164929321762)、[baseline](https://github.com/clearisok/zhixu-erp/actions/runs/53257714857/job/164929322198) 均已通过。以下记录在新基线重新执行的本地检查。

- 类型检查、lint、Next 生产配置与服务端构建、Junto 构建标识、发布基线检查通过。全量 1,171 项、发布回归 192 项、PR 基线解析 19 项均通过。
- 目录同步 171 项首轮通过，包含拆合、数量及单位限制、部分缺失、重启恢复和接收端复核等 6 个新增用例。此前遇到临时连接中断的订单绑定用例也通过。
- 核算集成 20 项、读取器 17 项、模拟关停 5 组、个人会话及设置 14 项、内网个人会话 7 项、站点与登录 9 项、付款计划 15 项、工具授权与浏览器 11 项通过。Next 桥接器 49 项、补采和运行时 11 项、离线附件 38 项及本机上海时区检查也通过。以上有重叠，仅使用隔离测试，未部署或进行真实业务验收。

## 2027-01-02 · 同步 #349 后的主线

[按追加授权](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8300203670)，从干净的 `fix/335-cost-receipts` · `9ea5a8be89bfe0c8c95064ac83f4d6ce1b6531eb` 同步 main **1728959f396ab442df32af9f2e438147b75785d0** 到 [PR #345](https://github.com/clearisok/zhixu-erp/pull/345)。原分支在 #347 基线上[三项检查通过](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8300193973)后，#349 合入主线。

- [服务入口](../../../server/local-edition/server.ts)保留主线对个人通道、自动恢复、站内会话和关停的处理。托管核算继续接收认证池，关停时停止恢复队列、等待核算和 HTTP 请求结束，再关闭连接池。
- [发布回归测试](../../../tests/release-baseline-guard.test.mjs)完整沿用 #349 合入主线的版本，每批 64 条。替代本分支此前按摘要分组的做法。单批和单文件上限、逐条哈希核查及生产检查器不变。
- 保留双方索引和状态归档、D335 与 D348 决策、对 D221-P 和 D332 的两处替代说明，核算 UI 路径、原始截图和权限范围保持不变。

[整合提交](https://github.com/clearisok/zhixu-erp/commit/9ac57a74e37d4feadca4ff8d74b17dbb89544ecf)已对照两个父提交核对。与 main 相比，服务入口增加的内容与同步前核算补丁逐行相同。与修复分支相比，仅包含 #349 的原始增量。测试文件和发布检查器与 main 的 Git 对象完全一致。双方合计 936 条历史证据保留原样，另以本次整合提交记录两条决策历史的合流。

### 服务关停验证

对实际编译的服务入口执行 5 组临时模拟，隔离数据库、网络和文件依赖，通过受控回调模拟个人会话恢复及核算结束。两功能同时启用时，分别验证 HTTP 先结束和核算先结束。另覆盖仅核算、仅恢复和两者均关闭。重复发出三种关停信号，恢复队列只停止一次，连接池始终等到两项工作结束后才关闭一次。实际进程换版和业务数据不在验证范围内。

### 复测结果

- 类型检查、lint、Next 生产配置与服务端构建、Junto 构建标识、发布基线门禁均通过。全量 1,171 项、发布回归 192 项、PR 基线解析 19 项通过。
- 核算集成 20 项、读取器 17 项、个人会话及设置 14 项、内网个人会话 7 项、站点与登录 9 项、付款计划 15 项、工具授权及浏览器 11 项通过。另通过 Next 桥接器 49 项、补采与运行时 11 项、离线附件 38 项及本机上海时区跨年检查。各组有重叠，均为隔离验证。
- 目录同步套件首次 164/165 通过。原订单绑定复核用例的临时 PostgreSQL 连接报 `terminating connection due to administrator command`。触发中断的原因未确认。该用例单独复跑通过，随后 `npm run test:ainuoke-catalog` 完整重跑 165/165 通过，无跳过。未修改用例、数据库脚本或限制。

## 2027-01-02 · 同步 #347 后的主线

[按授权](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8298009984)，从干净的 `46f981bed8f4d28e19c9179d34e61b03a5eadc9f` 同步 main **c92caff17308eacd328d8a5668bdfb2b5a6ab998** 到 [PR #345](https://github.com/clearisok/zhixu-erp/pull/345)。索引、当前状态、接力文档保留双方记录，发布清单及本次 UI 路径记录更新基线。未改变核算逻辑、原始截图或测试分组。已核对主线的时区配置和离线附件测试，未变更环境、部署或实际上传。

[整合提交](https://github.com/clearisok/zhixu-erp/commit/be568d52651b6ab50f4fb2b37310ec23df85d2d9) 完整保留两个父提交中的核算及附件实现和 932 条历史证据。主线未改决策日志，追加一条指向该提交同一文件的复核记录。核对了 933 条证据、双边状态归档及原 UI 路径。

类型检查、lint、Next 生产配置构建、服务端构建和发布基线检查通过。全量 1,171 项、发布回归 192 项、基线解析 19 项、核算集成 20 项、读取器 17 项、站点与登录 9 项通过。目录同步 164 项、Next 桥接器 49 项、补采和运行时 11 项、离线附件 38 项、工具授权和浏览器 11 项均通过。各组存在重叠。

时区检查仅在本机将脚本使用的绝对路径指向隔离目录，验证上海时区跨年以及两个种类的合成附件。未验证实际部署环境或进行真实业务验收。

## 2027-01-02 · 同步 #343 后的主线

[按本轮授权](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8298009984)从干净的 `e58a25c224382ccabe37da7cbbcddfd9ecf7a0aa` 同步 main **4ecbfdbb3f5131225794f95832bf8d9ac76d48d9** 到 [PR #345](https://github.com/clearisok/zhixu-erp/pull/345)。最新主线含登录入口与操作指导的会话保护，保留 D342 对旧决策的两处替代说明。原 UI 影响路径、证据及业务边界不变。

[双亲提交](https://github.com/clearisok/zhixu-erp/commit/8adc39d64b9547df7c7c43ae88dfb51d544eda57) 把 5 处文档冲突合并并保留双方 931 条既有发布证据。另追加决策合并记录。两侧均改到网页服务的 `server.ts`，已逐行比较两组差异。与修复分支相比只多出 #343 的入口处理，与主线相比只多出 #335 的核算接入和退出等待。两边其余业务文件均按 Git 对象核对。

### 测试分组调整

新清单的文档证据去重后为 68,420,279 字节，原自测按文档与截图分组导致第一批超过 64 MiB，初次自测报 `evidence_batch_limit`。[仅测试夹具](../../../tests/release-baseline-guard.test.mjs)按预期 SHA-256 首位分成 0–7 与 8–f 两批，使相同内容留在同一批。去重内容各 52,329,682 和 49,961,110 字节。仍然用原始 Git 对象逐一验证全部 932 条记录的摘要及键集合。保留两次有界读取、64 MiB 单批上限、16 MiB 单文件上限和全部反例测试。发布检查器、旧记录和截图均原样保留。

### 最新基线复测

- 类型、lint、Next 及服务端构建、Junto 构建标识、发布门禁通过。全量 1,171 项、发布基线 192 项、PR 基线解析 19 项通过。各组有重叠。
- 登录与访问保护 9 项通过，覆盖根地址、慢响应、失效与重试、手册、退出、手机和桌面导航、Junto 域名及会话边界。成本集成 20 项和读取器 17 项通过，包含查回、保存中断、撤权、临时 PostgreSQL 互斥及 SQLite 隔离恢复。
- 目录同步 164 项、Next 断网桥接 49 项、补采及运行时 11 项、合同附件离线 37 项和授权及浏览器 11 项通过。沿用临时环境、合成数据和只读引擎校验，不合入主线、不部署或执行真实业务读取。

## 2027-01-02 · 同步 #344 后的主线

[本轮授权](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8298009984)要求把最新 main 同步到 [PR #345](https://github.com/clearisok/zhixu-erp/pull/345)。等待上一版 CI 时 #344 合入主线，五份共享文档再次冲突。本次自干净的 `45ec75e88f6342a3eb2685c218af27534d351355` 同步 main **afecb4a7e952dbd6e615905f055862c541fbae02**。保留原出运与可选领料补采的故障隔离、实际附件防重和核算回执决定。此前 CI 仅对应原提交。

[本次整合提交](https://github.com/clearisok/zhixu-erp/commit/908c5f439f195ec640b977c97f0ad278c412e62f) 以原 PR 头提交和 #344 合入后的主线为双亲。已逐项验证双方非文档增量与对应父提交一致，保留 927 条原证据，添加一条决策合并记录。原 UI 影响范围和四张对照图均未更改。

### 当时的基线复测

- 类型检查、lint、Next 和服务端构建、Junto 构建标识、基线检查均通过。全量测试 1,171 项、发布回归 192 项、PR 基线解析 19 项通过，测试集有重叠。
- 原成本核算 20 项集成与 17 项读取器测试通过，包含 Chrome 故障演练、权限、私有 PostgreSQL 互斥、SQLite 提交异常和隔离恢复。合同防重 37 项离线测试与 11 项授权及浏览器回归通过。
- 桥接器 `test_next*.py` 49 项断网测试通过。`next-issue-tail.test.ts` 和 `edge-runtime.test.ts` 共 11 项通过。补采超时、截断和证据缺失场景仍保留完整原出运与消费确认。真实业务和开关未改动。
- 后续远端检查及补充回归以 [#335](https://github.com/clearisok/zhixu-erp/issues/335) 和 PR 当前头提交为准。无合入主线、部署或用户验收操作。

## 2027-01-02 · 同步 #340 后的主线

[授权](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8298009984)仅将 main **73311721246cfbeae0c3658262a166b67f30b0f2** 同步到 [PR #345](https://github.com/clearisok/zhixu-erp/pull/345) 的 `fix/335-cost-receipts` 分支。同步前 HEAD 为 `bd1d05f9770556dd63b55a2f9ae17811a5659e27`，工作区干净。五处冲突均为共享文档和发布证据。保留双方历史与授权边界，按原记录保存截图和旧基线。此次不合入 main、不部署、不采集真实数据。

### 本次复测

[整合提交](https://github.com/clearisok/zhixu-erp/commit/95b5c15fb1f8bdcf1ddf94c1816369deffa27c60) 的第一父提交为原 PR，第二父提交为上述 main。逐文件核实两边的非文档增量与各自原始 Git 对象一致。两边原有的 924 条不同证据均保留，新增一条 `mergeOf` 记录，将合并后的决策日志绑定到该双亲提交。成本 UI 的 4 个路径、V2 范围及原始截图未变，清单改用本次核实的主线。

| 核对范围 | 隔离结果 |
| --- | --- |
| `npm run typecheck`、`npm run lint`、Next 和服务端构建、`assertJuntoBuild` | 均通过。初次类型检查与构建重叠，生成中的声明文件暂时缺失。构建完成后单独重跑通过，未更改源代码 |
| `npm test`、`npm run test:release-baseline`、PR 基线解析 | 分别通过 1,171 项、192 项和 19 项，测试集有重叠 |
| `npm run check:release-baseline` | 按上述完整 main SHA 通过，核对 13 个页面、68 项能力及此次 4 个 UI 路径 |
| 成本核算 | 20 项集成及 17 项读取器测试通过。使用临时 PostgreSQL、SQLite 副本和独立 Chrome 环境，覆盖原号查回、写入故障、换版锁、权限和历史兼容 |
| 主线合同防重 | `edge-upload-check.py` 37 项、`edge-upload.test.ts` 及 `toolbox-writes-ui.integration.test.mjs` 合计 11 项通过。已核验本地引擎版本，使用模拟通道与合成单据，覆盖已有附件拦截、空清单复核和批次确认 |

未更改主线、部署或操作真实业务记录。合并、发布和用户验收仍分别等待决定。

## 原始修复与对照

2027-01-02 · main **418778a833fa632f94588b9d93747387ab1285ba** · `fix/335-cost-receipts` · [故障调查](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8276120136) · [v1 方案和 V2 局部交互](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8276178757) · [用户决定](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8297238261)

用户要求查明 #335 原因、修复并创建 PR，暂不合并和部署。对应本项唯一的 v1 方案，包含同步状态行、历史中的任务入口和操作保护。验收结果由用户另行确认。没有真实读取、线上写入、接管其他任务或改动来源、计算、汇率和权限规则。

## 现象与证据边界

12 月 29 日线上读取与网页换版重叠，进度请求被重置，事后历史中没找到对应新报告。旧版缺少持久回执，无法确定当时最后成功的步骤。用主线代码、空白个人目录、合成合同和模拟的原会话做对照。

| 隔离故障 | 原行为 | 修复后 |
| --- | --- | --- |
| 返回 202 后，在读取结束前先关认证池 | 保存前复核失败，历史仍为 1 条，重启后原号 404 | 先停止接单，等在途保存和 HTTP 结束再关池。撤权仍拒绝写入 |
| 提交成功后重启 | 历史已有结果，原任务号 404 | 本人按原号查到同一报告，校验内容后显示 |
| 页面进度收到非 JSON 502 | 两条历史已落库，仍停在上一份报告并报错 | 保留原报告并提示重查，自动查询或手动取回均只读。丢失 202 不重提 |
| 回执更新失败或提交后抛错 | 旧版只有进程内回执 | 前者连同新报告回滚，后者只读重开确认，保留唯一新版本 |

## 浏览器对照

使用 Chrome 独立临时配置和合成数据。修复前取自原基线。修复后为服务端检查点 `e8c8710f0cf5eb53d3a1f9e04e3a0bb9c04bcbe0` 上的本次前端增量，图中构建标识取构建时 HEAD。自动化对照见[浏览器测试](../../../server/integration/costing-recovery-ui.integration.test.mjs)。

- [原页面](evidence/issue335-cost/before.png) 一次进度异常后停止追踪。
- [自动核对](evidence/issue335-cost/after.png) 丢失接单响应且首次进度查询返回 502，原结果仍可辨认。
- [窄屏](evidence/issue335-cost/mobile.png) 390 像素，已保存但无法读取时只重开本次报告。
- [原号查回](evidence/issue335-cost/recovered.png) 校验报告后恢复操作。测试按请求号和报告编号断言，并核实上游读取次数。

## 可重复验证

- `npm run typecheck`、`npm run lint`、Next 生产配置的 `npm run build`、`npm run server:build`、`assertJuntoBuild` 与维护程序语法检查通过。仅本机产物，未执行发布。
- `npm test` 1,171 项、`npm run test:release-baseline` 192 项通过，两组有重叠。已按实际基线执行发布检查，文档证据前向绑定服务端检查点，UI 4 个路径单列。初跑时决策记录已提交，清单和接力尚未同步，门禁检出漂移。补齐前向证据、当前状态和截图后复测。
- Next 会话构建后，使用私有 PostgreSQL 16 服务端和客户端目录、Chrome、Python 3.12、rsync，开启 `COST_TEST_PRIVATE_PG=1 COST_TEST_PAIRED=1`，用 `node --import tsx --test --test-concurrency=1` 运行 `server/integration` 下 cost 开头的七个集成测试文件，20 项通过。覆盖双标签重复、重启、撤权、目录归属、丢包、同号拒重、汇率、手动封闭迟到请求、禁用会话存储、历史选择、旧版工具及窄屏。另用 `python3 -B -m unittest discover -s tools/cost -p 'test_*.py'` 跑通 17 项读取器测试。
- [存储与锁测试](../../../server/integration/costing-receipts.integration.test.mjs)仅操作临时目录和无 TCP 监听的空白 PostgreSQL 实例。非超级用户竞争执行和维护锁、终止持锁会话、在途排空、超期未决保护、同一代次终态保护均通过。由 SQLite 页数限制触发真实 SQLITE_FULL，另测只读、写锁、升级中途退出、同事务失败、提交后响应异常。用仓库配对备份的复制、文件摘要和 SQLite 完整性函数验证隔离副本，用原历史读取逻辑比对内容。
- 没有访问线上环境、真实 ERP 或真实个人历史。受控换版入口做了语法及底层锁验证，没有在真实 Compose 环境切换实例，也未做整站配对恢复或用户业务验收。首发仍需单独授权，按[换版保护](../../features/COST_TOOL.md#托管版回执与换版保护)确认独占、备份、待处理任务和回退条件。
