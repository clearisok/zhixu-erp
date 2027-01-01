# Next 物料详情导出 · Refs #292

## v2 · 导出全部筛选结果

2026-12-29 11:09（Asia/Shanghai）· [本次对话的明确修订](https://github.com/clearisok/zhixu-erp/issues/292#issuecomment-8172626369)。Codex 转录用户决定。

> 请改成导出当前筛选条件下的全部数据，比如截图中的33行，不受分页限制。

v2 取代下方 v1 的单页范围和文件名。沿用 [PR #293](https://github.com/clearisok/zhixu-erp/pull/293) 和 `feat/292-material-page-excel`。开始时工作树干净，本地与远端均为 `dafda43d51b6eacdce28452ef5456d2d305833c6`。主线纳入 #290 后，本分支在 `2dea483ceed69b6eb27cf60551bc09096c064488` 同步已核实的主线 `ffc3399497d23825999254ba9b8921f5cc84a736`。四份共享文档分别保留两套记录，七份 v2 代码和测试的内容校验值在同步前后一致。

### 复核步骤

1. 打开「物料追踪 → 物料详情」，选择订单组、搜索条件及显示列，按数量排序。点「原核对」左侧的「导出数据」，在 `物料详情.xlsx` 中核对表头、顺序及筛选合计行数。合计和款小计不写入明细。
2. 筛选命中 33 行，分别在平铺的第 1 页和第 2 页下载。两份均应包含同样的 33 行明细，页码和筛选保持原样。改为按款分组，翻页下载，应涵盖全部匹配款号且每行款号只出现一次。
3. 缩小筛选范围后只导出新结果。检查数值、单位和待核提示。没有匹配或明细未就绪时禁用，生成中不能重复操作。进入事件详情、出运建议后不显示本按钮。

[物料详情](../../../features/next-desk/material-desk.tsx)复用当前查询，移除页码并带上预设或个人字段。原 [tracking-v4 只读入口](../../../server/cargo/gps-routes.ts)复核订单和进度读取权限、个人订单范围及组版本，沿用[列表候选与排序](../../../server/cargo/tracking-page.ts)，在分页前一次返回[导出列及数值提示](../../../server/cargo/tracking-export.ts)。不返回整批记录的底层事件。浏览器校验采集时间、业务日、行数和列数后写入 Excel。筛选或列选择改变时取消旧导出。无数据库、采集或授权变更。回退时还原配套前后端。

[Chrome 下载与文件回读](../../../server/integration/next-ledger-viewport-ui.integration.test.mjs)使用合成订单和临时 PostgreSQL，48 行按入库数排序后搜索命中 33 行。逐行比对平铺两页的下载、页面 25 行与 8 行，以及分组 3 款跨页明细。另验证 4 行、空结果、常用列和个人列。[范围测试](../../../server/integration/next-group-scope.integration.test.mjs)核对订单组、无权访问、过期组版本、字段白名单和参数冲突。未操作真实数据，未部署，待人工业务验收。

### v2 本机验证

- 同步主线后，`npm run typecheck`、`npm run server:build`、`npm run lint`、`npm run build` 及使用 Next 构建变量的前端构建均通过。
- Next 构建后执行 `WEAVEOPS_DRILL_EVIDENCE=1 node --import tsx --test --test-concurrency=1 server/integration/{next-ledger-viewport-ui,next-group-scope,next-field-groups,next-tracking,next-personal-groups}.integration.test.mjs`，10 项通过，无跳过。
- `npm test` 通过 1146 项，`npm run test:release-baseline` 通过 192 项，两套有重合，均无跳过。`npm run check:release-baseline -- --base-sha ffc3399497d23825999254ba9b8921f5cc84a736` 通过，覆盖本 PR 的三个前端文件。

## v1 · 原始单页范围及验证记录（已由 v2 替代）

2026-12-29 10:25（Asia/Shanghai）· [原始需求及 v1](https://github.com/clearisok/zhixu-erp/issues/292)。Codex 转录用户决定，来源为本次对话文字及红框定位图。

> 请在红框位置增加导出数据的按钮，点击后导出当前页面的excel

原图右上方为「原核对｜刷新」，红框位于「原核对」左侧。v1 按原图改成「导出数据｜原核对｜刷新」。原图含业务数据，未上传。仅对现有物料详情页实施这项改动和本机验证，不含合并、部署或真实数据操作。

分支 `feat/292-material-page-excel` 从已核实的 `94ca53624d3292407037a9c67f379b9cc71d796a` 干净起步。主线纳入 #291 后，本分支快进至 `2ca43a5840f8636c68792fd8113002c811a6c4bc`。快进前后的四份源码和测试差异一致。没有改写历史证据。

### v1 验收

1. 进入 Next 的 `/materials`，选订单组、检索物料，切换平铺和个人字段，点数量表头排序。点右上角「导出数据」，文件名中的页码应与当前页一致。表头和顺序跟随选择，保留横向滚动范围内的列。
2. 翻页再下载，核对本页明细。按款分组时各行标出款号，已选款号列不重复。数量可求和，待核值不补零，采购单同时有欠有余时分开显示。跨页合计与款小计不混入明细。
3. 搜索无匹配内容时按钮禁用。打开事件详情、出运建议或原核对，均不显示本页按钮。

[页头](../../../features/next-desk/desk.tsx)指定操作位置，[物料详情](../../../features/next-desk/material-desk.tsx)使用当前查询返回的 items、所选列及既有计算结果，通过[下载工具](../../../features/next-desk/data.ts)在浏览器写入工作簿。无跨页请求，不更改订单归属、读权限、个人配置、采集和数据库。回退可恢复上一前端版本。

[Chrome 及文件回读测试](../../../server/integration/next-ledger-viewport-ui.integration.test.mjs)使用独立浏览器配置、临时 PostgreSQL 和合成订单。对照 48 行查询中的平铺第 2 页 23 行及分组第 1 页 24 行，逐项比对表头、行序、款号与数值。另核对筛选命中 4 行、需求数值和单位格式、空结果禁用、事件与出运建议隐藏。首次读取未等到文件落盘，测试改为等待文件可读后再解析。未进行线上或人工岗位验收。

### v1 本机验证

Node 24.24.0、Chrome 和临时 PostgreSQL 16。使用可加载原生构建依赖的本机 Node 和完整的临时库初始化工具后，以下检查均通过。

- `npm run typecheck`、`npm run lint`、`npm run build`，以及按 `ops/junto-next/build.sh` 导出构建变量后的 Next 前端构建。
- 在 Next 构建后运行 `node --import tsx --test --test-concurrency=1 server/integration/{next-ledger-viewport-ui,next-field-groups,next-tracking,next-personal-groups}.integration.test.mjs`，9 项通过。补充检索验证后重跑视口专项 2 项通过。设置 `WEAVEOPS_DRILL_EVIDENCE=1` 可生成隔离截图。
- `npm test` 1146 项和 `npm run test:release-baseline` 192 项均无跳过，两套检查有重合。`npm run check:release-baseline -- --base-sha 2ca43a5840f8636c68792fd8113002c811a6c4bc` 通过，覆盖三个前端文件。远端提交和 PR 见 [#292](https://github.com/clearisok/zhixu-erp/issues/292)。
