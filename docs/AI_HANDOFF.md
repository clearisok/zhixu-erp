# Next · 登录前的信息保护

2027-01-03 · main **d957991a4d8c2199ec66bde798d61ec537def6cf** · [#366](https://github.com/clearisok/zhixu-erp/issues/366) · [#369](https://github.com/clearisok/zhixu-erp/pull/369) · [同步授权](https://github.com/clearisok/zhixu-erp/issues/366#issuecomment-8309961956)

`fix/366-next-public-entry` 从干净的 `d19e510c16ebfae209cc3164f22033e7a952508e` 同步 #372 后的主线。核对独立登录页、工具权限和报价导出，保留 D371 的演练边界，#366 不触发任何演练、清理或发布。授权仅限更新修复分支、复测和交付 PR，禁止合入 main 或部署。复测条件见[任务记录](tasks/active/issue366-login.md)。

[主线接力](tasks/completed/2027-01-03-366-after-372/main-AI_HANDOFF.md) · [同步前接力](tasks/completed/2027-01-03-366-after-372/pr369-AI_HANDOFF.md)

同步提交 `e77c4334ad5c984acc0fc613c33f4a44f2aa2897` 已关联 D366 和 D371 的历史证据。全量 1,174 项、发布基线 192 项和登录前后回归通过。演练脚本的 Linux 专用用例由 CI 执行。最新远端检查和审查状态见 [#366](https://github.com/clearisok/zhixu-erp/issues/366)。
