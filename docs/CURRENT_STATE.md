# 织序 Next · 当前状态

2026-12-26 · main **0369a311a7228b809b0d79e70a8960d59ba3c7f8** · [#204 V5 验收记录](tasks/active/issue204-fx-ledger.md) · [同版多价与复核](features/QUOTE_FX_LEDGER.md) · [此前主线 #261](tasks/completed/2026-12-26-before-204/CURRENT_STATE-261.md)

V5 将报价的修订、各次调价、整单计价交期、客户确认和逐色实际成交分开。保留 #261 速览、返回选款、保存原位与原报价表。汇率单支持双栏选范围、暂存和后续追加。交期变化只提示复核，冻结任一部分保护整单。品牌政策作用于新报价。0077 新增九张表，历史和原修订不回填。

本地已验证全量类型、lint、普通版与 Next、服务端构建，单测 1112、PG16 288、跨域集成 721、真实浏览器 5 组及发布自测 192 均通过。各组有重合。真实目录日未获等同合同交期的业务确认，默认关闭目录直接计价。

[PR #262](https://github.com/clearisok/zhixu-erp/pull/262) 基于 main，未自动合并。经用户授权，2026-12-26 20:00 北京时间已发布至 [Junto Next](https://next.weaveops.top/quote-center)。首发组合 **a1d1c4adb0f6a224fb04e206822d46799ad58cd6** 另保留此前 f86f4038 的 #217 成本服务。[关账复核修正](https://github.com/clearisok/zhixu-erp/issues/204#issuecomment-8092900073) 的组合为 **6e509ffbf1973285acf56cee22e8c98080a648eb**，仅服务端关账判断有业务变动。切换证据以 [#204](https://github.com/clearisok/zhixu-erp/issues/204) 实测记录为准。后续部署须核对实际运行组合和 0077，不能回切不认识价格账的旧应用。备份、隔离恢复、暂停、真实切换和公网核验见 [#204 发布记录](https://github.com/clearisok/zhixu-erp/issues/204#issuecomment-8092443349)。

切换时 720 张有效订单均无正式成交版本。按现有证据逐单维护来源，未自动定价。项目仍在 Staging，待用户验收。
