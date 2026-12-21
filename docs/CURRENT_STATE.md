# 第七阶段 · 已完成隔离演练，待现场签收

2026-12-22，核实 main **ab855176ee8721ed7e3e049a69850866b9be9269**。[需求 #200](https://github.com/clearisok/zhixu-erp/issues/200) · [联合验收与复跑](tasks/active/phase7-prelaunch-20261221.md) · [七项待签收](tasks/active/phase7-prelaunch-20261221.md#另列待签收项) · [此前状态与接力](tasks/completed/2026-12-21-before-phase7)。

**建议暂缓上线。** [第六阶段](tasks/active/phase6-next-fx-20261221.md)候选保持不变，本阶段只增补验收测试和记录。Next 首批可读、缺页重试、排单三种提示和 [D206](DECISION_LOG.md) 同报价、修订及方案调价范围继续有效。旧预览须重做，不回写历史。未动原工作树入口、业务库或部署，未恢复自动同步。

**本地结果。** 从 11 月已留存的合同重建自购与厂供、采购单位、超收分列等案例。隔离 PostgreSQL 和 HTTP 273/273 通过，覆盖升级、报价导出、四个岗位会话及撤权、七种商业角色、冻结关账和归档。Chrome 桌面及手机宽度验证通过。两份旧 Next 演示快照的独立副本完成恢复、升级与幂等核对。另用含手工单据的合成库验证附件与恢复时点。原快照文件摘要未变。

**上线前。** 由业务和财务核对当期合同、正式模板及锁月金额，权限负责人逐人核对授权。核实目标账本和配对备份，在获准的空环境复核容器脚本与异机恢复。缺 Docker，容器流程未验，真实备份时效、可接受数据损失和恢复时限未知。保留报价 0068/0069、同步 0070。如已执行旧同步 0068，停止迁移，保留原库和账本另行评估。

**恢复同步前。** [同步专项](tasks/active/ainuoke-reliability-20261206.md)仍在开发。实测旧目录每页 50 条、新目录 500 条且原合同缺失时阻断发布，旧目录与订单保留，不能跨分页推断删除。现场是否命中、来源时效和故障恢复均待核。不得改写历史证据或因此恢复采集。

[报价验收](tasks/active/quote-review-20261220.md)、[Next v5](features/NEXT_DESK.md)、[数据请求范围](AINUOKE_DATA_REQUESTS.md)、[Junto 异机恢复](https://github.com/clearisok/zhixu-erp/pull/191)及 [24 小时观察](https://github.com/clearisok/zhixu-erp/issues/189#issuecomment-7453587898)保留各自日期和限制。未复查线上版本。缺 pwsh、gh，未推送或创建 PR。部署和恢复自动同步均需另行授权。
