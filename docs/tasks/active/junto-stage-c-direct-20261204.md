# Junto C：直接维护迁移执行记录

2026-12-04；Refs [Issue189](https://github.com/clearisok/zhixu-erp/issues/189)。用户已批准直接维护迁移及唯一writer切换，使用方已确认通知；不再以同桥围栏为前置。原失败报告、791218588c03455332c05f79f4b8e96e2bdad0e8及其历史完整保留。开始branch chore/junto-staging-rehearsal / 791218588c03455332c05f79f4b8e96e2bdad0e8 / clean。

main本轮远端重新核实ab855176ee8721ed7e3e049a69850866b9be9269；业务固定190e452deae52f264474308458f83a41d5fe2d6e，绝不自动升级。全新正式project沿用预先审查的zhixu-quote-trial-junto-c20261203、18444与新卷，当前尚不存在；B演练保留，不覆盖。

实际预检：源147表/5序列/66迁移/643单/9报价/16附件，只有quote_trial应用连接（idle），其为非super非bypass，postgres为既有维护账号，maintenance角色NOLOGIN。HBA仅允许固定只读导出helper TCP、其他IPv4/IPv6 TCP全部拒绝；本地socket仅受控Docker操作员备份，无ACL/角色权限更改。源MinIO只有一个bucket/16对象，集合恰好等于16个可用附件，无版本历史、无分片上传；现行附件服务不签发预签名上传URL。禁止将此初始盘点或旧配对视为最终备份。

复用prepare/helper、backup_held、seal、restore_new、verify_data/verify_api与admit，增加窄direct_hold适配及全S3只读盘点；不调用旧Backup.run/finally自动resume，不安装任何iptables/nftables规则。只读原凭据非helper连接必须实际拒绝；前后全行/序列快照及全对象集合验证不变。配对完成后旧五服务冷停；另保全MinIO冷文件副本和globals，形成组合manifest。

本地准备验证：75个Python离线测试通过，JS语法与diff检查通过。尚未将准备称为正式迁移成功；实际维护/备份/恢复/入口时间与结果在后续checkpoint填写。运行时回执、原始数据、密钥配置只保存受限目录，不进入Git。NETWORK_DEGRADED不重复push；本次用户明确不要求先推送或部署旧防火墙改造。

Worker/5条待处理/历史fault保留，cleanup=false，艾诺科追平另批；Cloudflare NOT REQUIRED，Production不在范围。60分钟仍未完成必要验收必须在开放新入口前终止并恢复旧端；不得跳过完整性门禁赶时间。新入口可能有写入后只修复Junto或另批反向完整迁移。
