# Next 报价中心与页面顶栏 · 开发候选

2026-12-23 · main **ed3537f2bb9d7d8384eb9672634cf8ebf2e0132c** · [#219 决定与验收](tasks/active/issue219-next-quote-workspace-20261223.md) · [前一版状态](tasks/completed/2026-12-23-before-issue219/CURRENT_STATE.md)

**开发验证已通过，待审阅。** [d38b9fb9](https://github.com/clearisok/zhixu-erp/commit/d38b9fb9d86fb19c0a6dc09d7b01f2e34fa08703) 承接 [#216](https://github.com/clearisok/zhixu-erp/pull/216) 的 41d3e85b。Next 统一页级视图和操作，报价新增可恢复的账号归档、个人默认视图、确认价及加成前单件成本。常规 1098 项、基线 191 项、报价专项 49 项与干净构建的联合检查 68 项通过。各套件有重叠。未合并、未上线、未迁移真实数据。正式使用前需另获授权，在 Next 备份与核验后初始化[单独归档表及最小权限](features/QUOTE_CENTER.md#next-个人归档--219)。

**物料口径保持。** [U1 试查](tasks/active/issue219-next-quote-workspace-20261223.md#u1-单位核实)在批准的原 25 份合同中，119 行缺采购单位，117 行需求也无单位，2 行资料不符。入库另有 66 行不能验证。未启用回退或改变催料，未增加常驻查询。销售合同交货期仍严格晚于 2026-12-01，沿用原姓名规则。

**运行边界。** 上次核验的 Junto Next 版本为物料采集 6c825884、应用 ef58cd67，见 [#214 投产与恢复记录](tasks/active/issue214-material-trial-20261223.md#p0-网页上线核验)。本次运行环境只读试查，未调整原站、隧道或 Cargo-GPS。Project #1 的卡片和状态未能通过本次连接验证，未改配置。
