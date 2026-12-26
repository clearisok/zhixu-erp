# Next 出运批次 · Refs #252 · Refs #253

2026-12-26 上海时间。本次 Codex 对话审批卡，Codex 转录用户决定。开发并提交同一个 PR 评审，无合并或上线授权。不触及现网及其他分支。feat/252-shipment-merge 起点为已刷新核实的干净 origin/main 88c4dec6efb6e1f364c8f106a5f4f80c87c01bf2。

- [#253 v1-A 对照](https://github.com/clearisok/zhixu-erp/issues/253#issuecomment-8083919534) · [原决定](https://github.com/clearisok/zhixu-erp/issues/253#issuecomment-8083937546)。「批准 #253 v1-A，逾期 → 当日预计 → 暂未报关等待处理 → 在途 → 已到厂，开发并提交评审」。
- [#252 v1 预览](https://github.com/clearisok/zhixu-erp/issues/252#issuecomment-8083913886) · [原决定](https://github.com/clearisok/zhixu-erp/issues/252#issuecomment-8083937296)。「批准 #252 v1，归入已有发票，开发并提交评审」。仅暂未报关原组，已有发票核对后签入，保留到厂依据，不回写来源。

## 第一阶段 · 跟进优先

只排序筛选产生的副本，先排完整结果再分页。保留状态、快照业务日和已有导出列。Node 24.24.0 运行 node --import tsx --test server/integration/direct-freight.test.mjs 的 12 项以及 npm run typecheck 通过。涵盖重排、缺日期、同日不同编号、跨页和导出顺序。回退只需还原列表比较器及其调用。

## 第二阶段 · 人工归并记录和整票验证

起点 2b27d3964ebfc6f449ca3262a61c3f994e6464bb，工作区干净且已核实送达。仅本次开发环境。见 D252、0076、server/cargo/merge-routes.ts 和 shipment-merges.ts。原票登记和新关联共享事务锁。请求内先验证全体归属、原号及成员，再按合同筛选。逐次校验归并前后范围，只有原登记凭据和新关联同时吻合时才扩展本次读取的范围。不会修改原登记或采集快照。读取授权不含归并审计中的成员详情和操作者。写入需实时 order.view、style_progress.read、style_progress.edit 及同源校验。

隔离 PostgreSQL 16.15 合成合同，迁移和到厂归并 14 项通过，含从 0075 前向升级、同票补号、改票、数量漂移、并发一次生效、过期、权限、日期和预计日补录不计入实收。迁移测试初次比较时错误过滤了 0075 已有备注权限，已限为仅在本轮应用 0075 时排除新增行，复测通过。涉及新表和最小授权，禁止在未获发布批准时写真实库。

## 第三阶段 · 归并界面和跨页核对

从干净的 e7289116ce88aff1756de4eba5048f4c22e7370a 开始，远端已核实。复用 #242 物料表和现有弹窗，只有精确核对后才能提交。改变输入立即撤销预览。全局和单合同查看按原权限，写入按整票范围。追加连续两次归并后上游补号、原票预计日早于新增行自身预计日的回归。重核原票预计日，防止正式补号导致重复或单纯因汇总时效变化丢失已核实的签收。

- 1440 桌面及 390 窄屏在隔离 Chrome、合成订单验证。暂未报关原单 ISSUE1 的纯棉罗纹 12 米，输入 NEW-CX 并核对，展开整票可见 372 行。输入无效号后不能提交，取消无写入。先在隔离库登记 371 行，随后从单合同入口归并，刷新核对同一日期 372 行。只读账号没有归并入口。输入原单号只匹配合并后的目标票。
- 另在同一套件加入 27 票同前缀的逆序测试数据，包含逾期、当日预计和在途。在两页检查顺序，用 ExcelJS 读回浏览器实际生成的工作簿，完整筛选结果 27 票逐一相符。运行角色不能读取归并审计详情或修改归并表。截图只来自隔离环境，随 Codex 对话交付。Windows 真实验收需待获批上线。
- 补全 D252 的前向文档证据前，旧基线自测报告决策记录有变。追加 e7289116 的决策证据，保留原证据和所有截图。以 88c4dec6 为基线，npm test 1,108 项、npm run test:release-baseline 192 项及发布守卫 6 个界面路径通过。
- 类型和 lint 通过。Node 24.24.0、隔离 PostgreSQL 16.15 及本机 Chrome 联合回归 81 项通过，无跳过。执行下列命令。验证环境参考 [#237](issue237-next-ledger-focus.md)，验证与日后真实发布分开记录。

```sh
node --import tsx --test --test-concurrency=1 server/integration/{next-follow-up.integration.test.mjs,direct-freight-ui.integration.test.mjs,migration-activation.integration.test.ts,ainuoke-storage-v2.integration.test.ts,direct-freight.test.mjs,next-direct.integration.test.ts,next-tracking.integration.test.mjs,follow-up.test.mjs,follow-page.test.mjs,personal-order-groups.integration.test.mjs,material-field-groups.integration.test.mjs,next-field-groups.integration.test.mjs,next-personal-groups.integration.test.mjs,next-group-scope.integration.test.mjs,next-factory-style-ui.integration.test.mjs,gps-ui.integration.test.mjs,next-ledger-loading-ui.integration.test.mjs,next-source-boundaries-ui.integration.test.mjs,fresh-start.integration.test.ts}
```

## 同步 #248 并复验

2026-12-26 12:38 上海时间记录。Codex 转录本次对话的用户决定，见 [#252](https://github.com/clearisok/zhixu-erp/issues/252#issuecomment-8084696547) 和 [#253](https://github.com/clearisok/zhixu-erp/issues/253#issuecomment-8084696858)。

> 允许同步最新 main，保留双方记录，解决冲突并复测后提交 PR 评审。

feat/252-shipment-merge 同步前工作区干净，HEAD 和远端同为 88b8b34d4ea4dae97c5ee4079b9922f72f55a277。合入已核实的 main fb20208310f30bbaad8f5cc87bfbbb313a5b869c。冲突限于当前状态、接力、索引、决策日志和发布基线。双方状态和接力按 Git 原文[归档](../completed/2026-12-26-before-252-sync/)，保留 D236-C、D252 及全部原始证据。V2 影响记录的六个路径与批准范围不变。

合并提交 dcec715720ffa6f3cde6c5a5e5c4f82c8902e618 的父提交依次为 88b8b34d 和 fb202083。分别对比从共同起点 88c4dec6 到两个父提交的非文档增量，均与合并后相对另一方的完整差异逐字节一致。在干净合并提交上，按双父文档规则追加决策日志证据，原有文档和截图证据不改写。

## #255 评审修复及发布授权

2026-12-26 上海时间。起点为干净的 feat/252-shipment-merge 44e2e2b0d9ccfb29dd86ca7fc3dfb66d08a491a9，与远端一致。[首次评审](https://github.com/clearisok/zhixu-erp/pull/255) 在 fb202083 基线通过本地全量 1,108、基线 192、采集 13、联合 82 项及三组 GitHub 检查。Codex 转录本次对话的[上线授权](https://github.com/clearisok/zhixu-erp/issues/255#issuecomment-8087241830)和[补充决定](https://github.com/clearisok/zhixu-erp/issues/255#issuecomment-8087272577)。

> 批准合并 PR #255，先备份数据库，再部署到 Junto Next，我在 Windows 上验收一下。
>
> 允许协调，保留成本核算和双方功能
>
> 同意本次修复并复测后合并部署，保留原补录日

隔离 PostgreSQL 使用 11 月 1 日和 2 日的两笔海运分配，复现同票补号把原 11 月 19 日补录误改为 20 日待复核。重放时仅对原票时效、历史补录来源及日期均吻合的记录还原原日期，保留整票成员校验。新增回归检查重新读取、上游快照不变、补录不重复及来源和日期冲突。出运和跟进专项 22 项、类型与 lint 通过。此处记录授权和工程结果，实际部署及用户确认另行回填。

## 同步 #256

从干净的 049e16f7b5364e05fcc6fe1857fcb5f9ccd1fc76 将已核实的主线 b0fc4f1acb71441e18db085bebdb557e63b32c05 合入 feat/252-shipment-merge。沿用用户同步最新 main 并保留双方记录的授权。[双方原始状态](../completed/2026-12-26-before-255-sync/)保留。D236-D、D252 和既有见证均保留。货运投影自动合并，出运回归文件保留双方新增测试和导入。联合发布保留成本核算，#256 服务和本次应用分别复核。

合并检查点 23983404a0a4a17ed4aec1b9ada50c7bf4ea398c。新增双父见证，不改写历史证据。对照两个共同改动的货运文件，新增和删除行与原出运分支相同，其他非文档增量逐字节一致。
