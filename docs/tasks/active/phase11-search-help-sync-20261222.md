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

## 工程验收 · 2026-12-22

代码候选 `429d39a96047fdb1d15fdec135bd17a0b5c92117`，前置提交 68dc1ff6、2abc9755、a26bb921、717009ba。结尾文档单独提交。四组测试有重合，不相加。

| 范围 | 结果 |
| --- | --- |
| npm run typecheck、npm run lint、git diff --check | 通过 |
| npm test | 1097 通过 |
| npm run test:release-baseline | 191 通过 |
| npm run check:release-baseline -- --base-sha 6f3af916acc64470aae0d5f31d28d3f5351c4a4f | 13 页、68 项能力、12 个界面文件通过。决策和审计文档沿用旧证据链，未改历史截图 |
| /bin/sh ops/junto-next/build.sh | 干净树客户端与服务端构建通过，校验 Junto 版本标识，无发布 |
| Next 联合验收 | 58 通过，0 跳过，覆盖 GPS、帮助、同步记录以及 A/B 批、采购、财务、订单和预验收 |
| 既有同步审计与导出 | 11 通过，使用临时库和合成来源 |
| 本机 Next | 单独构建通过，桌面和手机帮助入口及本机手册可访问。使用构建标识 weaveops-next-v5 |

复测命令在已配置项目隔离 PostgreSQL 和 Chrome 的环境下运行。仅指向合成数据。

```sh
WEAVEOPS_TEST_JUNTO=1 WEAVEOPS_DRILL_EVIDENCE=1 WEAVEOPS_DRILL_TIMING=1 node --import tsx --test --test-concurrency=1 tests/next-*.test.mjs server/integration/{next-help-ui,next-audit-status-ui,next-finance-scope-ui,next-mobile-reconciliation-ui,next-order-toolbar-ui,next-contract-scope-ui,next-fulfillment,next-prelaunch,next-fulfillment-ui,gps-ui,gps}.integration.test.mjs server/integration/gps-model.test.mjs
node --import tsx --test --test-concurrency=1 server/integration/ainuoke-sync-audit.integration.test.ts
```

本地交付目录 WeaveOps-Phase11-Acceptance-20261222 包括 WeaveOps-Phase11.html、13 张原始截图与 screenshots.sha256。HTML 在桌面与手机模拟视口离线检查加载和放大。名称与截图摘要如下，源于隔离候选，未替换已冻结证据。

```
a1050a0ef9a1c6743d01b76421eb9aca4148623d53f0416f1c1a489f93b78546  search-documents.png
7f9516b37b96604c14ef37dd851a0ba44d3df6f8210b0b2f1374c68cf867e72f  search-mobile.png
03901971162d81ed883da708e0501a35cf555e8246b62ba7f32a43c6d2add271  search-allocation.png
41d4084d3dabdc13dbd42144b37b49a599e855ea221b6da320e75ee54f6efcf9  login-1440.png
29097a16ae6a9f44434ef5af79dfed15aea247a1095bcad32c2fe8fea4ebdc6f  login-390.png
fd092d59da6d0fa6318bbc55e2c05493c0ca8ea8af533dde169075daf7c42a03  sidebar-1440.png
43d2a3da987a8874afc875d05d8e92a2f19847b6b1fcd8a9a667df02d7c653ce  sidebar-390.png
3c9d597960e1fa17c548e699c53b3111b7fd67d99145fd4ba6006084206fbdaf  guide-1440.png
b710b097764566a9d17167459ca4550b4ffe683fe64063f42b59b3123edb8370  guide-390.png
337a23a4f9d7ca2d8fb1bcdd85e188b9f6f69b93cd1e0a3fe2f7a4249f3a320f  audit-empty.png
cf3af0c8d7f86268b594b3e076234bb65f960cf57cea6a36b1fb01b30cd2c2c4  audit-mobile.png
fb2eb7d6e20e7faea4f32255cf6100c3822abc83f4d81c8818b5902754481215  audit-page2.png
523933c6043a544c36f93f0db69ee5e3379e552b804e591f3afe8885e5100a5d  audit-error.png
```

**未验证项。** 本轮未读取线上账号、实际合同或生产控制设置。权限撤回通过新请求或焦点回到搜索窗口复核，无后台推送。实体手机、读屏、岗位业务签收仍待确认。草稿评审不代表业务验收。保留 #203 开启，未合并、部署或恢复自动同步。
