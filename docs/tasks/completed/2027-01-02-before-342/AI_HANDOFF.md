# 织序 Next · 报价、月度核对与国内领料

2027-01-02 · main **d334ec21b696549e4a06029c2f35fe69276913aa** · [PR #257](https://github.com/clearisok/zhixu-erp/pull/257) · [整合授权](https://github.com/clearisok/zhixu-erp/issues/254#issuecomment-8285048773) · [七项核对](../../../tasks/active/issue257-main.md) · [#313 同批交付](../../../tasks/active/issue309-domestic.md)

本轮从干净的 `feat/next-ideas-v1-review` · `8712ca2e9e5b92742db700ae4c7729d1aa35e226` 继续，合入 #313 后的主线。保留 #316 成本版本与单件差额、分项权限、#339 侧栏离开保护、上传队列和草稿续存。复测月度核对与报价工作台，核实原始发布证据和新整合提交。结果回链 [#254](https://github.com/clearisok/zhixu-erp/issues/254#issuecomment-8285048773) 与 [#249](https://github.com/clearisok/zhixu-erp/issues/249#issuecomment-8285047992)。

两项各自 CI 通过并合入后统一发布 Next。[#309 v1 另行授权](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8284041494) 在读取端、接收端和公共采集端升级后协调启用只读补采、完整同步和样本核对。不得新建采集账号、改变预算或写权限。业务验收待用户确认。

[上次主线](../../../tasks/completed/2027-01-02-257-main/AI_HANDOFF.md) · [原分支](../../../tasks/completed/2027-01-02-257-pr/AI_HANDOFF.md)

[隔离复测](../../../tasks/active/issue257-main.md#2027-01-02-第三批整合)已完成。最终提交核对发布基线、送达及 CI 后再合入，部署和验收分别回链。
