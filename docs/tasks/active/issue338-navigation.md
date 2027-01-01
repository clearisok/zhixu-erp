# 侧栏先切换目标，再在页内加载

2027-01-01 · [需求与修复范围 v1 · #338](https://github.com/clearisok/zhixu-erp/issues/338) · [复现记录](https://github.com/clearisok/zhixu-erp/issues/338#issuecomment-8282618920)

## 用户决定与对照

Codex 转录用户决定，来源为本次 WeaveOps 修复会话，上海时间 21:50 核对。用户直接指定以下切换前后行为，要求修复并创建 PR。仅此交互范围，不含合并、部署或业务验收。

> 有一个很大的问题需要你创建PR并修复一下。就是当我在左边菜单栏选择不同的菜单的时候，它会在原页面停留并等待，然后右上角弹出一个正在打开该页面，这是不对的，应该先跳到我点的这一个，然后再去加载这个页面才是对的。

| 点击后，路由响应尚未交给浏览器 | 菜单和标题 | 内容与操作 |
| --- | --- | --- |
| [修复前，点报价中心](evidence/issue338-navigation/before.png) | 仍为跟单台 | 原订单、按钮和右上角提示同时可见 |
| [修复后，点报价中心](evidence/issue338-navigation/after.png) | 报价中心 | 原操作和数据退出，正文显示报价中心加载状态 |
| [手机，从跟单台点订单流程](evidence/issue338-navigation/mobile.png) | 抽屉关闭，显示订单流程 | 页内加载，响应后进入订单履约 |

分支 `fix/338-sidebar-navigation` 从干净的 `c6543e590498d0c4f66dc4875ee23279e9a023d4` 起步。#325 合入后本分支快进至 `167548f30e04b045d135deea4c160fa00f01c7f0`，核对四份实现和测试增量内容未变。修复前截图来自起点，修复后截图来自后一基线加本次增量，右下角标识为构建时的基线。截图均为隔离 Chrome 和合成数据，未更新任何冻结截图。

## 实现与验证

[AppShell](../../../components/foundation/app-shell.tsx) 用当前用户可见菜单的完整链接识别目标，包括共用 `/workbench` 的两个入口。选中态随 React 导航过渡生效，复用现有 LoadingState。页面自行弹出离开确认时，[受保护路由](../../../components/foundation/server-navigation-protection.tsx) 等确认通过并实际发起跳转才通知外壳。原页卸载后，连续点击仍沿用本次出运来源规则。地址及历史由路由提交，数据请求、权限、重试和回退逻辑不变。

在 macOS、Node 24.24、独立 PostgreSQL 16 和临时 Chrome 用户目录复测，桌面 1440×900，移动视口 390×844。按 [Next 构建参数](../../../ops/junto-next/build.sh) 编译前端，设置 `WEAVEOPS_TEST_JUNTO=1`，以 `node --import tsx --test --test-concurrency=1` 执行下列用例。

- [菜单](../../../server/integration/next-module-navigation-ui.integration.test.mjs) 在真实路由响应返回后暂停交付，先断言菜单、页头、加载区、旧操作和正文，再放行。原版断言失败。新版本覆盖迟到响应、带手工来源的直采出运、进度设置继续编辑和确认离开、手机同路径切换及已有阻塞保护。
- 同跑 next-contract-scope-ui、next-cross-scope-ui、next-ledger-loading-ui 和 next-help-ui，共 7 项通过。首次未指定网页版测试参数，帮助用例等待本机版登录文案超时。指定与构建一致的参数后通过。
- 普通 Server 构建另跑 [导航连续性](../../../server/integration/server-navigation-continuity.integration.test.mjs)，25 项通过，含历史、网络延迟、失败重试、未保存输入、提交中拦截和身份失效。

待用户在实际网络和设备上核对。可从跟单台依次点击报价中心、订单中心，检查等待期间只显示最后所选页，随后用浏览器后退。回退只需撤销本次导航改动，不涉及数据库、业务数据或发布配置。

## 同步主线后复测 · 2027-01-01

[PR #339](https://github.com/clearisok/zhixu-erp/pull/339) 在原基线的 [三项远端检查](https://github.com/clearisok/zhixu-erp/issues/338#issuecomment-8283352739) 通过后，按 [用户授权](https://github.com/clearisok/zhixu-erp/issues/338#issuecomment-8283403260)，从干净的 `c580e4ae85c2a75f904a816c86e91393e4b9b767` 将含 #337 的 main `4a1b2e22c2f493934e931bee2cb92ebb5342fe17` 同步至修复分支。保留双方记录，更新清单与本次 UI 影响记录的基线。导航实现、测试和截图与同步前相同。新基线的验证结果单独记录在 [#338](https://github.com/clearisok/zhixu-erp/issues/338)。
