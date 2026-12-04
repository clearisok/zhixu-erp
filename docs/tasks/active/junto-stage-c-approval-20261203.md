# Junto阶段C：正式切换执行及审批包

> **2026-12-04 执行状态：NO GO。** [root/围栏真实预检](junto-stage-c-root-firewall-preflight-20261204.md)发现同bridge五目标均绕过当前DOCKER-USER围栏，bridge过滤sysctl不存在；真实冻结探测生产器及现场回滚仍未验证。下文保留2026-12-03候选历史，不可作为当前维护执行指令。先修复并复核上述门禁，再另批正式C窗口；本轮没有冻结或切换。

2026-12-03；Refs [Issue189](https://github.com/clearisok/zhixu-erp/issues/189)。**当前仅准备，未执行冻结、最终备份、正式恢复或切换。** 本轮从`chore/junto-staging-rehearsal` / `bd8274ff9e94dac6fcd08d8ea3c2b8fe201ad3c1` / clean继续，不修改其他worktree、业务源码或migration。阶段B已由用户接受，其结果直接复用，不重做演练。

Codex转录用户本会话决定：“先切 Tailscale 内网，公网及 LAN 域名另批（推荐）”。用户进一步明确本次不依赖Cloudflare、不修改DNS、不读取Cloudflare API、不提供Token/密钥，Cloudflare配置标为NOT REQUIRED；原端通过维护隔离阻止写入。正式切换前仍须单独批准。原Staging仍唯一正式writer；Worker停止、cleanup=false、Production不在范围内。

## 1. 冻结基线与实机核实

| 对象 | 已确认事实 |
|---|---|
| main / 运维源码 | `ab855176ee8721ed7e3e049a69850866b9be9269`；22:15北京时间API重新核实未变，PR190已合并 |
| 业务源码 | 源端与Junto均复用`190e452deae52f264474308458f83a41d5fe2d6e`；不因main变化自动升级 |
| app/gateway/objects-tls image ID | `sha256:763369c4e8e82de81c84d6a2b599f8e852af2cbcecd575d973667a38d61e60c6` |
| PG16.15 image ID | `sha256:721873c34ceb9f8d8fc265984940dc982404c105f19ad51be9fdc5970a6080ea` |
| MinIO固定digest | `sha256:6dabb4a2088c9a79908de3bc05f4586c23ad2182c8908e7e3acbf61c1467fb20` |
| 原Staging | `weaveops-server`，SSH `jackson@100.80.138.58`，project `zhixu-quote-trial-i174-v2b`；五服务healthy，restart=no；仅gateway发布127.0.0.1:3003 |
| Junto演练 | `junto-weaveops`，SSH `junto` / 100.125.216.46；project `zhixu-quote-trial-junto-b20261203-r2`；五服务healthy，唯一发布100.125.216.46:18443 |
| 全新正式目标（尚不存在） | project `zhixu-quote-trial-junto-c20261203`，任务根`/data/weaveops-stagec-20261203`，入口`https://100.125.216.46:18444`；22:15核实目录/容器/卷均无、端口空闲 |
| 数据最后一次只读盘点 | 原端147表/5序列/66迁移/643单/9报价/16附件18,673,274bytes；Junto演练643单/11报价/22附件，额外2报价/6附件是合成测试，不能晋升正式库 |
| 两端保护状态 | selected_source_invalid，排队5、unknown0、running0、无lease、cleanup=false；Junto没有Worker，不解除暂停 |
| 资源 | 源端剩余约24.15GB（原备份工具最低15GB门禁保留）；Junto约450.16GB，SMART PASS/critical_warning0/media_errors0；Docker/Compose和持久化卷沿用阶段B检查，无升级 |
| 运维权限 | Junto sudo -n可用；**源端sudo -n不能取得root，冻结前须完成一次交互式受控root认证**；不配置NOPASSWD:ALL |
| 时钟 | 两端22:15均NTPSynchronized=yes；跨机回执允许年龄<30秒，未来时间/时钟回退拒绝 |

精确容器/卷ID、16附件ID/大小/hash及策略checksum在受限计划文件中，不进Git。源端策略SHA256为`23572795b96a62f25e507994e6595237aceba0b6f4c6835ceb673f3412140348`；计划文件SHA256为`e038ce0b56402ba9f1473c9178fdc8db80ed9e1725a7065d351b59769b6faf9b`。任一身份改变须先重新只读核实并重新评审计划，不复用旧ACK。

现有配对`20261203T084749Z-79434948`、manifest `254d252c6241e00f218bc531d0aa16998c5900822a4437f04101547c090f1b05`是阶段B恢复点，三端60文件校验及独立重复恢复已通过。**它不是阶段C最终恢复点**，必须由冻结后的新配对覆盖其后业务写入。

## 2. 入口、维护任务与冻结边界

- 原公网由root cloudflared token模式托管，无本地route文件；未取得云端控制面映射。独立DoH见staging域名Cloudflare代理A记录；Junto域名NXDOMAIN。不能把本地DNS/代理视图当公网路由，也不能据此认定Tunnel只服务Staging。
- LAN入口容器`weaveops-staging-lan-ingress-1`使用host network，192.168.66.69:443，固定反代https://127.0.0.1:3003；配置hash `78efce7e878b031095b4ea8d050fdd61689b9092b0035a5739d7f693814d8e71`。本轮未停用。
- jackson crontab中该Staging的5条：两条supervisor、两条证书维护、一条monitor。另有`zhixu-staging-backup.timer/service`、`zhixu-staging-healthcheck.timer/service`；健康维护脚本有重启能力，不能只停网页。
- 冻结仅隔离上述Staging任务、原LAN反代和精确五容器；不停止全局cron/Docker/cloudflared，不修改共享Tunnel，不影响其他project。
- `source_hold.py`先记录原cron/单元状态与维护起点，暂停对应调度；专用iptables链`WO_C_20261203`仅拦该project容器地址的新流量，放行已建立流量排空与固定只读导出helper。检测IPv6容器地址则STOP等待补充围栏，不假定IPv4规则覆盖IPv6。
- 连续5次确认事务、prepared transaction、未完成上传、running/unknown任务和lease均0后，优雅停止app/gateway和原LAN。HBA前置仅允许固定导出helper TCP读取，拒绝其余IPv4/IPv6 TCP/复制连接；Unix socket仅维护操作员用于备份和读取。拒绝通过root/Docker绕行写入属于维护操作纪律，本方案不声称防御恶意root。
- T0在排空/停止/HBA校验后记录。最终配对核对前后完整逻辑快照相同；之后原五服务及导出helper全部冷停，restart=no、相关定时任务保持停用。重启主机不能自动恢复业务writer。
- **原`Backup.run()`在finally调用resume，会重启app/gateway。禁止直接用于最终冻结。** 新`backup_held.py`只复用其pinned validate/snapshot/归档解码/recovery_material；不调用run/resume、不修改旧工具、policy或latest/status回执，明确记录maintenanceHold=true、originalServicesResumed=false。

## 3. 本地脚本与验证范围

工具目录：[ops/quote-trial/junto-stage-c](../../../ops/quote-trial/junto-stage-c)。这些是本轮新编写的审批候选，**没有上传、安装或执行服务器变更**。

| 文件 | 用途 |
|---|---|
| common.py / source_hold.py | 精确主机/project/镜像/卷/计划ACK，源冻结、持久冷停和交接状态 |
| backup_held.py | 新最终配对，不自动解除维护；保留T0来源head、任务、控制状态与原host日志 |
| restore_new.py | 仅新目录/新project/新卷/空库，恢复业务数据和对象；不执行init/migration/0068，不启动gateway |
| verify_data.py / catalog-proof.sql / reference-closure.sql | 147表全部行SHA多集、5序列、全catalog、66迁移、实际镜像SQL、对象引用及枚举JSON闭包 |
| verify_api.py / verify-api.mjs | 新app内部登录+GET及所有附件下载hash；再比对业务表，禁止GET/启动隐藏业务变化 |
| verify_gate.py / admit.py | 源持续冷停证明、新gateway从未启动、演练入口停止、验收绑定同manifest/T0、显式开放入口 |
| abort_target.py / rollback_a.py | 持久取消新入口与双机冷停证明后分两步恢复旧端，不用旧备份覆盖数据 |
| window_status.py / test_stage_c.py | 只读维护时钟、离线合成断言，不安装自动恢复daemon |

正常启动/login会更新last_login_at、角色updated_at、session、login_attempts及其序列；bootstrapAdmin的INSERT ON CONFLICT还会推进app_users_id_seq，即使没有新增账号。原login函数可按既有规则清理过期登录限流记录。验收只允许这些已知认证变化和两个认证序列的last_value单调前进，口令/角色/权限字段及原用户行必须一致，其余业务/来源表与业务序列必须和T0完全相同。启动前5序列仍须完全一致。全部认证原行仍保存在最终完整配对及旧库；不同意正常认证副作用时须在冻结前改为仅无登录读取验收，不可伪称已登录。

## 4. 执行命令（全部为获批后执行，不是本轮已执行）

约定：操作员使用三个终端：本机PowerShell、原端root、Junto sudo。每步非零立即STOP，保留stdout/stderr到受限目录；不把原日志/配置贴到聊天。禁止使用`set -x`、curl -k、env输出、compose config明文输出。计划/凭据只放受限文件。

### 4.1 冻结前准备，不计入维护窗口

本机PowerShell，`$PrivateRoot`指向已有受限证据目录，`$LoginFile`指向已有授权管理员凭据JSON（username/password），不新建账号、不在命令行输入密码。操作员确认两条会话可用后才开始。

```powershell
$Repo = 'C:/Users/Administrator/.codex/worktrees/junto-stage-b/zhixu-erp'
$PrivateRoot = Read-Host '本任务受限证据目录'
$LoginFile = Read-Host '现有授权管理员凭据文件路径（不得粘贴内容）'
tar -cf "$PrivateRoot/stagec-tools.tar" -C "$Repo/ops/quote-trial/junto-stage-c" .
Get-FileHash -Algorithm SHA256 "$PrivateRoot/stagec-tools.tar"
Get-FileHash -Algorithm SHA256 "$PrivateRoot/plan.private.json"
ssh -o BatchMode=yes -o StrictHostKeyChecking=yes jackson@100.80.138.58 'install -d -m 700 /home/jackson/stagec-incoming'
ssh -o BatchMode=yes -o StrictHostKeyChecking=yes junto 'install -d -m 700 /home/jackson/stagec-incoming'
scp -- "$PrivateRoot/stagec-tools.tar" "$PrivateRoot/plan.private.json" jackson@100.80.138.58:/home/jackson/stagec-incoming/
scp -- "$PrivateRoot/stagec-tools.tar" "$PrivateRoot/plan.private.json" junto:/home/jackson/stagec-incoming/
scp -- "$LoginFile" junto:/home/jackson/stagec-incoming/login.private.json
# 在独立终端保持受控root会话；密码只由用户在该终端输入
ssh -t -o StrictHostKeyChecking=yes jackson@100.80.138.58 'sudo -s'
```

两机分别安装**这一个审定包**（源端交互sudo，Junto可sudo -n）；先核对tar及plan hash与本机一致。安装只新增工具，不接触业务卷。下列shell变量只用于本任务：

```sh
sudo install -d -m 750 -o root -g jackson /opt/weaveops-stagec-20261203
sudo tar --no-same-owner -xf /home/jackson/stagec-incoming/stagec-tools.tar -C /opt/weaveops-stagec-20261203
sudo chown -R root:jackson /opt/weaveops-stagec-20261203
sudo chmod -R go-w /opt/weaveops-stagec-20261203
sudo install -m 600 -o root -g root /home/jackson/stagec-incoming/plan.private.json /opt/weaveops-stagec-20261203/plan.private.json
PKG=/opt/weaveops-stagec-20261203
PLAN=$PKG/plan.private.json
ACK=e038ce0b56402ba9f1473c9178fdc8db80ed9e1725a7065d351b59769b6faf9b
TASK=/data/weaveops-stagec-20261203
```

源端：`sudo python3 "$PKG/source_hold.py" check --plan "$PLAN"`。取得root权限、确认iptables OUTPUT/DOCKER-USER存在、可用空间≥15GB且另有本次归档空间、没有未知任务/在途写入；实际围栏命令兼容性未实机执行，失败就不能开始窗口。Junto：`sudo -n id -u`、`sudo -n docker ps`、`ss -lnt`复核18444空闲，确认三固定镜像仍在本地；所有账户及基线身份变更须先停下来重评。

源端root工具准备：`sudo python3 "$PKG/source_hold.py" prepare --plan "$PLAN" --execute "$ACK"`。只创建一个无端口、只读rootfs的导出helper及私密任务目录，不启动Worker。若失败，不重跑初始化；检查已有hold状态后处理。Junto本步不创建正式目标。

### 4.2 源端冻结、最终配对、冷封（0–10分钟目标）

```sh
# 原端；freeze内第一次维护变更前写maintenanceStartedAt，60分钟从这里算
sudo python3 "$PKG/source_hold.py" freeze --plan "$PLAN" --execute "$ACK"
sudo python3 "$PKG/window_status.py" --hold "$TASK/hold.json"
sudo python3 "$PKG/backup_held.py" --plan "$PLAN" --execute "$ACK"
sudo sha256sum "$TASK/bundle/manifest.json"
sudo python3 "$PKG/source_hold.py" seal --plan "$PLAN" --execute "$ACK"
sudo python3 "$PKG/verify_gate.py" source-cold --plan "$PLAN"
```

预期依次FROZEN → HELD_PAIR_VERIFIED → SEALED → SOURCE_COLD_SEAL_PASS。静态代码或backup命令成功不替代147表/对象恢复证明。导出helper只访问织序本地DB/S3，不访问艾诺科；原业务容器和所有旧数据保留。每分钟用window_status检查；它只提示，不自动恢复服务。任何备份失败保持冻结，不会进入原工具finally恢复路径。

### 4.3 异机复制与新目标恢复（10–30分钟目标）

本机PowerShell；`$ManifestSha`必须取自上一步新回执，不能填写阶段B旧hash。将两份cold proof及新manifest回执另存私密日志。

```powershell
$ManifestSha = Read-Host '源端新最终manifest SHA256'
scp -r -- jackson@100.80.138.58:/data/weaveops-stagec-20261203/bundle "$PrivateRoot/final-pair"
Get-FileHash -Algorithm SHA256 "$PrivateRoot/final-pair/manifest.json"
scp -r -- "$PrivateRoot/final-pair" junto:/home/jackson/stagec-incoming/
```

本机也执行同一完整manifest验证（只读，不导入Linux专用模块）：

```powershell
$env:PYTHONPATH = "$Repo/ops/quote-trial/junto-stage-c"
python -c 'import common,sys; m=common.verify_bundle(sys.argv[1],sys.argv[2]); print("FILES_VERIFIED",len(m["files"]))' "$PrivateRoot/final-pair" $ManifestSha
```

Junto：

```sh
PAIR=/home/jackson/stagec-incoming/final-pair
read -r MANIFEST_SHA # 输入新hash，非秘密
sudo python3 "$PKG/restore_new.py" --plan "$PLAN" --bundle "$PAIR" --manifest-sha256 "$MANIFEST_SHA"
sudo python3 "$PKG/restore_new.py" --plan "$PLAN" --bundle "$PAIR" --manifest-sha256 "$MANIFEST_SHA" --execute "$ACK"
```

首命令PAIR_CHECK_ONLY，第二命令只接受新ROOT、无同名容器/卷、空public库；仅新库创建原三DB角色、普通runtime账号随机新密码，pg_restore --no-owner后精确还原pg_database_owner及4维护函数owner/角色设置。**不覆盖B库、不重跑restore-r2、不执行migration或修改ledger**。恢复角色/ACL/引用任何不符就停；部分恢复目标保留，不自动重试/清空。

### 4.4 最终数据、对象、API只读验收（30–45分钟目标）

```sh
# Junto；app/gateway均未启动时先验证全部原始业务行
umask 077
sudo python3 "$PKG/verify_data.py" --plan "$PLAN" --bundle "$TASK/bundle" --manifest-sha256 "$MANIFEST_SHA" > /home/jackson/stagec-incoming/database-proof.json
# 原B app此时只作为相同冻结镜像SQL字节读取器，之后才停B入口
sudo docker start zhixu-quote-trial-junto-c20261203-app-1
# 等待该精确app healthy，不启动gateway、不用trial start/init
sudo docker inspect --format '{{.State.Health.Status}}' zhixu-quote-trial-junto-c20261203-app-1
sudo python3 "$PKG/verify_api.py" --plan "$PLAN" --bundle "$TASK/bundle" --manifest-sha256 "$MANIFEST_SHA" --database-proof /home/jackson/stagec-incoming/database-proof.json --login-file /home/jackson/stagec-incoming/login.private.json > /home/jackson/stagec-incoming/acceptance.json
```

要求：147表全部行hash/5序列/角色ACL/459关系/170函数/233触发器/1120约束/306索引与**本次源catalog**精确一致；66项ledger与冻结镜像SQL原字节相同，0061–0067保留，无0068。枚举JSON引用闭包全0、无无效索引/未验证FK；本次所有附件与对象metadata/bytes/hash一致，至少保护此前16原件，不能仅检查16而忽略T0新增附件。

API验证在尚无host入口的app内进行：未登录401、本地管理员登录200、Secure/HttpOnly、12核心API/3订单物料API、所有当前附件下载hash；随后业务表再次与T0相同，认证例外字段外的账户/权限不变，业务序列不变。没有POST订单/报价/关账/生产或来源接口。阶段B真实8页面/PRJ桌面手机验收沿用同一镜像证据，不在正式库重复合成写入。

### 4.5 双机交接、明确GO、开放唯一入口（45–50分钟目标）

确认用户阶段C批准范围包含“必要验收通过后开放Tailscale唯一writer”；否则停在此步等待，不自行GO。55分钟及以后admit强制拒绝，为60分钟终止保留恢复时间。B演练只关闭app/gateway，DB/对象/合成记录全部保留。

```sh
# Junto
sudo docker stop --time 30 zhixu-quote-trial-junto-b20261203-r2-gateway-1 zhixu-quote-trial-junto-b20261203-r2-app-1
sudo python3 "$PKG/verify_gate.py" target-closed --plan "$PLAN" > /home/jackson/stagec-incoming/target-closed.json
```

本机用scp将target-closed.json送原端`/home/jackson/stagec-incoming/target-closed.json`，原端立即执行；回执超过30秒重做证明，不放宽TTL：

```sh
# 原端
sudo python3 "$PKG/source_hold.py" handoff --plan "$PLAN" --execute "$ACK" --target-proof /home/jackson/stagec-incoming/target-closed.json
sudo python3 "$PKG/verify_gate.py" source-cold --plan "$PLAN" > /home/jackson/stagec-incoming/source-committed.json
```

本机再scp该source-committed.json到Junto同目录，30秒内执行：

```sh
# Junto，最后一次显式改变入口
sudo python3 "$PKG/admit.py" --plan "$PLAN" --execute "$ACK" --source-proof /home/jackson/stagec-incoming/source-committed.json --acceptance /home/jackson/stagec-incoming/acceptance.json
curl --fail --silent --show-error --noproxy '*' --cacert "$TASK/tls/ca.pem" --max-time 10 https://100.125.216.46:18444/build-info.json
curl --fail --silent --show-error --noproxy '*' --cacert "$TASK/tls/ca.pem" --max-time 10 https://100.125.216.46:18444/api/v1/health
sudo docker ps --filter label=com.docker.compose.project=zhixu-quote-trial-junto-c20261203 --format '{{.Label "com.docker.compose.service"}} {{.Status}}'
```

实际五服务healthy/HTTPS正确身份/API通过后记录T1和单writer证明，再通知用户使用新Tailscale入口；浏览器继续使用阶段B同CA正常TLS，不关闭验证。源端入口因origin冷停而不可写，公网/LAN域名本轮不改。首次正常登录、订单详情/报价/物料页面只读冒烟；任何不确定回执按可能已有写入处理，不能自动恢复旧端。

## 5. 回滚执行与决策

```mermaid
flowchart TD
 A[失败或55分钟仍未满足GO] --> B{gateway曾启动或有admission回执?}
 B -->|否且可证明| C[Junto持久abort intent 互斥禁止admit 停新app与入口]
 C --> D[新鲜target cold proof]
 D --> E[原端恢复原容器与HBA 内部healthy]
 E --> F[再次target cold proof后恢复原入口与调度]
 B -->|是或未知| G[不恢复旧writer 保全新写 两端保持受控隔离]
 G --> H[另批反向完整配对迁移 新反向目标 全量验证 唯一writer切换]
```

### A：Junto gateway从未启动、无admission回执

55分钟主动终止；60分钟仍未完成必要验收时必须执行本路线，不再开放新写入。操作员不能仅凭口头“应该没写”判断。

```sh
# Junto；与admit共用独占锁，先写不可逆abort-intent，杜绝迟到admit与回滚竞态
sudo python3 "$PKG/abort_target.py" --plan "$PLAN" --execute "$ACK" > /home/jackson/stagec-incoming/abort-proof.json
```

scp新proof到原端同目录，30秒内：

```sh
# 原端，仅启动原精确容器/原卷，不restore任何旧备份
sudo python3 "$PKG/rollback_a.py" prepare --plan "$PLAN" --execute "$ACK" --target-proof /home/jackson/stagec-incoming/abort-proof.json
sudo docker ps --filter label=com.docker.compose.project=zhixu-quote-trial-i174-v2b --format '{{.Label "com.docker.compose.service"}} {{.Status}}'
```

原五服务全部healthy后，在Junto重新运行`verify_gate.py target-cold-for-abort --plan "$PLAN"`取得新proof并scp回原端，30秒内：

```sh
sudo python3 "$PKG/rollback_a.py" release --plan "$PLAN" --execute "$ACK" --target-proof /home/jackson/stagec-incoming/abort-proof.json
```

release再验证目标cold，CAS核对cron未被并发修改后才恢复原cron/原timer状态、原LAN和本任务iptables jump；不flush其他防火墙。随后以原CA核对原3003/原LAN入口和business SHA，源端重新成为唯一writer；Worker原暂停不变。新正式失败项目、B演练库、备份、围栏证据全保留，不执行down -v/rm/prune。

### B：Junto已开放或不能排除新写入

**不能执行rollback_a，不只切DNS，不还原T0旧备份覆盖现有数据。** 源端仍冷停。先经事故维护批准关闭Junto入口、排空，再取得最新Junto数据库+Storage完整配对和T1后变更清单；异机校验/恢复到旧服务器上的**第三个全新反向project及卷**，保留原旧库和Junto新库。逐表/序列/catalog/ledger/附件/JSON闭包验证后，才能批准该反向新目标成为唯一writer。

精确可复用的读取命令：`docker inspect <新正式project五服务>`、`pg_dump --format=custom --no-owner`、原snapshot/catalog查询、对象bundle export、manifest全文件SHA256、`pg_restore --exit-on-error --no-owner`（**仅经空库与新project证明的反向库**）、对象restore和本包数据/API校验算法。当前restore_new只允许Junto C目标，**故意不接受反向目标**；不得临时换常量绕过守卫。反向新配置、磁盘和端口/新容器身份、HBA/权限修复必须在实际事故时按最新状态形成新的精确计划并另批；本轮未实现/执行通用自动反迁移器，不能把此路线标为已演练。

若目标失联/回执未知，必须保持旧端禁写并立即告警人工处置；90分钟是维护硬上限与升级阈值，不授权在无法证明单writer时强行恢复旧端。在可证明A条件的正常失败路径预留55–60分钟恢复；若要求网络分区时也无条件90分钟恢复业务，本包不作无法保证的承诺，需另外设计独立一致性控制面。

## 6. 时间预算与超时

| 从首次维护变更计时 | 目标动作 | 剩余至60分钟 | 处理 |
|---|---|---:|---|
| 窗口前 | root认证/身份/空间/工具hash/端口/凭据/两会话/时钟 | 60 | 任一不足不冻结 |
| 0–5 | 暂停精确定时任务、围栏、120秒内排空、停止入口、T0 | 55 | 排空超时不备份，走A |
| 5–10 | 新最终配对、解码/hash、源冷封 | 50 | 旧69.4秒仅参考，非本轮承诺 |
| 10–15 | 私密异机复制及两端全文件hash | 45 | hash/链路失败走A |
| 15–30 | 全新库及对象恢复 | 30 | 不重试覆盖部分目标 |
| 30–45 | 全行/catalog/引用/API/下载/启动后复核 | 15 | 必须全部通过 |
| 45–50 | 双机新鲜证明/GO/HTTPS及单writer确认 | 10 | 不跳门禁赶进度 |
| 50–55 | 仅完成已通过门禁的交接或主动终止 | 5 | 不启动新的耗时验收 |
| ≥55 | 禁止admit，A路径取消目标/恢复原入口 | 5 | 60分钟前完成正常终止 |
| ≥60 / 90 | 禁止新GO / 硬上限升级 | 0 | 回执未知保持安全隔离，立即报告 |

归档/恢复/快照单命令最长600秒、对象180秒、probe180秒、优雅停止每容器45秒；这些是单步上界，不可串行耗尽后无视总钟。每分钟执行window_status并结合maintenanceStartedAt；不是以T0或当前进程重开计时。没有部署新的后台自动回滚服务。

## 7. M5、M6及艾诺科独立恢复线

**M5（24–48小时）**：Worker停止、cleanup=false；持续观察新DB业务增量/容量/队列与lease不变/附件上传下载/HTTP错误/CPU内存磁盘。首次正式写入后尽快按新project精确身份生成新的受控配对策略；不能沿用旧policy fingerprint。安排最新完整配对异机复制及独立新空库/对象恢复验证，保留每轮manifest/hash/恢复点。调度部署另经本次C批准中明确纳入或后续批准，当前不安装新的监控/备份timer。原坏PNG与未启用出运来源为已知限制，独立记录，不误判为迁移丢失。

**M6保全**：保留原project五容器/四卷、原LAN配置、所有旧DB/原配对与历史备份/host fault和审计/原镜像；Junto旧空演练project、B主库及独立repeat库、2报价6附件测试历史、新C最终配对和所有失败现场全部列入私密资产清单。记录归属、源SHA、卷/容器ID、manifest、大小/hash、只读保管位置、依赖及恢复方法；无到期删除、无退役、无prune、无清理开关变化。

**艾诺科另一条线**：T0是织序本地最终冻结，不声称上游最新；T1是新唯一入口验收完成，T2要等另批完整采集+成功发布才存在。T0配对保留最近成功完整目录/发布head、合同物料快照、controls、jobs、来源/操作审计、历史失败与fault。尚未执行T0/T1/T2，不能填写虚构时间差。

未来另批：临时采集区完整全量双遍/分页及身份核验→按合同差异分类→字段所有权与并发校验→受控发布→独立讨论自动Worker。无可靠时间游标；没有上游历史版本时只能追平当前可读最新状态，无法重建每次中间变动。MISSING只预警，partial/empty/complete:false/selected_source_invalid不得当删除；不覆盖人工字段或让失败批次替代成功基准。既有目录生命周期publisher可能产生source_deleted/隐藏标记，**不能不加限定直接当迁移追平器运行**。两条线独立，不因外部数据持续变化阻塞织序本地迁移。

## 8. PASS / FAIL / UNKNOWN与审批范围

| 状态 | 项目 |
|---|---|
| PASS（复用阶段B） | 固定镜像、147表/5序列/66迁移、角色ACL、16原附件与独立重复恢复；8页面/PRJ合成验收 |
| PASS（本轮只读） | main/运行镜像未变、源与演练隔离、端口/正式目标空闲、两端时钟同步、源定时任务/恢复风险识别；8项枚举引用/索引/FK检查全0 |
| PASS（本地） | 新准备脚本语法、离线身份/manifest/时钟/入口守卫断言；具体计数及本地checkpoint以交付记录为准 |
| UNKNOWN / 前置待完成 | 源端受控root认证、iptables实机围栏兼容性/负例、完整冻结及正式新配对/新恢复/实际单writer切换，均未执行 |
| **NOT REQUIRED** | Cloudflare Tunnel配置/API权限/Token/DNS调整，本次均不需要；不再请求路由清单或密钥。公网/LAN域名另批，原端通过维护围栏/冷停禁写 |
| 未验证 / 后续 | 新写后的逆向完整迁移未演练、M5新目标备份策略及异机恢复；不能标为已完成 |
| FAIL | 当前没有新增实测业务失败；不能用此行掩盖上述UNKNOWN或阶段B已知PNG/出运限制 |

**等待用户单独批准的具体执行范围**：在选定30–60分钟（硬上限90分钟）窗口内，原Staging专用root围栏/HBA/精确定时任务暂停及五服务/LAN入口停止；最新完整配对、受限异机复制；向Junto全新C project/卷恢复、全部必要验收与正常认证副作用；通过门禁且55分钟前关闭演练入口、开放Tailscale 18444唯一writer；失败时按A验证并恢复原精确容器/入口。若批准不含GO，停在验收回执后，不开放写入。

不包含Production、公网/LAN域名或Tunnel/DNS变更、Worker/自动同步/来源采集发布、cleanup、新migration、删除资产或自动反向迁移。**本轮到此停止，等待阶段C执行授权。**

## 9. 本轮实际执行记录与交付

本轮实际命令仅本地读写审批材料/离线测试和远端只读：`git status/branch/rev-parse`，`gh api .../commits/main`及Issue189读取，`docker inspect/ps`，`ss -lnt`，`timedatectl show`，文件hash/脚本分类，`psql BEGIN READ ONLY`的SELECT/EXPLAIN及JSON引用检查，DNS DoH读取。没有执行本节4中的任何冻结/备份/恢复/入口命令，没有配置sudo、上传工具或改变运行配置。

本地新私密证据目录已去除继承权限，仅当前Windows账户及SYSTEM完全控制。计划/原始catalog/任务与附件ID/配置/凭据均不提交。原B阶段push传输失败后NETWORK_DEGRADED持续；本轮不再次push，不创建未送达PR。本地工程结果与远端交付分别记录；Issue189保持Open，不改Issue174/PR176。


本轮实际离线结果：`python ops/quote-trial/junto-stage-c/test_stage_c.py` **55/55 PASS**，无失败/跳过；覆盖计划/镜像/卷/端口身份、备份篡改/越界、时钟55/60/90门禁、入口曾启动/不确定回执、认证例外与业务/权限/队列变化拒绝。`node --check .../verify-api.mjs`与`git diff --check` PASS。源端T0额外baseline两查询已在READ ONLY事务中EXPLAIN通过；B库8项枚举JSON闭包/索引/FK检查全0。没有执行容器变更或恢复负例，不冒称实机冻结测试通过。

Typecheck/Lint/Build及无变化业务套件沿用阶段A/B既有证据；本轮只增加运维候选及文档，未改应用/历史SQL/lockfile。Git发布源码守卫结果随后单独记录，不用其替代真实迁移验收。

源码发布守卫已在checkpoint `94262d6acef499d8412f9972de434c3cd95d5e8a` 对核实main执行通过：13页面/68能力/0 UI改动。其后只增加原端回滚健康等待及2项断言，55项离线检查已通过；不把该源码门禁当实机冻结/切换证据。

最终补充：入口admission/abort回执及原端hold状态先fsync文件和目录再变更入口，防止仅停留在页缓存；新增持久回执断言，离线55/55通过。没有在服务器执行这些候选。

用户最终入口澄清已纳入：Cloudflare配置为NOT REQUIRED，不是BLOCKED；不需要Cloudflare API或任何密钥。工具代码checkpoint `033520ae6bc82cec86ed9ca1dfeab24d0b11c93a` 对main ab855的发布源码守卫再次PASS（13页面/68能力/0 UI改动）。此后的增量仅为本入口决定的文档收口，未修改脚本或运行环境。
