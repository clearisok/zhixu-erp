# 织序 Next · 逐单物料同步

2027-01-02 · main **c92caff17308eacd328d8a5668bdfb2b5a6ab998** · #354 [逐单物料拆分合并与局部待核](tasks/active/issue354-material-reconciliation.md) · [授权](https://github.com/clearisok/zhixu-erp/issues/354#issuecomment-8299816167) · [前版记录](tasks/completed/2027-01-02-before-354/AI_HANDOFF.md)

[国内领料补采](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8299332199)及其[首轮核对](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8299552508)已完成。保留 [#343 登录](tasks/active/issue342-login.md)、[#346 时区](features/NEXT_EDGE.md#346--上传服务的上海时区)和 [#340 附件保护](tasks/active/issue326-batch-review.md)。

本轮只调整 Next 逐单申购变更。能证明的拆合采用新明细，未能确认的物料保留旧值并单独待核，不阻塞同单其他行。多对多变更仍需核对。没有界面改版或数据迁移。

分支 `feat/module-354`。逐单读取和接收验证共用规则，保持 Next 各端配置。发布前核验完整 CI、三端版本及备份，下一批真实回执须单独核对。

[实现与测试](https://github.com/clearisok/zhixu-erp/commit/758dace798f9f7d7a9d59a3fb45bd00ddb41c4f7)。从上述基线复验发布清单、Next 构建和回归。以 [#354](https://github.com/clearisok/zhixu-erp/issues/354) 的最终测试和部署回执为准。

基线测试读取历史文档时达到单批 64 MiB 限制。仅调整测试输入分组，保留全部 930 条证据、原读取上限和每条摘要断言。发布检查通过，192 项回归通过。构建后另跑物料追踪、跟进和变更页面集成检查 26 项通过。
