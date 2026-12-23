# Next 物料追踪 · 独立采集

2026-12-23 · main **ed3537f2bb9d7d8384eb9672634cf8ebf2e0132c** · [#214 最新授权、验收与历史结果](tasks/active/issue214-material-trial-20261223.md#自动采集) · [此前状态](tasks/completed/2026-12-23-before-issue214/CURRENT_STATE.md)

**实测。** Junto Next 独立会话读取艾诺科，合同目录 706 份，三个指定姓名栏任一命中且交货期晚于 2027-01-01 的合同 21 份。首次 20 份共 531 条已验证需求，其中原 13 份 393 条，另 1 份空报表。保留 GPS 快照、历史数据库、人工处理和旧任务。原有 3 份跨时点少行情况及 10 条历史需求见[之前核对](tasks/active/issue214-material-trial-20261223.md)。

**候选。** [物料追踪和采购协同](features/NEXT_DESK.md)默认可读独立来源，历史入口保留。类型、代码检查及浏览器测试通过。已完成 Next 配对备份和禁网恢复，应用切换与自动轮次待核实。未合并 #216。

**运行边界。** Junto 重启后已按授权启动原有隧道，未启用开机自启。原站容器停止状态不在本轮调整范围。Cargo-GPS 仍在采集。保留[原岗位签收与异机恢复](tasks/active/phase7-prelaunch-20261221.md#另列待签收项)。
