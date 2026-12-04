# Junto C：受控 root / 围栏实测，NO GO

2026-12-04；Refs [Issue189](https://github.com/clearisok/zhixu-erp/issues/189)。开始分支 `chore/junto-staging-rehearsal`，HEAD `be43fbdd8d4dc47d5127e35930c8075b29928969`，工作树 clean。只完成用户批准的源主机只读检查、同内核临时 Network Namespace 测试及本地候选脚本补强。**没有执行 source_hold prepare/freeze、正式备份/恢复/切换或服务器配置修改。**

## 1. 五项结论

| 项目 | 结果 | 实测依据 / 限制 |
|---|---|---|
| A ROOT_AUTH | PASS | 交互 SSH → sudo -s；hostname=weaveops-server，whoami=root，id -u=0，三个命令退出0；密码仅由用户在独立 PowerShell 窗口输入，没有读取或录制终端 |
| B IPTABLES_COMPATIBILITY | FAIL | nf_tables 命令可用，但当前围栏不能覆盖同 bridge 流量；bridge-nf-call-iptables sysctl 不存在，未加载模块或修改参数 |
| C NETWORK_NEGATIVE_TEST | FAIL | 路由 OUTPUT/DOCKER-USER 拒绝通过；同 bridge 的五个目标全部仍可连接，断言失败，测试进程/SSH 退出1 |
| D TAILSCALE_SSH | PASS | 测试后重新建立实际 SSH 成功；客户端100.110.208.96到100.80.138.58:22，返回路由 tailscale0/table52，退出0；隔离模拟管理连接也通过 |
| E ROLLBACK_READINESS | UNKNOWN | 隔离命名空间撤销精确通过；本地增加部分安装日志/所有权校验。但真实冻结、部分失败及回滚未执行，真实 Docker 转发探测生产器仍缺，不能宣称已可正式回滚 |

**不建议启动正式维护窗口。** 阶段B原验收保留，失败不涉及数据库恢复或上游变化。原Staging仍唯一正式写入端，五服务未重启，Worker未启动，cleanup未修改，Production未访问。Cloudflare仍为 NOT REQUIRED。

## 2. 实际环境与只读命令

第二轮root检查时间2026-12-04 09:30:11北京时间；最终独立SSH复核09:39:44。内核 `7.0.0-34-generic`；iptables/ip6tables均 `v1.8.11 (nf_tables)`，解析为 `/usr/sbin/xtables-nft-multi`。

| 实际命令 | 退出码 | 结果 |
|---|---:|---|
| `ssh -tt -o StrictHostKeyChecking=yes jackson@100.80.138.58` 后通过 `sudo -s -- env PYTHONDONTWRITEBYTECODE=1 python3 <本任务临时目录>/driver.py` | 1 | 身份通过；整体1来自同桥测试真实失败，不是认证失败 |
| `hostname` / `whoami` / `id -u` | 各0 | weaveops-server / root / 0 |
| `sudo -n id -u`（独立非交互会话） | 1 | 仍需认证，没有引入NOPASSWD或修改sudoers；后续维护不能假设已获得长期root |
| `iptables --version` / `ip6tables --version` / `readlink -f /usr/sbin/iptables` / `readlink -f /usr/sbin/ip6tables` | 各0 | nft后端 |
| `iptables -S OUTPUT` / `iptables -S DOCKER-USER` / `iptables -S FORWARD` / `iptables -t nat -S` | 各0 | 原链/NAT/转发规则只读取得，原规则正文仅保存在私密证据 |
| `iptables -S WO_C_20261203` | 1 | 任务链不存在，是预期检查结果；没有在主机创建 |
| `sysctl net.ipv4.ip_forward` | 0 | 1 |
| `sysctl net.bridge.bridge-nf-call-iptables` | 1 | 参数不存在；不能把IPv4转发开启等同于同桥过滤 |
| `iptables-save` / `ip6tables-save` | 各0 | 只读；测试前后IPv4规则配置一致（排除时间戳/计数器） |
| `docker ps -aq --filter label=com.docker.compose.project=zhixu-quote-trial-i174-v2b` / 两网络 `docker network inspect` | 各0 | 精确五服务、两个bridge网络，EnableIPv6=false；无容器IPv6地址 |
| `ip route get 100.110.208.96`（最终新SSH） | 0 | tailscale0/table52/src100.80.138.58；首次route get本机地址仅证明本地路由，未用作客户端路径证据 |
| `ip netns list`（最终新SSH） | 0 | 无本任务woc-残留 |

本次只对精确源project枚举；五服务最终均healthy，ID与测试前相同，restart=no。地址：database 10.253.240.162，objects .163，objects-tls .164，app .165，gateway默认网 .166、ingress网 .178（均10.253.240前缀）。IPv6检查还包含网络EnableIPv6/IPAM及发布地址，ip6tables可用不代表本候选具有IPv6围栏；发现IPv6应拒绝冻结。

## 3. 隔离负例：不是主机防火墙试验

工具：[netns_negative_test.py](../../../ops/quote-trial/junto-stage-c/netns_negative_test.py)、[共享规则构造器](../../../ops/quote-trial/junto-stage-c/fence_rules.py)。三个随机 `woc-…-r/c/s` Namespace；所有veth、bridge、地址、路由、转发sysctl及35条iptables变更命令均在自有 Namespace 内执行。没有主机侧veth，没有主机OUTPUT/DOCKER-USER插入，也没有调用Docker创建测试容器。测试使用原主机内核及相同nft后端；五目标为198.18.0.11–15的合成TCP echo服务，不访问真实容器或HTTP。

| 实测断言 | 结果 |
|---|---|
| 三个Namespace后端与主机相同、服务基线可达 | PASS |
| OUTPUT NEW → 五个目标 | 5/5 ECONNREFUSED，PASS |
| FORWARD → DOCKER-USER NEW → 五个目标 | 5/5 ECONNREFUSED，PASS |
| 导出helper、objects-tls模拟来源 | 各5/5放行，PASS |
| 规则安装前已建立TCP继续echo；UDP触发RELATED ICMP及专门conntrack计数器 | PASS |
| 模拟Tailscale管理路径、真实独立SSH | PASS；模拟不冒充真实Tailscale协议测试 |
| 撤销仅自有jump/链后Namespace配置回到基线 | PASS |
| 同bridge未经授权NEW → 五个目标 | **0/5拒绝，5/5仍echo成功，FAIL** |

第二轮48项断言中47通过、1失败；失败项包含全部五个同桥目标，不能把47/48描述为围栏通过。同桥流量未经过所挂DOCKER-USER拒绝规则；与bridge sysctl缺失一致。路由拓扑成功不足以证明实际Docker同桥保护。测试没有复制主机全部Docker NAT规则，不能声称真实业务围栏或正式冻结已验收。

第一轮测试曾因 `iptables-save` 内建链策略计数器变化而错误判定配置差异。该失败回执原样保留，未重置统计。第二轮仅规范化生成时间注释和内建策略 `[packets:bytes]`，保留规则顺序、匹配、策略和verdict；保存完整前后文本，确认主机配置一致。新增离线断言证明DROP策略、端口、规则增删仍能检测。第二轮真实同桥失败没有被规范化消除。

运行规则摘要 `59abf6051f8573725b6273a976ff5aaa56fa5b71f41151ceb13e5bbcbe8af78d`；当前共享构造器针对相同合成地址生成相同摘要。后续新增的所有权函数和时间字段只在本地验证，未冒称最后文件所有字节均已上传实测。两轮脚本/回执/完整命令和SHA256均保存私密目录；临时服务器目录经下载逐文件哈希比对后仅删除本任务两目录，退出0；三个Namespace均删除、cleanupErrors=[]。未删除任何旧库、备份、fault或业务资产。

核心实际命令模式（完整展开argv保存在私密network-negative.json）：

```sh
ip netns add <本任务随机名称>
ip netns exec <自有Namespace> ip link add <veth> type veth peer name <peer> netns <自有peerNamespace>
ip netns exec <自有routerNamespace> sysctl -qw net.ipv4.ip_forward=1
ip netns exec <自有routerNamespace> iptables -w 5 -N DOCKER-USER
ip netns exec <自有routerNamespace> iptables -w 5 -A FORWARD -j DOCKER-USER
ip netns exec <自有routerNamespace> iptables -w 5 -N WO_C_20261203
ip netns exec <自有routerNamespace> iptables -w 5 -I OUTPUT 1 -j WO_C_20261203
ip netns exec <自有routerNamespace> iptables -w 5 -I DOCKER-USER 1 -j WO_C_20261203
ip netns exec <自有routerNamespace> iptables -w 5 -D OUTPUT -j WO_C_20261203
ip netns exec <自有routerNamespace> iptables -w 5 -D DOCKER-USER -j WO_C_20261203
ip netns exec <自有routerNamespace> iptables -w 5 -F WO_C_20261203
ip netns exec <自有routerNamespace> iptables -w 5 -X WO_C_20261203
ip netns delete <本任务随机名称>
```

以上Namespace设置/规则/清理退出0；同桥TCP请求进程返回0且echo=true，恰好证明不应通过；最终测试驱动退出1。占位符是运行时随机资源名，不是允许在主机执行这些iptables命令。

## 4. 本地脚本缺口与补强

| 原缺口 | 本轮本地处理 | 仍未验证 |
|---|---|---|
| freeze没有实际负例，verify_gate只检查jump存在 | freeze在任何调度/HBA/规则修改前只读验证bridge过滤前提；verify_gate缺真实OUTPUT和Docker转发负例回执即NO GO | **真实探测生产器尚未实现**；不能手工填state绕过，也不能用Namespace PASS代替正式现场证明 |
| IPv6仅检查部分容器地址 | 增加IPAMConfig、网络IPv6/IPAM、主机发布地址检查，发现即STOP | 未设计IPv6围栏；当前实际源网络无IPv6 |
| 防火墙部分失败只有模糊状态 | 每条命令前fsync intent、完成后记录序号/摘要/建链确认；失败留FENCE_PARTIAL_REQUIRES_RECONCILIATION | 未在真实防火墙注入失败；建链结果未确认/回滚命令未知时必须人工核实，不猜测撤销 |
| 回滚按链名撤销、可能碰撞外来规则 | 校验root日志、精确规则前缀和自己的jump，拒绝外来/重复jump及未确认的rollback intent | 真实回滚未执行；不删除全局链/其他任务规则 |
| 冷停后Docker可能不再返回原IP | prepare保存原网络IP，回滚明确要求，避免静默省略内部放行 | 当前旧hold没有此字段时需人工reconciliation，不能猜测补写 |
| freeze前未强制restart=no | pinned和冷停门禁均验证 | 真实冻结前后检查待未来批准窗口 |

这些变更只在本地候选脚本，不是服务器安装或现成可执行的正式切换发布。维护执行前必须补足真实探测及回滚复核；不把新门禁存在当成门禁本身已实测通过。

## 5. 验证、交付和最短后续

实际执行 `python -B -m unittest discover -s ops/quote-trial/junto-stage-c -p 'test*.py'`：**70通过/0失败**，退出0；其中15项新增，既有55项全部保留。覆盖每个规则安装前缀、超时最后命令已执行/未执行、未知/重复规则、未确认建链及回滚intent、IPv6、restart、bridge缺失预阻断、持久部分失败日志、缺真实探测NO GO。Python语法解析随既有断言执行；diff检查另行记录。未改业务TS/UI/SQL/migration，无需重复阶段B业务验收。

本地checkpoint以Git最终HEAD为准，NETWORK_DEGRADED继续，不重复push；本地工程通过与远端交付分开。旧摘要逐字归档：[2026-12-04-before-source-firewall-preflight](../completed/2026-12-04-before-source-firewall-preflight)。不改Issue174/PR176或其他已有worktree。

首个本地checkpoint `8ac81ac13611efadd57c106f0d0303d2b78071dc` 的发布源码守卫报告 `STATE_BASELINE_DRIFT: docs/PROJECT_INDEX.md`（13页面/68能力/0 UI变化）：新入口漏写完整main基线。已补回同一已核实基线，保留首次失败，不修改守卫或测试预期；修正后的复检以最终实测回执为准。

最终复检：`cf681f7bc9e50aaa475aec7b1f3b4d8f08b796b2` 在固定离线测试镜像中运行 `npm run check:release-baseline -- --base-sha ab855176ee8721ed7e3e049a69850866b9be9269` **PASS**（13页面/68能力/0 UI变化），`npm run test:release-baseline` **191通过/0失败/0跳过**，组合退出0。新Python测试初跑有1个mock目标名称错误，修正测试夹具后70/70，不修改业务预期；没有跳过任何断言。旧摘要3个归档Git blob与原提交逐一相同，scope检查仅docs/ops，无私密JSON/env/备份进入提交，diff检查PASS。随后仅追加本段结果和接力，未再次修改候选代码。实机同桥FAIL与真实回滚UNKNOWN不因这些离线检查转为PASS。

进展已回链[Issue189预检评论](https://github.com/clearisok/zhixu-erp/issues/189#issuecomment-7398238901)；评论送达与分支送达分别核实，未push本地代码。

后续先评审**同桥路径最小修复**：受控启用/验证桥过滤能力，或独立围栏设计。不能仅凭加载br_netfilter就宣称完成，仍须同桥负例、真实Docker路径及SSH验证。任何主机模块/sysctl/正式规则变更均需用户另外批准；本轮不执行。补齐真实探测生产器、部分失败与回滚复核后，再提交C维护窗口建议；正式冻结/备份/恢复/唯一writer切换仍需独立批准。
