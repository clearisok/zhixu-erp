# 当前：统一工程基线整合，等待 PR 审查

2026-12-02；本次远端 main 精确基线 **118b7fa99763ca9af4ae0817bda2c094a3176f09**，公开 Staging 构建 **459005ad4a7a1be2297fbf2b9fddfaea3443de34**。独立分支 `chore/engineering-baseline-unification` 从 main/clean 建立；普通 merge 保留双方完整祖先。原 66 个 worktree 和三处 dirty 修改保全；未开发 A。

用户在本会话明确批准方案 B 的代码整合、测试、推送及创建指向 main 的 PR，禁止合并 PR、部署、实库 migration、Worker 恢复或清理。[任务、64 个提交、冲突处理及测试证据](tasks/active/engineering-baseline-unification-20261202.md)。当前候选尚未验收，后续结果前向补充，不能沿用历史 CI 宣称本候选通过。

PR178 已进入双方祖先；PR184 已进 main，本候选保留其附件明确拒绝/未知结果区分。Staging 的 PR172/173/176、存储 v2、0061–0067、物料反馈/重读及 UI 整改完整进入本次审查提案，原 PR 状态不变。合并源概要[逐字归档](tasks/completed/2026-12-02-before-engineering-baseline)。Issue174 本地536eeaf0的4个收尾文档提交、部署后35fbcc76及PR184发布记录bd8e99ef未被本次冒充已合入；原分支保持。

公开 build-info 仍是459；另一个任务bd8e99ef记录 Worker stopped/RECOVERY_BLOCKED、selected_source_invalid，最后心跳为2026-11-30。该记录不是本轮实机复核；本任务未连接实库或恢复。自动清理配置未操作，不能用应用健康代替Worker健康。原备份/fault/旧库与全部业务数据保留。

下一步：仅完成本候选隔离工程验证、证据冻结、代码审查和独立PR；最终基线M须用户批准并普通合并到main后才能确定。未经后续批准不开始v2.1 A、不部署。
