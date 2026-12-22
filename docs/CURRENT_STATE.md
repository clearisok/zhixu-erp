# Junto Next 已部署到源站，域名待接入

2026-12-22 · main **ab855176ee8721ed7e3e049a69850866b9be9269** · Junto Next **6f2a2b856ab3d2fa4c20c0dfdae2a6dd084244b2** · [部署证据与接入条件](tasks/active/junto-next-20261222.md) · [上一版状态](tasks/completed/2026-12-22-before-junto-next)。

**运行范围。** Junto 新站独立应用与 PostgreSQL 容器 healthy。域名 next.weaveops.top 尚未解析，需在现有 Cloudflare Tunnel 增加独立发布路由并验证公网 HTTPS。原站及 Cargo-GPS 保持运行。Mac 控制台及其私有副本独立保留，见[本机说明](features/LOCAL_EDITION.md)。

**数据。** 仅 Junto 同机恢复原站快照及配对附件，保留账号和权限，排除登录会话。两个站点随后的写入、改密、停权须分别管理。Cargo-GPS 只读，旧排队任务及历史错误未清理，不运行 Worker。未启用双向写回。详见 [D208](DECISION_LOG.md)。

**验证。** 升级前后原表、序列、附件一致，迁移重跑无新增。初始冷备在独立演练环境恢复，登录、受权读取、附件原件与订单联查通过。源站检查页面、静态资源、权限与会话边界。公网与本次异机灾备未验收。[岗位清单](tasks/active/phase7-prelaunch-20261221.md#另列待签收项)仍待签收。

**版本。** chore/junto-next 本机交付，Git 推送被拒绝，未建 PR，未合并。已部署程序包独立传输和核验，GitHub 进度见 [#201](https://github.com/clearisok/zhixu-erp/issues/201)。
