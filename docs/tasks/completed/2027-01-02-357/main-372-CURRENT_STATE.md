2027-01-02 · main **949da6ee67368e2b51edbc1329ba3114cf0bcced** · [#371 恢复演练治理 v1](../../../features/NEXT_DRILL.md) · [范围与限制](https://github.com/clearisok/zhixu-erp/issues/371#issuecomment-8309709609)

演练管理覆盖受管任务收尾、临时个人服务信号传递、15 分钟巡检和七天试报。历史副本只核查，正式备份只读。自动删除未启用，须另行确认。部署结果以 [#371](https://github.com/clearisok/zhixu-erp/issues/371) 的记录为准。

# 织序 Next · 付款资料核对

2027-01-02 · main **86c6cabd96f541181f629bca32f3e89117808948** · [#359 v1](../../active/issue359-payment-materials.md) · [验收与发布授权](https://github.com/clearisok/zhixu-erp/issues/359#issuecomment-8309666728) · [PR #365](https://github.com/clearisok/zhixu-erp/pull/365)

工具箱第三项按单个 PP 只读核对原申请、实票与采购合同。沿用原对账权限和本人固定内网连接，收票对账另有辅助入口，无新增写权限。保留 [#360 上传回执](../../active/issue353-upload-progress.md)、[#361 物料连续浏览](../../active/issue358-material-scroll.md)和 [#364 物料平铺与规格换算](../../active/issue362-material-layout-spec.md)的主线改动。

本次正式发布范围为 #365。现网核实为 `7ec5e885`。物料需求有暂缓部署的独立决定，发布时核对候选与现网的实际差异。保留原权限、配置、数据库与附件，不代用户操作业务。实单、员工可见范围和扫描件兼容性尚未验证。[验收、合并与实际发布结果](https://github.com/clearisok/zhixu-erp/issues/359)分别记录。

[同步前的付款记录](../../completed/2027-01-02-359-after-364/before-CURRENT_STATE.md) · [主线物料记录](../../completed/2027-01-02-359-after-364/main-CURRENT_STATE.md)
