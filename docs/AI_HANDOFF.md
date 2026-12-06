# Junto M5：24h阶段报告已完成，继续至48h

2026-12-06；branch chore/junto-staging-rehearsal；本Gate起点 b9907a0ef3d5f5fbd62b0a11a28efad8bdc3c3fc / clean；新提交以Git HEAD为准。工程main经PR191当前base核实 ab855176ee8721ed7e3e049a69850866b9be9269；业务保持190e452deae52f264474308458f83a41d5fe2d6e。Refs [Issue189](https://github.com/clearisok/zhixu-erp/issues/189)、[Draft PR191](https://github.com/clearisok/zhixu-erp/pull/191)。[详细实测](tasks/active/junto-m5-20261205.md)、[本次更新前摘要原字节](tasks/completed/2026-12-06-before-m5-24h-summary)。

- 原窗口2026-12-05T05:17:23.473204Z至12月7日同刻，24h已到；48h仍为北京时间12月7日13:17:23。首日正式1439样本：1420 PASS/19 ATTENTION/0 UNKNOWN；旧端1440 PASS。最大间隔157.33秒来自已批准97秒备份维护，保留缺口、不重置窗口。此前约13h仅点检，不能倒填连续覆盖。
- 19个异常样本：1已批准维护、2数据库只读查询错误（captured_at缺列/source_key连接歧义，调用者未核实）、16次Tailscale self offline（12月6日03:08:35–03:23:35Z，03:24:35Z自行恢复）。连接超时迹象不等于已查明根因；异常和原始私密证据全部保留。当前五服务healthy/零重启、HTTPS证书/主机名验证通过、Tailscale在线。
- 首日643单/9报价/16附件不变；DB1,058,987,031→1,059,011,607bytes（+24,576），147张用户表采样物理大小均未增；残差无法精确追溯归属。仅4张认证表写入计数变化，全部其他业务/来源表计数无变化；不等于重跑全库行哈希验收。等待锁0、死锁增量0、连接最高7、其他事务最高1且最长2秒；20次rollback及临时文件累计1,611,849,728bytes不能冒称逐次已归因。
- 正式project zhixu-quote-trial-junto-c20261203，仅100.125.216.46:18444；旧五服务/LAN/helper冷停restart=no且StartedAt未变。两端Worker停止，queued5/unknown0/running0、complete46837/failed394、selected_source_invalid、cleanup=false保留。旧sudo已撤销，不再认证/安装，不请求艾诺科。
- 新恢复点20261205T060757Z-8520cb55，182,937,600bytes/SHA9660524d38acc06be9b5a65631abd315355fc2420bd137ad9aba5e28118347b0；三副本核实，独立异机147表/5序列/66校验/ACL/索引/约束/引用、16对象SHA及认证下载、14API/8页面通过，恢复项目冷停保全。已消费维护许可不可复用，不重跑备份或恢复；T0和全部历史保留。
- 人工桌面/手机及业务写入仍待验，用户未指定安全记录；不创建真实测试数据。六岗位隔离现阶段不适用。艾诺科只保留全量差异/合同隔离/有限重试/独立心跳方案，当前代码仍有全局保护和tick心跳限制，不采集/发布。
- b9907a0e精确远端已送达，PR191保持Draft/Issue189 Open；本次文档增量送达以后续实际回执为准。只读监控继续，小时轮询不是即时用户推送。48h最终报告后暂停原heartbeat，只停止自己的观察进程，不碰业务容器。

Production/DNS/Cloudflare/Issue174/PR176不动；不升级镜像、不恢复Worker/cleanup、不删旧资产、不简单旧库回切。完整48h、人工签收与上述未知归因未通过，不宣布全部验收完成。

24h文档交付后续：上次Windows完整发布回归已实际结束，191通过/0失败/0跳过/0取消，耗时3,194,512.2086ms；未重复启动。ec8fe7bace9a7df6bcd69134355b301ab8b5a9ee为本地报告检查点，本次只补齐结果和交付状态；远端精确SHA以新交付回执为准，PR191保持Draft。
