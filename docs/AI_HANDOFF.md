2027-01-02 · main **86c6cabd96f541181f629bca32f3e89117808948** · [#371 恢复演练治理 v1](features/NEXT_DRILL.md) · [范围与限制](https://github.com/clearisok/zhixu-erp/issues/371#issuecomment-8309709609)

分支 `feat/module-371`，从干净基线独立开工。受管演练使用 [宿主机入口](features/NEXT_DRILL.md)，旧记录不接管。合成容器已复现退出超时并验证正常关库和异常保留。只部署自动停库与七天报告，任何删除须用户另行决定。

隔离验证包括 Linux 19 项、上层退出后仍在运行的下层任务保护、实际 PostgreSQL 连接保护、临时服务正常退出、失败保留、时段和授权撤回。仅在合成目录运行移除测试。首个检查点 `6d50cf4981e3c1f259f13a44a66007c480873a28`，决策证据 `ff0abd46923f3d2a4ba14e1c30333a62cdb6c8ba`。

# Next 物料追踪 · 连续浏览与顶部精简

2027-01-02 · main **3f1560333baf1f02ce0082479e5cb1f2c28ef813** · [#362 紧凑平铺与规格换算](tasks/active/issue362-material-layout-spec.md) · [#361 连续浏览](https://github.com/clearisok/zhixu-erp/issues/358#issuecomment-8308877377) · [同步、复测与合入授权](https://github.com/clearisok/zhixu-erp/issues/362#issuecomment-8308881091) · [主线原接力](tasks/completed/2027-01-02-362-after-361/main-AI_HANDOFF.md) · [#364 原接力](tasks/completed/2027-01-02-362-after-361/pr364-AI_HANDOFF.md)

分支 `feat/362-material-layout-spec` 从干净的 `3635f641f21074610307093fb0da156f311cbc65` 同步已合入 #361 的上述主线。D362 保留 D358 的两处连续浏览，物料详情固定平铺。冲突集中在物料列表、订单组与视口回归、共享状态和决策记录。保留按规格换算、旧链接、单位保护及已合入的 #360。工程验证与合入结果回链 [#362](https://github.com/clearisok/zhixu-erp/issues/362)。仅在最新 CI 全通过后合入 #364，不部署。

整合检查点 `aebc0b37c2bcbc3012e07ad76c07c1708206b3fb` 绑定 D358、D362 两侧决策修订。类型、Lint、构建、1,174 项单测、80 项相关回归、28 项针对性复测和发布基线测试通过。[本机复测与截图](tasks/active/issue362-material-layout-spec.md#整合后本机复测)使用隔离数据。最终提交的 CI 仍需按实际分支重新核实。
