# 织序 Next · 实际到厂核对与独立快递

2027-01-02 · main **54a8dfe2decb003f8dc5237bf5b0a5f8dee9bc31** · [#341 范围与验证](tasks/active/issue341-arrival.md) · [用户验收与合并授权](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8303605330) · [PR #350](https://github.com/clearisok/zhixu-erp/pull/350)

直采总表和单合同原有「实际到厂」列支持按整票或明细处理待归批、待核对、待出库和旧登记冲突。未报关快递按整组和核实的运单成批，到厂另行登记。原票意见单独留存，不能抵消出库差异或代替签收。后补票号、旧票消失或范围变化时阻止重复签收。

保留 [#336 排单](tasks/active/issue334-production-board.md) 的共享工作区和操作流水、[#355 合同金额核对](tasks/active/issue353-contract-queue.md)及 [#352 个人视图](tasks/active/issue351-material-views.md)。原有出运单、出库、逐单物料核对和补采范围不变。

用户验收 44ecc4c6 并授权合并。0085 为生产排单，0086 为出运决策。部署、正式库迁移及角色授权均未在本任务中执行。

[主线现状](tasks/completed/2027-01-02-341-planning/main-CURRENT_STATE.md) · [主线接力](tasks/completed/2027-01-02-341-planning/main-AI_HANDOFF.md) · [分支现状](tasks/completed/2027-01-02-341-planning/341-CURRENT_STATE.md) · [分支接力](tasks/completed/2027-01-02-341-planning/341-AI_HANDOFF.md)
