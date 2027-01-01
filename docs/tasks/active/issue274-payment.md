# #274 · 已有货款目标的单笔观察 v1

2026-12-28 · [授权记录](https://github.com/clearisok/zhixu-erp/issues/274#issuecomment-8136486603) · [适用规则](../../features/AINUOKE_PAYMENT_REQUESTS.md) · `fix/ainuoke-p1-payment-274`。

#273 的 A02a、A01 与联合回归后，从干净的远端 main `8e18ae7e0fdfe1e87b6cefe385843f1b0d7e5e0e` 独立开始，初始 HEAD 同基线。未叠加 #273 的业务代码。两份变更共用同一基线摘要和旧状态归档。

## 修复与边界

[单笔准备、发布、读取](../../../server/ainuoke-source/payment-request-store.ts)原先均取全量可信绑定再找订单。原实现对已经启用的目标，在 1,001 笔合成绑定下复现 `source_order_limit`。现在把已校验的有效订单 ID 传给已有 `boundOrders`。同一目标所有可信关联仍需通过检查，发布保留锁后重查、上下文校验、观测时效与代次比较。未增加浏览器写入口，未改数据表、审批、启停条件、权限、银行付款推断或计价。旧快照和历史版本无需重建。异常历史不自动补采。

## 隔离验收

只使用自建临时 PostgreSQL、合成合同和本地测试会话。大数据预装仅在测试事务优化查询计划，数据库约束照常执行。未接生产库、银行、业务账号或实际来源，未启用实际目标。

- [存储与读取](../../../server/integration/ainuoke-payment-request-store.integration.test.ts) 21 项通过。已启用目标进入 1,001 笔场景，七角色读取、两页 127 行、精确小数、过期、停用、撤权、加工单及改归属均按原规则。重发只有一份快照，不同结果争用旧代次只有一个获准。
- [双目标采集](../../../server/integration/ainuoke-payment-collection.integration.test.ts) 23 项通过。已发布后增长至 1,001 笔并使无关目标身份过期，原观察、审核范围摘要保持一致。两份指定合同均能进入第二代，无关目标没有新快照。
- [操作员](../../../server/integration/ainuoke-payment-operator.integration.test.ts) 22 项通过。新启用仍需全量核验，超量拒绝，原有双目标可受控停止。快照 25 项、客户端 27 项、来源观察 13 项、合同验证 17 项及报表验证 46 项通过。macOS 跳过 3 项 Windows 专属包装器。部分离线用例要求 `python`，已在临时工具目录指向本机 Python 3 后重跑。
- 类型检查、ESLint 及默认构建通过。提交后的精确源码构建、面板与最终检查见[本 Issue](https://github.com/clearisok/zhixu-erp/issues/274)。本记录不表示人工业务验收、合并或部署。
- 项目默认 1,142 项、发布基线套件 192 项和按 main 完整 SHA 的基线检查通过。套件统计有交集。
