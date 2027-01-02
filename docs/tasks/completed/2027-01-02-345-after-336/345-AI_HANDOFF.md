# Next 成本核算 · PR #345

2027-01-02 · main **ae6a0f6d4de2e338ad9b414a281687bae7191e86** · [PR #345](https://github.com/clearisok/zhixu-erp/pull/345) · [同步与冲突处理授权](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8298009984) · [复测材料](tasks/active/issue335-cost.md)

从干净的 `fix/335-cost-receipts` · `19c294bf434c5a6a5551b4e674fb0140aaf0b23a` 同步 #355 后的主线。冲突限于五份文档。保留主线合同确认与物料视图规则和 [#349 同步时处理的两处代码](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8300203670)。已按[整合提交](https://github.com/clearisok/zhixu-erp/commit/24699ac6b7e8cbf10103720da4bc9e575a917c98)核对双方记录和发布证据。

构建、类型检查、lint、全量、发布回归、目录、会话和合同离线测试通过。核算页面用例曾在等待禁用状态时超时，保存和取回日志均成功，原用例及整套 20 项复跑通过。未部署或进行真实业务验收。

[主线接力](tasks/completed/2027-01-02-345-after-355/main-AI_HANDOFF.md) · [原分支接力](tasks/completed/2027-01-02-345-after-355/345-AI_HANDOFF.md) · [核算 Issue](https://github.com/clearisok/zhixu-erp/issues/335)。只更新原 PR，不合入主线、不部署或操作真实业务。
