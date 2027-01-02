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

## 验收与回退

在获准发布的候选环境，用新浏览器窗口打开根网址，确认登录前看不到工作台和手册。再从业务链接登录，核对回到原页面，手册可打开。退出后重新请求手册及配图应无内容。回退需一起还原本次前后端改动并重建，会重新开放原指导入口。无数据库或运行参数迁移。
