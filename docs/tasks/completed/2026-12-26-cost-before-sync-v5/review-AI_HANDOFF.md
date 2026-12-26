# 织序 Next · 成本核算 V1.1 接力

[整合提交](https://github.com/clearisok/zhixu-erp/commit/e558d92f5a23519f63a47f426ebff409a97b633b) 已核对主线出运代码一致。V1.1 两款在本机完成真实只读核算和逐厂复算。双款号候选、同名工厂定位、重启恢复、权限、移动版和十页导出回读通过。核对 [#245 评审](https://github.com/clearisok/zhixu-erp/pull/245) 和 [#217 业务验收](https://github.com/clearisok/zhixu-erp/issues/217)。保留已有部署，V1.1 暂不发布。

2026-12-26 · main **88c4dec6efb6e1f364c8f106a5f4f80c87c01bf2** · [用户决定](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8083476047) · [#245](https://github.com/clearisok/zhixu-erp/pull/245) · [#217](tasks/active/issue217-cost-v1-20261223.md)

[管理员版 V1 的 Next 发布核验](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8083306612) 对应 94d6b292。[最新主线](https://github.com/clearisok/zhixu-erp/blob/88c4dec6efb6e1f364c8f106a5f4f80c87c01bf2/docs/AI_HANDOFF.md) 已合入 [#244](tasks/active/issue242-shipment-items.md)，保留 #243 按合同查看关联物料和 #242 整批逐行确认到厂。出运批次部署与验收单独记录在 [#244](https://github.com/clearisok/zhixu-erp/pull/244)。

本阶段在干净的 `feat/217-cost-next-page` 上从 [94d6b292](https://github.com/clearisok/zhixu-erp/blob/94d6b292a1922d98a915b02c848db41c07b3592d/docs/AI_HANDOFF.md) 整合主线，保留两边的发布记录及原业务功能。V1.1 仅在本机验证双款号联想、分项及同组差异，沿用管理员权限和只读同步，不改动线上应用、采集计划、账号或数据。

[#246 发布与基准](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8081767292) · [#247 采集实测](https://github.com/clearisok/zhixu-erp/issues/236#issuecomment-8082438707) · [#241 Windows 验收](https://github.com/clearisok/zhixu-erp/issues/238#issuecomment-8055801530) · [原主线](tasks/completed/2026-12-26-before-244-sync/main-AI_HANDOFF.md) · [原评审](tasks/completed/2026-12-26-before-244-sync/review-AI_HANDOFF.md)
