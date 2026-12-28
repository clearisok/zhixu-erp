# 织序 Next · 开票需求与内网只读

2026-12-28 · main **a2f720e6f11da8bb74132895834deb0e66b1317f** · [#286 范围与验收](tasks/active/issue286-invoice-plan.md) · [#284 来源与交接](features/NEXT_EDGE.md) · [原开票接力](tasks/completed/2026-12-28-287-integration/AI_HANDOFF-286.md) · [原内网接力](tasks/completed/2026-12-28-287-integration/AI_HANDOFF-284.md)

[PR #287](https://github.com/clearisok/zhixu-erp/pull/287) 整合 [#288](https://github.com/clearisok/zhixu-erp/pull/288) 后的主线。工具箱保留内网模式的上传与草稿暂停限制、个人只读通道，以及本地开票的供应商版、核对和管理员规则。复核两条权限路径及旧稿失效。用户授权合并，业务验收与部署分别记录。

上线前另核 0080 迁移、列权限和双端版本。内网交接按 [#284](https://github.com/clearisok/zhixu-erp/issues/284) 单独核对，原备份脚本固定交接前的库结构，不可直接用于升级后的库或放宽校验。
