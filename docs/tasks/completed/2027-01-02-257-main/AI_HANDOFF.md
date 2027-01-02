# 织序 Next · 面辅料国内领料与跨日冲销

2027-01-01 · main **d53734b2cf7525d6cdc9068258cfd668f0af7c38** · [PR #313](https://github.com/clearisok/zhixu-erp/pull/313) · [第三批整合授权](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8284024317) · [#309 v1](../../../tasks/active/issue309-domestic.md)

原绑定 `feat/module-309` 从干净的 `66cf200f06e2ee7bd7ab9723d12b3f7d4e41c9c7` 合入上列主线。保留两侧发布证据、成衣需求和上传、对账、收票的分项授权。按[跨日冲销审查](https://github.com/clearisok/zhixu-erp/pull/313#discussion_r5094302530)核实整款行数与分日覆盖，再处理冲销。任何日期缺失或超限都不能用部分明细解除待核。

先构建默认版，再构建 Next 和服务端。在临时数据库、模拟上游与浏览器复测，见[验证入口](../../../tasks/active/issue309-domestic.md#工程复核入口)。默认不开启补采，不操作真实数据。远端检查和发布由整合对话负责，用户验收。

主线已合入 [#339 侧栏切换](../../../tasks/active/issue338-navigation.md)。保留页面离开确认、未保存输入保护、加载反馈和出运来源限制。第一轮整合已送达 `66cf200f06e2ee7bd7ab9723d12b3f7d4e41c9c7`，本次在同一分支完成[第二轮复测](../../../tasks/active/issue309-domestic.md#同步侧栏切换后复测)，含侧栏切换和台账加载。

同步提交 `ccf86674014cd7018b830f6a2fea4310e62684ce` 保留 #339 的实现和测试。后续提交仅补齐发布依据与复测结果。

[本次主线](../../../tasks/completed/2027-01-01-313-navigation/main-AI_HANDOFF.md) · [前次整合](../../../tasks/completed/2027-01-01-313-navigation/313-AI_HANDOFF.md) · [操作](../../../features/NEXT_DESK.md) · [内网权限](../../../features/NEXT_EDGE.md)
