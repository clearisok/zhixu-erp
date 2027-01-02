# 织序 Next · 逐单物料同步

2027-01-02 · main **c92caff17308eacd328d8a5668bdfb2b5a6ab998** · #354 [逐单物料拆分合并与局部待核](tasks/active/issue354-material-reconciliation.md) · [授权](https://github.com/clearisok/zhixu-erp/issues/354#issuecomment-8299816167) · [前版记录](tasks/completed/2027-01-02-before-354/CURRENT_STATE.md)

[国内领料补采](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8299332199)及其[首轮核对](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8299552508)已完成。保留 [#343 登录](tasks/active/issue342-login.md)、[#346 时区](features/NEXT_EDGE.md#346--上传服务的上海时区)和 [#340 附件保护](tasks/active/issue326-batch-review.md)。

本轮只调整 Next 逐单申购变更。能证明的拆合采用新明细，未能确认的物料保留旧值并单独待核，不阻塞同单其他行。多对多变更仍需核对。没有界面改版或数据迁移。

工程、发布、同步和业务验收进度分别查看 [#354](https://github.com/clearisok/zhixu-erp/issues/354)。用户验收前保留需求。
