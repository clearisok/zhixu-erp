# Junto M5当前接力

2026-12-05；branch chore/junto-staging-rehearsal；起点ca3b9b53fe53a4c3f3be42058be3f2cdf86bfcb3/clean。Gate1为165376f4b03bc89dab1d2893673daf1120097215；当前本Phase最终commit见Git HEAD；不升级业务190e452d。[M5详细记录](tasks/active/junto-m5-20261205.md)、[C执行](tasks/active/junto-stage-c-direct-20261204.md)、[M5前摘要原字节](tasks/completed/2026-12-05-before-junto-m5)。

- 正式project zhixu-quote-trial-junto-c20261203，仅HTTPS 100.125.216.46:18444。五服务healthy/RestartCount0；旧五服务/LAN/helper冷停restart=no，旧sudo已撤销，不再认证。新旧不能双写，禁止简单回旧库；不覆盖B演练。
- 新48h连续窗口从2026-12-05T05:17:23.473204Z开始，北京时间12月5日13:17:23；24h为12月6日13:17:23，48h为12月7日13:17:23。此前约13h只有点检/有限日志，不能倒填连续观察。Junto systemd weaveops-m5-observer-20261205.service；证据/data/weaveops-m5-20261205/observation。旧端普通jackson观察进程/home/jackson/weaveops-m5-20261205，不改旧服务/定时器。每分钟采样、每5分钟S3元数据；小时heartbeat junto-m5只报变化/故障/完成。分钟记录不等于分钟用户推送。
- 05:08:58Z全147表/5seq与T0比较，仅4张认证表有变化，全部非认证业务/来源表未变；643单/9报价/16附件。05:31Z新窗口15样本全部PASS，TLS实证校验、16对象18,673,274bytes，全引用对应、multipart0；不把对象元数据当正文SHA或备份。两端Worker停止，queued5/unknown0/running0，46837完成/394失败/selected_source_invalid/cleanup=false保留。
- 最新仍只有T0配对包SHA78f5dec07d14aa26ec0c72c4b7cb2325df01edecb0561d61f64b71c6c7849ff2。现有已验证工具要求App/Gateway维护；本轮已async请求预计3–5min、最长10min新维护批准，尚未收到答复。批准前不得停Junto/创建最终配对。新异机恢复依赖新完整包，不冒用T0或配置补充包作为post-T1备份。
- 人工桌面/手机业务验收未完成；已请求安全测试记录/执行人，未授权真实写入不测试。六岗位隔离本阶段不适用。艾诺科只准备全量临时区差异追平方案，不采集/登录/发布、不启动Worker；当前tick心跳/全局故障仍存在，不冒称已实现订单完全隔离。
- 本轮fetch成功：origin/main ab855176ee8721ed7e3e049a69850866b9be9269；origin任务分支be43fbdd8d4dc47d5127e35930c8075b29928969，起点领先14/落后0。尚未push新Phase；提交前扫描所有未交付blob并执行release-baseline守卫。首次检查因缺typescript/React未进断言；npm ci按lockfile恢复648依赖且lock哈希未变；决策证据以前向新ID绑定后源码守卫PASS，Linux完整发布回归191/191 PASS（0跳过）。最早Windows套件缓存修复前manifest报漂移，仍记失败，不冒称Windows全套通过。M5 Windows/Linux最终各25及旧C各103断言PASS，备份核心Linux11/11。不得force/rebase/覆盖远端；失败单次转REMOTE PENDING。

Production/DNS/Cloudflare/Issue174/PR176不动；旧资产全部保全，cleanup=false；Issue189保持Open。24h阶段报告，48h最终七项结果后暂停本heartbeat、只停止自己的观察进程。未达到时长/备份/人工门禁不得宣布长期全部通过。
