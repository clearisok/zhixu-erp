# 当前：Junto直接维护迁移已批准，冻结前准备中

2026-12-04；用户已取消同桥围栏前置并批准正式直接维护迁移，已确认使用方知晓。main本轮重新核实ab855176ee8721ed7e3e049a69850866b9be9269，业务固定190e，不升级。首次维护因探针漏-i安全中止，旧端已恢复healthy；修正后77项与实际stdin/目标Compose检查通过，等待修正程序的源端交互sudo认证，目前未冻结；新正式目标尚未创建，B演练保持原状。

[执行记录](tasks/active/junto-stage-c-direct-20261204.md)、[D203](DECISION_LOG.md)、[原摘要逐字归档](tasks/completed/2026-12-04-before-direct-maintenance)。同桥失败报告保留，不再阻止本路线。77项离线测试通过；固定镜像均已核实。源147表/5序列/66迁移/643单/9报价/16附件，MinIO全量16对象与附件恰好一致，无版本/分片。

冻结采用停精确业务/维护任务、restart=no、排空、HBA只允许固定只读导出helper TCP并实测非helper认证拒绝，不修改ACL；最终最新配对+全对象及MinIO冷副本，恢复到新正式卷。两端Worker保持停止、cleanup=false，不请求艾诺科、不操作Production，不删旧库/备份/fault、不改DNS/Cloudflare、不覆盖B。正式入口Tailscale HTTPS 18444。新入口可能接受写入后禁止简单回旧库。NETWORK_DEGRADED不重复push；原7912185历史保留。
