# 本机款号成本核算 V1

2026-12-23 · main **d7a5c6855aee39770a436ed5ed7739ee939a1948** · [#217 授权和实测](tasks/active/issue217-cost-v1-20261223.md) · [PR #218](https://github.com/clearisok/zhixu-erp/pull/218) · [使用与口径](features/COST_TOOL.md) · [原采购版状态](https://github.com/clearisok/zhixu-erp/blob/1b3fda26f796ca4231400d54ea7f67ce9c2218d1/docs/CURRENT_STATE.md) · [此前状态](tasks/completed/2026-12-23-before-issue217/CURRENT_STATE.md)

**本机实测。** 手动只读查询艾诺科，业务款展开后逐工厂对照采购与出库。采购用订单件数，出库含国内领料和多余仓，仅用已生效且有实际成衣出运的合同。另有单耗、美元工价、手填汇率、分配运费及客供辅料。新旧版本可分别查看和导出。已用指定真实款逐厂复算，独立核对导出和重启后的记录。

**成本边界。** 综合成本含折算工价和所有已填分配金额，客供单列。分配表未列币种，暂按人民币。缺金额、无费用单或仅有海外采购提醒的物料均未补价。暂计值待业务核实。

**既有系统。** 保留 [#212 导航](tasks/active/issue212-next-navigation-20261222.md) 和[第十三阶段既有上线记录](tasks/active/phase13-junto-next-release-20261222.md)。未改线上版本、配置、数据库、任务和本机织序数据，未启用自动同步。[角色与异机恢复验收](tasks/active/phase7-prelaunch-20261221.md#另列待签收项)另行保留。

**下一步。** 由用户核对来源和金额，尚未签收。未授权并入织序、合并或部署。

## Next 报价中心与物料跟进

[PR #220](https://github.com/clearisok/zhixu-erp/pull/220) 已并入 main。保留 [#219 个人报价归档、页头及 U1 试查](tasks/active/issue219-next-quote-workspace-20261223.md)、[#214 物料采集与恢复](tasks/active/issue214-material-trial-20261223.md#p0-网页上线核验)和[原版状态与验证范围](https://github.com/clearisok/zhixu-erp/blob/d7a5c6855aee39770a436ed5ed7739ee939a1948/docs/CURRENT_STATE.md)。本次同步未变更物料口径、运行环境或数据库。个人报价归档启用前仍需另行授权，核对备份和[归档权限](features/QUOTE_CENTER.md#next-个人归档--219)。
