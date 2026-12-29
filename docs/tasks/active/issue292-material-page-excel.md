# Next 物料详情导出 · Refs #292

2026-12-29 10:25（Asia/Shanghai）· [原始需求及 v1](https://github.com/clearisok/zhixu-erp/issues/292)。Codex 转录用户决定，来源为本次对话文字及红框定位图。

> 请在红框位置增加导出数据的按钮，点击后导出当前页面的excel

原图右上方为「原核对｜刷新」，红框位于「原核对」左侧。v1 按原图改成「导出数据｜原核对｜刷新」。原图含业务数据，未上传。仅对现有物料详情页实施这项改动和本机验证，不含合并、部署或真实数据操作。

分支 `feat/292-material-page-excel` 从已核实的 `94ca53624d3292407037a9c67f379b9cc71d796a` 干净起步。主线纳入 #291 后，本分支快进至 `2ca43a5840f8636c68792fd8113002c811a6c4bc`。快进前后的四份源码和测试差异一致。没有改写历史证据。

## 验收

1. 进入 Next 的 `/materials`，选订单组、检索物料，切换平铺和个人字段，点数量表头排序。点右上角「导出数据」，文件名中的页码应与当前页一致。表头和顺序跟随选择，保留横向滚动范围内的列。
2. 翻页再下载，核对本页明细。按款分组时各行标出款号，已选款号列不重复。数量可求和，待核值不补零，采购单同时有欠有余时分开显示。跨页合计与款小计不混入明细。
3. 搜索无匹配内容时按钮禁用。打开事件详情、出运建议或原核对，均不显示本页按钮。

[页头](../../../features/next-desk/desk.tsx)指定操作位置，[物料详情](../../../features/next-desk/material-desk.tsx)使用当前查询返回的 items、所选列及既有计算结果，通过[下载工具](../../../features/next-desk/data.ts)在浏览器写入工作簿。无跨页请求，不更改订单归属、读权限、个人配置、采集和数据库。回退可恢复上一前端版本。

[Chrome 及文件回读测试](../../../server/integration/next-ledger-viewport-ui.integration.test.mjs)使用独立浏览器配置、临时 PostgreSQL 和合成订单。对照 48 行查询中的平铺第 2 页 23 行及分组第 1 页 24 行，逐项比对表头、行序、款号与数值。另核对筛选命中 4 行、需求数值和单位格式、空结果禁用、事件与出运建议隐藏。首次读取未等到文件落盘，测试改为等待文件可读后再解析。未进行线上或人工岗位验收。

## 本机验证

Node 24.24.0、Chrome 和临时 PostgreSQL 16。使用可加载原生构建依赖的本机 Node 和完整的临时库初始化工具后，以下检查均通过。

- `npm run typecheck`、`npm run lint`、`npm run build`，以及按 `ops/junto-next/build.sh` 导出构建变量后的 Next 前端构建。
- 在 Next 构建后运行 `node --import tsx --test --test-concurrency=1 server/integration/{next-ledger-viewport-ui,next-field-groups,next-tracking,next-personal-groups}.integration.test.mjs`，9 项通过。补充检索验证后重跑视口专项 2 项通过。设置 `WEAVEOPS_DRILL_EVIDENCE=1` 可生成隔离截图。
- `npm test` 1146 项和 `npm run test:release-baseline` 192 项均无跳过，两套检查有重合。`npm run check:release-baseline -- --base-sha 2ca43a5840f8636c68792fd8113002c811a6c4bc` 通过，覆盖三个前端文件。远端提交和 PR 见 [#292](https://github.com/clearisok/zhixu-erp/issues/292)。
