# 报价中心 · 方案评审

2027-01-02 · main **86c6cabd96f541181f629bca32f3e89117808948** · [#367](https://github.com/clearisok/zhixu-erp/issues/367) · [方案 v3](tasks/active/issue367/README.md) · [单页要求](https://github.com/clearisok/zhixu-erp/issues/367#issuecomment-8309491725) · [面料要求](https://github.com/clearisok/zhixu-erp/issues/367#issuecomment-8309655107) · [PR #370](https://github.com/clearisok/zhixu-erp/pull/370)

文档分支 `chore/367-quote-print-design` 从干净的 `3f1560333baf1f02ce0082479e5cb1f2c28ef813` 起步，先后交付 [v1](https://github.com/clearisok/zhixu-erp/commit/95514881e5cc2efd0eeb06e5ef0eef45cd450b4c) 和 [v2](https://github.com/clearisok/zhixu-erp/blob/5e082b4ec50e83cd8b0e536b36492674371c67d6/docs/tasks/active/issue367/README.md)。在干净的 v2 提交 `5e082b4ec50e83cd8b0e536b36492674371c67d6` 上按[同步范围](https://github.com/clearisok/zhixu-erp/issues/367#issuecomment-8309661105)将上述 main 同步到方案分支，保留双方文档。v3 从干净的 `2f760aeb549d0911f868d54628f61cf9d5a8211f` 接续，补齐单页面料明细。保持 Design，实施前核对 Issue 版本及用户决定。PR 未合入主线，未部署。

# Next 物料追踪 · 连续浏览与顶部精简

2027-01-02 · main **3f1560333baf1f02ce0082479e5cb1f2c28ef813** · [#362 紧凑平铺与规格换算](tasks/active/issue362-material-layout-spec.md) · [#361 连续浏览](https://github.com/clearisok/zhixu-erp/issues/358#issuecomment-8308877377) · [同步、复测与合入授权](https://github.com/clearisok/zhixu-erp/issues/362#issuecomment-8308881091) · [主线原接力](tasks/completed/2027-01-02-362-after-361/main-AI_HANDOFF.md) · [#364 原接力](tasks/completed/2027-01-02-362-after-361/pr364-AI_HANDOFF.md)

分支 `feat/362-material-layout-spec` 从干净的 `3635f641f21074610307093fb0da156f311cbc65` 同步已合入 #361 的上述主线。D362 保留 D358 的两处连续浏览，物料详情固定平铺。冲突集中在物料列表、订单组与视口回归、共享状态和决策记录。保留按规格换算、旧链接、单位保护及已合入的 #360。工程验证与合入结果回链 [#362](https://github.com/clearisok/zhixu-erp/issues/362)。仅在最新 CI 全通过后合入 #364，不部署。

整合检查点 `aebc0b37c2bcbc3012e07ad76c07c1708206b3fb` 绑定 D358、D362 两侧决策修订。类型、Lint、构建、1,174 项单测、80 项相关回归、28 项针对性复测和发布基线测试通过。[本机复测与截图](tasks/active/issue362-material-layout-spec.md#整合后本机复测)使用隔离数据。最终提交的 CI 仍需按实际分支重新核实。
