2026-12-26 · main **88c4dec6efb6e1f364c8f106a5f4f80c87c01bf2** · [Junto Next 同步 v5 发布授权](https://github.com/clearisok/zhixu-erp/issues/236#issuecomment-8084075488) · [PR #248](https://github.com/clearisok/zhixu-erp/pull/248)

仅供 Junto Next 组合发布。以线上 bef995c6 的管理员成本核算和出运明细为基底，精确带入 b4c18101 对 88c4dec6 的 23 个非文档文件。保留数据库、成本读取和个人账号原版本。核验配对备份和隔离演练后先更新应用，后更新物料采集服务及探针。实际状态及回退边界见 [#236](https://github.com/clearisok/zhixu-erp/issues/236)。此组合分支不合入主线。

2026-12-26 · main **090dcc294763939730a026ea44bfb4a47fb133ec** · [Junto Next 出运与成本核算](tasks/active/issue242-shipment-items.md#junto-next-组合发布) · [#244](https://github.com/clearisok/zhixu-erp/pull/244) · [#217](https://github.com/clearisok/zhixu-erp/issues/217)

仅供 Junto Next 发布。保留系统管理员成本核算版本 94d6b292，叠加出运 f5201d93。只切换应用，原有采集、个人和成本读取进程独立。不要将此组合分支合入主线。实际发布、备份与验收以 PR 和需求记录为准。

# 成本核算 V1 · 织序 Next

2026-12-26 · main **090dcc294763939730a026ea44bfb4a47fb133ec** · [管理员专用授权](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8082856455) · [#245](https://github.com/clearisok/zhixu-erp/pull/245) · [#217](tasks/active/issue217-cost-v1-20261223.md)

从 [本机验收](https://github.com/clearisok/zhixu-erp/blob/85e7defbba0ef051e835d9c25ef5e4734014fa89/docs/AI_HANDOFF.md) 合入 [主线](https://github.com/clearisok/zhixu-erp/blob/090dcc294763939730a026ea44bfb4a47fb133ec/docs/AI_HANDOFF.md)。原站、现有角色、物料和个人账号服务需保留。[Next 管理员专用候选](features/COST_TOOL.md) 含按账号后台读取及受限授权。发布、验证与恢复点以 [#217](https://github.com/clearisok/zhixu-erp/issues/217) 最新记录为准。用户业务验收、合并另计。
