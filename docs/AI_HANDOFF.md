# 织序 Next · 订单详情与分色分码

2026-12-29 · main **a0ca346c84418e0a444461283f17dd93f3e1c1e3** · [#300 v1](https://github.com/clearisok/zhixu-erp/issues/300) · `feat/module-300`

[内网公共采集](features/NEXT_EDGE.md)在原租约内独立读取订单分色分码。通过目录与分色双读、签名交接及原订单刷新事务逐单核对。[分批与恢复说明](tasks/active/issue300-orders.md)区分更新、未变与待核。恢复任务先检查清单指纹、当前阶段、未决签名包和已确认回执。按来源 ID 和合同号核对，拒绝跨阶段或过期证据。

[合并及部署授权](https://github.com/clearisok/zhixu-erp/issues/300#issuecomment-8180775905)要求先完成隔离测试及配对备份恢复验证。工程验证、线上启用、实际覆盖及人工验收分别由 Issue 记录。发布前已核实 [PR #297](https://github.com/clearisok/zhixu-erp/pull/297) 对应的应用。

[前序版本、证据及限制](tasks/completed/2026-12-29-quote-275-v36/AI_HANDOFF.md)

实现与 D300 证据 `aba7a6b290462bfdc3416c62f1a1baef6005c3e0`。合成环境验证覆盖重复交接、异常保留、人工交期保护、分阶段恢复和自动调度。
