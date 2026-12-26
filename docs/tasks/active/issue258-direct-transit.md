# Next 独立出运页只显示艾诺科 · Refs #258

## v1-A · 用户决定

2026-12-26 17:54 上海时间，Codex 转录本次对话中的[用户批准](https://github.com/clearisok/zhixu-erp/issues/258#issuecomment-8090183199)，对应[界面对照和方案 v1-A](https://github.com/clearisok/zhixu-erp/issues/258#issuecomment-8088345347)。

> 批准 #258 v1-A，出运批次只显示艾诺科，手工台账旧链接转到物流调度，开发并提交评审。

分支 `feat/258-transit-direct` 从已核实的干净 origin/main `4a250688645052f2eef119acda226c53dcc667db` 开始。仅开发与 PR 评审。合并、Junto Next 发布及 Windows 业务验收分别记录。

## 界面和导航 · V3

| 场景 | 原行为 | v1-A |
| --- | --- | --- |
| 直采版出运批次 | 页头「艾诺科 / 手工台账」 | 去掉整组按钮，保留刷新、同步时间、延迟提醒和快照日 |
| 侧栏或移动主导航 | 可继承其他页面的手工来源 | 仅带明确选择的合同，直达艾诺科 |
| 旧手工出运链接 | 独立手工页 | 替换当前地址，进入「订单流程 → 物流调度 → 手工台账」。旧行、批次和筛选丢弃，可能需要在合同内重选批次 |
| 跟单台手工「出运台账」 | 独立手工页 | 直接打开该合同的手工物流调度 |
| 手工物流调度 | 带有「批次明细与核对」回链 | 去掉回链，保留手工批次卡片、详情及原权限下的登记 |

沿用 [D209 和 D258](../../DECISION_LOG.md)。明确 source=gps 的链接仍读取艾诺科。原 source=manual、旧行或批次定位，以及未指定来源而仅带 q 或 filter 的原手工链接进入物流调度。指定合同不可见时不扩大范围。直采读取失败或无数据不显示手工兜底。物料追踪、排单和非直采版本继续沿用原规则。没有 API、表、权限、同步或数据改动，回退仅还原页面和导航。

## 验证

- [导航单测](../../../tests/next-flow.test.mjs) 验证明示合同、编码、权限和手工来源在不同页面的传递。
- [浏览器导航](../../../server/integration/next-ledger-loading-ui.integration.test.mjs) 以隔离 PostgreSQL 和 Chrome 运行 1440 × 1000 及 390 × 844，检查旧书签、手工物流调度、主导航和来源切换。比对导航前后的整份手工台账，另测读取失败和权限边界。
- [非直采来源隔离](../../../server/integration/next-source-boundaries-ui.integration.test.mjs) 保留原手工批次入口。[直采出运](../../../server/integration/direct-freight-ui.integration.test.mjs) 复验全局和合同、归并、到厂、筛选排序与导出。[焦点恢复](../../../server/integration/next-tracking.integration.test.mjs) 复验切窗、空白点击和权限变化。
- 本地合成数据的检查结果和截图随评审提交，最终提交和远端检查回链 [#258](https://github.com/clearisok/zhixu-erp/issues/258)。后续若获授权部署，在 Windows 验收全局列表、单合同及手工历史去向，复核归并和到厂入口，不使用真实单据做试写。

## 本地工程检查 · 2026-12-26

代码和浏览器构建来自 [7d98eba3679e481ef200e344e4eaee11febbe962](https://github.com/clearisok/zhixu-erp/commit/7d98eba3679e481ef200e344e4eaee11febbe962)，[检查点](https://github.com/clearisok/zhixu-erp/issues/258#issuecomment-8090372119)已核实远端一致。后续从该干净提交追加 D258 的文档证据与本轮验证结果。未改历史文档哈希或基准截图。

Node 24.24.0、PostgreSQL 16.15 临时库、Chrome 159 独立配置。类型、lint、常规构建和 Junto Next 本地构建通过。补入决策文档证据后，发布基线检查覆盖 6 个界面文件，基线自测 192 项和常规测试 1,109 项均通过，无跳过。两套计数存在重叠。

```sh
npm run typecheck
npm run lint
npm run build
sh ops/junto-next/build.sh
npm run check:release-baseline -- --base-sha 4a250688645052f2eef119acda226c53dcc667db
npm run test:release-baseline
npm test
WEAVEOPS_DRILL_EVIDENCE=1 node --import tsx --test --test-concurrency=1 server/integration/{next-follow-up.integration.test.mjs,direct-freight-ui.integration.test.mjs,migration-activation.integration.test.ts,ainuoke-storage-v2.integration.test.ts,direct-freight.test.mjs,next-direct.integration.test.ts,next-tracking.integration.test.mjs,follow-up.test.mjs,follow-page.test.mjs,personal-order-groups.integration.test.mjs,material-field-groups.integration.test.mjs,next-field-groups.integration.test.mjs,next-personal-groups.integration.test.mjs,next-group-scope.integration.test.mjs,next-factory-style-ui.integration.test.mjs,gps-ui.integration.test.mjs,next-ledger-loading-ui.integration.test.mjs,next-source-boundaries-ui.integration.test.mjs,fresh-start.integration.test.ts,next-contract-scope-ui.integration.test.mjs,next-cross-scope-ui.integration.test.mjs,next-module-navigation-ui.integration.test.mjs,next-material-trial-ui.integration.test.mjs}
```

23 个文件的联合回归 91 项通过，无跳过。合成手工批次 NB-26080 在原合同的物流调度可见，另一合同 NB-26081 未混入。回到出运批次仍限定同一合同，读取失败可重试，空快照显示 0 批。物料手工入口可用，非直采版的 716 单完整加载和手工切换通过。另验证归并和到厂、27 票筛选结果与导出一致，以及失焦返回、空白点击和撤权保护。导航前后手工台账完全一致。

评审材料为该构建的 Chrome 原图，随 Codex 对话交付。两种宽度各有全局出运、单合同出运和原合同手工物流调度三张图。可用上面的命令和隔离测试环境复现，图片目录见运行日志中的 Isolated evidence。此次没有部署、线上写入或 Windows 人工验收。

## 同步 PR #259 · 2026-12-26

22:10 上海时间在本次 Codex 对话记录用户决定「先解决冲突」。从干净的 `feat/258-transit-direct` 及已核实远端 `a747fb55b2dba5e6628ce8cc84e9c7bf5d46bfcb` 合入 main `2fc11be02cf05ac1d5dc6ba1734baba15274d270`。冲突限于状态、接力、决策日志、索引和发布清单。双方原状态和接力逐字节归档，保留 D258、D254-A、D204-V5、D230-C1 和 D230-C1.1，V3 影响记录更新比较基线。主导航和直采出运浏览器测试自动合并，去掉 diff 的对象编号和行号后，10 个代码及测试文件的补丁与原评审逐字节相同。无新增交互、合并或部署授权。

合入主线后的本地检查使用 `dcc9eaa2b4166474a091e8cc511a464bb24ece1c` 的应用和测试。已按实际两个父提交核对 785 条历史证据，使用该次合并的决策日志追加一条共同后继。未改旧证据及截图。复用上文检查命令，基线替换为 `2fc11be02cf05ac1d5dc6ba1734baba15274d270`。另运行以下四个文件，19 项通过，包含 Chrome 原生 125% 缩放下的滚动和分页、按开工跟进、四档出运风险、同版汇率与订单选价。

```sh
WEAVEOPS_DRILL_EVIDENCE=1 node --import tsx --test --test-concurrency=1 server/integration/{next-ledger-viewport-ui.integration.test.mjs,next-start-follow.integration.test.mjs,start-follow.test.mjs,next-fx-ledger-ui.integration.test.mjs}
```

类型、lint、常规构建和 Junto Next 本地构建通过。发布检查覆盖 6 个界面文件。常规测试 1,113 项、基线自测 192 项、原 23 个文件联合回归 92 项均通过，无跳过。Chrome 复核手工书签、单合同导航、出运列表、归并、到厂和导出。构建与集成使用本地合成数据，未部署本次改动。最终提交、远端送达及 GitHub 检查见 [PR #259](https://github.com/clearisok/zhixu-erp/pull/259)。

## 发布授权与 #245 同步 · 2026-12-27

00:27 上海时间记录，[Codex 转录本次用户决定](https://github.com/clearisok/zhixu-erp/issues/258#issuecomment-8097795315)「批准合并 PR #259，先备份数据库，再部署到 Junto Next，我在 Windows 上验收一下。」从已送达且干净的 `43feb4bc61eedd73114be780ecab63e5987dd8f6` 同步 [#245 运行版本](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8096603067) 对应主线 `9942623333d325ee13c46839c9cc4c9171ea351c`。只在五个文档及清单文件解决冲突，保留双方证据。按零上下文比对，十个代码及测试文件的新增和删除行与原评审完全一致。复测、CI、备份、上线与验收分别回链 [#258](https://github.com/clearisok/zhixu-erp/issues/258)。

同步证据绑定 `b258225d1194f2c1c8175259d0197ee3bd1b339e` 的决策日志。保留双方 799 条原发布证据。类型和两种本地构建已通过。当前运行包及成本服务均核实为 99426233。最终验证与发布结果以 [#258](https://github.com/clearisok/zhixu-erp/issues/258) 和 [PR #259](https://github.com/clearisok/zhixu-erp/pull/259) 的对应完整提交记录为准。
