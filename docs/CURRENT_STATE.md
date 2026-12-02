# 当前：统一工程基线候选，尚未合并或部署

2026-12-02；实际 main 基线 **118b7fa99763ca9af4ae0817bda2c094a3176f09**，实际 Staging 公开构建 **459005ad4a7a1be2297fbf2b9fddfaea3443de34**。用户已批准方案B的工程整合与PR交付，未批准本PR合并、部署、A开发或任何线上操作。[任务及结果](tasks/active/engineering-baseline-unification-20261202.md)。

独立 `chore/engineering-baseline-unification` 从main/clean创建，正常merge实际Staging SHA，保留main独有4个、Staging独有64个提交及双方完整历史。不使用squash/rebase/cherry-pick；原66工作树及dirty内容保留。候选保留PR178工作台、Staging物料错误/重读/不回退提示、存储v2、共享正文/版本复用、0061–0067、来源证据/日志、Worker及备份恢复；同时保留PR184附件PRJ兼容、明确拒绝与未知结果和草稿保护。5个冲突逐项融合，不整文件选边。

PR172/173/176相关代码尚未正式进入main；本次是其进入main的统一评审提案，三PR保持Open/Draft，Issue174保持Open。PR184已合并的状态未操作。历史测试/截图/部署保留原日期与source SHA，不当作本候选验证。旧双侧摘要[逐字保留](tasks/completed/2026-12-02-before-engineering-baseline)。

本地工程：root1044/1044、release191/191、存储/同步/附件组合91/91、订单/物料真实Chrome43/43、1440/390附件专项3/3、Supervisor19/19、备份Linux11/11均通过；默认/zstd合成归档3表1111行完整恢复相等、截断拒绝。Typecheck、完整Lint、server:build、显式Server前端build及实际main118b的40路径发布守卫通过。SQL0061–0067原始/工作文件SHA256、原迁移执行器、双方祖先、原66工作树/3处dirty哈希均一致。root与release等有重叠，不虚构独立总数。

真实merge19101822、工程守卫修复34f5c349；后续仅文档/前向证据绑定。现有守卫补齐真实两次main导入的新文档历史校验，仍验证每层实际父提交/源清单/旧blob和全部原限制；没有降门禁。最终远端SHA、唯一PR和Hosted CI须读取真实GitHub，不把本地PASS当远端送达或审查通过。

运行边界：本轮只重读公开build-info，没有操作Staging数据库、配置、Worker或Production。其他任务最新已提交记录bd8e99ef说明来源selected_source_invalid暂停/Worker停止，未在本轮实机核验。来源暂停恢复与后续部署是独立门禁，不因Git整合解除。没有执行migration或清理，没有更改storage_cleanup_enabled，没有创建0068。

最终基线M尚不存在；须本候选通过审查、用户批准并普通merge后生成。未来A从该精确main M独立分支，A PR指向main，经另行授权先在Staging验收；本轮不开始A。

**REMOTE PENDING（本地工程PASS）**：852a2d5f的最终构建及精确main守卫通过后，官方安全工具实际单次push失败，Git读/push传输exit128，LOCAL_PASS_REMOTE_UNVERIFIED/NETWORK_DEGRADED；独立GitHub查同名分支422未找到。未创建PR、未启动新PR CI，原因只确认Git通道传输失败，TLS/代理/客户端具体根因未确定。当前文档收口只保留现场和用户一次性恢复路径，不再自动重push。下一步用户在正常PowerShell执行精确HEAD恢复命令，之后核实远端并建立唯一Draft PR。
