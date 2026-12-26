# 织序 Next · 当前接力

2026-12-26 · main **090dcc294763939730a026ea44bfb4a47fb133ec** · [Next #236 v5](tasks/active/issue236-next-material-recovery.md#v5-业务变化与故障隔离) · [同步保护](features/AINUOKE_SYNC_RELIABILITY.md)

fix/236-next-business-sync 从干净 090dcc29 开始。#247 的 d26efb00 已运行于 Junto Next，应用仍为 80d67b89。v5 同时涉及 Next 目录消费、采集器和探针。先核实应用能保留缺席合同，再考虑新采集器，不能沿用上次只更新采集的授权。工程检查点 13ec8397 已核实送达，D236-C 已绑定。复跑 330 条进程与 1218 条目录路径，仍触发暂停 69 和 252 条，范围有交集。真实上线状态和交付记录见 [#236](https://github.com/clearisok/zhixu-erp/issues/236)。

2026-12-26 · main **37676f8aea3113ed00d80f14de373060ca319d9c** · [Next #236 v4](tasks/active/issue236-next-material-recovery.md#v4-目录复用与分开恢复) · [同步保护](features/AINUOKE_SYNC_RELIABILITY.md)

fix/236-next-sync-resilience 从干净 f7fc9b39 开始，c8a371da 已验证送达，随后在 3df3acef 接入 #246 的连续发布记录。原服务已恢复。d20e8c2a 完成目录协议，d286d048 接入调度和诊断，D236-B 按该提交的 Git 内容前向绑定。0f6471dd 断网演练发现多合同分组重试会复用已展开条件。现每次用副本展开，Python 3.12 回归 247 项通过。[用户授权](https://github.com/clearisok/zhixu-erp/issues/236#issuecomment-8059444579)以测试、PR 检查、备份和隔离演练为前提，仅更新 Junto Next 采集服务。核对 [#236 实际交付](https://github.com/clearisok/zhixu-erp/issues/236)、版本挂载、独占锁、三个发布结果及应用接收，不重放生产数据。

2026-12-25 · feat/230-material-changes · main **f7fc9b39469cbceeae0977275200f2346f07fc95** · [当前状态](CURRENT_STATE.md) · [#241 评审时接力](tasks/completed/2026-12-25-before-229/AI_HANDOFF.md) · [#229 与 #246 同步前记录](tasks/completed/2026-12-25-before-246-sync.md)

- [#230 B v2 与独立备注权](tasks/active/issue230-material-changes.md)在 [PR #246](https://github.com/clearisok/zhixu-erp/pull/246) 已合入 37676f8a。以下保留评审时边界。[本次授权](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8058546966)仅涵盖同步分支、保留双方记录、复核基线和更新原 PR。同步提交 99f90120 已核对双方记录，发布基线回归 192 项、全量测试 1,108 项通过。原 A 验收与个人组权限边界不变。未发布 B。
- [独立交付进度](https://github.com/clearisok/zhixu-erp/issues/230)需核对配对备份、离线恢复、0075、运行角色授权、应用和物料进程版本及真实岗位。
- [#241 发布记录](https://github.com/clearisok/zhixu-erp/pull/241#issuecomment-8055624099)对应网页构建 8f6a0188。切窗、整批到厂和个人字段组已通过 Windows 验收。核对现场时保留 0073、0074、运行角色授权及新增记录。物料同步另见 [#236](https://github.com/clearisok/zhixu-erp/issues/236)。
- [#221](https://github.com/clearisok/zhixu-erp/issues/221) 的 22a283be 已随 #227 进入主线。[#222 已关闭](https://github.com/clearisok/zhixu-erp/pull/222#issuecomment-8034923310)，仅余的验收文档由 [#229](https://github.com/clearisok/zhixu-erp/pull/229) 承接。[个人艾诺科账号首次发布](tasks/active/issue221-personal-ainuoke-20261223.md#junto-next-发布实测)和[V5 部署核对](tasks/active/issue226-demand.md#v5-部署核对)均为历史记录。真实账号仍待本人验证。
- 发布前分别核实网页、物料、个人服务的版本、挂载和最新迁移。保留个人连接私有通道，分开保管密钥和密文。禁用首次发布的旧回退预案，不在已有实例运行新副本初始化脚本。
