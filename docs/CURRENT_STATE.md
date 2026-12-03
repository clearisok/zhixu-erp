# 当前：Junto阶段B隔离恢复中

2026-12-03，正式工程main **ab855176ee8721ed7e3e049a69850866b9be9269**。PR190 head26d185ab三项CI通过后已普通合并；此运维文档分支从main/clean开始。[阶段B实际检查点](tasks/active/junto-stage-b-20261203.md) / [Issue189](https://github.com/clearisok/zhixu-erp/issues/189) / [此前摘要](tasks/completed/2026-12-03-before-junto-stage-b)。

用户已批准Junto隔离建设/恢复演练，另批准源端最多10分钟备份维护。源端备份已在69.4秒完成，应用/网关恢复healthy；147表、643单、9报价、16份附件完整配对的60文件在异机逐项大小/SHA256一致。原Staging仍是唯一正式业务数据源。

Junto Docker29.10.1/Compose5.8.1已安装，服务active；SMART passed/关键告警0/介质错误0，资源暂足够。应用/PG16.15/MinIO固定镜像已核验，不升级运行时或业务代码；Worker不创建、不恢复，cleanup=false。

隔离r2项目已恢复147表逻辑数据与序列，权限门禁拦下一处public schema owner差异，保留失败后仅修复metadata重验；入口未开。重复恢复、Storage实读、真实API/UI与合成写入尚待完成。不能把源码CI、备份完整或单一health作为阶段B验收通过。

旧空库、旧服务器、所有数据库/备份/fault保留；不操作Production，不修改Issue174/PR176，不改DNS/Tunnel。阶段C正式冻结/切换未批准，演练数据不得直接作为最终切换源；源端后续业务写入需要未来最终一致性备份覆盖。
