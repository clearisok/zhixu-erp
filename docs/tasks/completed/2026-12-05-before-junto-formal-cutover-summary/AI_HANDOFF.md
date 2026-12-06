> 最新实测：一次性签名安装已成功，visudo PASS；源端真实降权UID/GID1000、groups27/100/983/1000，Docker/schema/MinIO16只读预检PASS。坏签名拒绝，合法同内容sequence2更新免密码成功；任意root/Docker/额外参数拒绝，jackson不可写entry/verifier/key。旧healthcheck唯一失败为根分区使用率90%，根可用23.96GB、data可用893.95GB；未清理或改阈值。第三次维护15:51:59Z开始，T0 15:52:47Z，15:54:22Z完整配对及旧端冷停PASS，16对象，包209018880bytes/SHA78f5dec07d14aa26ec0c72c4b7cb2325df01edecb0561d61f64b71c6c7849ff2。当前传输中，正式目标尚未创建/开放；不得把准备或备份成功称为切换完成。后续禁止再次交互认证；只用既有sudo -n。

> 2026-12-04最新恢复点：243bc896基础的签名更新器候选准备完成，Windows/Linux各103断言通过；源端非特权验签/完整白名单/不可变依赖/visudo候选PASS。新代码尚未root安装；原五服务/LAN正常、Worker停止/queued5/cleanup=false，无正式备份、目标或切换。用户已明确批准准备完毕后一次认证安装及门禁通过后续C；后续只用sudo -n。旧停止点与认证限制是历史，以下保留背景。

# Junto Stage C：旧端已恢复，root修复写入通道缺失

2026-12-04；本轮恢复起点chore/junto-staging-rehearsal / f0cf07b3。用户最新要求：先恢复、核实身份、修复、真实只读预检；全部通过前禁止再次停写，不弹密码、不重新安装sudo。阶段B已接受，不重做。

13:02:48至13:07:00北京时间的维护已安全中止。原五服务及LAN healthy、gateway TLS/upstream ready，原HBA和定时任务已恢复；5条相关cron全部启用、两个timer active/enabled。healthcheck.service上次状态failed/exit1，尚未取得其root诊断日志，不能写成全部监控通过。源仍唯一writer，643单/9报价/16附件；5 queued、46837 complete、394 failed，unknown/running均0。两端Worker停止、selected_source_invalid保留、cleanup=false。Junto正式目录/容器/卷未创建，B五服务healthy；无最终dump/manifest，未进行正式恢复或切换。

受限operator于13:02:02安装，visudo及允许/拒绝真实验证通过；7动作白名单，12个root保护文件，至2026-12-05 13:02:02北京时间有效。保留现有授权，不改sudoers、不再次认证。首个安装窗口的PS5引号失败与用户再次明确批准窗口的历史见执行记录；未保存密码。

身份实证：jackson UID/GID1000，已有docker GID983；socket root:docker 0660。实际采样root wrapper为EUID/GID0、groups[0]，已安装降权只setgid/setuid而没有initgroups。上次备份子进程已退出，未保存其groups，不能假称采样过该旧PID。相同Linux凭据切换真机负例Docker exit1、恢复组后exit0；普通jackson当前可正常访问Docker。

只读预检：原应用角色defaultReadOnly=off并有原INSERT/UPDATE权限；schema-only导出丢弃到/dev/null exit0，无正式备份。只读helper UID/GID1000完整列出1bucket/16对象/18,673,274bytes，与DB引用一致，无版本/分片，结束后helper已停。数据库1,156,430,871bytes；源约893.95GB可用，对照约3.53GB保守迁移包预算足够。失败产物在bundle内部标记INCOMPLETE_NOT_A_RECOVERY_POINT并隔离保留，非恢复点。

LOCAL CANDIDATE：backup_held改为账户数据库initgroups后setgid/setuid、切换HOME/cwd；status候选增加同一降权身份的schema/MinIO真实只读预检，不新增sudo动作；rearm候选保全标记不完整产物、旧globals及逐次失败控制记录，不初始化DB/Storage。86项断言在Windows本地和Junto非特权Linux候选目录均通过；首个Linux检查缺SQL fixture的失败保留，补齐相同fixture后通过，未改测试预期。源端root版本仍未更新，实际修复后身份预检未通过部署门禁。

BLOCKED：现有7动作没有更新root脚本/driver/installed.json哈希清单的操作。所需仅为固定版本operator包原子修复，非sudo重装或扩大权限；当前没有可用合法root写入通道。一次仅现有公钥、BatchMode/零密码提示的root身份只读连接被publickey拒绝，未改SSH或尝试密码。禁止用Docker挂载宿主、替换owner、伪造state/hash、改sudoers或启动新维护绕过。不得将普通jackson预检冒称修复后root降权子进程验收。先报告具体缺项，保持源正常。

[执行记录](tasks/active/junto-stage-c-direct-20261204.md)、[当前状态](CURRENT_STATE.md)、[此前摘要原字节](tasks/completed/2026-12-04-before-sudo-group-repair)、[B已接受](tasks/active/junto-stage-b-20261203.md)、[Issue189](https://github.com/clearisok/zhixu-erp/issues/189)。不操作Production、DNS/Cloudflare，不覆盖演练、不删旧库/备份/fault、不请求艾诺科。NETWORK_DEGRADED不重复push；实机/root修复和远端交付均不得冒称通过。
