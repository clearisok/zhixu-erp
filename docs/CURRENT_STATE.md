# 织序 Next · 出运核对评审候选

2026-12-28 · main **a2f720e6f11da8bb74132895834deb0e66b1317f** · [#283 v2 与验证](tasks/active/issue283-outbound.md) · [PR #285](https://github.com/clearisok/zhixu-erp/pull/285) · 历史状态见[主线](tasks/completed/2026-12-28-283-sync/main-CURRENT_STATE.md)和[同步前分支](tasks/completed/2026-12-28-283-sync/review-CURRENT_STATE.md)

直采逐行核实仓库出库。整票未出库时等待同步，混合票仅可移出明确未出库的分配，签收前可恢复。日历、导出、跟进和人工签收沿用有效范围。保留需求、库存和历史签收，不推算单位换算。

主线包含 [#279 v3 工具箱](tasks/active/issue279-toolbox-v3.md)及 [#284 内网采集与来源连续性](features/NEXT_EDGE.md)。保留[此前上线记录](https://github.com/clearisok/zhixu-erp/issues/279#issuecomment-8145837362)。内网交接按原决定排空并暂停站内上传和草稿，保留历史，禁止回退旧公网。业务一致性、备份、隔离恢复和实际运行证据以 [#284](https://github.com/clearisok/zhixu-erp/issues/284) 为准。

#283 仅更新评审分支，待代码评审与用户验收。未合并 PR、部署或在业务库执行 0078。

[本次复验](tasks/active/issue283-outbound.md)已通过本机发布基线、两套构建、隔离数据库和浏览器回归。远端检查、人工验收及部署状态分别核实。
