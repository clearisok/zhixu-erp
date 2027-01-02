# Next · 付款资料核对 #359 v1

2027-01-02 · main **bb19c70fa2babb5e1825d23cd9161a2f97fc2965** · `feat/module-359` · [范围、用户批准与验证](tasks/active/issue359-payment-materials.md) · [此前主线接力](tasks/completed/2027-01-02-before-359/AI_HANDOFF.md)

从干净主线完成[本人资料读取与打印](https://github.com/clearisok/zhixu-erp/commit/cace930b5e4763cff4363791558fe051f2e8e1f2)，再从该干净提交接入工具箱和独立收票入口。使用临时 PostgreSQL、禁止 IP 连接的模拟上游、锁定原引擎及真实 Chrome。检查缺件、回跳、撤权与单次两份下载。当前仅交付独立 PR，正式样本与业务验收待授权。不合并、不部署、不操作正式库。原助手、历史和上传修复保持独立。

[页面与内网核验提交 4cf76788](https://github.com/clearisok/zhixu-erp/commit/4cf767885d385be32276f1dd97a7c99a865451af) 已核实远端一致。从该干净提交完成本机双文件和截图复验，[工程结果](https://github.com/clearisok/zhixu-erp/issues/359#issuecomment-8308065719)及[脱敏截图](tasks/active/issue359-payment-materials.md#实际浏览器与打印样张)随独立 PR 交付。额外手动合同直传测试在原基线同样被现行复核规则阻止，当前批次流程通过。保留该差异，不改上传修复。

[PR #365](https://github.com/clearisok/zhixu-erp/pull/365) 已提交并进入 Review。从验收记录提交 `b77deb4df10b410cbc42e20cb94238692e0f6b1b` 的干净工作区复测本机引导页，统一引导页的标签标题和页面标题。独立浏览器从验收入口到新标签、四组合成单、实际保存并校验两份 PDF、返回工具箱均通过。后续 CI 回读以 [#359](https://github.com/clearisok/zhixu-erp/issues/359) 最新记录为准，无合并或部署授权。

从 `9eec39bf82337bdc26add24aa3362096e86fdfb4` 干净提交复查分项授权。固定路由由页面自己识别，员工权限对象保持原结构。仅有上传权限时，付款核对与收票辅助页均拒绝。具备原对账权限时，两个入口不会附加新的权限。参见[本机复验](tasks/active/issue359-payment-materials.md#权限与页面回归)。
