# Next 内网采集与来源连续性

[需求与 v1 方案](https://github.com/clearisok/zhixu-erp/issues/284#issuecomment-8144870473) · [批准](https://github.com/clearisok/zhixu-erp/issues/284#issuecomment-8145205985) · [原有分通道调度](../tasks/active/issue236-next-material-recovery.md)

## 身份与边界

公共采集沿用原安装、sourceKey、逻辑指纹、筛选范围、发布绑定和历史。对内网物理地址与 NFKC 用户名独立计算指纹。离线保管的签名密钥只签经公司核验的授权清单，不在服务内生成。核验版和正式版各有独立摘要和阶段，正式版另要求比对证据。每端从受保护的部署配置独立固定授权公钥、清单摘要、安装绑定和代次，不采信网络请求携带的信任锚。租户、组织、主体、权限和授权材料仅留摘要，来源原件受限保存。目录返回的权限字段逐行核对，字段缺失不能代替公司证明。授权撤销时先禁用发放和出站，保留待确认记录。

[Node 授权校验](../../server/ainuoke-source/edge-policy.ts)签名覆盖全部字段。普通配置 JSON 无法开启新传输例外。采集契约仍检查真实物理指纹，仅在 [Next 直采](../../server/ainuoke-source/material-trial.ts) 按已验证的逻辑身份接续原范围。旧 D109 不覆盖新地址。原版部署不启用任何新入口。

[Python 最后一跳](../../tools/ainuoke-bridge/ainuoke_bridge/edge_guard.py)在每次请求前检查固定来源、操作、账号隔离、租约及剩余时间。受控验证在磁盘预占不可重用的尝试名额，第一次尝试之前固定起始时间，失败也计费。所有窗口共用同一目录。登录最多 2 次，目录 56 次，明细 8 次，成本 8 次，合计 74 次，限 15 分钟。不得清除目录重置预算。日常公共调度和本人操作不消耗验证额度，禁止借用日常任务增做验证。

## 工程记录

- 2026-12-28，基线 4871ecec678c479374ebb7461e16a636ed0c9265，分支 feat/module-284，起始干净。来源策略、试用筛选和临时 PostgreSQL 目录测试 16/16，Python Bridge 264/264，server:build、typecheck 和变更 TS 的 ESLint 通过。仅合成数据，无生产登录、发布或真实业务验收。
