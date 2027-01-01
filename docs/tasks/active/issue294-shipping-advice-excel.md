# Next 出运建议导出 · Refs #294

2026-12-29 12:19（Asia/Shanghai）· [用户要求及 v1](https://github.com/clearisok/zhixu-erp/issues/294)。Codex 转录用户决定，来源为本次对话。

> 请在出运建议页面也增加导出数据按钮，和物料详情一样，导出当前筛选条件下的全部数据，不受分页限制。

界面按用户指定的[已验收物料详情](https://github.com/clearisok/zhixu-erp/issues/292#issuecomment-8173959728)对齐。原「出运建议」页头右侧为「原核对｜刷新」，改为「导出数据｜原核对｜刷新」，按钮样式、生成状态和下载交互一致。分支 `feat/294-shipping-advice-excel` 从核实的 main `67667661787497482d7fc5a32dd9eab7acb0a4cc` 干净起步。仅开发及评审。

## 范围与复核

1. 在 Next 的 `/materials` 进入出运建议，选订单组，输入检索词，分别在首尾页下载 `出运建议.xlsx`。两份文件应与整组分页明细的十列内容及行序一致，下载后仍在原页。更换物料详情的个人字段不影响出运建议。
2. 款号与合同在同一格换行显示。入库、已出运和待办数量使用数值，待办保留单位。待核值不填零。页面的待出运、已提和已出库待核各占一行，分页器中的物料数可小于文件的建议行数。开工、需到厂、最迟出运或已提日及预计到柬日期按对应行核对。
3. 无排单读取权限时保留无权提示和已提事实，隐藏排单与试算日期。无结果或明细未就绪时禁用，事件详情隐藏。生成中不能重复下载，变更条件时取消旧请求。

[页面](../../../features/next-desk/material-desk.tsx)复用现有页头和 Excel 写入工具。[物料只读查询](../../../server/cargo/gps-routes.ts)仅在 `advice=1` 接受固定的 `exportFields=advice`，排斥页码、跟进及个人字段。按现有权限、订单范围、组版本和排单读取条件执行。[筛选与排序](../../../server/cargo/tracking-page.ts)在分页前计算建议行数。[建议明细](../../../server/cargo/tracking-advice.ts)由页面及[工作簿](../../../server/cargo/tracking-export.ts)共用。下载前核对采集时间、业务日、排单可见性、展开行数及列数。无数据库、采集或业务规则变更，按原版本配套回退前后端。

## 隔离验证

[Chrome 实测](../../../server/integration/next-ledger-viewport-ui.integration.test.mjs)从 48 条合成物料筛出 33 条，在 25 行和 8 行两页分别下载，用 ExcelJS 对照两页的十列表头、内容、行序和单位，核对空结果、页码保留及物料详情原有行为。[数量测试](../../../server/integration/next-quantities.test.mjs)验证一条物料拆成三行、含余设置、日期及无权隐藏。[范围测试](../../../server/integration/next-group-scope.integration.test.mjs)覆盖分组并集、检索、单合同、空组、权限、版本冲突与无效参数。未访问真实业务数据或部署。

本机通过 `npm run typecheck`、`npm run lint`、`npm run server:build`、`npm run build` 及 Next 环境前端构建。Node 24.24.0 下的各组检查有重合，均无跳过。

- `npm test` 1146 项，`npm run test:release-baseline` 192 项。
- `npm run check:release-baseline -- --base-sha 67667661787497482d7fc5a32dd9eab7acb0a4cc` 通过，覆盖一个前端文件。
- Next 构建后运行 `WEAVEOPS_DRILL_EVIDENCE=1 node --import tsx --test --test-concurrency=1 server/integration/{next-ledger-viewport-ui,next-group-scope,next-field-groups,next-tracking,next-personal-groups}.integration.test.mjs`，10 项通过。补充多行、单位和权限场景后运行 `node --import tsx --test --test-concurrency=1 server/integration/next-quantities.test.mjs server/integration/next-group-scope.integration.test.mjs`，6 项通过。
