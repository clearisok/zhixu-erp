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

## 恢复检查点（未完成验收）

首个通用空库初始化账号与源端的维护/运行角色模型不同，未导入业务数据，已停止并保留其容器/卷。正式演练改用全新独立project `zhixu-quote-trial-junto-b20261203-r2`，postgres初始化、独立管理密码，quote_trial普通运行角色。

第一遍147表全部行及序列校验通过；权限元数据检查阻断public schema owner差异，应沿用源端pg_database_owner。应用入口保持未开，原失败记录保留，后续仅修复这一项隔离元数据，绝不重导覆盖数据或降低门禁。精确角色、ACL、170函数、233触发器、1120约束及306索引比对继续执行。

尚待：主恢复权限重验、独立重复恢复、66项migration/0061–0067 checksum、16对象实际恢复下载、五服务TLS与真实浏览器/API/合成写入验收。旧库/全部备份/fault保留，cleanup=false。不能将数据归档通过当作完整业务验收。

当前Windows用户正在添加仅限本次私网地址/localhost/objects-tls的受约束测试CA；不操作LocalMachine、不关闭TLS验证，信任回执与实际浏览器证据尚待核实。

## 交付状态

PR190已合并；本分支只记录本阶段运维结果，私密证据、备份、原始正文、密码与Token不进Git。本轮未操作Production，不修改PR176或Issue174。阶段C仍须单独批准；演练完成不代表具备正式切换条件。

后续检查：public schema owner已精确恢复为pg_database_owner，全部角色/ACL/170函数/233触发器/1120约束/306索引与源端一致。Git归档中的56份SQL被core.autocrlf转换成CRLF，不能用于判定实际应用镜像迁移字节；已独立核实66个原始Git blob、源端镜像及ledger完全一致，运行检查改为对比冻结镜像中的真实SQL原始字节，不改历史SQL、ledger或migration-runner，不以归一化降低门禁。失败现场保留，重复恢复/Storage/UI仍待最终结果。
