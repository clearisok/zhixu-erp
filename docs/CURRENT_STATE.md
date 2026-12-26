# 织序 Next · 当前状态

2026-12-26 · main **fb20208310f30bbaad8f5cc87bfbbb313a5b869c** · [#236 单合同隔离 v6](tasks/active/issue236-next-material-recovery.md#v6-单合同格式隔离) · [同步保护](features/AINUOKE_SYNC_RELIABILITY.md) · [用户决定](https://github.com/clearisok/zhixu-erp/issues/236#issuecomment-8084691471)

[PR #248](https://github.com/clearisok/zhixu-erp/pull/248) 已合入主线。12:24 上海时间在 Junto Next 核对组合版本 db13183a，保留成本核算与出运。首个自动周期 718 份合同、9 张货运表、24/24 份物料，686 行。[发布证据](https://github.com/clearisok/zhixu-erp/issues/236#issuecomment-8084471228)只代表当时运行状态。

v6 工程验证中。合同号夹 BOM 及关联采购或入库的全角款号按原值取数，过长且不能查询的合同单独隔离。保留旧物料成功时间，货运明确标记失败并保护受影响的整批到厂。身份碰撞、权限和全局完整性问题仍按原规则拦截。尚未合并或上线。

[历史状态](tasks/completed/2026-12-26-before-contract-isolation/CURRENT_STATE.md)
