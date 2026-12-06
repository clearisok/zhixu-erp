# 当前：Junto完成首日观察，48h及人工验收继续

2026-12-06；Refs [Issue189](https://github.com/clearisok/zhixu-erp/issues/189) / [Draft PR191](https://github.com/clearisok/zhixu-erp/pull/191)。工程main当前PR base ab855176ee8721ed7e3e049a69850866b9be9269；业务固定190e452deae52f264474308458f83a41d5fe2d6e，镜像sha256:763369c4e8e82de81c84d6a2b599f8e852af2cbcecd575d973667a38d61e60c6。正式project zhixu-quote-trial-junto-c20261203，仅[Tailscale HTTPS](https://100.125.216.46:18444)。五服务当前healthy/零重启，旧五服务/LAN/helper持续冷停restart=no/StartedAt未变，不允许双写或简单旧库回滚。

原观察窗口2026-12-05T05:17:23.473204Z起，24h已满；48h终点仍为北京时间12月7日13:17:23。首日正式1439样本：1420 PASS、19 ATTENTION、0 UNKNOWN；旧端1440 PASS。19异常包括1次已批准维护样本、2次只读查询/schema错误和16次Tailscale self offline样本；Tailscale于12月6日03:24:35Z自行恢复，两种异常的调用者/网络根因尚未完全查明。最大157.33秒采样间隔归于已批准维护，统计和窗口不重置。不能把本日写成无异常全部通过。

643订单/9报价/16附件未变，16对象18,673,274bytes/引用对应/0multipart；数据库增长24,576bytes，147张用户表采样heap/index/total均未增加，残差归属待验证。仅认证4表计数变化，其他业务/来源表无采样写入变化；未将计数证明冒充全行哈希。连接最高7、等待锁0、死锁增量0、其他事务最长2秒；20次rollback和临时文件累计1.61GB保留实际统计，未精确逐次归因。

切换后新完整配对于12月5日06:07:57–06:09:34Z完成；包182,937,600bytes/SHA9660524d38acc06be9b5a65631abd315355fc2420bd137ad9aba5e28118347b0，三副本一致，独立异机恢复147表/5序列/66校验、角色ACL/索引/约束/引用、16对象SHA及认证下载、14API/8页面已通过，恢复容器冷停保全。T0及旧资产保留。没有重跑备份/恢复，也没有新的维护许可。备份后观察到认证写入，未观察到业务表新增；不能声称备份含其后全部会话变化。

人工桌面/手机及业务写入仍待用户，未指定安全记录，不新增真实测试数据；六岗位隔离现阶段不适用。两端Worker停止，queued5/unknown0/running0、complete46837/failed394、selected_source_invalid及cleanup=false保持；艾诺科只准备另批全量差异追平，T2未发生。当前实现并非所有订单故障已隔离、并非进程独立心跳。

b9907a0ef3d5f5fbd62b0a11a28efad8bdc3c3fc已精确送达远端；PR191 Draft、Issue189 Open，未合并或关闭。本次24h仅文档Gate从该clean起点继续，测试/提交/远端状态以[详细记录](tasks/active/junto-m5-20261205.md)及Git为准；[更新前摘要](tasks/completed/2026-12-06-before-m5-24h-summary)原字节保留。既有Linux发布191/191、M5两平台42/42及C103/103按原检查点保留，早期失败不抹除。

只读观察继续至48h；小时检查不宣称即时推送。Production/DNS/Cloudflare/Issue174/PR176不动；不升级镜像、不重启业务、不恢复Worker、不启用cleanup、不删除旧库/备份/fault。源端sudo已撤销；旧根分区高占用风险保留。48h最终七项报告后暂停原heartbeat并只停止自己的采样进程。[当前接力](AI_HANDOFF.md)。

24h文档交付后续：上次Windows完整发布回归已实际结束，191通过/0失败/0跳过/0取消，耗时3,194,512.2086ms；未重复启动。ec8fe7bace9a7df6bcd69134355b301ab8b5a9ee为本地报告检查点，本次只补齐结果和交付状态；远端精确SHA以新交付回执为准，PR191保持Draft。
