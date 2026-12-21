# 第一阶段工程整合 · 本地候选

2026-12-21，已核实 main **ab855176ee8721ed7e3e049a69850866b9be9269**。[整合记录](tasks/active/phase1-integration-20261221.md) · [Issue 195](https://github.com/clearisok/zhixu-erp/issues/195) · [原摘要](tasks/completed/2026-12-21-before-phase1)。

保留报价 0068/0069，原同步分支的新增 SQL 在此使用 0070。未写入本机业务库或远程环境。已执行旧同步 0068 的环境须停止，先单独核对。原 Next 工作树仍是本机入口，整合树不得指向现有库启动。

[报价](tasks/active/quote-review-20261220.md)与 [Next v5](features/NEXT_DESK.md)仍限本地验证。[同步可靠性](tasks/active/ainuoke-reliability-20261206.md)保留开发中状态。500 条分页、真实来源完整性、历史故障与自动恢复未验收。

[Junto 的既有切换与异机恢复](https://github.com/clearisok/zhixu-erp/pull/191)及 [24 小时观察](https://github.com/clearisok/zhixu-erp/issues/189#issuecomment-7453587898)保留原日期与限制。12 月 20 日[报价记录](tasks/active/quote-workspace-20261219.md)中的运行镜像标记为 190e452d。本次未复查在线状态，未部署、采集、恢复 Worker 或启用清理。

[艾诺科数据请求指南](AINUOKE_DATA_REQUESTS.md)保留已有 11 张和补充调研 33 张的证据。6087038 已弃用。未扩大采集范围。

整合分支本地已保留四条历史。主测试 1067/1067、发布回归 191/191，另有 [#193 可变字段专项 6 项失败](https://github.com/clearisok/zhixu-erp/issues/193#issuecomment-7912974780)，整合前可复现。远端交付受本机运行时限制，未推送。下一步处理专项差异与交付环境，部署仍须独立授权。
