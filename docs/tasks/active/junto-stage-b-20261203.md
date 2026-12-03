# Junto阶段B：隔离恢复演练（2026-12-03）

Refs [Issue189](https://github.com/clearisok/zhixu-erp/issues/189)；独立文档分支`chore/junto-staging-rehearsal`，从核实的main **ab855176ee8721ed7e3e049a69850866b9be9269** / clean开始，保护全部既有worktree。不开发v2.1功能A，不修改业务源码或历史migration。

## 授权和边界

Codex转录本会话用户原话：“我正式批准进入阶段B：Junto隔离环境建设及业务数据恢复演练。”包括PR190通过全部CI后Ready/普通合并、交互sudo安装、独立五服务、最新完整配对恢复、隔离合成写入及业务验收。密码仅由用户在交互终端输入，不保存；不配置NOPASSWD:ALL，不添加Docker组权限。

源端维护另经用户明确回复：“批准本次最长10分钟备份维护”。正式切换、DNS/Tunnel、Worker恢复、cleanup启用、Production、覆盖已有数据库与删除旧资产未授权。源端是唯一业务数据源；Junto仅演练，新旧不得同时接收正式业务写入。

## 已确认结果

- PR190 head26d185ab精确未变，source/team-access/baseline全部SUCCESS，无阻断Review/冲突；先Ready再普通Merge，实际main/merge **ab855176ee8721ed7e3e049a69850866b9be9269**（北京时间16:34:04）。Production工作流仅workflow_dispatch，未触发。
- Junto SSH/Tailscale在线；12线程，available约6.39GB内存/457GB磁盘。Docker Engine29.10.1、Compose5.8.1、containerd2.4.2，服务active，Root Dir `/var/lib/docker`。仅安装新主机必要工具；应用/PG/MinIO冻结镜像不升级，Node CLI22.22.1沿用源端CLI版本，应用Node22.23.3不变。
- SMART passed；critical_warning0、media_errors0、percentage_used0、32°C。没有新增sudo规则或docker组成员。
- 源端受控备份从北京时间16:47:49.828至16:48:59.271，69.442777秒；原应用/网关自动恢复并已healthy。Worker未恢复，数据库和对象服务保留。
- 新配对`20261203T084749Z-79434948`：147表、643单、9报价、16附件18,673,274bytes；60文件181,762,105bytes逐项大小/SHA256一致。manifest SHA256 `254d252c6241e00f218bc531d0aa16998c5900822a4437f04101547c090f1b05`。Windows异机受限目录及Junto私密收件区已收到；不使用旧15对象备份。
- 冻结镜像归档467,311,912bytes，三端SHA256 `5068b6a108e35deb06ae8e1558d313ea19a5b0450cfd0120cd3045af627454d7`。复用应用190e业务源码；Junto运维源码为合并main ab855。仅旧社交图metadata仍指原域名，不把它冒称新构建。

## 历史中间检查点（其待办已由下方最终结果替代）

首个通用空库初始化账号与源端的维护/运行角色模型不同，未导入业务数据，已停止并保留其容器/卷。正式演练改用全新独立project `zhixu-quote-trial-junto-b20261203-r2`，postgres初始化、独立管理密码，quote_trial普通运行角色。

第一遍147表全部行及序列校验通过；权限元数据检查阻断public schema owner差异，应沿用源端pg_database_owner。应用入口保持未开，原失败记录保留，后续仅修复这一项隔离元数据，绝不重导覆盖数据或降低门禁。精确角色、ACL、170函数、233触发器、1120约束及306索引比对继续执行。

尚待：主恢复权限重验、独立重复恢复、66项migration/0061–0067 checksum、16对象实际恢复下载、五服务TLS与真实浏览器/API/合成写入验收。旧库/全部备份/fault保留，cleanup=false。不能将数据归档通过当作完整业务验收。

当前Windows用户正在添加仅限本次私网地址/localhost/objects-tls的受约束测试CA；不操作LocalMachine、不关闭TLS验证，信任回执与实际浏览器证据尚待核实。

## 交付状态

PR190已合并；本分支只记录本阶段运维结果，私密证据、备份、原始正文、密码与Token不进Git。本轮未操作Production，不修改PR176或Issue174。阶段C仍须单独批准；演练完成不代表具备正式切换条件。

后续检查：public schema owner已精确恢复为pg_database_owner，全部角色/ACL/170函数/233触发器/1120约束/306索引与源端一致。Git归档中的56份SQL被core.autocrlf转换成CRLF，不能用于判定实际应用镜像迁移字节；已独立核实66个原始Git blob、源端镜像及ledger完全一致，运行检查改为对比冻结镜像中的真实SQL原始字节，不改历史SQL、ledger或migration-runner，不以归一化降低门禁。失败现场保留，重复恢复/Storage/UI仍待最终结果。

## 最终实机结果（2026-12-03 17:48）

用户最新明确授权验证NOPASSWD并从恢复检查点继续；实际sudo -n id -u=0、docker ps、systemctl status docker均成功。用户独立配置权限；本任务未修改sudoers。旧continuation脚本已结束，包含“成功回执不得存在”等一次性前置条件，不能当幂等初始化重跑；本轮读取最终成功结果，未重导/覆盖主库。

- 最终project `zhixu-quote-trial-junto-b20261203-r2`；五服务17:27:03已通过，17:48仍healthy。仅gateway绑定100.125.216.46:18443，其余数据库/对象/应用无host发布端口；不配置DNS/Tunnel。
- 主恢复库与独立repeat数据库均147表全部行SHA256多集/5序列精确一致；3数据库角色、459关系、170函数、233触发器、1120约束、306索引/ACL/函数体及owner一致。普通运行账号无SU/建库/建角色/绕RLS/复制能力，建表、切维护角色及replica绕过三项实际SQLSTATE42501拒绝。
- migration66项含0061–0067，原始Git blob、源/目标冻结镜像SQL字节及源/恢复ledger全部同SHA256。未执行新migration，没有0068；Git归档CRLF问题仅改私密校验输入，不改SQL或ledger。
- Storage恢复16对象、bundle只读；原附件18,673,274bytes。全部16原附件通过真实登录下载，大小/SHA256逐件相符。60备份文件/manifest不变，重复恢复已证可重现。原失败记录、旧空项目/卷和重复恢复库全部保留。
- 真实Windows Chrome正常TLS校验；仅CurrentUser受约束测试CA信任，未改LocalMachine/关闭TLS。未登录401、登录200、Secure+HttpOnly session，跨Origin新增报价被403 origin_not_allowed拒绝；12核心API、3订单/物料API全部200。
- 订单列表/详情/物料采购展示、报价、生产排单、关账、用户/角色共8页面通过，浏览器异常0。生产执行/关账为读取展示与API验证，未对真实记录登记日报/关账；源站认证/自动同步没有发送请求，在线有效性不冒称验证。
- 原PR184验收helper在Junto运行：1440px/390px均通过279KB PRJ真实UI上传、下载哈希、草稿保留、空文件明确拒绝、混合批次已成功前缀、未知上传阻断草稿提交、已成功但列表读取失败不自动重传及手机无横向溢出。仅新增2合成报价/6合成附件；不删除测试历史、不写源端。
- UI测试后136表与备份完全一致；6业务表仅增加合成报价/版本/快照/附件/关联，原行缺失0；operation_logs追加20行。app_roles仅updated_at、app_users仅last_login_at变化，密码/角色/授权未变。认证新增session/登录回执；既有login()会清理7天前或该用户失败限流条目，本次2旧login_attempts未留在演练主库，但原完整备份/独立repeat库保留；未自行运行清理，未删除Worker历史fault。
- 最终源端643单/9报价/16附件；演练643单/11报价/22附件（含上述测试）。两端selected_source_invalid、排队5/running0/unknown0、advisory lease0、storage_cleanup_enabled=false；源端仍healthy，Junto不创建Worker。无效索引/未验证FK均0，未改变原暂停。
- Junto剩余磁盘450,157,805,568bytes；主库恢复后1,058,192,407bytes为17:27读数，不能当UI写入后的精确容量。所有正式数据/源服务和备份保留。

### 已知限制与下一步

原坏PNG缩略图503仍存在，原文件未改；成衣出运读取503 garment_read_not_connected在源/目标配置均disabled，不是恢复丢失，不擅自启用新来源；旧镜像社交图metadata不变。原8页面及业务API可用不等于所有模块人工业务验收全覆盖。

技术上具备提交阶段C切换审批的条件；仍需用户批准正式源端冻结、在途上传/事务排空、最终最新配对、向全新正式目标恢复/验收、旧端持续禁写及新唯一入口开放。含合成记录的阶段B库不直接晋升，原配对之后的业务写入须被新备份覆盖。无新写时可回原端；Junto开放新写后必须保全新写，不能只切DNS回去。Production、Worker/自动同步、cleanup和旧资产退役仍不在授权范围。

### 版本控制与验收证据

本阶段只修改脱敏文档，不改应用/SQL/依赖/部署工具。首个checkpoint d689e834的安全push发生传输失败，独立API核实远端任务分支404；NETWORK_DEGRADED，本轮后续不重试push、不更换认证/改共享proxy/TLS。最终本地检查/commit另录，未送达不称REMOTE PASS，也不创建未交付PR。PR190及main已独立核实Merged/ab855；本阶段文档是否远端送达单独判断。
