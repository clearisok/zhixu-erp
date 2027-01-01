# 织序 Next · 工具箱内网写入 · 本机验收

2026-12-30 · main **6216dd56565b7f6d896e1456b6eda8536d4f3543** · [#315 工具箱内网写入](../../../tasks/active/issue315-toolbox.md) · [开发及隔离测试范围](https://github.com/clearisok/zhixu-erp/issues/315#issuecomment-8212771950)

上传和收票对账申请按员工独立控制。默认仍可核对，授权后可确认上传或普通保存一张草稿。启用测试仅使用合成单据、隔离数据库和模拟上游。恢复时在原绑定工作树核对授权和本地差异。先按测试说明复查个人权限与测试入口。

结果不明先回查，不得重复办理。待本人验收、独立合并与部署授权，未开放正式写入。见[操作](../../../features/NEXT_DESK.md)、[通道](../../../features/NEXT_EDGE.md)和[上次记录](../../../tasks/completed/2026-12-30-before-315/AI_HANDOFF.md)。

分支 `feat/module-315`。决策证据 `3f876592f453db43848e2fab0ffa5b02a61257c8`。隔离测试通过，浏览器回查三行和金额一致，详见[测试记录](../../../tasks/active/issue315-toolbox.md#工程验证--2026-12-30)。后续先确认合并版本、真实权限及测试范围。
