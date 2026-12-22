# Junto Next 已上线

2026-12-22 · main **ab855176ee8721ed7e3e049a69850866b9be9269** · Junto Next **9878ac13f21b6dba1d15adae23ffb76afd1d23ec** · [部署与公网验收](tasks/active/junto-next-20261222.md) · [上一版状态](tasks/completed/2026-12-22-before-junto-next)。

**运行范围。** Junto 新站独立应用与 PostgreSQL 容器 healthy。[next.weaveops.top](https://next.weaveops.top) 已通过 Cloudflare Tunnel 提供服务。登录使用复制时的有效 Junto 账号。原站及 Cargo-GPS 保持运行。Mac 控制台及其私有副本独立保留，见[本机说明](features/LOCAL_EDITION.md)。

**数据。** 仅 Junto 同机恢复原站快照及配对附件，保留账号和权限，排除登录会话。两个站点随后的写入、改密、停权须分别管理。Cargo-GPS 只读，旧排队任务及历史错误未清理，不运行 Worker。未启用双向写回。详见 [D208](DECISION_LOG.md)。

**验证。** 升级前后原表、序列、附件一致，迁移重跑无新增。初始冷备在独立演练环境恢复，登录、受权读取、附件原件与订单联查通过。公网 HTTPS、重定向、登录页、6 页、46 项资源及匿名和跨来源拒绝已核对。正式站未使用真实账号试写，备份已在同机隔离恢复，异机灾备待验证。[岗位清单](tasks/active/phase7-prelaunch-20261221.md#另列待签收项)仍待签收。

**版本。** GitHub 已核实 [chore/junto-next 的 56 个原始提交](https://github.com/clearisok/zhixu-erp/commit/0ed1824afb31350871c33886ba8033b10d415a04)，包括运行版本及上线记录。后续交接文档与隔离测试不改变线上应用。[草稿 PR #202](https://github.com/clearisok/zhixu-erp/pull/202) · [远端检查](https://github.com/clearisok/zhixu-erp/pull/202/checks) · [#201](https://github.com/clearisok/zhixu-erp/issues/201)。
