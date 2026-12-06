# 当前：Junto唯一写入端，M5长期验收进行中

2026-12-05；Refs [Issue189](https://github.com/clearisok/zhixu-erp/issues/189)。工程main本轮fetch仍ab855176ee8721ed7e3e049a69850866b9be9269；业务固定190e452deae52f264474308458f83a41d5fe2d6e、镜像sha256:763369c4e8e82de81c84d6a2b599f8e852af2cbcecd575d973667a38d61e60c6。正式project zhixu-quote-trial-junto-c20261203，仅[Tailscale HTTPS](https://100.125.216.46:18444)；五服务healthy/零重启。旧端五服务/LAN/helper冷停restart=no；B演练保留，不允许简单旧库回滚或双写。C恢复及验收历史完整保留，见[C记录](tasks/active/junto-stage-c-direct-20261204.md)。

M5连续采样窗口：北京时间12月5日13:17:23至12月7日13:17:23，12月6日同刻达到24h；此前点检不倒填连续覆盖。双端每分钟只读采样，正式端另核实PG/锁/事务/资源/IO/日志/TLS/Tailscale，每5分钟对象清单；小时heartbeat汇总，异常/缺口显式记录，不自动修复业务。06:51Z共94样本93PASS/1已批准备份维护ATTENTION，旧端94PASS；异常记录保留、不重置窗口，不能提前宣布24–48h通过。

新实测643订单/9报价/16附件；147表/5序列与T0比较仅认证表变化，全部业务/来源表未变。两端Worker停止，queued5/unknown0/running0、complete46837/failed394、selected_source_invalid、cleanup=false均保持。用户/角色及实际人工桌面/手机验收仍按独立证据进行，不把C自动API检查冒充人工签收。六岗位隔离现阶段不适用，统一业务权限政策不变。

用户已批准本次最长10分钟备份维护，实际14:07:57–14:09:34完成post-T1新完整配对并恢复原服务，确定清理PASS；新包182937600bytes/SHA9660524d38acc06be9b5a65631abd315355fc2420bd137ad9aba5e28118347b0，Windows异机副本已核对。T0配对及所有旧资产保留，不覆盖。新包Windows及另一物理主机SHA相同，06:51:32Z独立新4卷恢复通过：147表/5序列/66校验、ACL/索引/约束/引用、16对象SHA/认证下载、14API/8页面读取及业务摘要一致；随后仅新验证环境冷停保全，未覆盖正式库、演练或旧源。用户确认没有指定安全记录，人工写入继续待验，不新增真实测试数据。艾诺科追平只做方案，T2尚无，不调用上游。

本Phase起点ca3b9b53/clean；远端分支be43fbdd为祖先、起点领先14/落后0，本轮读取成功但新提交尚待守卫/扫描及精确推送核验。旧NETWORK_DEGRADED历史保留，不能因一次fetch成功保证后续网络。初次release检查缺依赖未进断言，lockfile恢复且前向绑定决策证据后，源码守卫PASS、Linux完整发布回归191/191 PASS/0跳过；最早Windows旧manifest运行失败保留，M5两平台最终各42及C各103通过。结果见[M5记录](tasks/active/junto-m5-20261205.md)。

Production/DNS/Cloudflare不动；不升级镜像、不恢复Worker/cleanup、不删旧库/备份/fault、不改Issue174/PR176、不关闭Issue189。源端临时sudo已撤销；旧根分区90%风险未清理。新恢复点已验证；人工验收及完整观察时长仍待完成。[当前接力](AI_HANDOFF.md)、[M5前摘要原字节](tasks/completed/2026-12-05-before-junto-m5)。
