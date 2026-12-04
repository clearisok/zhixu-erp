# Junto C：用户已批准改走直接维护迁移

最新2026-12-04 13:02北京时间：首个安装窗口因Windows PowerShell5参数引号丢失、Python语法错误在安装前退出；用户明确再次批准打开修正窗口，修正后的同PS5实际SSH无sudo传递检查通过。受限operator已安装，visudo PASS，12个root保护文件；sudo -k -n status实际0，通用root/Docker和额外参数均实际1。当前正通过sudo -n固定动作执行重新停写及最新配对，不重复认证。不可将准备或安装当作迁移完成；完成后必须revoke。后续实际阶段结果以新回执覆盖。

2026-12-04新增授权：用户批准一次性认证安装Stage C受限NOPASSWD operator，安装后统一sudo -n，禁止再次开密码窗口。准备固定7个动作、root所有脚本/依赖/计划、哈希校验、操作日志、24h有效期、精确sudoers及revoke；82项离线断言和源visudo候选解析PASS。此checkpoint尚未安装授权、未重新冻结，源健康。原“等待corrected probe窗口”被本授权替代。安装及正反例实际通过后直接续已批准维护；缺权限停止对应操作，不重开窗口。

2026-12-04最新覆盖：D203用户明确取消同桥围栏前置，批准源停写/新完整配对/全新正式目标恢复/验收/唯一writer切换，且已确认使用方知晓，可立即维护。[直接维护执行记录](tasks/active/junto-stage-c-direct-20261204.md)。本轮开始791218588c03455332c05f79f4b8e96e2bdad0e8/clean，原摘要逐字归档[此处](tasks/completed/2026-12-04-before-direct-maintenance)。下文防火墙失败是保留历史，不再作为本路线阻断。首次维护03:50Z因探针缺-i失败，03:55:45Z已安全恢复原五服务/LAN，未形成最终配对或创建目标；修复后77/77及实际stdin/目标Compose检查通过，等待标题含corrected probe的新sudo认证。当前源正常、未冻结，以后续实际成功冻结时间为准；不恢复Worker/不改cleanup/不改DNS/不覆盖B/不操作Production。

2026-12-04；本轮开始 `chore/junto-staging-rehearsal` / `be43fbdd8d4dc47d5127e35930c8075b29928969` / clean。仅源root认证、只读环境核实、临时Namespace负例及本地候选补强；没有正式冻结/备份/恢复/切换。

[本轮实测及命令](tasks/active/junto-stage-c-root-firewall-preflight-20261204.md)、[原C候选（现NO GO）](tasks/active/junto-stage-c-approval-20261203.md)、[阶段B已接受结果](tasks/active/junto-stage-b-20261203.md)、[旧摘要逐字原件](tasks/completed/2026-12-04-before-source-firewall-preflight)、[Issue189](https://github.com/clearisok/zhixu-erp/issues/189)。

ROOT_AUTH PASS：weaveops-server/root/UID0，用户在独立PowerShell交互sudo -s认证；未读取/保存密码，未改sudoers，后续仍不能假定无需认证。iptables v1.8.11(nf_tables)、内核7.0.0-34-generic；OUTPUT/DOCKER-USER/FORWARD/NAT可读，任务链不存在。ip_forward=1但bridge-nf-call-iptables sysctl不存在。

IPTABLES_COMPATIBILITY FAIL、NETWORK_NEGATIVE_TEST FAIL：路由OUTPUT及DOCKER-USER NEW到五目标全拒绝，helper/tls/ESTABLISHED/RELATED放行；同bridge五目标全部仍echo成功。47/48断言通过不是围栏PASS。第一轮计数器测量误判保留，第二轮仅规范化时间戳/策略计数器后主机配置完全一致；自有Namespace及临时脚本目录均清除，原五服务同ID/healthy/restart=no，无主机规则插入。

TAILSCALE_SSH PASS：最后新SSH走tailscale0/table52，返回路由核实；ROLLBACK_READINESS UNKNOWN：隔离撤销精确通过，但真实冻结/部分失败/回滚未执行。冻结候选增加IPv6/同桥前提/restart检查、持久逐命令intent、精确所有权撤销；verify_gate缺真实OUTPUT/Docker-forward负例回执即NO GO。真实探测生产器仍缺，禁止手工填字段绕过。

本地离线70/70（新增15、既有55）、Python解析PASS；最终commit/源码守卫结果另见Git及交付报告。远端NETWORK_DEGRADED不重复push，不创建未送达PR，不修改Issue174/PR176；不改其他worktree。只读主机测试不表示最后所有候选脚本字节均已部署。

阶段B验收保留，源仍唯一正式writer；Worker停止、cleanup=false不变，不调用艾诺科、不操作Production、不删旧库/备份/fault。业务仍190e452deae52f264474308458f83a41d5fe2d6e；main此前核实ab855176ee8721ed7e3e049a69850866b9be9269，本轮未重新远端审计。Cloudflare NOT REQUIRED，首入口Tailscale。正式C和艾诺科恢复分别待批准。

下一步先评审同桥围栏最小修复及真实探测/回滚验证；模块/sysctl/主机规则修改另批。必要门禁未通过，不提交正式维护窗口建议。

最终工程复检：源码checkpoint 8ac81ac13611efadd57c106f0d0303d2b78071dc，文档基线修正cf681f7bc9e50aaa475aec7b1f3b4d8f08b796b2；后者源码守卫PASS（13页面/68能力/0 UI变化），回归191/191，离线70/70、归档3个Git blob逐一相同、diff PASS。首轮STATE_BASELINE_DRIFT已保留。随后仅追加结果，不重新宣称实机围栏通过。[Issue189评论](https://github.com/clearisok/zhixu-erp/issues/189#issuecomment-7398238901)已送达核实；分支未push。
