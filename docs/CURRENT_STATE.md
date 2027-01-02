# 织序 Next · R16 生产排单整合

2027-01-02 · main **4ecbfdbb3f5131225794f95832bf8d9ac76d48d9** · [#334 v16 整合授权](https://github.com/clearisok/zhixu-erp/issues/334#issuecomment-8298443594) · [PR #336](https://github.com/clearisok/zhixu-erp/pull/336) · [验证](tasks/active/issue334-production-board.md)

Next 保留主线的工具箱授权、合同复核、报价、国内领料与月度加工记录。R16 三栏工作台继续使用原排单、订单、物料和实绩服务。生产排单工作区使用 0085，主线 0084 工具箱权限保持原样。未导入体验数据。确认下线单列结束差额，只有暂停退回余量。零排量占位保留于订单详情。提交结果未知时先核对原请求。

范围仅限排单分支和隔离环境。正式环境需另行批准、备份并按清单应用迁移和运行角色权限。主线其他模块的部署状态与本次交付分开记录。

已同步 [#343 登录首屏与手册](tasks/active/issue342-login.md)。保留未登录直达登录页、工作台与版本角标的身份保护、手册及配图会话校验。排单逻辑仍为 abbd1234。前一轮 f0db486f 的三项远端检查均通过，新基线需独立复核。

[同步前排单](tasks/completed/2027-01-02-336-sync-343/336-CURRENT_STATE.md) · [同步前主线](tasks/completed/2027-01-02-336-sync-343/main-CURRENT_STATE.md)
