# Junto阶段B当前恢复点

2026-12-03 17:48；main **ab855176ee8721ed7e3e049a69850866b9be9269**，PR190三CI通过后已普通合并。独立分支`chore/junto-staging-rehearsal`；阶段开始main/clean，第一检查点d689e834；旧worktree未改。[阶段B结果](tasks/active/junto-stage-b-20261203.md)、[中间检查点原件](tasks/completed/2026-12-03-before-junto-stage-b-acceptance)。

阶段B恢复及实机演练已完成：新配对20261203T084749Z-79434948，147表/643单/9报价/16原附件；60文件异机hash一致。主库及独立重复恢复库均147表/5序列、完整角色ACL/函数/触发器/约束/索引一致；66项migration含0061–0067，Git blob/冻结镜像/ledger一致，没有执行migration。

Junto五服务healthy，唯一发布口为Tailscale HTTPS 18443。应用复用190e业务镜像，运维源码main ab855。真实浏览器12核心API/3订单物料API/8页面、16原附件登录下载hash、桌面/手机合成PRJ全链通过。新增2演练报价/6附件只在Junto，不能作为正式切换数据源。坏PNG与未启用出运来源仍为已知源端同样限制，未改原件或扩展来源启用。

不要重跑restore-r2-continuation.py等恢复脚本：已结束，原脚本不是可重复初始化工具；最终成功回执及失败现场保留。用户现已独立配置NOPASSWD，sudo -n UID0/Docker ps/systemctl三项通过，本任务没有写sudoers。

源端仍唯一正式writer且五服务healthy；新旧均selected_source_invalid/排队5/running0/unknown0/无租约/cleanup=false，Junto无Worker。下一步阶段C另批新一致配对、全量恢复到新正式目标及单writer切换；不操作Production/DNS/Tunnel，不删除旧库/备份/fault，不恢复同步。

交付：本阶段首次安全push发生传输失败，NETWORK_DEGRADED，独立API查分支404；不重试push。保存本地最终commit/测试，远端文档交付待核实，不创建未送达PR。Issue189可追加脱敏实测；不改Issue174/PR176。具体本地commit与测试以最终交付报告及git为准。
