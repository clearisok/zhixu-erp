# 当前：统一工程基线候选，尚未合并或部署

2026-12-02；实际 main 基线 **118b7fa99763ca9af4ae0817bda2c094a3176f09**，实际 Staging 公开构建 **459005ad4a7a1be2297fbf2b9fddfaea3443de34**。用户已批准方案B的工程整合与PR交付，未批准本PR合并、部署、A开发或任何线上操作。[任务及结果](tasks/active/engineering-baseline-unification-20261202.md)。

独立 `chore/engineering-baseline-unification` 从main/clean创建，正常merge实际Staging SHA，保留main独有4个、Staging独有64个提交及双方完整历史。不使用squash/rebase/cherry-pick；原66工作树及dirty内容保留。候选保留PR178工作台、Staging物料错误/重读/不回退提示、存储v2、共享正文/版本复用、0061–0067、来源证据/日志、Worker及备份恢复；同时保留PR184附件PRJ兼容、明确拒绝与未知结果和草稿保护。5个冲突逐项融合，不整文件选边。

PR172/173/176相关代码尚未正式进入main；本次是其进入main的统一评审提案，三PR保持Open/Draft，Issue174保持Open。历史测试/截图/部署保留原日期与source SHA，不当作本候选验证。当前工程测试结果见任务；此摘要不预写PASS。旧双侧摘要[逐字保留](tasks/completed/2026-12-02-before-engineering-baseline)。

运行边界：本轮只重读公开build-info，没有操作Staging数据库、配置、Worker或Production。其他任务最新已提交记录bd8e99ef说明来源selected_source_invalid暂停/Worker停止，未在本轮实机核验。来源暂停恢复与后续部署是独立门禁，不因Git整合解除。没有执行migration或清理，没有更改storage_cleanup_enabled，没有创建0068。

最终基线M尚不存在；须本候选通过审查、用户批准并普通merge后生成。未来A从该精确main M独立分支，A PR指向main，经另行授权先在Staging验收；本轮不开始A。
