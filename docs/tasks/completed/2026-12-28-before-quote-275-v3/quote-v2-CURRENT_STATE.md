# 织序 Next · 当前状态

2026-12-28 · main **8e18ae7e0fdfe1e87b6cefe385843f1b0d7e5e0e** · [#275 方案 v2 开发与验收](tasks/active/issue275/implementation.md) · [PR #276](https://github.com/clearisok/zhixu-erp/pull/276)

本分支的经销速览首格与当前估算一致。按修订、方案和调价档对照汇率、含加成成本及成衣报价。创建修订、价格方案和调价时分别确认 1–5 字业务简称或原因。已保存的旧记录不强制补填，缺失历史成本不能用当前方案补齐。单款超过 500 行时进入完整价格页。已用隔离库和 Chrome 核对，待人工评审。未合并、未部署。

## 到厂日历与运输时效 · 已纳入本次主线的 #272

2026-12-27 · main **1eb0870f98e155ef7dcf3185442591c6dcc3a49d** · [#269](https://github.com/clearisok/zhixu-erp/issues/269) · [合并及部署授权](https://github.com/clearisok/zhixu-erp/issues/269#issuecomment-8121683891) · [范围与验证](tasks/active/issue269-transit-calendar.md)

直采出运总表增加按整票预计日筛选和按权限回看实际运输时效。整合 [#270 动态齐套和签收核验](tasks/active/issue270-next-planning.md)，保留 [#266 报价方案](tasks/active/issue266-next.md)。未匹配合同、物料依据不全及未生效的出运保留待核，不计入日历或时效。未增加数据库迁移、写接口或角色授权。

软件部署与岗位验收分别记录。发布前已核实现网为 `1eb0870f`。合并、切换和运行核验结果以需求单记录为准。

[主线原文](tasks/completed/2026-12-27-before-calendar-272/main-CURRENT_STATE.md) · [C2 原文](tasks/completed/2026-12-27-before-calendar-272/c2-CURRENT_STATE.md)
