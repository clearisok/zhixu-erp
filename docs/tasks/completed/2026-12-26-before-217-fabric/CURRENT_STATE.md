# 织序 Next · 当前状态

2026-12-26 · main **0369a311a7228b809b0d79e70a8960d59ba3c7f8** · [#261 合并决定](https://github.com/clearisok/zhixu-erp/pull/261#issuecomment-8091312772) · [#217 线上版本](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8090946668) · [#245](https://github.com/clearisok/zhixu-erp/pull/245)

[W18–W28](tasks/active/issue254-weaveops-ok.md) 已通过三组 CI，合入 main。合并结果与评审头 ad320cd6 的文件树一致，未部署。截至上海时间 18:57，公网 Next 版本为 f86f4038，健康接口正常。此版含系统管理员专用的[成本核算](features/COST_TOOL.md)，主线尚未合入该功能。直接发布主线会移除成本页面和 API。

本分支仅验证当前主线与线上应用 `f86f403812b7b0dc3852d7a74f59142f953bbb40` 的兼容性。保留原有成本入口、联想与核算权限，沿用 #261 侧栏标志、账号菜单及 23 列个人字段组。没有新增迁移、权限变更或真实业务写入。此前已发布的 0076 和独立服务以[上次核对](https://github.com/clearisok/zhixu-erp/pull/255#issuecomment-8087854131)为历史依据。

发布需另行授权。切换前重新核实主线、现网版本、共享发布锁、人员及核算任务、数据库与配对备份恢复、独立成本读取和采集版本。保留个人服务及货运定位。回退前核对含新列的个人组，旧版不得改写新组。

兼容代码 `b5545a49` 已完成本机隔离测试。权限、侧栏、报价和台账联合验收通过，未在生产账号上试写。浏览器实拍见[管理员桌面](tasks/active/evidence/issue261-cost-compat/261-admin-overview.png)、[收起与退出](tasks/active/evidence/issue261-cost-compat/261-collapsed-signout.png)、[移动端导航](tasks/active/evidence/issue261-cost-compat/261-mobile-menu.png)、[无权限状态](tasks/active/evidence/issue261-cost-compat/261-no-access.png)。移动端用 Chrome 触控模拟。

[整合前主线](tasks/completed/2026-12-26-before-261-cost-compat/main-CURRENT_STATE.md) · [整合前线上来源](tasks/completed/2026-12-26-before-261-cost-compat/live-CURRENT_STATE.md)
