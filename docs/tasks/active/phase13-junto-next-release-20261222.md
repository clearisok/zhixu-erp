# 第十三阶段 · Junto Next 首次应用升级

2026-12-22 · [#203 方案 v1](https://github.com/clearisok/zhixu-erp/issues/203) · [本轮授权](https://github.com/clearisok/zhixu-erp/issues/203#issuecomment-7944220876) · [首次发布](junto-next-20261222.md) · [三批验收](phase12-abc-acceptance-20261222.md)

Codex 转录用户决定，来自本次 WeaveOps 会话。

> 按照你的规划，继续第十三阶段，完成备份和上线前核验后，将最新版 WeaveOps 部署到 Junto 的 next.weaveops.top，保留所有现有数据和开发成果，完成上线后的联合测试，暂不恢复自动同步。

## 版本与发布范围

- 从已 fetch 核实的 main `bcf9ae2bf93a687bf4f8dfd49ea255994eb2c076` 创建 `chore/phase13-junto-next-release`，初始工作树干净。原始报价工作区的未跟踪请求文档独立保留。任务分支只记录交付，应用取自 [#208](https://github.com/clearisok/zhixu-erp/pull/208) 合并后的 main。
- 升级前，公网 build-info、Compose 配置及容器挂载均指向 `9878ac13f21b6dba1d15adae23ffb76afd1d23ec`。与新版对照，数据库、依赖锁、站点入口、运维配置和迁移脚本无差异。未运行首次初始化或迁移。此次包含 [#205](https://github.com/clearisok/zhixu-erp/pull/205)、[#206](https://github.com/clearisok/zhixu-erp/pull/206)、[#207](https://github.com/clearisok/zhixu-erp/pull/207)。
- 在干净 main 文件树执行 [Junto 构建](../../../ops/junto-next/build.sh)。构建标识 weaveops-next-junto-v5，版本看 gitCommit。731 个文件在主机逐一通过 SHA-256 校验，包摘要 `260f0dc1a452779623dfb99dc04c58058ce01127bc4cb3bb4370afdce665ff25`。复跑第十二阶段 Next 联合测试 62/62 和 Junto 与迁移证据 9/9，均无跳过。

## 备份与隔离恢复

1. 使用当前 Next 实例，确认目标目录、数据库容器、Unix socket、集群校验和、69 条迁移记录至版本 70、索引约束、角色及在用账号的有效角色关联。保留历史启用标记和 5 条排队记录。Next 仅 app 和 db，现场未运行采集 Worker。旧控制标记不能用作调度进程的证明。
2. 北京时间 16:55:11，使用 PostgreSQL 16.15 可重复读只读事务导出快照，pg_dump 使用同一快照。配对备份全局角色、数据库、站点状态和附件，另存原站点运行配置。所有 50 个可用原件按 ID、长度及摘要与引用逐一匹配，3 个状态文件前后一致。首轮只读脚本遇到多行 JSON 后停止，确认空目录后改用单行 JSONB。最终清单摘要 `eb6022192b63e2a50c693a1b66017c93a33b5a5b553883f88fd15b2745da9fe1`，通过复核。备份、私有明细和恢复环境只留在 Junto 的独立受限目录，未带回业务原件、口令或会话。
3. 在同机独立空目录和禁网容器初始化演练集群。恢复角色和数据库，独立复制附件与状态。逐表按行构造规范化内容摘要，再按摘要排序聚合，核对 159 张表和 8 个序列的值与调用状态。演练库及切换前在线库与备份的差异均为 0。未在现用库运行恢复操作。
4. 完成比对后仅在演练库创建临时测试身份。新版从演练副本使用正式会话路径登录，核对权限、跨来源拒绝、登出失效与无权限身份 5 项拒绝。13 页共 643 笔订单无重复，23 份报价逐份读取，50 个原件下载并复核全部 33,869,558 字节。核对 A→B→A 成交版本和采购台账归属、GPS 发票与分配 ID、291 笔匹配合同的全部物料、224 个出运分组、排单和两种来源时间。同步审计只发 GET。
