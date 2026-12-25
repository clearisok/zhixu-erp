# 成本核算 V1 · 织序 Next

2026-12-25 · main **03c8d6c7837263493ac75c5a12eb166724d8cc61** · [#217 接入决定](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8056898384) · [评审 #245](https://github.com/clearisok/zhixu-erp/pull/245) · [口径与本机入口](features/COST_TOOL.md) · [工程验收](tasks/active/issue217-cost-v1-20261223.md)

出运批次与关账中心之间已接入成本核算。新入口使用正式会话、整款成本权限与按账号隔离的历史。原独立工具和预览保留。已在本机新建隔离环境，用指定款重新只读同步，核对了逐厂双口径、来源明细、汇率试算、Excel、手机布局、登录与重启恢复。

可比范围只含合同生效且有实出的记录。整款全部采购另列。运费含部门承担，币种暂按人民币，缺额不估填。客供单列。仅本机工程验证，待用户核对费用与业务口径。未合并、部署、改动已有账号或业务数据。

保留 [当前主线状态](https://github.com/clearisok/zhixu-erp/blob/03c8d6c7837263493ac75c5a12eb166724d8cc61/docs/CURRENT_STATE.md) 中的物料、出运、个人字段设置和未签收项，以及[原版试算与限制](https://github.com/clearisok/zhixu-erp/blob/bcbcab88fb3bfff8b12cd4b210ed6ced10de8c72/docs/CURRENT_STATE.md)。
