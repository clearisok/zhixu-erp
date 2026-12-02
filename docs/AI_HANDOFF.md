# 当前：统一工程基线整合，等待 PR 审查

2026-12-02；本次远端 main 精确基线 **118b7fa99763ca9af4ae0817bda2c094a3176f09**，公开 Staging 构建 **459005ad4a7a1be2297fbf2b9fddfaea3443de34**。独立分支 `chore/engineering-baseline-unification` 从 main/clean 建立；普通 merge 保留双方完整祖先。原 66 个 worktree 和三处 dirty 修改保全；未开发 A。

用户在本会话明确批准方案 B 的代码整合、测试、推送及创建指向 main 的 PR，禁止合并 PR、部署、实库 migration、Worker 恢复或清理。[任务、64 个提交、冲突处理及完整测试证据](tasks/active/engineering-baseline-unification-20261202.md)。本地工程已通过：root1044、release191、存储/同步/附件91、订单/物料真实Chrome43、附件两宽3、Supervisor19、备份Linux11及两种压缩实际合成恢复；Typecheck/Lint/两种build与40路径精确118b守卫通过。各套有重叠，不相加；不代表真实业务验收或Hosted CI已通过。

PR178 已进入双方祖先；PR184 已进 main，本候选保留其附件明确拒绝/未知结果区分。Staging 的 PR172/173/176、存储 v2、0061–0067、物料反馈/重读及 UI 整改完整进入本次审查提案，原 PR 状态不变。合并源概要[逐字归档](tasks/completed/2026-12-02-before-engineering-baseline)。Issue174 本地536eeaf0的4个收尾文档提交、部署后35fbcc76及PR184发布记录bd8e99ef未被本次冒充已合入；原分支保持。

公开 build-info 仍是459；另一个任务bd8e99ef记录 Worker stopped/RECOVERY_BLOCKED、selected_source_invalid，最后心跳为2026-11-30。该记录不是本轮实机复核；本任务未连接实库或恢复。自动清理配置未操作，不能用应用健康代替Worker健康。原备份/fault/旧库与全部业务数据保留。

两个可靠checkpoint：真实双父merge191018227253b059dc7ef802dbca5a2cea86b51e，嵌套历史见证最小修复及完整断言34f5c34932194b74acfad0b5ef18bebf50163b61；其后仅文档/证据绑定，已验证产品blob相同。728条历史及前向证据保留；没有删除或改写原722条证据。

产品候选852a2d5f038a0f12d917ed31528e1508208fd684精确HEAD的Server build及实际118b发布守卫均已PASS。安全交付工具已实际尝试一次push（pushes=1），Git读和push均exit128/uncertain_transport；工具状态LOCAL_PASS_REMOTE_UNVERIFIED、NETWORK_DEGRADED。独立GitHub connector读取同名分支返回422 No commit found。远端分支及PR尚未建立，不能记REMOTE DELIVERY PASS，不能启动Hosted CI或宣称已评审。

下一步由用户在正常PowerShell运行最后回复中的一条精确SHA安全恢复命令；本提交仅追加真实交付阻塞事实，产品blob不变。禁止助手在本轮自动反复push、改认证/共享网络配置或使用文件API重建提交。成功后先核实精确远端HEAD及同分支已有PR，再创建唯一Draft PR。最终基线M须用户批准该PR并普通合并到main后才能确定。未经后续批准不开始v2.1 A、不合并、不部署。
