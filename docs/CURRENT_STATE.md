# Next 物料追踪 · #214 U2 v1

2026-12-23 · main **d7a5c6855aee39770a436ed5ed7739ee939a1948** · [部署与验证](tasks/active/issue214-u2-20261223.md) · [物料追踪](features/NEXT_DESK.md) · [此前状态](tasks/completed/2026-12-23-before-issue214-u2/CURRENT_STATE.md)

[Junto Next](https://next.weaveops.top/materials) 的应用和独立物料采集使用 **9adaed02a794cc120d4941dcb28692955b14b041**。分支 `feat/214-next-demand-units`。保留 #220 的报价与导航、[#222](https://github.com/clearisok/zhixu-erp/pull/222) 的个人账号功能及原有采集范围。个人账号服务继续使用 22a283be。没有迁移或业务数据回填。原站、Cargo-GPS 和 Next 数据库保持原进程。

按销售合同交货期严格晚于 2026-12-01、三个姓名栏任一命中指定人员筛选。申购按同一需求核实面辅料单位。厂供面料可在当前列表筛选，核料调整和滚条预留独立复核。不同记录不自动合并，滚条不追加、自购不抵减。厂供不产生催料或外发行为。

风险与下一步。上游未提供完整的替代或操作历史。仅已采集的原行改动可留版，备注不能证明工厂和数量已确认。等待物控验收核料与预留样本，入库单位另行核对。#221 的真实个人账号、席位和业务验收仍单独待确认。用户未授权合并本次 PR 或自动确认业务结果。
