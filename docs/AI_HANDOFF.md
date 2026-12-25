# 织序 Next · 当前接力

2026-12-25 · [#236 v4](https://github.com/clearisok/zhixu-erp/issues/236#issuecomment-8059382160) · [仅采集服务的交付授权](https://github.com/clearisok/zhixu-erp/issues/236#issuecomment-8059444579)。fix/236-next-sync-resilience 从干净 main f7fc9b39469cbceeae0977275200f2346f07fc95 开始。15:11 原采集器双读核对后恢复，目录已接收新增，首轮货运保留上一版。首个检查点实现 Next 专用千行目录和同一会话内的短时复用协议，尚未启用。Python 3.12 采集测试 243 项、Node 协议专项 19 项通过。下一步接入独立调度和故障记录。

2026-12-25 · main **03c8d6c7837263493ac75c5a12eb166724d8cc61** · [当前状态](CURRENT_STATE.md) · [#241 评审时接力](tasks/completed/2026-12-25-before-229/AI_HANDOFF.md)

- [#241 发布记录](https://github.com/clearisok/zhixu-erp/pull/241#issuecomment-8055624099)对应网页构建 8f6a0188。切窗、整批到厂和个人字段组已通过 Windows 验收。核对现场时保留 0073、0074、运行角色授权及新增记录。物料同步另见 [#236](https://github.com/clearisok/zhixu-erp/issues/236)。
- [#221](https://github.com/clearisok/zhixu-erp/issues/221) 的 22a283be 已随 #227 进入主线。[#222 已关闭](https://github.com/clearisok/zhixu-erp/pull/222#issuecomment-8034923310)，仅余的验收文档由 [#229](https://github.com/clearisok/zhixu-erp/pull/229) 承接。[个人艾诺科账号首次发布](tasks/active/issue221-personal-ainuoke-20261223.md#junto-next-发布实测)和[V5 部署核对](tasks/active/issue226-demand.md#v5-部署核对)均为历史记录。真实账号仍待本人验证。
- 发布前分别核实网页、物料、个人服务的版本、挂载和最新迁移。保留个人连接私有通道，分开保管密钥和密文。禁用首次发布的旧回退预案，不在已有实例运行新副本初始化脚本。
