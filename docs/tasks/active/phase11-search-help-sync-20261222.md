# 第十一阶段 · #203 方案 v1 C 批

2026-12-22 14:54 CST · [Codex 转录用户决定](https://github.com/clearisok/zhixu-erp/issues/203#issuecomment-7940437408) · [方案 09–11](https://github.com/clearisok/zhixu-erp/issues/203)

> 按照你的规划，继续第十一阶段，批准按 #203 方案 v1 的 C 批实施，解决物流搜索、网页版帮助和同步状态展示问题，保留所有现有数据和开发成果，暂不部署，也不恢复自动同步。

**V3 批准范围。** 09 物流单据命中与定位，10 网页版帮助、登录与页签，11 审计空态、只读状态与时间。仓库基线 main **6f3af916acc64470aae0d5f31d28d3f5351c4a4f**，分支 `fix/phase11-search-help-sync-status`，独立工作树起始干净。保留原工作树未跟踪的 docs/AINUOKE_DATA_REQUESTS.md。分离生产运行版本、候选工程验收和业务签收。无迁移、业务回填、部署、采集、重试任务或同步开关变更。

## 09 · 搜索

- 全局搜索 INV-、INV-2、DEMO-222、拉链。确认多合同分别列出，单票在打开前显示「发票 INV-2 · DEMO-222」。键盘回车定位原分配，查看批次后返回仍定位，关闭后清除详情参数。
- GPS 模型、HTTP 与 Chrome 隔离用例 10 项通过。多票同物料、共享票号、全角查询、权限撤销与手机查看覆盖。候选界面和 API 证据见 server/integration/gps-model.test.mjs、gps.integration.test.mjs、gps-ui.integration.test.mjs。

## 10 · 帮助和页签

- Junto 登录页和桌面、手机导航都指向 /manual/web.html。网页版导读只用静态内容，保留 /manual/index.html 全部 46 节图文示例。本机 Next 直接打开原手册，保留原登录文案。
- 两种构建均以临时 PostgreSQL 和独立 Chrome 在 1440、390 宽度验证。覆盖登录入口、导航、手册页数和切换模块。Junto 页签使用导航常量，带有模拟客户、金额、合同参数的采购协同切换生产排单后仅有模块名和 WeaveOps Next。测试见 server/integration/next-help-ui.integration.test.mjs。

## 11 · 同步记录

- 临时 PostgreSQL 实际写入 0、1、25、26 条合成批次，逐次用审计 GET 检查两种视图、第二页 26–26、筛选至空及清除条件。无记录时保留 0 批次，无 1–0。业务副本时间和 GPS 时间受现有权限限制。核实登录、角色、撤权、读取失败与重新读取。审计筛选不会覆盖全局最近成功提交。
- 未向任何控制表写入启用或暂停。浏览器仅在隔离测试中替换控制字段和 503 响应。断言此页所有艾诺科请求仅 GET /api/v1/ainuoke-sync-audit。真实环境未读取或更改。见 server/integration/next-audit-status-ui.integration.test.mjs。既有审计和导出隔离回归 11 项通过。

## 截图复核

首轮 717009ba 的分配框上沿紧贴上一行到厂说明。改为内边框，预留段落间距。浏览器断言分配块与上方提示至少间隔 8 CSS 像素。仍复用原抽屉和键盘返回操作。
