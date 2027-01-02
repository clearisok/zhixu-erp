# 织序 Next · 实际到厂核对与独立快递

2027-01-02 · main **c8a6168f460c973108d1c5bacf983ab70b4f3233** · [#341 核对与复测](tasks/active/issue341-arrival.md) · [批准 v3 与独立快递](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8298319892) · [同步授权](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8298706567)

直采总表和单合同原有「实际到厂」列支持按整票或明细处理待归批、待核对、待出库和旧登记冲突。未报关快递按整组和核实的运单成批，到厂另行登记。原票意见单独留存，不能抵消出库差异或代替签收。后补票号、旧票消失或范围变化时阻止重复签收。

保留主线 [#356 逐单物料核对](tasks/active/issue354-material-reconciliation.md)、[#349 个人会话恢复](tasks/active/issue348-recovery.md)、[#347 上传时区](features/NEXT_EDGE.md)、[#343 登录和手册](tasks/active/issue342-login.md)、[#344 国内领料批量补采与原出运隔离](tasks/active/issue309-domestic.md)和 [#340 合同附件防重](https://github.com/clearisok/zhixu-erp/pull/340)，各项授权与运行开关不变。

[#354 逐单物料与 #341 到厂复测](tasks/active/issue341-arrival.md#逐单物料主线与到厂复测)通过，独立快递成批后仍需确认实际到厂日期。正式环境未执行 0085 和角色授权，未将 #341 合入 main、部署或进行用户验收。

[主线现状](tasks/completed/2027-01-02-341-materials/main-CURRENT_STATE.md) · [主线接力](tasks/completed/2027-01-02-341-materials/main-AI_HANDOFF.md) · [分支现状](tasks/completed/2027-01-02-341-materials/341-CURRENT_STATE.md) · [分支接力](tasks/completed/2027-01-02-341-materials/341-AI_HANDOFF.md)
