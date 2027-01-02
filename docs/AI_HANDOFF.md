# R16 生产排单 · feat/module-334

2027-01-02 · main **c92caff17308eacd328d8a5668bdfb2b5a6ab998** · [#334 v16 整合授权](https://github.com/clearisok/zhixu-erp/issues/334#issuecomment-8298443594) · [PR #336](https://github.com/clearisok/zhixu-erp/pull/336) · [验证](tasks/active/issue334-production-board.md)

保留排单交付 c3174ee1 与主线全部改动。原任务工作树干净后执行同步。0084 已被主线工具箱使用，未发布的排单迁移顺延至 0085。整合提交 894f36f5。确认下线按本段实产结束，仅暂停返排。看板复用原请求核对机制，保留原零排量记录。严禁将本次授权用作正式库、合并或部署许可。

已同步 [#343 登录首屏与手册](tasks/active/issue342-login.md)。保留未登录直达登录页、工作台与版本角标的身份保护、手册及配图会话校验。排单逻辑仍为 abbd1234。同步 [#347 上传时区修订](features/NEXT_EDGE.md#346--上传服务的上海时区)，保留附件检查和本人重新确认。本次没有上传、操作生产服务或修改正式库。

[同步前排单](tasks/completed/2027-01-02-336-sync-347/336-AI_HANDOFF.md) · [同步前主线](tasks/completed/2027-01-02-336-sync-347/main-AI_HANDOFF.md)

904809e8 已同步主线 c92caff1，本机全量、发布、Chrome 和合同上传离线验证均通过。仅核对 PR #336 当前提交的远端结果，等待用户决定。
