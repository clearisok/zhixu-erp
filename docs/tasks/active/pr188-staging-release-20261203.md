# PR188 普通合并与精确 main Staging 发布

2026-12-03；Codex 转录本会话用户明确授权：“合并 PR #188，并将统一后的 main 部署到 Staging”。仅普通 merge、最新完整配对备份及隔离恢复后沿现有 Staging 流程部署；不操作 Production、不恢复 Worker、不清 selected_source_invalid/队列/历史 fault、不改调度/认证生命周期/自动清理、不开发 A。

## 起点和合并

独立分支 `chore/pr188-staging-release`，从实际合并 main **190e452deae52f264474308458f83a41d5fe2d6e** 创建，起点 clean。既有集成工作树和其他工作树保持原状。

远端复核：PR188 Open/Draft，head **d3df06ce466626c067eb064212779a51f414d8f7**，base main **118b7fa99763ca9af4ae0817bda2c094a3176f09**；mergeable=true，source/baseline/team-access 三 CI 全部 SUCCESS，无 Review 或未解决线程。确认 Production 工作流仅 workflow_dispatch 后，按本次授权转 Ready，并带 expected_head_sha 普通合并。PR188 已 Merged，远端 main 精确为190e452d；真实双亲118b与d3df，tree与d3df完全相同（15ac35ad25d14942ed160557e5e2bd92f2a38871）。本次仅调用PR188合并接口；相关PR最终实际状态见下文核实。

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

## 正式发布及解释后的序列门禁（后续实际结果）

上述是checkpoint37d16eda的发布前事实。正式发布于UTC **05:50:42.939673**进入原maintenance；新app先在公网gateway停止状态启动并验证。第一次完整比对仅app_roles和sequences变化，原保护门禁停止入口开放，未重跑部署或自动回滚旧数据库。

逐项核实只有 **app_users_id_seq 106→107**，其余全部序列完全相同。未变更的`server/auth/bootstrap.ts:bootstrapAdmin`正常INSERT ON CONFLICT会消耗一次用户编号，并更新已有服务器管理员角色的updated_at。app_users、app_user_roles、app_role_permissions、权限目录、全部业务行及引用精确相同；角色业务字段比较在原停止前已通过。未改测试预期、未reset序列、未清历史。继续前在入口仍关闭状态重新获取全库快照，精确等于原post-start快照后才沿原trial start继续。

UTC **05:54:32.153181**发布完成（北京时间 **13:54:32**），首次应用发布维护区间约3分49秒。原projectUpdateConfig只更换四个发布身份字段，严格Compose模型比较只允许三个镜像消费者及app发布元数据；DB/objects容器ID和全部卷/挂载不变。新main operator只更新配对发布身份供后续受控使用，不创建或启动Worker。原status/fault、collector/env/认证、暂停/队列、cron均保留。

实际公网`build-info.json`、app/gateway/objects-tls revision、main完整SHA均为 **190e452deae52f264474308458f83a41d5fe2d6e**，实际镜像 **sha256:763369c4e8e82de81c84d6a2b599f8e852af2cbcecd575d973667a38d61e60c6**。session/server/writable/snapshot保持。正式DB/objects服务健康，未执行迁移或覆盖数据。原应用镜像/配置和全部备份保留；未触发Production工作流或操作Production。

## 部署后实际功能与未通过项

- 正常公网TLS、既有管理员真实登录、匿名401、Secure/HttpOnly session通过；12个核心API和3个订单/物料/来源历史API全部HTTP200。643订单，9报价。
- 真实Chrome订单列表、订单详情工作台、物料采购相关页、报价中心、用户管理五页完成加载并保存私密截图；15个原附件下载字节/大小/SHA256全部相同。无业务写入，未上传或修改真实报价/附件；仅正常认证记账。
- 精确main的额外附件API/客户端/持久化 **30/30，失败/取消/跳过0，26323.381ms**；临时PG和memory storage实际HTTP上传279KB空MIME PRJ、下载字节、明确拒绝/未知结果/草稿保护等通过。这是隔离上传验证，**不是Staging真实上传**。
- **完整页面烟测未全部通过，原失败保留。** 订单成衣出货读取503=`garment_read_not_connected`；旧/新镜像及未改变的Compose配置均没有`ZHIXU_AINUOKE_GARMENT_SHIPMENT_READ`，原代码默认disabled。相关server生产代码与459精确相同，证据支持既有配置限制，不擅启用或采集。另一个原始损坏PNG缩略图仍503，15份原文件全部可下载且hash不变。没有改断言白名单来伪装PASS，未在本任务修复这两项。
- 原185/186/187报价已知问题保留独立范围；本任务不重写既有功能或扩大修复。

