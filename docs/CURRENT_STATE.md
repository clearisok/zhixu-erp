# 第十四阶段 · Junto Next 上线后走查

2026-12-22 · main **6dd3deb22b49dcd79d9c2014afe52411f10ba27b** · 实际应用 **bcf9ae2bf93a687bf4f8dfd49ea255994eb2c076** · [访问新版](https://next.weaveops.top/) · [升级与联合核验](tasks/active/phase13-junto-next-release-20261222.md) · [升级前状态](tasks/completed/2026-12-22-before-phase13/CURRENT_STATE.md)

**走查与方案 v1。** [#210 实际流程与证据](tasks/active/phase14-live-workflow-review-20261222.md) · [上次状态](tasks/completed/2026-12-22-before-phase14/CURRENT_STATE.md)。现有登录只读走查两份合同。匹配范围内有 4 份合同的 9 条在途分配预计晚于交期，须核实。建议优先明确交期风险、整批与本单、未录日期及核算年度。三批十项均待审批，未改应用、业务数据或调度。

**版本。** 北京时间 17:01，Junto 独立 Next 应用从 9878ac13 升至 bcf9ae2b。[A 批](https://github.com/clearisok/zhixu-erp/pull/205)合同与采购、[B 批](https://github.com/clearisok/zhixu-erp/pull/206)毛利与布局、[C 批](https://github.com/clearisok/zhixu-erp/pull/207)物流与同步展示均已上线。原站、Cargo-GPS 和 Mac 本机版保持独立。原站及 Next 的业务写入、角色与口令须分别管理。

**数据与同步。** 仅重建应用，无数据库迁移。切换前后和隔离恢复的 159 张表、8 个序列、50 个附件、3 份状态文件核对一致。GPS 只读，不回写。现场 Next 只有应用和数据库，未启动 Worker 或恢复采集。历史启用标记和 5 个排队任务已保留，不能据此推断采集正在运行。

**第十三阶段发布验证。** 真实 HTTPS、登录与网页帮助、10 条页面路由、46 个静态资源及访问限制通过。业务登录、订单、报价、附件、物料、物流、权限和旧版回退均用同机隔离恢复环境验证。现网未代用户登录或试写。旧发布包、配对备份及原配置在 Junto 保留。后续操作须保护新增数据。

**待确认。** [真实岗位与业务签收](tasks/active/phase7-prelaunch-20261221.md#另列待签收项)、实体手机、实际读屏及异机容灾仍待验证。[#203](https://github.com/clearisok/zhixu-erp/issues/203) 保持开启。自动采集单独授权。
