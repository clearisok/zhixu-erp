# Junto阶段B当前恢复点

2026-12-03；实际main **ab855176ee8721ed7e3e049a69850866b9be9269**，PR190三CI通过后已Ready/普通合并。独立`chore/junto-staging-rehearsal`从该SHA/clean开始；旧worktree不改。[阶段B授权/实测与未完成项](tasks/active/junto-stage-b-20261203.md)；[此前摘要原件](tasks/completed/2026-12-03-before-junto-stage-b)。

阶段B已批准，源端最长10分钟备份维护另获批准并已完成：16:47:49–16:48:59，69.4秒，原服务已healthy。新配对20261203T084749Z-79434948：147表、643单、9报价、16附件，60文件逐hash异机核验通过。Junto Docker/Compose/SMART已通过。

隔离r2项目使用postgres维护/quote_trial普通角色，第一遍147表行/序列已通过；public schema owner应保留pg_database_owner，权限门禁已拦截差异，应用未开。保留现场，不重导覆盖；继续交互sudo修复这一项元数据并完整重验。重复恢复、Storage、API/UI与合成写入尚待完成，不能宣布阶段B通过。

Worker保持停止、cleanup=false，不做来源请求、不清理旧数据、不改DNS/Tunnel、不做正式切换或Production操作；阶段C另批。当前用户受约束测试CA信任尚待回执，绝不关闭TLS验证。证据只在私密存储，任务仅记脱敏摘要。
