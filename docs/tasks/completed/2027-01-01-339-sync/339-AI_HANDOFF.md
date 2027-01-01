# 织序 Next · 侧栏切换与页面加载

2027-01-01 · main **167548f30e04b045d135deea4c160fa00f01c7f0** · [#338 侧栏切换](https://github.com/clearisok/zhixu-erp/issues/338) · [操作对照与浏览器复测](../../../tasks/active/issue338-navigation.md)

分支 `fix/338-sidebar-navigation` 从干净的 `c6543e590498d0c4f66dc4875ee23279e9a023d4` 开始，#325 合入后快进至上述主线。AppShell 只在可见菜单的完整链接命中时显示加载状态。页面有独立离开弹窗时，等受保护的跳转真正开始才切换。地址与历史仍由现有路由管理。

复核时用 Next 网页版构建运行 [菜单测试](../../../../server/integration/next-module-navigation-ui.integration.test.mjs)，检查慢响应、出运来源、继续编辑与手机订单流程。普通 Server 构建另跑导航连续性，两种构建共用输出目录。提交与 PR 见 [#338](https://github.com/clearisok/zhixu-erp/issues/338)。后续合并、部署和用户验收分别确认。

[此前主线接力](../../../tasks/completed/2027-01-01-338-main/AI_HANDOFF.md)
