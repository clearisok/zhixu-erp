# Next 首次访问与登录页操作指导

2027-01-02 · [#342 修复范围 v1](https://github.com/clearisok/zhixu-erp/issues/342) · [复现](https://github.com/clearisok/zhixu-erp/issues/342#issuecomment-8297097310) · [登录规则](../../features/SERVER_LOGIN.md) · [D342](../../DECISION_LOG.md)

## 用户决定和界面对照

Codex 转录用户决定，来源为本次 WeaveOps 修复会话，2027-01-02 10:40（上海时间）核对。用户直接指定两项改动，v1 仅记录该修复范围。没有合并、部署或业务签收授权。

> 目前  第一次输入网址并跳转到登录页面前，会先跳转到主页面，需要修复一下，其次，登录页面的操作指导需要去掉，会暴露信息

| 场景 | 原版实测 | 本次隔离浏览器实测 |
| --- | --- | --- |
| 未登录打开站点 | 根地址固定转到跟单台，桌面可见主导航、全局搜索和手册 | 仅一次站内跳转到登录页。[1440 × 900](evidence/issue342-login/entry-1440.png) · [390 × 844](evidence/issue342-login/entry-390.png) |
| 打开业务链接，延迟会话请求 | 尚未确认身份即显示工作台 | [仅显示核对状态](evidence/issue342-login/checking.png)。网络失败可重试，登录后保留原链接的查询和片段 |
| 登录页 | 显示账号说明和操作帮助 | 仅保留品牌、标题、登录表单和必要状态。成功后侧栏和手机导航照常提供手册 |
| 旧手册链接 | 无会话也能打开正文和图片 | Next 无会话或会话已撤销时返回 401。有效会话可读，禁止共享缓存 |

## 实现与复测

分支 `fix/342-next-login-privacy` 从干净的 main `418778a833fa632f94588b9d93747387ab1285ba` 开始。上表原版的根地址行为据[原入口](https://github.com/clearisok/zhixu-erp/blob/418778a833fa632f94588b9d93747387ab1285ba/server/local-edition/server.ts#L224-L239)核对。原版闪屏、登录页和手册读取在本机构建上复现。截图来自修复后的 Junto Next 构建，使用独立 Chrome 用户目录、临时 PostgreSQL 16 和合成账号。没有访问真实账号、业务数据或线上站点。

- [站点](../../../server/local-edition/junto.ts)仍校验固定域名、来源与 HTTPS。[根路径](../../../server/app.ts)复用可信会话，未确认时进入登录页，有效会话直达跟单台。身份服务暂时不可用时登录页提供重试。
- [业务页面](../../../features/quote-center/components/quote-server-boundary.tsx)在 Next 身份确认后才挂载工作台。保留重试所需的权限上下文。已登录导航、未保存保护和普通 Server 版维持原行为。
- [静态服务](../../../server/static-files.ts)按解析后的手册文件核对会话，含图文页面、目录入口及配图。只影响 Next 服务新收到的请求，不能撤回旧缓存、下载或其他地方的副本。

按 [Next 构建参数](../../../ops/junto-next/build.sh)编译，使用 Node 24 的 `node --import tsx --test --test-concurrency=1`。网页版设 `WEAVEOPS_TEST_JUNTO=1`，本机版按其构建标识独立跑。结果如下。

- 网页版 6 项通过。[首次访问](../../../server/integration/next-login-entry.integration.test.mjs)核对根地址、静态首屏、慢响应、身份服务异常、重试、登录回跳和退出后的手册读取。[手册](../../../server/integration/next-help-ui.integration.test.mjs)、[品牌和退出](../../../server/integration/next-identity-ui.integration.test.mjs)、[导航](../../../server/integration/next-module-navigation-ui.integration.test.mjs)、[业务交接](../../../server/integration/next-fulfillment-ui.integration.test.mjs)覆盖桌面和手机。切换视口时等手机菜单可见再点击。
- 本机 Next 的手册、品牌和交接 3 项通过。普通 Server 的 [登录](../../../server/integration/animated-login-ui.integration.test.mjs)和[导航连续性](../../../server/integration/server-navigation-continuity.integration.test.mjs)合计 36 项通过。会话、站点与静态维护 18 项、前端认证和报价 178 项通过。
- 首轮网络失败用例暴露重试按钮缺少权限上下文，已修正并重测。首次全量源码检查中禁用模块的条件表达式与既有断言不符，保留原判定方式后单项和全量复测均通过。
- [实现提交](https://github.com/clearisok/zhixu-erp/commit/6d2567298940465566eff9c4192723f51e347358)与本次基线记录在 Node 24.24.0 下通过 `npm run typecheck`、`npm run server:build`、`npm run lint`、`npm run build`、`npm test`（1169 项）、`npm run test:release-baseline`（192 项，与全量测试有重叠）及 `npm run check:release-baseline -- --base-sha 418778a833fa632f94588b9d93747387ab1285ba`。核对 5 个界面文件，保留既有截图和历史证据。远端检查与人工验收分开记录。

## 2027-01-02 · 同步主线到 [PR #343](https://github.com/clearisok/zhixu-erp/pull/343)

按[本轮授权](https://github.com/clearisok/zhixu-erp/issues/342#issuecomment-8298009966)，在干净的 `fix/342-next-login-privacy` 上从 `debf6b3f57787d7891ab055d73a9b4996334d3b0` 同步 main `73311721246cfbeae0c3658262a166b67f30b0f2`。不合入 main，不部署。[旧基线检查](https://github.com/clearisok/zhixu-erp/issues/342#issuecomment-8297742882)仅作历史记录。

[同步提交](https://github.com/clearisok/zhixu-erp/commit/9aa50180bc2e154cc0913e58cdfd8206909771b0)保留两个父提交。冲突仅涉及接力、当前状态、决策日志、索引与发布清单。[同步前的快照](../completed/2027-01-02-343-sync/)保留两边的状态和接力。对两个父提交分别核对源码和测试，差异与各自在原基线上的改动逐字节一致。发布清单保留原有 924 条证据，追加一条关联 D326-F 和 D342 的合并记录。五个界面文件和截图未改变。

- 新主线下的类型检查、服务端构建、lint、全量测试 1169 项、发布基线测试 192 项和 `npm run check:release-baseline -- --base-sha 73311721246cfbeae0c3658262a166b67f30b0f2` 均通过。两组测试有重叠。
- Junto Next 构建和桌面、手机 6 项回归通过，涵盖首次跳转、慢响应、身份失效、回跳、手册及其配图。认证与报价前端 178 项、会话与站点 18 项通过。
- 用同步提交导出的独立源码副本构建默认 Browser、普通 Server 和本机 Next，三个构建均通过。普通 Server 登录与导航 36 项、本机 Next 的手册、品牌和交接 3 项通过。
- 对 [#340 的附件检查](issue326-batch-review.md)补跑隔离回归。系统 Python 3.9 缺少测试所需方法，改用已安装的 Python 3.12 和仓库校验匹配的工具后，[离线附件](../../../server/integration/edge-upload-check.py) 37 项、[传输](../../../server/integration/edge-upload.test.ts) 5 项和[标记已上传但清单为空](../../../server/integration/toolbox-writes-ui.integration.test.mjs)的浏览器用例全部通过。未连接真实业务系统或发送真实文件。

## 2027-01-02 · 继续同步含 #344 的主线

上轮检查期间，主线合入 [#344](https://github.com/clearisok/zhixu-erp/pull/344)。按[同步授权](https://github.com/clearisok/zhixu-erp/issues/342#issuecomment-8298009966)和[范围核对](https://github.com/clearisok/zhixu-erp/issues/342#issuecomment-8298378264)，从干净的 `14afa04a6157df31fabead303a548030887917d6` 继续同步 main `afecb4a7e952dbd6e615905f055862c541fbae02` 到同一分支。[双亲提交](https://github.com/clearisok/zhixu-erp/commit/01f7b08a85032257a93860843770110ab73078db)保留[双方状态和接力](../completed/2027-01-02-343-sync-344/)、D309 修订、D326-F 和 D342。仍仅上述五个文件冲突，两个方向的源码和测试差异逐字节核对一致。保留 927 条原始发布证据，新增合并记录，未更改界面、原始截图或采集开关。

- `npm run check:release-baseline -- --base-sha afecb4a7e952dbd6e615905f055862c541fbae02`、发布基线测试 192 项、全量测试 1169 项、类型检查、lint、服务端和四种前端构建通过。全量与基线测试有重叠。
- 重新验证网页版 6 项、本机 Next 3 项、普通 Server 登录和导航 36 项、会话及站点 18 项、认证与报价前端 178 项，全部通过。复测 #340 的离线附件 37 项、传输 5 项和空附件清单浏览器用例通过。
- #344 相关的[补采](../../../tools/ainuoke-bridge/tests/test_next_issue_stage.py)与领料 Python 测试 20 项、[断开外部连接的补采流程](../../../server/integration/next-issue-tail.test.ts)与[服务端运行和诊断](../../../server/integration/edge-runtime.test.ts)共 11 项通过。未访问真实系统，未启用补采。

本次只同步修复分支，未合入 main 或部署。最终远端检查按 [#343 的最新提交](https://github.com/clearisok/zhixu-erp/pull/343/checks)核对。

## 验收与回退

在获准发布的候选环境，用新浏览器窗口打开根网址，确认登录前看不到工作台和手册。再从业务链接登录，核对回到原页面，手册可打开。退出后重新请求手册及配图应无内容。回退需一起还原本次前后端改动并重建，会重新开放原指导入口。无数据库或运行参数迁移。
