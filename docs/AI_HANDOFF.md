# 织序 Next · 工具箱权限

2026-12-31 · main **a483099138238d9b3edc5bcabf2ececc1e8e5776** · [#326 v1 A 工具箱按用户授权](tasks/active/issue326-toolbox-grants.md) · [用户决定](https://github.com/clearisok/zhixu-erp/issues/326#issuecomment-8250021376)

`feat/module-326` 仅开发和隔离测试。已在 PostgreSQL 16、Chromium 和断网模拟传输中验证原权限继承、两项分开勾选、本人确认、撤权、重启后旧任务失效及对账草稿防重。按[隔离验证和切换条件](tasks/active/issue326-toolbox-grants.md)复查。

工程提交 `0035cc0342b944f6c47a724ccc01d00af71f11a5`。权限回归 46 项、用户管理浏览器 9 项、工具箱与内网模拟 54 项、存储与迁移 10 项、上传与收票执行端 36 项均通过。各套件存在交叉覆盖，分项记录。

[草稿 PR #329](https://github.com/clearisok/zhixu-erp/pull/329) 的 `754ab615` 通过三项 CI，之后补充了[合同重连回归](tasks/active/issue326-toolbox-grants.md#合同重连回归)。本机验证过期合同无法选入上传、重新核对不写入、再次确认仅处理一次。在本地修复 `818c0ae6` 后补查详情，过期时不再将上次“未查到附件”的结论展示为当前查询结果。主线已前进至 `96773d5bcf346ccc9d6b24c7f087faa8a5fd4726`，整合前须处理共享文档及发布清单冲突并重跑基线。

等待评审。禁止将本机结果计作真实 ERP 验收。保留 #289 和 #315 的独立行为。未修改正式站，未合并，未代用户办理业务。

[上阶段交接](tasks/completed/2026-12-31-before-326/AI_HANDOFF.md)
