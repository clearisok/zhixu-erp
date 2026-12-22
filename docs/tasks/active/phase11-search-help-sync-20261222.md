# 第十一阶段 · #203 方案 v1 C 批

2026-12-22 14:54 CST · [Codex 转录用户决定](https://github.com/clearisok/zhixu-erp/issues/203#issuecomment-7940437408) · [方案 09–11](https://github.com/clearisok/zhixu-erp/issues/203)

> 按照你的规划，继续第十一阶段，批准按 #203 方案 v1 的 C 批实施，解决物流搜索、网页版帮助和同步状态展示问题，保留所有现有数据和开发成果，暂不部署，也不恢复自动同步。

**V3 批准范围。** 09 物流单据命中与定位，10 网页版帮助、登录与页签，11 审计空态、只读状态与时间。仓库基线 main **6f3af916acc64470aae0d5f31d28d3f5351c4a4f**，分支 `fix/phase11-search-help-sync-status`，独立工作树起始干净。保留原工作树未跟踪的 docs/AINUOKE_DATA_REQUESTS.md。分离生产运行版本、候选工程验收和业务签收。无迁移、业务回填、部署、采集、重试任务或同步开关变更。

## 09 · 搜索

- 全局搜索 INV-、INV-2、DEMO-222、拉链。确认多合同分别列出，单票在打开前显示「发票 INV-2 · DEMO-222」。键盘回车定位原分配，查看批次后返回仍定位，关闭后清除详情参数。
- GPS 模型、HTTP 与 Chrome 隔离用例 10 项通过。多票同物料、共享票号、全角查询、权限撤销与手机查看覆盖。候选界面和 API 证据见 server/integration/gps-model.test.mjs、gps.integration.test.mjs、gps-ui.integration.test.mjs。
