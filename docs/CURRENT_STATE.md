# 织序 Next · 当前状态

2026-12-26 · main **edf4ed87c091f975806ab9f6e82da49eebbc62d1** · [#260](https://github.com/clearisok/zhixu-erp/pull/260) · [#230 C1 v1.1](tasks/active/issue230-c1-shipping-risk.md) · [同步与发布范围](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8094170960)

本分支已保留主线的按单位合计、按采购单核对和实物入库含余。按开工增加未发需求的海运、陆运、快陆、快递四档。在途按批次判断，主表不增列。原提交三组 CI 通过，最新主线整合后以 PR 对应提交的检查为准。

[线上核对](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8094162625)的 Next 应用为 6e509ffbf1973285acf56cee22e8c98080a648eb。保留已运行的 [#261](tasks/active/issue254-weaveops-ok.md)、[#204 报价与关账](tasks/active/issue204-fx-ledger.md)、[成本核算](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8090946668)及 0077。目录日直接计价关闭，个人连接、物料采集与成本读取继续独立运行。不能直接用缺少成本功能的主线包覆盖现网。

[同步前主线](tasks/completed/2026-12-26-before-260-sync/main-CURRENT_STATE.md) · [同步前 #260](tasks/completed/2026-12-26-before-260-sync/pr260-CURRENT_STATE.md) · 实际合并、发布及人工验收分别见 [#230](https://github.com/clearisok/zhixu-erp/issues/230)。
