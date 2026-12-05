# 当前：Junto正式Staging已成为唯一业务写入端

2026-12-05；Refs [Issue189](https://github.com/clearisok/zhixu-erp/issues/189)。按用户已批准的直接维护路线执行完成；阶段B未重做，演练数据未覆盖。工程main此前核实ab855176ee8721ed7e3e049a69850866b9be9269；业务固定190e452deae52f264474308458f83a41d5fe2d6e，运行应用镜像sha256:763369c4e8e82de81c84d6a2b599f8e852af2cbcecd575d973667a38d61e60c6。本地运维提交不等于升级业务应用。

北京时间12月4日23:51:59进入维护，23:52:47确认T0本地冻结；12月5日00:05:07开放Junto正式Gateway，00:05:41外部HTTPS校验通过（T1），维护约13分43秒。[正式入口](https://100.125.216.46:18444)仅绑定Tailscale；证书/主机名、登录、未认证401、权限/用户管理及核心API实测PASS。正式五服务healthy；643单/9报价/16附件，147表/5序列/66迁移，全部行摘要/序列/ACL/约束/索引与源一致，8类引用闭包失败0。16附件全量下载大小/SHA通过；未执行migration、未创建0068、未插入合成业务数据。应用启动/登录只允许明确列出的认证元数据变化，业务/来源表与账号/权限不变量保持。

两端Worker停止，5 queued/0 unknown/0 running，394历史失败及46837完成记录保留，selected_source_invalid不变、cleanup=false。统一业务角色60权限/0成员，jackson与staging.admin两个管理员保持active/admin。六岗位预设保留，岗位隔离/六账号登录本阶段不适用，不冒称测试通过。艾诺科未采集/发布，T2待独立批准，不将T0当上游最新状态。

最新T0完整配对209018880bytes已异机复制并核对SHA，在全新正式卷实际恢复验收通过；旧五服务、LAN及导出helper冷停/restart=no，5条相关cron保持HOLD、维护任务停止；旧库/卷/所有备份/fault及不完整失败产物完整保全。B演练数据库/对象保留，仅关闭app/gateway入口。恢复配置补充包也已异机校验；它不是T1之后的新数据库快照。

一次性签名operator安装、真实initgroups/Docker/schema/MinIO身份预检、签名正反例及sudo拒绝边界均PASS；Windows/Linux各103断言。迁移后00:07:08已撤销本任务operator和update的精确临时sudo授权，visudo PASS，两个sudo -n入口实测拒绝；root审计/旧代码代保留，私钥未上传。旧healthcheck.service exit1定位为根分区90%阈值（仍有约23.96GB，数据分区约893.95GB空闲），未清理资产或改阈值。

后续：M5 24–48小时观察未完成，切换后新业务写入的下一份完整配对/异机恢复仍须持续落实，当前不得冒称已完成post-T1备份。艾诺科全量差异追平另批。新入口已可能写入，禁止简单回切旧库。Production/DNS/Cloudflare未修改，不恢复Worker/cleanup，不删除旧资产。NETWORK_DEGRADED仅本地运维提交，不重复push，不改Issue174/PR176，不关闭Issue189。

证据：[C执行记录](tasks/active/junto-stage-c-direct-20261204.md)、[当前接力](AI_HANDOFF.md)、[此前摘要原字节](tasks/completed/2026-12-05-before-junto-formal-cutover-summary)。
