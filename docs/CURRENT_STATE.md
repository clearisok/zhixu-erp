# 织序 Next · 开票需求

2026-12-28 · main **1ef60e2b6fca468e78c80ac172d0c89aac73b4b4** · [#286 v1 与验证](tasks/active/issue286-invoice-plan.md) · [前次状态](tasks/completed/2026-12-28-before-286/CURRENT_STATE.md)

[工具箱 v3 已部署记录](https://github.com/clearisok/zhixu-erp/issues/279#issuecomment-8145837362)对应上述主线。开票需求本机候选增加按报关项上限分摊、确认与仅系统管理员可写的规则设置。原表已在隔离环境核平，候选仍须人工复核结算依据、历史额度和实票。

本轮未操作正式数据库、合并或部署。上线前须另核 0080 迁移顺序、列权限和网页与私有服务的版本。收票对账、独立助手和历史队列不变。规则调整后开票前后口径可能不同。
