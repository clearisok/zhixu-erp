# #230 C1 v1.1 · 按开工查看未出运物料

## 授权与基线

2026-12-26 上海时间 · [本次 WeaveOps 对话转录](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8090332554) · [原 C1 方案](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8083163136) · [C1 实施授权](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8083331127)

> 是四种，仅海运为常规运输，陆运为需加急，快陆为紧急出运，快递为开工风险，创建PR，给出demo，等我确认 暂不部署

从远端核实的 main 4a250688645052f2eef119acda226c53dcc667db 创建独立干净分支 feat/230-c1-shipping-risk。原工作区 feat/quote-workspace-requests 停在 884f055f29203e6e59dd09dfc9bf333dcaeee36b，保留原有未跟踪的 AINUOKE_DATA_REQUESTS.md。未修改或关闭 [#251](https://github.com/clearisok/zhixu-erp/pull/251)。

## 接入 C1

原 PR 分支、PR head、本地 C1 分支均为 71e5fb63d306f00d4cb4bf6e5043ec002f8fef45，与当前 main 的共同祖先为 88c4dec6efb6e1f364c8f106a5f4f80c87c01bf2。已检查原增量 33 个文件。新分支从已含 #255 的主线承接其中 23 个代码与测试文件，保留主线发票归并、排序、到厂保护和单合同隔离。以最新主线文档为基础追加 C1，保留双方原始记录和发布证据。[原验收](https://github.com/clearisok/zhixu-erp/blob/71e5fb63d306f00d4cb4bf6e5043ec002f8fef45/docs/tasks/active/issue230-c1-start-follow.md) 仅对应当时版本。

接入时 5 组模型 42 项、隔离 PostgreSQL C1 接口 4 项通过。归并可以在同一快照、尚未登记到厂时改变票号及预计日，故将分配、归组、数量、日期及依据纳入范围版本。追加归并回归通过，归并前的详情版本失效，刷新后两份合同的 15、60 米各计一次。

## 四档核验

接入检查点 [c0207383](https://github.com/clearisok/zhixu-erp/commit/c020738375023bed59e15f3ac22565f7ba32404c) 和四档实现 [3909fa2f](https://github.com/clearisok/zhixu-erp/commit/3909fa2fcb8b2e75a6314d1ba07c33fb7c9eda0c) 均已核对远端完整 SHA。按[四档口径](../../features/NEXT_DESK.md)，模型验证 18、10、8、4 天的两侧及跨年、备料提前期、未发余额、部分在途晚到、海外采购、排单缺失、过期和组内优先级。

2026-12-26 本地验证使用合成数据，各组有重叠，不累加统计。

- 5 组模型 45 项通过。隔离 PostgreSQL 和 Chrome 的 [C1 集成](../../../server/integration/next-start-follow.integration.test.mjs) 7 项通过，其中 HTTP 5 项，浏览器 2 项。物料、跟进、订单组、备注与出运相关集成回归 23 项通过。
- 1440、390、320 像素实际页面核对四档、风险筛选、未出运数量、快递仍晚、键盘和触屏操作、批次及正式排单反查、返回定位。34 张本机浏览器截图及校验清单随 demo 提供，未修改发布截图。
- typecheck、lint、npm test 1108 项、默认构建、织序 Next 构建及服务端编译通过。构建有体积提示。发布基线测试 192 项通过，按上述 main SHA 核对 13 个页面、68 项能力及本次 10 个 UI 路径。源码检查与人工业务验收分开。

## 复核方法

产品入口为物料详情 → 跟进 → 按开工 → 全部已排单 → 显示全部。只看风险会过滤普通海运。已出运批次仍按到厂登记和在途预计日核对。试算日期不写入覆盖日或库存。

本地离线示例 `WeaveOps-C1-四档出运-v1.1.html` 使用该版本的开工查询结果和界面组件，日期及示例排单切换仅供演示。SHA-256 为 `cc1bd23d4554a63200b8607207b8be4ec0468c0fc33d55f093f21f2bd3b78ea1`。三种宽度均已断网核对日期、筛选、排单、到厂明细及返回。12 月 26 日四档同时出现。F-208 拉链剩 180 条，1 月 3 日需到，12 月 26 日快陆刚好赶上，次日只剩快递。F-106 斜纹布 12 月 30 日需到，切到 12 月 27 日快递仍晚 1 天。

## 发布边界

只在织序 Next 现有权限内提供查询和展示，不修改正式排单、原始货运、采购、备料提前期、催料内容或团队备注。未新增数据库、迁移、采集、写权限或自动通知。回退使用本次分支之前的配套前后端，保留 #255 及 0076 归并记录。等待评审，不自动合并或部署。

## 2026-12-26 · 同步与发布授权

[用户确认](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8094162625)和[补充决定](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8094170960)更新上述等待评审状态。用户要求新 CI 通过后合并 [#260](https://github.com/clearisok/zhixu-erp/pull/260)，仅在现网版本上发布 #260。实际合并、部署及后续业务验收单独回链 [#230](https://github.com/clearisok/zhixu-erp/issues/230)。

任务分支 `feat/230-c1-shipping-risk` 同步前干净，HEAD、远端和 PR 均为 216ff4d0bbab37063ee0bb934f715d8606d07f6f，三组检查通过。目标 main 为 edf4ed87c091f975806ab9f6e82da49eebbc62d1，已含 #261、#262。六处文档及清单冲突按来源分别保留。决策日志接续两份证据，旧记录与原截图均保留。复核物料详情、事件、跟进、GPS 路由、追踪列表和数量计算共同改动，保留原 23 列、单位合计、按采购单及含余实物口径。C1 界面影响仍为原 10 条路径。

Junto Next 的源站与公网在本次复核时为 6e509ffbf1973285acf56cee22e8c98080a648eb，核对 875 项清单及 5 个健康服务。沿用已发布的成本核算入口和独立读取、汇率账与关账复核、物料采集、个人账号及 0077。发布差异只允许本 PR 运行增量，不引入 #245 后续改动。不做数据库迁移、授权修改、人工采集或真实账号试写。应用回退目标为此次切换前的现网配套包。上述 0076 仅为原开发时的历史基线。
