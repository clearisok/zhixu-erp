# Junto C：直接维护迁移执行记录

2026-12-04；Refs [Issue189](https://github.com/clearisok/zhixu-erp/issues/189)。用户已批准直接维护迁移及唯一writer切换，使用方已确认通知；不再以同桥围栏为前置。原失败报告、791218588c03455332c05f79f4b8e96e2bdad0e8及其历史完整保留。开始branch chore/junto-staging-rehearsal / 791218588c03455332c05f79f4b8e96e2bdad0e8 / clean。

main本轮远端重新核实ab855176ee8721ed7e3e049a69850866b9be9269；业务固定190e452deae52f264474308458f83a41d5fe2d6e，绝不自动升级。全新正式project沿用预先审查的zhixu-quote-trial-junto-c20261203、18444与新卷，当前尚不存在；B演练保留，不覆盖。

实际预检：源147表/5序列/66迁移/643单/9报价/16附件，只有quote_trial应用连接（idle），其为非super非bypass，postgres为既有维护账号，maintenance角色NOLOGIN。HBA仅允许固定只读导出helper TCP、其他IPv4/IPv6 TCP全部拒绝；本地socket仅受控Docker操作员备份，无ACL/角色权限更改。源MinIO只有一个bucket/16对象，集合恰好等于16个可用附件，无版本历史、无分片上传；现行附件服务不签发预签名上传URL。禁止将此初始盘点或旧配对视为最终备份。

复用prepare/helper、backup_held、seal、restore_new、verify_data/verify_api与admit，增加窄direct_hold适配及全S3只读盘点；不调用旧Backup.run/finally自动resume，不安装任何iptables/nftables规则。只读原凭据非helper连接必须实际拒绝；前后全行/序列快照及全对象集合验证不变。配对完成后旧五服务冷停；另保全MinIO冷文件副本和globals，形成组合manifest。

本地准备验证：75个Python离线测试通过，JS语法与diff检查通过。尚未将准备称为正式迁移成功；实际维护/备份/恢复/入口时间与结果在后续checkpoint填写。运行时回执、原始数据、密钥配置只保存受限目录，不进入Git。NETWORK_DEGRADED不重复push；本次用户明确不要求先推送或部署旧防火墙改造。

Worker/5条待处理/历史fault保留，cleanup=false，艾诺科追平另批；Cloudflare NOT REQUIRED，Production不在范围。60分钟仍未完成必要验收必须在开放新入口前终止并恢复旧端；不得跳过完整性门禁赶时间。新入口可能有写入后只修复Junto或另批反向完整迁移。

## 首次维护尝试及安全恢复（2026-12-04）

03:50:10Z操作队列进入维护；停止业务入口及设置HBA后，数据库负例探针因docker run缺少-i导致输入程序未执行，返回空stdout，JSONDecodeError；没有把冻结记为成功，没有最终dump/manifest，没有创建Junto正式目标。失败日志和四个根操作回执均保存私密目录，不修改或删除原失败。

03:54:12Z按已批准的“新端从未开放时恢复旧端”路径，先取得Junto无正式目录/容器/卷、持久中止意图的新鲜证明，再恢复原HBA与精确容器；03:55:45Z第二次新鲜证明后恢复旧入口及任务。五服务/LAN均healthy，gatewayTls/upstream ready，未恢复旧数据库备份，Worker未启动。源继续作为唯一writer。该维护尝试已结束，不能将03:50作为后续成功冻结时间。

修正探针-i并增加断言，77项离线测试通过；在相同固定业务镜像、network none的一次性容器中实际验证stdin程序执行成功（0业务写入）。为从恢复后的操作检查点继续，rearm仅接受ABORTED_OLD_ENTRY_RESTORED_VERIFY_EXTERNAL、原五服务healthy且从未形成配对；逐文件保全旧hold/HBA/cron历史，再复用原helper，不初始化或覆盖业务库。修正后的root操作器需要新交互认证，旧会话已退出。Junto Compose帮助只读核实create不支持--no-deps，已改为up --no-start --no-deps，保证创建但不启动入口；不削弱Docker模型校验。

## 一次性受限sudo授权准备

用户随后明确批准一次认证安装受限operator，验证后直接续正式C，不重复审批；后续仅sudo -n。旧缓存失效、root operator退出的实测保留。授权只含status、freeze-backup-seal、proof、handoff、rollback-prepare、rollback-release、revoke；无shell/Docker/参数透传。root所有安装路径及工具/运行依赖/计划逐文件固定哈希；隔离Python导入，保全root日志，24小时到期拒绝业务动作，完成后撤销本任务精确sudoers。备份原模块和recovery gate必须执行root保护副本，不能root导入用户可写模块。安装不触发业务冻结。准备82/82断言，源端visudo候选解析PASS；正式安装和实际允许/拒绝验证待执行，不冒充迁移完成。

首个窗口已认证，但PS5 native argv丢弃Python引号；实际journal为04:56:24Z/北京时间12:56:24，root会话随语法错误立即结束，未创建授权。用户确认窗口消失未看错误；修正成不含嵌套引号的字节表达式，在同PS5+真实SSH（无sudo、无动作）实际收到预期root_required。用户再次明确批准窗口，05:02:02Z/北京时间13:02:02安装成功，visudo PASS/12个root保护文件/24h有效；sudo -k -n status=0、通用true/Docker及额外参数均=1。后续只用sudo -n，安装窗口不再作为持久root通道。该时点提交固定freeze-backup-seal操作，结果见下文，不以“开始”冒称成功。

## 第二次维护失败与已恢复事实

2026-12-04 05:02:48.067059Z/北京时间13:02:48固定动作开始，停写门禁通过，随后backup_held返回Stop，未形成database-snapshot/database.dump/manifest。05:06:07Z新鲜Junto正式目录/容器/卷全部不存在且持久abort intent的真实证明后，rollback-prepare成功；05:06:58Z再次新鲜证明后release，05:07:00.060224Z原入口恢复。没有覆盖任何数据库、没有正式恢复或切换。旧五服务/LAN最终均healthy、gatewayTls/upstream ready。

实际权限证据：id jackson为UID/GID1000、groups 1000/27/100/983，getent docker显示jackson，socket root:docker 0660。实际采样sudo启动的wrapper为EUID/GID0、supplementary groups[0]。安装版backup_held仅setgid/setuid，没有initgroups；上次退出的备份PID没有保存groups，不冒充直接采样过该旧子进程。相同Linux降权机制真机负例Docker读exit1；恢复socket所属组后exit0，均无业务写入。普通jackson验证原Backup.validate及no_clients在冻结时通过，支持问题在降权传递而非账号缺组。未添加Docker组成员或扩大任何sudo规则。

用户随后要求先恢复、定位、修复和实际身份预检，全部通过前不得再次停写，不重装sudo、不弹认证窗口。已确认原五服务和LAN healthy，应用角色defaultReadOnly=off且保有原订单/报价写权限；5条相关cron无HOLD标记、两个timer active/enabled。healthcheck.service结果exit1（05:12:42Z）原因未核实，不能宣称所有监控正常。源643单/9报价/16附件，complete46837/failed394/queued5，unknown/running0；两端Worker停止、selected_source_invalid保留、cleanup=false。

只读依赖预检使用真实普通jackson UID/GID1000、groups含983：schema-only pg_dump流弃至/dev/null exit0，不生成正式业务备份。临时启动原只读helper并明确UID/GID1000，完整盘点1bucket/16对象/18,673,274bytes，与所有DB可用附件引用恰好一致，无版本/分片；finally停止原helper。源DB1,156,430,871bytes、可用893,949,644,800bytes，保守包预算3,525,312,435bytes足够。失败inventory及空object-bundle在其既有私密bundle内隔离，标记INCOMPLETE_NOT_A_RECOVERY_POINT，未删除；没有dump或正式manifest。

本地修复候选：从系统账户数据库initgroups后setgid/setuid，校准HOME/cwd并保留安全错误码；status候选提供同一真实降权进程的Docker/schema/MinIO只读预检；重试仅接受已恢复原端、已明确标记且没有dump/manifest的不完整产物，逐次保全原控制记录/globals，创建新导出目录，不初始化业务库/对象。86项离线断言通过；源码/测试仍未写入源端root保护目录。

现有7个NOPASSWD动作不包含root包代码/driver/installed.json哈希清单的原子修复。此项需要合法root文件写入通道；普通status或Docker读取能力不等于修复权限。未修改sudoers、未重新安装、未再次认证，未借Docker宿主挂载或改owner绕过。修复后源端真实降权子进程预检仍待验证，因此STOP，不再维护。授权保持原24h期限，迁移验收未完成不冒称已撤销。NETWORK_DEGRADED继续保存本地checkpoint，不重复push。

候选复检：Windows86/86、Junto普通用户隔离候选86/86；首个Linux运行缺少catalog-proof.sql fixture的失败保留，复制同版SQL fixture后通过，没有改断言规避。Python语法/diff检查PASS。修复未安装到源端。仅使用既有公钥的root只读SSH（BatchMode/PasswordPrompts0）被publickey拒绝，没有新增身份或改SSH。下一步缺的是固定哈希root包写入/清单更新通道，不是新的迁移审批，也不能靠sudo status自行授予。


## 签名更新器准备 Gate（最新用户授权，未安装）

基于243bc896，固定root entry/verifier/public key不进入更新白名单；RSA3072/SHA256签名完整12文件包，计划与两个备份运行依赖固定原哈希。序号/前代摘要防重放，原子active指针、共享操作锁、更新健康预检失败恢复前代，pending/validated持久标记处理进程中断，旧代及审计保留；临时sudo仅原7动作加精确update apply，无任意参数/shell/Docker。私钥只在Windows受限目录，不上传Git或服务器。安装不冻结，不改应用/业务库。Windows/Linux各103/103断言（含真实签名正反例、越界/篡改/依赖缺失/重放、失败与中断恢复）；首轮Windows路径分隔符失败已修正实际生成逻辑，未削弱断言。源端非root验证实际签名/SHA/12文件/不可变依赖/visudo候选通过；同PS5真实SSH无sudo传输检查返回预期root_required。下一步仅已批准一次认证，安装后仍必须真实降权导出预检/权限正反例通过，才可再次维护。


## 签名安装与第三次正式维护（进行中）

一次窗口安装成功；15:48:10Z新entry status通过，真实initgroups得到UID/GID1000/groups27,100,983,1000，Docker/schema/完整16对象只读盘点PASS，无业务写入。sudo -k -n status通过；原7动作外只增精确签名update apply。无效签名exit1/signature_rejected；合法同内容sequence2更新exit0，前后无需认证；通用true、Docker ps、额外参数exit1，jackson不能写entry/verifier/key。原到期时间未延长，迁移完成后同一精确sudoers撤销两类授权。旧健康脚本exit1唯一实际失败为disk / usage=90%，根仍可用23.96GB、data893.95GB；未删资产或改监控。

第三次维护15:51:59.100311Z开始，T0为15:52:47.301954Z（北京时间23:52:47，代表织序本地冻结，并非上游艾诺科最新）。15:54:22.982240Z完整配对及旧端五服务/helper/LAN冷停证明PASS；16对象。配对manifest SHA7193eb2e005407554b83a9519d5941f76d6878aacdecba6897d58087b7fcf281；组合manifest SHAe1bc693a35475648ac8da74eee603a44eb01e2708e375561983ad7a1497c1f87；包209018880bytes/SHA78f5dec07d14aa26ec0c72c4b7cb2325df01edecb0561d61f64b71c6c7849ff2。旧端未恢复，当前传输，正式目标未创建，验收/切换仍待执行。


## 第三次维护正式完成（2026-12-05北京时间）

最终源包209018880bytes在本机及Junto独立SHA校验相同；解包先检查路径/文件类型，拒绝绝对路径、父级、链接和设备，93项条目/组合manifest/配对manifest均通过。新正式target为zhixu-quote-trial-junto-c20261203，独立PG和MinIO卷；未覆盖B的643单/11报价/22附件演练库。恢复未执行migration、未创建0068、未启动Worker。16:00Z开始正式恢复，随后147表全行摘要/5序列/完整catalog所有权ACL/约束/索引/66ledger及实际固定镜像SQL checksum一致；8类JSON/引用/索引约束失败全0。保护的原16附件均在最新配对中，完整对象恢复和16个鉴权下载大小/SHA全部通过。

14个真实只读API（含用户/角色管理、订单、报价、生产排单、关账、日志/来源本地catalog）与8个HTML页面入口200，登录及未认证401/session安全属性通过。启动及GET后重新比较全业务/来源表、业务序列与账号/角色不变量；只放行明确认证表、登录时间和认证序列例外，没有真实业务合成写入，不冒称完整浏览器像素/业务人工操作验收。统一业务操作角色60权限/0成员，两个既有管理员active/admin实测，六岗位预设由全行不变量保留；岗位隔离验收现阶段不适用。

必要验收ALL_REQUIRED_ACCEPTANCE_PASS于16:03:29.050785Z形成。随后仅关闭B app/gateway且原restart=no、库和对象保留，取得新鲜TARGET_NEVER_ADMITTED_PASS；旧源16:05:06.107495Z提交HANDOFF_COMMITTED冷停证明。16:05:07Z新Gateway开放前先持久ADMISSION_POSSIBLE，禁止此后简单恢复旧库。16:05:41.783747Z（北京时间12月5日00:05:41）从Windows经Tailscale实际HTTPS证书链/主机名验证、build190e、登录、401及13个API/页面读通过，记为T1；从23:51:59维护开始约13分43秒。正式五服务随后全部healthy，只Gateway在100.125.216.46:18444绑定，DB/app/对象不直接暴露端口。

当前643单/9报价/16附件，complete46837/failed394/queued5，unknown/running0；selected_source_invalid与cleanup=false不变，未采集/发布艾诺科，T2未发生，不能将T0当上游最新状态或保证重建T0–T2的每次中间修改。ERP迁移完成与来源追平分开，后者另批。

16:07:08.368268Z再次源端冷停证明PASS，旧五服务、LAN及helper均停/restart=no，5条cron HOLD；旧卷/库/全部备份/fault/失败产物及root审计保留。16:07:08.531631Z精确临时sudoers撤销/visudo PASS，随后operator status及update apply的sudo -k -n均exit1拒绝；未遗留本次免密root入口，未扩大通用Docker或root权限。

目标恢复配置补充包51200bytes/SHAe20fafff0bfc2f00b42bee6d66195ae86331dc94bfaaed329d74e23f2115c4db已在Junto和本机受限目录核对，包含新正式配置/密钥恢复材料，绝不提交Git；明确只是T0完整配对的目标配置补充，不是post-T1数据库新备份。原T0完整对已在全新独立正式目标实际恢复验证。

M5仍待24–48h观察、后续新业务写入后的新完整配对/异机复制/独立恢复；不能把刚切换成功称为长期观察通过，也未新增复杂监控平台或自动同步。M6旧资产完整保留、不删除/退役。旧健康服务唯一失败disk / usage=90%，根空闲23.96GB、data893.95GB；未清理、改阈值或掩盖历史FAIL。Production、DNS、Cloudflare未改，无防火墙开发/配置，Issue174/PR176不变，Issue189保持Open。准备源码及最终文档仅本地checkpoint，NETWORK_DEGRADED不重复push；GitHub评论送达不等于运维源码已推送。
