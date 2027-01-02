# 织序 Next · R16 生产排单整合

2027-01-02 · main **ae6a0f6d4de2e338ad9b414a281687bae7191e86** · [#334 v16 整合授权](https://github.com/clearisok/zhixu-erp/issues/334#issuecomment-8298443594) · [PR #336](https://github.com/clearisok/zhixu-erp/pull/336) · [验证](tasks/active/issue334-production-board.md)

Next 保留主线的工具箱授权、合同复核、报价、国内领料与月度加工记录。R16 三栏工作台继续使用原排单、订单、物料和实绩服务。生产排单工作区使用 0085，主线 0084 工具箱权限保持原样。未导入体验数据。确认下线单列结束差额，只有暂停退回余量。零排量占位保留于订单详情。提交结果未知时先核对原请求。

范围仅限排单分支和隔离环境。正式环境需另行批准、备份并按清单应用迁移和运行角色权限。主线其他模块的部署状态与本次交付分开记录。

已同步 [#343 登录首屏与手册](tasks/active/issue342-login.md)。保留未登录直达登录页、工作台与版本角标的身份保护、手册及配图会话校验。排单逻辑仍为 abbd1234。同步 [#347 上传时区修订](features/NEXT_EDGE.md#346--上传服务的上海时区)，保留附件检查和本人重新确认。本次没有上传、操作生产服务或修改正式库。

保留 [#349 个人会话恢复](tasks/active/issue348-recovery.md) 的账号开关和有效登录校验。重连不恢复上传或付款确认，仍需由本人重新核对。

已同步 [#356 逐单物料](tasks/active/issue354-material-reconciliation.md)。保留可核实的申购拆分、合并与缺行局部待核规则。

已同步 [#352 物料视图](tasks/active/issue351-material-views.md)。自建视图优先，全部列置尾。

已同步 [#355 合同复核](tasks/active/issue353-contract-queue.md)。保留金额对照、本人按批次确认和原回执校验。

[同步前排单](tasks/completed/2027-01-02-336-sync-355/336-CURRENT_STATE.md) · [同步前主线](tasks/completed/2027-01-02-336-sync-355/main-CURRENT_STATE.md)
