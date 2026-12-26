# 织序 Next · 当前接力

2026-12-26 · main **4a250688645052f2eef119acda226c53dcc667db** · [#258 直采出运和旧链接](tasks/active/issue258-direct-transit.md) · [Next 工作区](features/NEXT_DESK.md)

[PR #255](https://github.com/clearisok/zhixu-erp/pull/255) 已合并。[Junto Next 组合发布](https://github.com/clearisok/zhixu-erp/pull/255#issuecomment-8087854131) 使用 25b2215582ba00462f1d752c1a5c7fcedda61e31，已应用 0076，保留成本核算和 #256 单合同隔离。用户已在 Windows 验收，已有发票归并 [#252](https://github.com/clearisok/zhixu-erp/issues/252#issuecomment-8088305748) 和跟进排序 [#253](https://github.com/clearisok/zhixu-erp/issues/253#issuecomment-8088306525) 已关闭。

feat/258-transit-direct 从上述干净主线实施 D258。主导航只继承明确合同，旧手工链接替换为对应物流调度地址，禁止跨来源套用批次。[代码 7d98eba3](https://github.com/clearisok/zhixu-erp/commit/7d98eba3679e481ef200e344e4eaee11febbe962) 已核实远端一致。隔离浏览器和集成回归 91 项通过，发布基线、类型、lint、常规测试和构建通过。完整检查、提交、PR 与评审进度见 [#258](https://github.com/clearisok/zhixu-erp/issues/258)。仅获开发及提交评审授权。

后续部署先重核实际应用与主线差异，保留成本核算和独立采集。Windows 验收需同时检查直采列表和手工历史入口。

[#258 开始前的记录](tasks/completed/2026-12-26-before-258/AI_HANDOFF.md)
