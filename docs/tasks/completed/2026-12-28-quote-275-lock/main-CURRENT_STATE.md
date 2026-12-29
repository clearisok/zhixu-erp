# 织序 Next · 开票需求与内网只读

2026-12-28 · main **a2f720e6f11da8bb74132895834deb0e66b1317f** · [#286 v2 与验证](tasks/active/issue286-invoice-plan.md) · [#284 v1](tasks/active/issue284-next-intranet.md) · [原开票状态](tasks/completed/2026-12-28-287-integration/CURRENT_STATE-286.md) · [原内网状态](tasks/completed/2026-12-28-287-integration/CURRENT_STATE-284.md)

开票需求按报关项上限分摊，核平先看供应商分票清单，试算确认后可复制或打印。仅获授权的系统管理员可改规则。内网模式保留个人读取与本地核算，暂停上游上传和草稿，保留队列、历史及回执。收票对账和独立助手的口径不变。

本次只整合代码。正式运行、交接及观察以 [#284](https://github.com/clearisok/zhixu-erp/issues/284) 的证据为准。禁止回退旧公网。开票上线前须另核 0080、列权限、版本和配对备份适用范围。业务侧仍须核实结算依据、历史额度及实票。
