# 织序 Next · 艾诺科合同与整票到厂 · #224 v2

2026-12-23 · main **d7a5c6855aee39770a436ed5ed7739ee939a1948** · [执行与演练](tasks/active/issue224-next.md) · [此前状态](tasks/completed/2026-12-23-before-224/CURRENT_STATE.md)

[Junto Next](https://next.weaveops.top/transit) 应用和物料进程运行 **47fc626e1d6e3cdd009607ccec954e841337ed68**。分支 feat/224-next-direct-ainuoke，承接 #223。原站、Cargo-GPS、个人账号服务和旧队列未切换。独立手工台账、用户授权与原始记录保留。合并和用户业务验收待确认。

后续增量 19fafa67 已在工程中设置空运 6 个自然日。报关资料主表的只读试算及待确认项见 [#224 v3](https://github.com/clearisok/zhixu-erp/issues/224#issuecomment-7997186362)。当前运行版本未包含此增量。

指定采集账号的双读销售目录持续接入正式建档。物料和报关匹配由同一受限会话读取。发票主号按最晚预计日整票判断，严格早于 2026-12-17 的统一按预计日补录。原 [U2](tasks/active/issue214-u2-20261223.md) 入口在「物料追踪 → 申购核对」，保留人员与交期限制。

上线前备份、隔离恢复、HTTP 与桌面手机验证通过。首次接入后的旧订单及关联表原记录逐行比对一致。无法归票、跨主号或时效未知的单据须核实。原物料采购单位、厂供替代关系、上游明文链路、报表上限与历史文件增长仍需关注。排单和规则保留 Next 既有归档。
