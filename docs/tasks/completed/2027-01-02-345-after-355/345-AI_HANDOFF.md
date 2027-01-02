# Next 成本核算 · PR #345

2027-01-02 · main **cf92acd162f50259092ac0ae0d02a579f26c8fda** · [PR #345](https://github.com/clearisok/zhixu-erp/pull/345) · [同步与冲突处理授权](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8298009984) · [复测材料](tasks/active/issue335-cost.md)

从干净的 `fix/335-cost-receipts` · `c1f7373c35b7749db71320dbcdc6d717c0cd91b5` 同步 #352 后的主线。冲突限于五份文档。保留完整主线物料视图规则和 [#349 同步时处理的两处代码](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8300203670)。已按[整合提交](https://github.com/clearisok/zhixu-erp/commit/23a96e68cec0e5fc467871f14f4328c2fa759df2)核对双方文档和发布证据。

类型检查、lint、构建、全量、发布、核算、个人会话、物料视图及目录回归通过。读取器模拟子进程失败用例曾遇到一次管道断开，原套件五次复跑通过，服务层仍按读取失败返回。未部署或进行真实业务验收。

[主线接力](tasks/completed/2027-01-02-345-after-352/main-AI_HANDOFF.md) · [原分支接力](tasks/completed/2027-01-02-345-after-352/345-AI_HANDOFF.md) · [核算 Issue](https://github.com/clearisok/zhixu-erp/issues/335)。只更新原 PR，不合入主线、不部署或操作真实业务。