## 部署后最新恢复点与最终运行核验

为覆盖新发布身份及当前写入，再沿原受控机制生成 **20261203T055945Z-bf859864**，UTC05:59:45.356343–06:00:54.449031（北京时间13:59:45–14:00:54）。同样仅短暂停app/gateway并原样恢复，不启动Worker。147表、15对象、59文件、**181541140bytes**；manifest SHA256 **10f7c27a3a3679c5f7c2ba58ee901ffc6974453aa3fbe7cdf4697ec5931c3730**，服务器及异机全部大小/hash核对一致。

新恢复点异机独立network-none PG16完整恢复于UTC **06:03:19.453826–06:05:38.701068**，147表全行/序列、301个有效FK、643订单/9报价、15个附件恢复字节与数据库引用全部一致。no-owner/no-privileges只用于隔离数据恢复验证，不冒充线上角色部署。本轮未用旧备份覆盖任何现有库；旧库、两个本次新备份、所有旧备份/失败尝试均保留。

最终read-only recovery-check：仅admin_not_paused=false（原selected_source_invalid），其余8项true：备份进程/后代退出、Docker exec安静、锁释放、DB健康、migration当前、无unknown、Worker独占。旧459 Worker容器仍stopped、没有运行来源owner；queued5/failed394/complete46837完全未变，heartbeat仍 **2026-11-30T03:18:54.819Z**，sourceRequests=0。自动清理false；原cron SHA256 **c71caad3ddc46bf13a725ddd15e53b82345208ead6deb044e13dca3559716f82**一致。

最新订单updated_at=2026-11-27T06:34:20.012411Z，操作日志最新2026-12-01T08:52:07.504454Z，证明不能只依赖11/30旧备份。报价无独立updated_at且现有metadata无可用updatedAt，报价最后业务写入时间不能精确还原；本轮用新鲜配对及全部行hash保全，不编造时间。

## 交付结论及下一步

正式统一工程基线M已形成，Staging应用实际运行与main精确相同；Storage v2和全部历史migration/引用保留，数据库兼容，无新migration。发布与恢复门禁完成；功能验收为核心通过、完整烟测有上述既有两项限制，不能宣称全面业务验收PASS。

A可从精确M/main190e独立建立开发分支，技术整合前置已解除；仍须对应A阶段明确实施授权，本任务未开始A。Worker恢复/来源修复、成衣读取启用、坏PNG、Production均不在本轮授权范围。回退只在兼容性和当前写入保护核实后恢复旧应用镜像/配置与**同一当前数据库**；不自动恢复旧库。


## GitHub连带状态与文档交付核实

PR188实际merged_at=2026-12-03T05:27:20Z。最终只读REST核实：PR172、173、176均于05:27:22Z转为closed/merged，分别记录既有祖先merge SHA 0c5065d98cd107e3625263b98fb56b736f41c0d3、6d7dbc9c089f9dfa6c0ac72aa3edbd37aa13da85、db785a7ceac5d78d574284adbd911d532345d436。与完整祖先随188进入main后的GitHub连带识别一致；本次没有分别调用这三项merge/close接口，也不伪称它们仍Open或擅自改回。Issue174实测仍Open；PR184原已合并状态保持。

脱敏交付文档checkpoint530e074f77eed104e3278e0734f88cc989aab1e9已官方单次push并精确核实DELIVERED_VERIFIED；通道本次NORMAL，未改共享代理/认证，仅沿已验证成功的本进程Git proxy空值覆盖。该文档版本精确main发布守卫PASS（0UI路径、13页/68能力），Linux发布测试191/191、失败/取消/跳过0，179981.209874ms。随后仅追加上述实际GitHub状态澄清，不改源码、测试、SQL或任何部署状态。最终文档分支chore/pr188-staging-release，不自动合入main或再次部署；实际应用代码始终main190e。
