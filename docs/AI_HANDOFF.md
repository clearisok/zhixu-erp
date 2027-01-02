# 报价中心 · 方案评审

2027-01-02 · main **86c6cabd96f541181f629bca32f3e89117808948** · [#367 方案 v4](tasks/active/issue367/README.md) · [模板要求](https://github.com/clearisok/zhixu-erp/issues/367#issuecomment-8309986739) · [打印精简](https://github.com/clearisok/zhixu-erp/issues/367#issuecomment-8309957948) · [PR #370](https://github.com/clearisok/zhixu-erp/pull/370)

文档分支 `chore/367-quote-print-design`。v4 从干净的 [v3 提交 `5a160e293267de08c1ff14519d8cc30c846bc467`](https://github.com/clearisok/zhixu-erp/blob/5a160e293267de08c1ff14519d8cc30c846bc467/docs/tasks/active/issue367/README.md) 接续。[前版接力](https://github.com/clearisok/zhixu-erp/blob/5a160e293267de08c1ff14519d8cc30c846bc467/docs/AI_HANDOFF.md) 保留初始基线、主线同步及历史证据。本次只修订模板维护、导出选版与内部打印方案，附可编辑 Excel 及 PDF 样例。保持 Design。未实施、未合入主线、未部署。

# Next 物料追踪 · 连续浏览与顶部精简

2027-01-02 · main **3f1560333baf1f02ce0082479e5cb1f2c28ef813** · [#362 紧凑平铺与规格换算](tasks/active/issue362-material-layout-spec.md) · [#361 连续浏览](https://github.com/clearisok/zhixu-erp/issues/358#issuecomment-8308877377) · [同步、复测与合入授权](https://github.com/clearisok/zhixu-erp/issues/362#issuecomment-8308881091) · [主线原接力](tasks/completed/2027-01-02-362-after-361/main-AI_HANDOFF.md) · [#364 原接力](tasks/completed/2027-01-02-362-after-361/pr364-AI_HANDOFF.md)

分支 `feat/362-material-layout-spec` 从干净的 `3635f641f21074610307093fb0da156f311cbc65` 同步已合入 #361 的上述主线。D362 保留 D358 的两处连续浏览，物料详情固定平铺。冲突集中在物料列表、订单组与视口回归、共享状态和决策记录。保留按规格换算、旧链接、单位保护及已合入的 #360。工程验证与合入结果回链 [#362](https://github.com/clearisok/zhixu-erp/issues/362)。仅在最新 CI 全通过后合入 #364，不部署。

整合检查点 `aebc0b37c2bcbc3012e07ad76c07c1708206b3fb` 绑定 D358、D362 两侧决策修订。类型、Lint、构建、1,174 项单测、80 项相关回归、28 项针对性复测和发布基线测试通过。[本机复测与截图](tasks/active/issue362-material-layout-spec.md#整合后本机复测)使用隔离数据。最终提交的 CI 仍需按实际分支重新核实。
