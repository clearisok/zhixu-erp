# Junto M5当前接力

2026-12-05；branch chore/junto-staging-rehearsal；起点ca3b9b53fe53a4c3f3be42058be3f2cdf86bfcb3/clean。Gate1为165376f4b03bc89dab1d2893673daf1120097215；当前本Phase最终commit见Git HEAD；不升级业务190e452d。[M5详细记录](tasks/active/junto-m5-20261205.md)、[C执行](tasks/active/junto-stage-c-direct-20261204.md)、[M5前摘要原字节](tasks/completed/2026-12-05-before-junto-m5)。

- 正式project zhixu-quote-trial-junto-c20261203，仅HTTPS 100.125.216.46:18444。五服务healthy/RestartCount0；旧五服务/LAN/helper冷停restart=no，旧sudo已撤销，不再认证。新旧不能双写，禁止简单回旧库；不覆盖B演练。
- 新48h连续窗口从2026-12-05T05:17:23.473204Z开始，北京时间12月5日13:17:23；24h为12月6日13:17:23，48h为12月7日13:17:23。此前约13h只有点检/有限日志，不能倒填连续观察。Junto systemd weaveops-m5-observer-20261205.service；证据/data/weaveops-m5-20261205/observation。旧端普通jackson观察进程/home/jackson/weaveops-m5-20261205，不改旧服务/定时器。每分钟采样、每5分钟S3元数据；小时heartbeat junto-m5只报变化/故障/完成。分钟记录不等于分钟用户推送。
- 05:08:58Z全147表/5seq与T0比较，仅4张认证表有变化，全部非认证业务/来源表未变；643单/9报价/16附件。06:51Z新窗口94样本93PASS/1已批准维护ATTENTION，旧端94PASS，原样保留异常和缺口，TLS实证校验、16对象18,673,274bytes，全引用对应、multipart0；不把对象元数据当正文SHA或备份。两端Worker停止，queued5/unknown0/running0，46837完成/394失败/selected_source_invalid/cleanup=false保留。
- 历史T0配对包SHA78f5dec07d14aa26ec0c72c4b7cb2325df01edecb0561d61f64b71c6c7849ff2。现有已验证工具要求App/Gateway维护；用户已明确批准本次最长10min，实际14:07:57–14:09:34完成新配对且同容器恢复/确定清理PASS。新包182937600bytes/SHA9660524d38acc06be9b5a65631abd315355fc2420bd137ad9aba5e28118347b0，manifest SHA9c1b56a963f325ff7dccf2e3d63fae7546b80c88fd777fa53ea4593f8deb1e5a；Windows及另一物理主机副本SHA已核对，06:51:32Z在全新隔离4卷恢复验证全部通过：147表/5序列/66迁移、ACL/索引/约束/引用、16对象SHA和认证下载、14API/8页面；业务/来源摘要及账号角色不变量一致。06:53Z仅本次新验证容器冷停、卷和证据保留。T0保留不覆盖。
- 人工桌面/手机业务验收未完成；用户回复没有指定记录，禁止创建真实业务测试记录。六岗位隔离本阶段不适用。艾诺科只准备全量临时区差异追平方案，不采集/登录/发布、不启动Worker；当前tick心跳/全局故障仍存在，不冒称已实现订单完全隔离。
- 本轮fetch成功：origin/main ab855176ee8721ed7e3e049a69850866b9be9269；origin任务分支be43fbdd8d4dc47d5127e35930c8075b29928969，起点领先14/落后0。尚未push新Phase；提交前扫描所有未交付blob并执行release-baseline守卫。首次检查因缺typescript/React未进断言；npm ci按lockfile恢复648依赖且lock哈希未变；决策证据以前向新ID绑定后源码守卫PASS，Linux完整发布回归191/191 PASS（0跳过）。最早Windows套件缓存修复前manifest报漂移，仍记失败，不冒称Windows全套通过。M5 Windows/Linux最终各42及旧C各103断言PASS，备份核心Linux11/11。不得force/rebase/覆盖远端；失败单次转REMOTE PENDING。

Production/DNS/Cloudflare/Issue174/PR176不动；旧资产全部保全，cleanup=false；Issue189保持Open。24h阶段报告，48h最终七项结果后暂停本heartbeat、只停止自己的观察进程。新配对与异机恢复已完成；时长/人工门禁未完成不得宣布长期全部通过。
