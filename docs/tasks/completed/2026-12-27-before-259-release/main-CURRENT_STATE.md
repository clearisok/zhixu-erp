# 织序 Next · 自购面料缺项

2026-12-26 · main **2fc11be02cf05ac1d5dc6ba1734baba15274d270** · [#217](https://github.com/clearisok/zhixu-erp/issues/217) · [#245](https://github.com/clearisok/zhixu-erp/pull/245) · [本机授权](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8092951110)

[成本核算](features/COST_TOOL.md)保留系统管理员限制。上次[本机验收](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8093380782)的两款真实样本共三条自购面料申购均为“已结束未采购”。待采购、采购关联异常与混合情形另用合成用例核对。缺项的综合成本作为暂计，已核对金额保留，缺失金额不估填。

#245 已同步主线的 [#262 同版调价和订单选价](tasks/active/issue204-fx-ledger.md)、[#260 按开工跟进和四档出运风险](tasks/active/issue230-c1-shipping-risk.md)，保留 [#261 物料核对](tasks/active/issue254-weaveops-ok.md)。本次仅处理分支冲突，检查结果以 #245 最新提交为准。

[上一次成本发布](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8090946668)为历史记录。本次未部署、未执行数据库迁移。若后续获批发布，须重新核对届时线上版本并保留并行功能，应用需配套使用本版只读采集器。

[同步前主线](tasks/completed/2026-12-26-before-245-sync/main-CURRENT_STATE.md) · [同步前 #245](tasks/completed/2026-12-26-before-245-sync/pr245-CURRENT_STATE.md)
