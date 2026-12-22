# Junto Next 运行中 · 第十二阶段整体验收 · 未部署新版

2026-12-22 · main **d8e7cd9908b7deed60f0152953153654a8833f18** · Junto Next **9878ac13f21b6dba1d15adae23ffb76afd1d23ec** · [部署与公网验收](tasks/active/junto-next-20261222.md) · [上一版状态](tasks/completed/2026-12-22-before-junto-next)。

**上次部署核验。** Junto 新站独立应用与 PostgreSQL 容器 healthy。[next.weaveops.top](https://next.weaveops.top) 已通过 Cloudflare Tunnel 提供服务。登录使用复制时的有效 Junto 账号。原站及 Cargo-GPS 保持运行。Mac 控制台及其私有副本独立保留，见[本机说明](features/LOCAL_EDITION.md)。

**数据。** 仅 Junto 同机恢复原站快照及配对附件，保留账号和权限，排除登录会话。两个站点随后的写入、改密、停权须分别管理。Cargo-GPS 只读，旧排队任务及历史错误未清理，不运行 Worker。未启用双向写回。详见 [D208](DECISION_LOG.md)。

**验证。** 升级前后原表、序列、附件一致，迁移重跑无新增。初始冷备在独立演练环境恢复，登录、受权读取、附件原件与订单联查通过。公网 HTTPS、重定向、登录页、6 页、46 项资源及匿名和跨来源拒绝已核对。正式站未使用真实账号试写，备份已在同机隔离恢复，异机灾备待验证。[岗位清单](tasks/active/phase7-prelaunch-20261221.md#另列待签收项)仍待签收。

**验收对象。** [A 批](https://github.com/clearisok/zhixu-erp/pull/205)、[B 批](https://github.com/clearisok/zhixu-erp/pull/206)、[C 批](https://github.com/clearisok/zhixu-erp/pull/207) 已合入 main，均未部署。[第十二阶段整体验收](tasks/active/phase12-abc-acceptance-20261222.md) 使用 d8e7cd99 的干净构建。#203 的 12 项工程检查通过，含 62 项联合检查、跨合同连续操作、原生 125% 缩放与隔离恢复。此次仅增加测试与验收记录。无业务代码、迁移或线上配置变更。

**待确认。** 当前真实业务与岗位权限签收、实体手机与读屏、目标环境最新备份和异机恢复仍待核实。没有查询线上开关或恢复自动同步。上线、采集与自动同步分别授权。[上一版状态](tasks/completed/2026-12-22-before-phase12/CURRENT_STATE.md)。
