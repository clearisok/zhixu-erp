# Junto阶段C：审批包已准备，尚未切换

2026-12-03；分支`chore/junto-staging-rehearsal`，本轮开始HEAD `bd8274ff9e94dac6fcd08d8ea3c2b8fe201ad3c1` / clean。[阶段C Runbook及命令](tasks/active/junto-stage-c-approval-20261203.md)、[阶段B实测](tasks/active/junto-stage-b-20261203.md)、[此前摘要逐字原件](tasks/completed/2026-12-03-before-junto-stage-c-approval)。

用户正式接受阶段B，本轮只允许只读核实、准备脚本和审批材料；另已确认“先切Tailscale内网，公网及LAN域名另批”。这不是C执行批准。源Staging仍唯一正式writer；没有冻结/最终备份/新目标恢复/切换/上传安装脚本/运行配置变化。

main重新核实ab855176ee8721ed7e3e049a69850866b9be9269，业务仍190e452deae52f264474308458f83a41d5fe2d6e固定镜像。源五服务精确ID不变/healthy；Junto B五服务healthy，643单/11报价/22附件含2报价6附件合成数据。源最后盘点147表/5序列/66迁移/643单/9报价/16原附件。B库不得晋升正式目标。

候选C project zhixu-quote-trial-junto-c20261203，100.125.216.46:18444及/data/weaveops-stagec-20261203均尚未创建/占用。两端NTP同步。源sudo -n无root，执行窗口前须交互认证；Juntosudo可用。Cloudflare云端route未知，不改共享Tunnel；原LAN及精确定时维护已识别，最终用origin围栏/冷停阻止旧写入。

本轮新增ops/quote-trial/junto-stage-c准备脚本：绕开原备份run/finally自动resume，复用其pinned备份方法；新空目标恢复、全数据/JSON引用/API和附件hash门禁；双机新鲜证明、55分钟GO截止、持久abort intent与入口互斥、A回滚不覆盖原库。只是离线验证候选，实际冻结/恢复/围栏负例尚未执行。新写或入口回执不确定必须另批反向完整迁移，不能只切DNS。

枚举JSON引用闭包8项已在B库只读全部0，T0附加baseline两查询EXPLAIN通过，未调用艾诺科。T0/T1/T2仍未发生；本地快照不声称上游最新，追平和Worker恢复另批。Worker停止、cleanup=false、selected_source_invalid/排队5/unknown0/无lease保持，全部旧库/备份/fault保留，Production未触碰。

阶段B首次push失败后NETWORK_DEGRADED继续，不重复push或创建未送达PR。保存本地checkpoint/离线断言结果；远端文档交付单独待核实，Issue189保持Open，不改Issue174/PR176。完成本次审批包后等待用户明确C执行授权。

本地审批候选checkpoint `94262d6acef499d8412f9972de434c3cd95d5e8a`；源码守卫13页面/68能力/0 UI改动PASS。后续增加回滚时等待PG/app真正healthy，离线55/55、Node语法、diff检查PASS；最终commit以git/交付报告为准。未执行服务器变更。

最终补充持久状态fsync与对应断言；55项全部通过。6117703d为健康等待检查点，最新本地HEAD另见git；不重复push。

用户最终确认：本次只用Tailscale内部HTTPS；Cloudflare Tunnel配置/API/Token/DNS调整均为**NOT REQUIRED**，不再作为阻塞或请求密钥。原端通过维护隔离禁写；仍须另批阶段C正式执行。脚本033520ae的最终源码守卫PASS（13页面/68能力/0 UI改动），离线55/55；本次后续仅文档澄清。
