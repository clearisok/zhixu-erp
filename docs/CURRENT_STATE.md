# 织序 Next · 出运核对 v2 · 评审候选

2026-12-28 · main **199b7a2333965ce19cd95be8d1e367ffd08efb2e** · [#283 方案与验证](tasks/active/issue283-outbound.md) · [PR #285](https://github.com/clearisok/zhixu-erp/pull/285) · [同步授权](https://github.com/clearisok/zhixu-erp/issues/283#issuecomment-8155238956) · 同步前记录见[主线](tasks/completed/2026-12-28-283-sync-287/main-CURRENT_STATE.md)及[评审分支](tasks/completed/2026-12-28-283-sync-287/review-CURRENT_STATE.md)。

直采按仓库实际出库核对，出运单审批状态仅供查看。整票未出库显示「待出库」，混合票只允许将明确未出库的行移出本票，签收前可恢复。日历、导出、跟进和人工签收沿用有效范围。保留需求、库存和历史签收，不推算单位换算。

主线已含 [#286 开票需求](tasks/active/issue286-invoice-plan.md) 的按项限额、供应商版与管理员规则。保留 [#279 工具箱](tasks/active/issue279-toolbox-v3.md) 和 [#284 内网采集](features/NEXT_EDGE.md) 的个人读取、暂停上传和草稿限制，保留队列、历史及回执，禁止回退旧公网。上线前另核 0078、0080、列权限、版本和配对备份范围。

#283 仍在评审，业务验收与部署待另行决定。未合并 PR #285，未操作业务库。

[本次同步](tasks/active/issue283-outbound.md)的发布基线、构建、隔离数据库双向升级和浏览器回归均已通过。远端 CI 以评审分支最新提交为准。
