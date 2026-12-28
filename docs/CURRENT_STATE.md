# 织序 Next · 当前状态

2026-12-28 · main **8e18ae7e0fdfe1e87b6cefe385843f1b0d7e5e0e** · [#275 报价速览方案 v2](tasks/active/issue275/README.md) · [需求](https://github.com/clearisok/zhixu-erp/issues/275)

报价速览处于 Design。现行单件成本仍取加成前金额。拟改用已保存的估算总成本，并按报价版本、价格方案和调价档展示成衣报价与含加成方案成本。当前估算可独立调整，不能当作各档历史估算。拟在新建修订、价格方案或调价时填写 1–5 字的业务简称或原因，保留原编号、名称和记录。仅提交合成样例与方案，等待用户决定，应用、数据及部署未变。

## 到厂日历与运输时效 · 已纳入本次主线的 #272

2026-12-27 · main **1eb0870f98e155ef7dcf3185442591c6dcc3a49d** · [#269](https://github.com/clearisok/zhixu-erp/issues/269) · [合并及部署授权](https://github.com/clearisok/zhixu-erp/issues/269#issuecomment-8121683891) · [范围与验证](tasks/active/issue269-transit-calendar.md)

直采出运总表增加按整票预计日筛选和按权限回看实际运输时效。整合 [#270 动态齐套和签收核验](tasks/active/issue270-next-planning.md)，保留 [#266 报价方案](tasks/active/issue266-next.md)。未匹配合同、物料依据不全及未生效的出运保留待核，不计入日历或时效。未增加数据库迁移、写接口或角色授权。

软件部署与岗位验收分别记录。发布前已核实现网为 `1eb0870f`。合并、切换和运行核验结果以需求单记录为准。

[主线原文](tasks/completed/2026-12-27-before-calendar-272/main-CURRENT_STATE.md) · [C2 原文](tasks/completed/2026-12-27-before-calendar-272/c2-CURRENT_STATE.md)
