# 第五阶段多岗位联合演练 · 暂缓扩大试点

2026-12-21，已核实 main **ab855176ee8721ed7e3e049a69850866b9be9269**。[第五阶段演练和验收表](tasks/active/phase5-fulfillment-20261221.md) · [第四阶段验证](tasks/active/phase4-material-20261221.md) · [第三阶段验证](tasks/active/phase3-quote-20261221.md) · [第二阶段验证](tasks/active/phase2-20261221.md) · [整合记录](tasks/active/phase1-integration-20261221.md) · [Issue 195](https://github.com/clearisok/zhixu-erp/issues/195) · [原摘要](tasks/completed/2026-12-21-before-phase1)。

[需求 #198](https://github.com/clearisok/zhixu-erp/issues/198) 四种隔离会话已核对同一订单。采购分单、部分到厂、排单、毛利、失败恢复及合成库附件配对通过。51 单实测末页失败阻断首屏，重试可恢复。采购无排单权限时的行提示容易被理解成未排单。建议先评审按需读取和受限提示，再安排业务人员复核。未改应用、部署或恢复自动同步。[上一恢复点](tasks/completed/2026-12-21-before-phase5)。

[需求 #197](https://github.com/clearisok/zhixu-erp/issues/197) 在 Next 单笔采购协同下提供物料对账，保留需求和单据行差异、来源时间、颜色用料试算及分批到厂风险。仅验证隔离样例，默认本机版未接通外部来源。外部数据覆盖及实际时效待核。[上一恢复点](tasks/completed/2026-12-21-before-phase4)。

[需求 #196](https://github.com/clearisok/zhixu-erp/issues/196) 已逐项核对报价、订单和客户文件，修复 1280 默认分组溢出。跨版本复用方案 ID 会让历史来源订单进入调价预览。真实调价前须确认此范围和业务模板。仅本地工程验收，缺少 pwsh 与 gh，远端代码和 PR 待交付。

保留报价 0068/0069，原同步分支的新增 SQL 在此使用 0070。未写入本机业务库或远程环境。已执行旧同步 0068 的环境须停止，先单独核对。原 Next 工作树仍是本机入口，整合树不得指向现有库启动。

[报价](tasks/active/quote-review-20261220.md)与 [Next v5](features/NEXT_DESK.md)仍限本地验证。[同步可靠性](tasks/active/ainuoke-reliability-20261206.md)保留开发中状态。500 条分页、真实来源完整性、历史故障与自动恢复未验收。

[Junto 的既有切换与异机恢复](https://github.com/clearisok/zhixu-erp/pull/191)及 [24 小时观察](https://github.com/clearisok/zhixu-erp/issues/189#issuecomment-7453587898)保留原日期与限制。12 月 20 日[报价记录](tasks/active/quote-workspace-20261219.md)中的运行镜像标记为 190e452d。本次未复查在线状态，未部署、采集、恢复 Worker 或启用清理。

[艾诺科数据请求指南](AINUOKE_DATA_REQUESTS.md)保留已有 11 张和补充调研 33 张的证据。6087038 已弃用。未扩大采集范围。

[同步专项](https://github.com/clearisok/zhixu-erp/issues/193#issuecomment-7913744299)在合成环境由 3/9 修复至 9/9。[订单中心 v1](https://github.com/clearisok/zhixu-erp/issues/192#issuecomment-7913744854) 在单次读取内复用完整目录及共享正文，列表有 15 秒总时限。50 条合成订单的默认列表查询从 525 次降至 150 次，生产表现未验证。[上一阶段结果及限制](tasks/completed/2026-12-21-before-phase2)保留。远端交付缺 pwsh、gh，下一步需在具备运行时的环境核实分支及 PR。未合并或部署。
