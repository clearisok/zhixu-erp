> 2026-12-04最新恢复点：243bc896基础的签名更新器候选准备完成，Windows/Linux各103断言通过；源端非特权验签/完整白名单/不可变依赖/visudo候选PASS。新代码尚未root安装；原五服务/LAN正常、Worker停止/queued5/cleanup=false，无正式备份、目标或切换。用户已明确批准准备完毕后一次认证安装及门禁通过后续C；后续只用sudo -n。旧停止点与认证限制是历史，以下保留背景。

# 当前：原Staging正常；Stage C停在root修复权限门禁

2026-12-04；工程main此前核实ab855176ee8721ed7e3e049a69850866b9be9269，业务固定190e452deae52f264474308458f83a41d5fe2d6e，不随本地运维候选升级。阶段B已接受；本次未重复A/B。

最新维护13:02:48–13:07:00北京时间因备份降权丢失Docker补充组而安全中止。原五服务/LAN healthy、gateway TLS/upstream ready，应用角色正常读写权限，原cron/timer恢复。healthcheck.service历史/最近exit1原因尚未核实，不把监控全部标PASS。源仍唯一writer，643单/9报价/16附件，queued5、unknown/running0；Worker停止、selected_source_invalid保留、cleanup=false。Junto正式目标未创建，演练保持原状，无最终备份或正式切换。

受限sudo已安装并真实允许/拒绝验证通过，固定7动作/12个root保护文件，有效至2026-12-05 13:02:02北京时间；旧限制由最新一次性签名更新安装授权窄替代；准备测试后仅开一次窗口。现有白名单无法更新自身root脚本及哈希清单，固定operator修复缺少合法root写入通道，因此不得再次停写。普通jackson只读schema导出/MinIO16对象/空间预检通过；不完整产物已隔离保全，不能作为正式备份。

本地initgroups、实际降权只读预检、保全失败检查点的最小候选已完成，86项离线断言通过，源端未安装该修复，修复后真实身份验收待验证。[执行记录](tasks/active/junto-stage-c-direct-20261204.md)、[接力](AI_HANDOFF.md)、[原摘要逐字归档](tasks/completed/2026-12-04-before-sudo-group-repair)。旧围栏失败记录保留，不再作为迁移前置。

不操作Production、DNS/Cloudflare，不覆盖B，不删旧库/备份/fault，不请求艾诺科。NETWORK_DEGRADED保留本地checkpoint，不重复push。
