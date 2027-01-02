# Next 成本核算 · PR #345

2027-01-02 · main **1728959f396ab442df32af9f2e438147b75785d0** · [PR #345](https://github.com/clearisok/zhixu-erp/pull/345) · [同步与冲突处理授权](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8300203670) · [复测材料](tasks/active/issue335-cost.md)

从干净的 `fix/335-cost-receipts` · `9ea5a8be89bfe0c8c95064ac83f4d6ce1b6531eb` 同步 #349 后的主线。按授权保留个人会话恢复和核算任务复核，先停止恢复队列，核算及请求结束后再关连接池。发布测试使用主线原有分批。已按[整合提交](https://github.com/clearisok/zhixu-erp/commit/9ac57a74e37d4feadca4ff8d74b17dbb89544ecf)核对双方记录与发布证据。

构建、类型检查、lint、全量、发布、核算和会话回归均通过。目录套件首次遇到一次临时数据库断连，单项及完整重跑均通过。未验证真实换版或部署。

[主线接力](tasks/completed/2027-01-02-345-after-349/main-AI_HANDOFF.md) · [原分支接力](tasks/completed/2027-01-02-345-after-349/345-AI_HANDOFF.md) · [核算 Issue](https://github.com/clearisok/zhixu-erp/issues/335)。只更新原 PR，不合入主线、不部署或操作真实业务。
