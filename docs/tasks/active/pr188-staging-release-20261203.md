# PR188 普通合并与精确 main Staging 发布

2026-12-03；Codex 转录本会话用户明确授权：“合并 PR #188，并将统一后的 main 部署到 Staging”。仅普通 merge、最新完整配对备份及隔离恢复后沿现有 Staging 流程部署；不操作 Production、不恢复 Worker、不清 selected_source_invalid/队列/历史 fault、不改调度/认证生命周期/自动清理、不开发 A。

## 起点和合并

独立分支 `chore/pr188-staging-release`，从实际合并 main **190e452deae52f264474308458f83a41d5fe2d6e** 创建，起点 clean。既有集成工作树和其他工作树保持原状。

远端复核：PR188 Open/Draft，head **d3df06ce466626c067eb064212779a51f414d8f7**，base main **118b7fa99763ca9af4ae0817bda2c094a3176f09**；mergeable=true，source/baseline/team-access 三 CI 全部 SUCCESS，无 Review 或未解决线程。确认 Production 工作流仅 workflow_dispatch 后，按本次授权转 Ready，并带 expected_head_sha 普通合并。PR188 已 Merged，远端 main 精确为190e452d；真实双亲118b与d3df，tree与d3df完全相同（15ac35ad25d14942ed160557e5e2bd92f2a38871）。原 PR172/173/176 等未改状态。

PR184附件修复、PR178及Staging前端、Storage v2和0061–0067由完整双亲祖先及相同tree保全；完整64提交与五项冲突见[工程整合记录](engineering-baseline-unification-20261202.md)。正式基线M现在已是上述main，不再是未合并候选。

## 部署前实测

准确Staging主机经已有记录、原密钥和严格host-key核验；旧weaveops别名缺失，junto认证拒绝后未重复或换凭据。实际Staging五服务healthy，source459005ad4a7a1be2297fbf2b9fddfaea3443de34；app image bca822b41d3eefe7143ccc65cdecf09de3124d2c86d3ce657168e20d575881a3。独立项目、数据库及四个专属卷与现有正式部署身份核对，未操作其他项目。

Worker stopped，RECOVERY_BLOCKED/selected_source_invalid，queued5、unknown/running0，历史failed394/complete46837；cleanup=false。原备份专用backup-check在保留来源暂停、无lease条件下PASS，不借Worker恢复门禁阻止安全备份，也不绕过来源恢复门禁。

实际ledger共66份SQL（0013原本不存在），全部文件名/checksum与main一致，最新0067、pending0；额外README不是migration。0061–0067原字节不变；不执行迁移、不创建0068。

## 最新备份和异机恢复

原受控Supervisor/执行器生成新配对 **20261203T053126Z-bfbf42fb**，UTC05:31:26.080892–05:32:35.936272；manifest SHA256 **39bd055e776fb0a3965c95b3589242c3475000ab19645c3a4e6538fffbc4832d**。147表、15对象、59文件、181540978bytes；服务正向恢复/命令确定退出/cleanup均true。服务器与异机全部大小及SHA256一致，未沿用旧03:30备份作为新恢复点。

异机desktop-linux新隔离PG16，network none、无端口、独立tmpfs：UTC05:46:10–05:48:09完整restore并逐表全行多集合hash/序列相等，643订单、9报价、66迁移、301个有效FK；15附件恢复字节/大小/hash及数据库引用完全相同。恢复使用no-owner/no-privileges用于数据可恢复性验证，不冒称新的运行角色恢复部署。旧库/备份/fault未删除。

恢复首轮全部行/序列/附件比较已完成，但附加统计误用了旧quotes表名而失败；原日志保留。按真实schema改为quote_center_quotes后在全新隔离目标重新执行完整恢复和全部原断言通过，没有删除业务断言。其他脚本门禁误计README/换行差异在正式断言前失败，修正的是操作验证器，不是产品或测试预期。

## 精确 main 工程门禁

同锁依赖、离线网络构建main190e452d；Typecheck/完整Lint/前后端Build PASS。实际核心测试 **1044/1044，失败0、取消0、跳过0，208320.319582ms**。PR精确d3df三CI成功与main tree一致，沿用其存储/Worker/API/附件/真实Chrome断言，不伪造全部在main再次执行。既有详细结果与边界见前述工程整合记录。

候选app镜像 **sha256:763369c4e8e82de81c84d6a2b599f8e852af2cbcecd575d973667a38d61e60c6**；待发布operator **sha256:11efd7cc446e549caae8ec2ce11b0be2a1940161eaa22c0e0b920b33ae362500**。build-info/source/revision main190e452d，session/server/writable/snapshot。

首次Docker FROM裸digest被解释为远端仓库，构建失败并保留；改为该精确本地镜像的新任务标签，独立核实ID，network none完成。没有改主机代理/认证/网络，没有安装升级依赖。旧运行产物目录在新镜像层清空后复制精确main产物，避免继承停用路由或多余SQL。

## 当前恢复点

部署前门禁完成，下一步在原Supervisor/backup锁内用既有projectUpdateConfig只更换四个发布身份字段，严格比较解析后的Compose只允许app/gateway/objects-tls镜像及app发布元数据变化；同一数据库/对象/卷不重建。原maintenance停app/gateway，新app先在入口关闭时验证全部业务行/序列/权限，之后原trial start/健康检查开放入口。配对Worker发布身份可重绑main镜像，但不创建/启动Worker，保留原状态/fault、collector/env、暂停、队列和cron。

尚未部署、尚未部署后浏览器/API验收。失败保留原日志；不得旧库覆盖期间写入，应用回退仅在核实兼容后使用旧镜像/配置和同一当前数据库。A开发未获本轮授权。
