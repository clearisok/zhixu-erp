# 织序 Next · 面辅料国内领料与跨日冲销

2027-01-01 · main **4a1b2e22c2f493934e931bee2cb92ebb5342fe17** · [PR #313](https://github.com/clearisok/zhixu-erp/pull/313) · [第三批整合授权](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8284024317) · [#309 v1](../../active/issue309-domestic.md)

原绑定 `feat/module-309` 从干净的 `712f9ef8d10827d772ded2de869ad8202977758d` 合入上列主线。保留两侧发布证据、成衣需求和上传、对账、收票的分项授权。按[跨日冲销审查](https://github.com/clearisok/zhixu-erp/pull/313#discussion_r5094302530)核实整款行数与分日覆盖，再处理冲销。任何日期缺失或超限都不能用部分明细解除待核。

先构建默认版，再构建 Next 和服务端。在临时数据库、模拟上游与浏览器复测，见[验证入口](../../active/issue309-domestic.md#工程复核入口)。默认不开启补采，不操作真实数据。远端检查和发布由整合对话负责，用户验收。

[整合复测](../../active/issue309-domestic.md#整合复测)通过。合并提交 `bf5a6dba26a7e1a25f4523aac9e6c676ecdc57e8` 保留两侧历史。后续提交仅补齐发布证据与复核记录。远端交付见 [#309 回执](https://github.com/clearisok/zhixu-erp/issues/309)。

[整合前主线](../../completed/2027-01-01-313-sync/main-AI_HANDOFF.md) · [原分支](../../completed/2027-01-01-313-sync/313-AI_HANDOFF.md) · [操作](../../../features/NEXT_DESK.md) · [内网权限](../../../features/NEXT_EDGE.md)
