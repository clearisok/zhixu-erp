# Next 动态齐套与整票到厂

2026-12-27 · main **08414bba6c56c48f2cafbea77df0ec7e03bc22fa** · [#270 范围与验证](tasks/active/issue270-next-planning.md) · 分支 `fix/next-planning-arrival-integration`。

首阶段接入两项到厂核验，保留历史签收和本机试排原始成果。正式入口与发布验证按 #270 跟进。原本机副本、试排记录、独立工作树均保留，禁止放入正式构建。

[上次接力](tasks/completed/2026-12-27-before-next-planning/AI_HANDOFF.md) · [上次状态](tasks/completed/2026-12-27-before-next-planning/CURRENT_STATE.md)

第二阶段接续 `804d1ba14a20aa089e6b217925767ec0bd073598`。正式排单页按权限加载动态齐套，校验数据版本、工作日历、物料追踪有效需求与整票签收。只把当前试算留在页面。独立引擎 124 项和直采 15 项已通过。继续核对正式构建的隔离浏览器、站点备份与还原，不得把本机数据加入制品。

接续 57d2a19b 的验收调整。正式页面复用会话变更检测，浏览器回归覆盖 Excel 和分色。旧演示适配主线的订单组、字段组和站内标志。交付前重新核对版本与完整差异。
