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

首个窗口已认证，但PS5 native argv丢弃Python引号，05:56?不采用猜测时间；实际journal为04:56:24Z/北京时间12:56:24，root会话随语法错误立即结束，未创建授权。用户确认窗口消失未看错误；修正成不含嵌套引号的字节表达式，在同PS5+真实SSH（无sudo、无动作）实际收到预期root_required。用户再次明确批准窗口，05:02:02Z/北京时间13:02:02安装成功，visudo PASS/12个root保护文件/24h有效；sudo -k -n status=0、通用true/Docker及额外参数均=1。后续只用sudo -n，安装窗口不再作为持久root通道。当前已提交固定freeze-backup-seal操作，等待实际配对回执；不以“开始”冒称成功。
