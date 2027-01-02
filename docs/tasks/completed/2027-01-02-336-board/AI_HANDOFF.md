# 生产排单 R16

2027-01-01 · main **07dfbdc9aedeb372cf85b5f698d41f80a7dac073** · `feat/module-334` · [#334 v16](https://github.com/clearisok/zhixu-erp/issues/334)

从 [D334](DECISION_LOG.md#d334--next-生产排单-r16) 与[验证记录](tasks/active/issue334-production-board.md)恢复。工作区按版本检查订单、组别、实绩及齐套变化。正式应用前仍需检查启用的组和日历、权限与真实数据完整性。没有把本机试排结果带入迁移。用户授权到 PR 为止。

[前一阶段接力](tasks/completed/2027-01-01-before-334/AI_HANDOFF.md)

功能提交 `d734660a9e4d9cb19be72220d04c13f1691ee24c`。工程检查和隔离回读通过，见[测试记录](tasks/active/issue334-production-board.md#测试记录)。远端交付以 #334 的 PR 和 SHA 回读为准。

[首轮 CI 补充](tasks/active/issue334-production-board.md#远端回归补充) · [PR #336](https://github.com/clearisok/zhixu-erp/pull/336) 追加 0084 表名核验和 Next 运行角色权限测试。仅在隔离库执行。
