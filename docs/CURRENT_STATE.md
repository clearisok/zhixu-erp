# 第六阶段 · 本地工程候选，待业务验收

2026-12-21，已核实 main **ab855176ee8721ed7e3e049a69850866b9be9269**。[需求 #199](https://github.com/clearisok/zhixu-erp/issues/199) · [第六阶段验证与复跑](tasks/active/phase6-next-fx-20261221.md) · [第五阶段演练和验收表](tasks/active/phase5-fulfillment-20261221.md) · [此前状态与证据](tasks/completed/2026-12-21-before-phase6)。

应用检查点 98eb861b。Next 跟单台及工作区显示首批记录，已选单不等待末页，后续页失败可原地重试，未齐的列表不用作全量统计和跨单写入。首批与手工台账仍需读取。物料对账按权限区分无权、读取失败与无在排窗口，保留实际到厂与缺料判断。真实来源覆盖与时效仍待核实。

[调价 D206](DECISION_LOG.md) 按当前成交来源的报价、修订版本与选中方案匹配，预览和提交一致，旧预览须重做。历史凭证不回写。合成数据下已验证跨版本同号方案、混色订单、撤权与重复提交。下一步由业务人员核对实际模板和合同口径，继续使用隔离样例。仅本地工程通过，缺少 pwsh 和 gh，未推送或创建 PR。

保留报价 0068/0069，原同步分支的新增 SQL 在此使用 0070。未写入本机业务库或远程环境。已执行旧同步 0068 的环境须停止，先单独核对。原 Next 工作树仍是本机入口，整合树不得指向现有库启动。

[报价](tasks/active/quote-review-20261220.md)与 [Next v5](features/NEXT_DESK.md)仍限本地验证。[同步可靠性](tasks/active/ainuoke-reliability-20261206.md)保留开发中状态。500 条分页、真实来源完整性、历史故障与自动恢复未验收。

[Junto 的既有切换与异机恢复](https://github.com/clearisok/zhixu-erp/pull/191)及 [24 小时观察](https://github.com/clearisok/zhixu-erp/issues/189#issuecomment-7453587898)保留原日期与限制。12 月 20 日[报价记录](tasks/active/quote-workspace-20261219.md)中的运行镜像标记为 190e452d。本次未复查在线状态，未部署、采集、恢复 Worker 或启用清理。

[艾诺科数据请求指南](AINUOKE_DATA_REQUESTS.md)保留已有 11 张和补充调研 33 张的证据。6087038 已弃用。未扩大采集范围。

[同步专项](https://github.com/clearisok/zhixu-erp/issues/193#issuecomment-7913744299)在合成环境由 3/9 修复至 9/9。[订单中心 v1](https://github.com/clearisok/zhixu-erp/issues/192#issuecomment-7913744854) 在单次读取内复用完整目录及共享正文，列表有 15 秒总时限。50 条合成订单的默认列表查询从 525 次降至 150 次，生产表现未验证。[上一阶段结果及限制](tasks/completed/2026-12-21-before-phase2)保留。远端交付缺 pwsh、gh，下一步需在具备运行时的环境核实分支及 PR。未合并或部署。
