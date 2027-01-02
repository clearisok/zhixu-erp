# R16 生产排单 · feat/module-334

2027-01-02 · main **4ecbfdbb3f5131225794f95832bf8d9ac76d48d9** · [#334 v16 整合授权](https://github.com/clearisok/zhixu-erp/issues/334#issuecomment-8298443594) · [PR #336](https://github.com/clearisok/zhixu-erp/pull/336) · [验证](tasks/active/issue334-production-board.md)

保留排单交付 c3174ee1 与主线全部改动。原任务工作树干净后执行同步。0084 已被主线工具箱使用，未发布的排单迁移顺延至 0085。整合提交 894f36f5。确认下线按本段实产结束，仅暂停返排。看板复用原请求核对机制，保留原零排量记录。严禁将本次授权用作正式库、合并或部署许可。

已同步 [#343 登录首屏与手册](tasks/active/issue342-login.md)。保留未登录直达登录页、工作台与版本角标的身份保护、手册及配图会话校验。排单逻辑仍为 abbd1234。前一轮 f0db486f 的三项远端检查均通过，新基线需独立复核。

[同步前排单](tasks/completed/2027-01-02-336-sync-343/336-AI_HANDOFF.md) · [同步前主线](tasks/completed/2027-01-02-336-sync-343/main-AI_HANDOFF.md)

6dcab9bc 已保留两侧代码并通过隔离回归。验证脚本按批读取冻结记录，导航测试核对 R16 生产组与月度入口。最终远端结果只认 #336 当前 HEAD。
