# 织序 Next · #351 物料详情视图

2027-01-02 · main **4ecbfdbb3f5131225794f95832bf8d9ac76d48d9** · [需求 v1](https://github.com/clearisok/zhixu-erp/issues/351) · [对照与验证](../../../tasks/active/issue351-material-views.md) · [物料追踪](../../../features/NEXT_DESK.md)

从干净的分离 HEAD 创建 `feat/351-material-views`，起点为上方核实的 main。仅变更 [MaterialDesk](../../../../features/next-desk/material-desk.tsx) 的视图栏及回退，保留个人字段配置、服务端和单据事件。见 [D351](../../../DECISION_LOG.md) 和 [V2 范围](../../../release/ui-changes/issue351-material-views.json)。

[实现提交](https://github.com/clearisok/zhixu-erp/commit/d6e55fc2a565470fdbd856d181d7f6c86eba60d7)已核实远端一致，D351 对应此提交。测试夹具将历史文档和截图均摊到原有两批，正式门禁不变。类型、lint、构建、35 项专项、1,169 项全量测试和 192 项发布自测通过。待用户评审，未合并、未部署。最终交付见 [#351](https://github.com/clearisok/zhixu-erp/issues/351)。

[此前主线接力](../../../tasks/completed/2027-01-02-before-351/AI_HANDOFF.md) · [当前状态](../../../CURRENT_STATE.md)
