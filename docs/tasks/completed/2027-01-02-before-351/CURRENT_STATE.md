# 织序 Next · 登录首屏与手册

2027-01-02 · main **afecb4a7e952dbd6e615905f055862c541fbae02** · [PR #343](https://github.com/clearisok/zhixu-erp/pull/343) · [同步授权](https://github.com/clearisok/zhixu-erp/issues/342#issuecomment-8298009966) · [#342 登录首屏与手册](../../../tasks/active/issue342-login.md) · [登录规则](../../../features/SERVER_LOGIN.md)

未登录访问 Junto Next 根网址时直达登录页。业务页面在确认身份之前不显示工作台、导航和版本角标。登录页已去掉操作指导。桌面和手机端登录后仍可查看手册，Next 服务也会核对直接访问手册和图片的会话。

主线已含 [#344 国内领料补采](../../../tasks/active/issue309-domestic.md)和 [#340 合同附件防重](../../../tasks/active/issue326-batch-review.md)。补采默认关闭，失败时保留可信原出运，未证实明细继续待核。合同已有附件或清单不明时禁止重传。保留 #339 导航保护、#313 国内领料和 [#257 报价及月度核对](../../../tasks/active/issue257-main.md)。

新主线的[隔离复测](../../../tasks/active/issue342-login.md)通过，未启用补采或访问真实业务数据。#343 未合入主线、未部署，待用户验收。旧缓存和已下载的手册无法从网站收回。既有发布及补采记录见下方主线快照。

[同步前的主线](../../../tasks/completed/2027-01-02-343-sync-344/main-CURRENT_STATE.md) · [同步前的修复分支](../../../tasks/completed/2027-01-02-343-sync-344/343-CURRENT_STATE.md)
