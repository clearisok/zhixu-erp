# #230 C1 v1 · 开工与物料跟进

2026-12-26 上海时间 · [方案和演示](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8083163136) · [Codex 转录用户决定](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8083331127)，来源为本次 WeaveOps 对话。

> 按你的v1方案实施C1阶段，保持现有页面的简洁风格。

## 范围

从 origin/main 090dcc294763939730a026ea44bfb4a47fb133ec 创建干净独立分支 feat/230-c1-start-follow。#244 合入后，逐路径检查本阶段文件无交集，直接快进到 88c4dec6efb6e1f364c8f106a5f4f80c87c01bf2。保留原工作树及未跟踪的 AINUOKE_DATA_REQUESTS.md。只接入现有跟进抽屉、物料事件和批次只读详情，沿用原表列和整批登记。见 [D230-C1](../../DECISION_LOG.md)、[使用路径](../../features/NEXT_DESK.md)。

## 工程检查点

基于现有来源、采购、到厂和排单读取，新增分组、按分配核对关联、同日累计及只读正式排单。模型与隔离 PostgreSQL 的 HTTP 测试已覆盖按色查询、跨组范围、状态及版本更改、分页和单行预览。界面验证、发布守卫及远端证据按实际结果补记。无真实采集或业务写入。

## 回退

无新增数据库结构或持久化。撤回 C1 前后端配对版本，保留订单组、确认、到厂、历史及备注。保留 #244 的四列核对和现有权限。未授权合并、部署或人工业务验收。
