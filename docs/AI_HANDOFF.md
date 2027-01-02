# Next 成本核算 · PR #345

2027-01-02 · main **54a8dfe2decb003f8dc5237bf5b0a5f8dee9bc31** · [PR #345](https://github.com/clearisok/zhixu-erp/pull/345) · [合并与 Next 部署授权](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8303644591) · [复测材料](tasks/active/issue335-cost.md)

从干净的 `fix/335-cost-receipts` · `8c164df03cf40464295de0159e3ce5d2d0fc0c83` 同步 #336 后的主线。冲突限于五份文档。保留主线排单、合同确认与物料视图规则和 [#349 同步时处理的两处代码](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8300203670)。已按[整合提交](https://github.com/clearisok/zhixu-erp/commit/7a603c24c862c1f80b8c8e66bb18bee9969c4522)核对双方记录和发布证据。构建、全量、基线、排单和迁移回归通过。核算浏览器曾等待禁用状态超时，日志显示取回成功，单项与全套重跑通过。

[主线接力](tasks/completed/2027-01-02-345-after-336/main-AI_HANDOFF.md) · [原分支接力](tasks/completed/2027-01-02-345-after-336/345-AI_HANDOFF.md) · [核算 Issue](https://github.com/clearisok/zhixu-erp/issues/335)。已获准合并 #345 和单独发布核算修复。按实际运行版本排除暂未发布的物料视图、R16 和 0085。首发须核实独占、配对备份与隔离恢复。合并和发布结果见 Issue，验收由用户完成。
