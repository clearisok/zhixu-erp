# 织序 Next · 当前状态

2026-12-24 · main **24e2190c860a8686ef065b9d6a421c5fc7166a7d** · [Next V5 部署核对](tasks/active/issue226-demand.md#v5-部署核对) · [个人艾诺科账号发布实测](tasks/active/issue221-personal-ainuoke-20261223.md#junto-next-发布实测) · [V5 评审时状态](tasks/completed/2026-12-24-before-222-records/CURRENT_STATE.md)

[PR #228](https://github.com/clearisok/zhixu-erp/pull/228) 已合并。12 月 24 日 21:27 部署时，Junto Next 网页为 96565b5b，独立物料采集为 bb442f27，个人连接为 22a283be。已完成备份、隔离升级、兼容回退演练及发布核对。后续操作前须复核现场，保留 0071 及新增历史记录。

- [物料需求确认 #226](tasks/active/issue226-demand.md) 按 [D226-V5](DECISION_LOG.md) 保存人工选择。申购依据变更后保留原值并提示复核。两项已核实的历史采购量只匹配原物料。跨合同、不同完整款号不联动，无法换算的物料保留原行。艾诺科直采保持只读，保留原核对入口。
- [个人艾诺科账号 #221](features/AINUOKE_API_SYNC.md) 已随 [#227](https://github.com/clearisok/zhixu-erp/pull/227) 进入 main。个人服务仅管理本人的连接，无固定八小时期限。上游仍有 HTTP 明文及席位风险。上传助手独立运行，未共享令牌。

两项业务验收均待用户确认。个人连接的[本人验收步骤](tasks/active/issue221-personal-ainuoke-20261223.md#本人业务验收)单独列出，未用真实员工凭据试登。
