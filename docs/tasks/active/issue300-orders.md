# 订单中心分批核对

2026-12-29 · main **a0ca346c84418e0a444461283f17dd93f3e1c1e3** · [#300 v1](https://github.com/clearisok/zhixu-erp/issues/300) · `feat/module-300`

[开发范围](https://github.com/clearisok/zhixu-erp/issues/300#issuecomment-8180411061)及[发布决定](https://github.com/clearisok/zhixu-erp/issues/300#issuecomment-8180775905)分别核对。

1. 核对站点、签名授权、租约、未决回执、业务锁及容量。保留数据库、附件、配置、制品、接收目录与发送端加密状态。在隔离副本恢复、比对、验证回切。切换前重查差异和在途状态。
2. 接收端和应用先启用 `WEAVEOPS_NEXT_ORDER_DETAILS=1`，接收版本用 `NEXT_RECEIVER_REVISION`。公共采集端单独用 `NEXT_PUBLIC_COLLECTOR_REVISION` 和相同开关。固定个人与成本版本，保留原安装、游标和历史。旧公网及直连进程保持禁用。
3. 仅公共端读取私有 `order-plan.json`，原始字节 SHA-256 须等于 `WEAVEOPS_NEXT_ORDER_PLAN_SHA256`。version 为 1，binding 为现有站点绑定，priority 和 verify 为非空去重数组，每项取规范化来源 ID 与合同号组成的 JSON 数组摘要。前者是后者的子集。文件属主为服务账户，模式 0600。
4. 首批一单，以后每批最多 25 单、详情 16 MiB，90 秒后不开始新合同。共享现有有效会话，禁止另行续登。目录身份冲突或授权异常停止，已知单份数据问题独立保留。保护既有版本、默认与人工交期、归属及来源证据。不写旧队列和上游。
5. 将数据库 `AinuokeCatalogRun` 的 `next_order_details_v1` 回执与清单逐项对账。核对 identity、phase、requestId、结果、缺码标记、数量与最新镜像。保留或来源缺失的项单列。确认阶段覆盖及差异后原子写私有 `order-phase.json`，字段 plan 为清单摘要，after 为该阶段终批请求 UUID，phase 依次为 verify、automatic。每阶段独立确认，缺席合同等待同一身份恢复。
6. 自动周期使用目录合同日、交期和原北京时间分档函数。新单立即进入候选，失败仅记本周期尝试。人工计划留在 Next，采集端不读取站内人工日期。实际运行受串行读取、物料运费窗口、租约和传输限制。单独观察订单事务及各原通道。

中断先恢复原待传包，再检查周期文件。禁止重置游标或清理备份。完整消费后重启可从原目录恢复进度。回切先停公共采集，保全回执和待处理包，排空后关闭增量开关并回切兼容构件。禁止用演练库覆盖正式数据。
