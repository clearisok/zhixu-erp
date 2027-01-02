# 织序 Next · 实际到厂核对与独立快递

2027-01-02 · main **afecb4a7e952dbd6e615905f055862c541fbae02** · [#341 核对与复测](tasks/active/issue341-arrival.md) · [批准 v3 与独立快递](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8298319892) · [同步授权](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8298706567)

直采总表和单合同原有「实际到厂」列支持按整票或明细处理待归批、待核对、待出库和旧登记冲突。未报关快递按整组和核实的运单成批，到厂另行登记。原票意见单独留存，不能抵消出库差异或代替签收。后补票号、旧票消失或范围变化时阻止重复签收。

保留主线 [#344 国内领料批量补采与原出运隔离](tasks/active/issue309-domestic.md)和 [#340 合同附件防重](https://github.com/clearisok/zhixu-erp/pull/340)，两项授权与运行开关不变。

[同步版本 `8d34a989`](tasks/active/issue341-arrival.md#同步与复测) 已通过出运、迁移、桌面和窄屏隔离验证，以及项目与发布基线回归。正式环境未执行 0085 和角色授权，未将 #341 合入 main、部署或进行用户验收。

[主线现状](tasks/completed/2027-01-02-341-sync/main-CURRENT_STATE.md) · [主线接力](tasks/completed/2027-01-02-341-sync/main-AI_HANDOFF.md) · [分支现状](tasks/completed/2027-01-02-341-sync/341-CURRENT_STATE.md) · [分支接力](tasks/completed/2027-01-02-341-sync/341-AI_HANDOFF.md)
