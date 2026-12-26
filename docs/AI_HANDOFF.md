# 织序 Next · 当前接力

2026-12-26 · main **f7fc9b39469cbceeae0977275200f2346f07fc95** · [Next #236 v4](tasks/active/issue236-next-material-recovery.md#v4-目录复用与分开恢复) · [同步保护](features/AINUOKE_SYNC_RELIABILITY.md)

fix/236-next-sync-resilience 从干净主线开始。原服务已恢复。d20e8c2a 完成目录协议，d286d048 接入调度和诊断，D236-B 按该提交的 Git 内容前向绑定。[用户授权](https://github.com/clearisok/zhixu-erp/issues/236#issuecomment-8059444579)以测试、PR 检查、备份和隔离演练为前提，仅更新 Junto Next 采集服务。核对 [#236 实际交付](https://github.com/clearisok/zhixu-erp/issues/236)、版本挂载、独占锁、三个发布结果及应用接收，不重放生产数据。

2026-12-25 · main **03c8d6c7837263493ac75c5a12eb166724d8cc61** · [当前状态](CURRENT_STATE.md) · [#241 评审时接力](tasks/completed/2026-12-25-before-229/AI_HANDOFF.md)

- [#241 发布记录](https://github.com/clearisok/zhixu-erp/pull/241#issuecomment-8055624099)对应网页构建 8f6a0188。切窗、整批到厂和个人字段组已通过 Windows 验收。核对现场时保留 0073、0074、运行角色授权及新增记录。物料同步另见 [#236](https://github.com/clearisok/zhixu-erp/issues/236)。
- [#221](https://github.com/clearisok/zhixu-erp/issues/221) 的 22a283be 已随 #227 进入主线。[#222 已关闭](https://github.com/clearisok/zhixu-erp/pull/222#issuecomment-8034923310)，仅余的验收文档由 [#229](https://github.com/clearisok/zhixu-erp/pull/229) 承接。[个人艾诺科账号首次发布](tasks/active/issue221-personal-ainuoke-20261223.md#junto-next-发布实测)和[V5 部署核对](tasks/active/issue226-demand.md#v5-部署核对)均为历史记录。真实账号仍待本人验证。
- 发布前分别核实网页、物料、个人服务的版本、挂载和最新迁移。保留个人连接私有通道，分开保管密钥和密文。禁用首次发布的旧回退预案，不在已有实例运行新副本初始化脚本。
