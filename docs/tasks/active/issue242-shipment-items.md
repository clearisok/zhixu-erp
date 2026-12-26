# Next 出运批次物料明细 · Refs #242 · Refs #243

2026-12-25 上海时间。main 03c8d6c7837263493ac75c5a12eb166724d8cc61，新分支 feat/242-arrival-items，起始工作区干净。已验收旧版的 [Junto Next 部署记录](https://github.com/clearisok/zhixu-erp/pull/241#issuecomment-8055624099) 保留。下列两项仅开发并提交同一份评审，不含合并、部署、真实业务写入或新增采集。

## 方案与批准

- [#242 v1 线框和范围](https://github.com/clearisok/zhixu-erp/issues/242) · [决定](https://github.com/clearisok/zhixu-erp/issues/242#issuecomment-8055987219)。Codex 转录本次对话原话「批准 #242 v1，按预览逐行显示本批数量和单位，开发并提交评审。」原先常显合同号，改为点击合同数展开，主区域固定表头，逐行列款号、品名、颜色、数量和单位，日期、风险和整批操作保留。
- [#243 v1 列表对照](https://github.com/clearisok/zhixu-erp/issues/243) · [决定](https://github.com/clearisok/zhixu-erp/issues/243#issuecomment-8056062782)。Codex 转录本次对话原话「批准 #243 v1，和 #242 一起提交评审」。在关联合同后新增关联物料，前两种品名加总种数，限两行，点开看全部分配。单合同查看只列该合同。

## 确认到厂

[弹窗](../../../features/next-desk/batch-arrival.tsx) 使用[明细表](../../../features/next-desk/shipment-items.tsx)和现有 GPS 批次明细接口。确认不传 orderId，防止单合同视角遗漏整票。读取期间、失败、快照时间不符、合同集合或行数不一致、签名变化均不能提交。重试会重新读取。原 POST 仅提交批次、签名和日期，服务器继续按 D238 复核。

[真实 Chrome 回归](../../../server/integration/direct-freight-ui.integration.test.mjs) 用隔离 PostgreSQL 16 和合成数据，在 1440 及 390 像素验证 2 份合同 371 行，数量与单位逐行保留，合同展开、滚动固定表头、取消均正常。从单合同进入，模拟读取失败和重试返回旧快照，提交仍禁用。重新打开后验证日期限制和整批写入。运行方式沿用 [#237](issue237-next-ledger-focus.md)。实际业务验收待用户决定，回退只需还原应用，已登记事实不动。

## 关联物料

以 #242 完成的 dfeb74bf1c6edbee62870b8507190d72f4d5f072 为本阶段起点，工作区干净。与 main 的增量限于同一份评审的 #242 弹窗、测试和文档。沿用相同的 [V2 影响记录](../../release/ui-changes/issue242-shipment-items.json)。

[出运汇总](../../../server/cargo/gps-view.ts) 从当前可见分配提取品名，去除首尾空白，按非空品名去重并排序，仅附前两个品名和不同品名数。列表没有为每批额外请求明细。所有品名缺失时显示「品名待核」。[出运列表](../../../features/next-desk/gps.tsx) 点品名后才请求逐行明细；单合同带上 orderId。沿用原订单和进度读取权限，未改写入范围、导出或手工台账。

1. 在全局清单对照品名重复、缺失、长品名和多种物料。摘要最多两行，点开列出本批全部分配，不做数量汇总。关闭后可继续打开原发票详情。
2. 在合同页及单合同出运筛选下，只显示当前合同的品名与分配行。对照 #242 确认仍显示全部相关合同。实际登记仅在隔离库演练。
3. 在只读账号下可打开物料表，无日期输入和提交动作。用原有批次、快递和未归批记录验证。回退需一起还原前端与摘要投影，无数据库变更。

[汇总测试](../../../server/integration/direct-freight.test.mjs)和上述 Chrome 回归验证全局 371 行、单合同 186 行、只读查看、列表零明细请求、点击一次只取一次明细。读取失败或快照变化时，关闭并刷新后再核对。

## 评审验证

2026-12-25 上海时间，macOS、Node 24.24.0，独立 PostgreSQL 16、真实 Chrome 和合成订单。分支第二阶段的应用代码通过类型检查、ESLint、默认构建、Next 前端构建及服务端编译。常规 1,108 项、基线自测 192 项、隔离联合 67 项通过，套件有重叠。发布检查以本页开头的 main 为基线，精确覆盖 4 个界面文件。截图来自真实应用的隔离测试，作为本次评审材料单独提供，不替换已冻结的视觉证据。

```sh
npm run typecheck
npm run lint
npm test
npm run build
sh ops/junto-next/build.sh
npm run check:release-baseline -- --base-sha 03c8d6c7837263493ac75c5a12eb166724d8cc61
npm run test:release-baseline
WEAVEOPS_DRILL_EVIDENCE=1 node --import tsx --test --test-concurrency=1 server/integration/{next-follow-up.integration.test.mjs,direct-freight-ui.integration.test.mjs,migration-activation.integration.test.ts,ainuoke-storage-v2.integration.test.ts,direct-freight.test.mjs,next-direct.integration.test.ts,next-tracking.integration.test.mjs,follow-up.test.mjs,follow-page.test.mjs,personal-order-groups.integration.test.mjs,material-field-groups.integration.test.mjs,next-field-groups.integration.test.mjs,next-personal-groups.integration.test.mjs,next-group-scope.integration.test.mjs,next-factory-style-ui.integration.test.mjs,gps-ui.integration.test.mjs,next-ledger-loading-ui.integration.test.mjs,next-source-boundaries-ui.integration.test.mjs}
```

使用 [#237 运行环境](issue237-next-ledger-focus.md) 的 PostgreSQL、客户端和 Chrome 路径。Next 构建在干净提交上运行，开发时使用相同构建变量。实际业务页为 Junto Next 的 /transit，本次评审候选未上线。

## 同步主线与发布 · 2026-12-26 上海时间

[用户合并与上线授权](https://github.com/clearisok/zhixu-erp/pull/244#issuecomment-8082844094)。原分支 feat/242-arrival-items，HEAD 5cd83420208bdc1d931d79ad200ae35664dd1c9e，工作区干净。最新 main 090dcc294763939730a026ea44bfb4a47fb133ec 已合入 #246 和 #247。冲突限于接力、当前状态、索引、Next 功能文档及发布清单。两份历史摘要各自归档，V2 记录使用本次主线，冻结证据沿用主线。两项出运变更的代码和测试无需手动合并。

应用与采集服务版本分开核对。保留 0075、物料发布历史和独立进程，本次不迁移。实际合并、数据库备份、隔离恢复、切换及 Windows 验收记录见 [PR #244](https://github.com/clearisok/zhixu-erp/pull/244)、[#242](https://github.com/clearisok/zhixu-erp/issues/242) 和 [#243](https://github.com/clearisok/zhixu-erp/issues/243)。

## Junto Next 组合发布

2026-12-26 上海时间。Codex 转录用户决定「允许协调，发布时保留两项功能」。仅合并 [PR #244](https://github.com/clearisok/zhixu-erp/pull/244)，不代替 [#245](https://github.com/clearisok/zhixu-erp/pull/245) 合并。成本工作区和出运评审分支不互相改写。

独立发布分支 chore/244-junto-next-release，起始工作区干净，基于系统管理员成本核算 94d6b292a1922d98a915b02c848db41c07b3592d，其主线祖先为 090dcc294763939730a026ea44bfb4a47fb133ec。逐文件核对 #244 的 f5201d93adbd23e3b996ef40ea6926e620465ab5 自同一主线新增或修改的 7 个代码与测试文件，包含这 7 个文件的完整差异。保留成本界面、只读服务、历史目录和权限，保留独立的物料和个人账号服务。两份 V2 记录分开核对，运行版本和回退点以发布前实际挂载为准。
