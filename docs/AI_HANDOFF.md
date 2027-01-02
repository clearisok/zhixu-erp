# 织序 Next · #351 物料详情视图

2027-01-02 · main **4ecbfdbb3f5131225794f95832bf8d9ac76d48d9** · [需求 v1](https://github.com/clearisok/zhixu-erp/issues/351) · [对照与验证](tasks/active/issue351-material-views.md) · [物料追踪](features/NEXT_DESK.md)

从干净的分离 HEAD 创建 `feat/351-material-views`，起点为上方核实的 main。仅变更 [MaterialDesk](../features/next-desk/material-desk.tsx) 的视图栏及回退，保留个人字段配置、服务端和单据事件。见 [D351](DECISION_LOG.md) 和 [V2 范围](release/ui-changes/issue351-material-views.json)。

类型、lint、默认与 Next 构建、全量源码测试通过。下一步将 D351 的实现提交绑定到发布基线，核对远端并提交评审。无合并、部署或代验收授权。

[此前主线接力](tasks/completed/2027-01-02-before-351/AI_HANDOFF.md) · [当前状态](CURRENT_STATE.md)
