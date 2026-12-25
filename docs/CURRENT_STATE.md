# 本机成本核算 V1 · 织序页面版

2026-12-25 · main **03c8d6c7837263493ac75c5a12eb166724d8cc61** · [#217 织序页面版](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8056508654) · [本机工具](features/COST_TOOL.md) · [#218 实测](tasks/active/issue217-cost-v1-20261223.md)

本机织序页面与原版共用核算逻辑、采集边界及历史。首行比较生效且有实出的合同。全部订单采购另列。客供辅料单列，运费包括部门承担，未列币种暂按人民币，缺项不估价。用户业务确认、正式接入和部署另行处理。

[本机页面版](http://127.0.0.1:4321/zhixu) 使用七种宽度验证，并与原入口核对。指定款已保存记录的逐厂明细比对、筛选、汇率试算和导出回读通过。未重新采集，其他模块只显示位置。

保留 [当前主线状态](https://github.com/clearisok/zhixu-erp/blob/03c8d6c7837263493ac75c5a12eb166724d8cc61/docs/CURRENT_STATE.md) 中的物料、出运、个人字段设置和未签收项，以及[原版试算与限制](https://github.com/clearisok/zhixu-erp/blob/bcbcab88fb3bfff8b12cd4b210ed6ced10de8c72/docs/CURRENT_STATE.md)。未改织序正式路由、业务数据、账号与权限。
