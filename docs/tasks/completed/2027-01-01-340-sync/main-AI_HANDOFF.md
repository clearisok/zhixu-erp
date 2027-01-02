# 织序 Next · 侧栏切换与页面加载

2027-01-01 · main **4a1b2e22c2f493934e931bee2cb92ebb5342fe17** · [PR #339](https://github.com/clearisok/zhixu-erp/pull/339) · [#338 侧栏切换](https://github.com/clearisok/zhixu-erp/issues/338) · [同步授权](https://github.com/clearisok/zhixu-erp/issues/338#issuecomment-8283403260) · [操作对照与复测](../../../tasks/active/issue338-navigation.md)

`fix/338-sidebar-navigation` 从干净的 `c580e4ae85c2a75f904a816c86e91393e4b9b767` 同步上述主线。AppShell 按当前可见菜单的完整链接切换选中态。页面有离开弹窗时等用户确认再切换，地址和历史由路由提交。#337 既有分项授权和个人服务配套要求保持不变。

复测时先构建默认版，再用 Next 网页版和 Junto 测试参数运行 [菜单测试](../../../../server/integration/next-module-navigation-ui.integration.test.mjs)。检查慢响应、连续点击、出运来源、继续编辑与手机订单流程。普通 Server 构建另跑 [导航连续性](../../../../server/integration/server-navigation-continuity.integration.test.mjs)，两种构建共用输出目录。结果回链 #338。后续合并、部署和用户验收分别确认。

[同步前主线](../../../tasks/completed/2027-01-01-339-sync/main-AI_HANDOFF.md) · [同步前修复分支](../../../tasks/completed/2027-01-01-339-sync/339-AI_HANDOFF.md)
