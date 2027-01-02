# 织序 Next · 报价、月度核对与国内领料

2027-01-02 · main **d334ec21b696549e4a06029c2f35fe69276913aa** · [PR #257](https://github.com/clearisok/zhixu-erp/pull/257) · [整合授权](https://github.com/clearisok/zhixu-erp/issues/254#issuecomment-8285048773) · [七项核对](../../../tasks/active/issue257-main.md) · [#313 同批交付](../../../tasks/active/issue309-domestic.md)

报价在现行价格工作台区分加成前成本、含加成估算来源与方案目标价，沿用默认修订和逐方案内估。保留原图与保存状态、模板提交保护、逐项确认价及材料规格对比。关账中心与生产排单只读查询月度价格和车间登记，不调价、不关账、不计算工资。#249 已发布的导航与台账功能不重复交付。

主线已含 #339 侧栏切换、#313 国内领料与跨日冲销校验。补采默认关闭，未证实的出库继续待核。保留分项权限、成衣需求、原出库与成本。上次 Next 应用版本为 d53734b2cf7525d6cdc9068258cfd668f0af7c38。

两项各自 CI 通过并合入后统一发布 Next。[#309 v1 另行授权](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8284041494) 在读取端、接收端和公共采集端升级后协调启用只读补采、完整同步和样本核对。不得新建采集账号、改变预算或写权限。业务验收待用户确认。

[上次主线](../../../tasks/completed/2027-01-02-257-main/CURRENT_STATE.md) · [原分支](../../../tasks/completed/2027-01-02-257-pr/CURRENT_STATE.md)
