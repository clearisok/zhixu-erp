# Next 管理页直达与订单流程

2026-12-22 · [需求 #212 方案 v1](https://github.com/clearisok/zhixu-erp/issues/212) · [Codex 转录用户决定](https://github.com/clearisok/zhixu-erp/issues/212#issuecomment-7954548382)

## V3 导航对照与批准范围

用户要求保留截图中的订单中间页，其他模块直接进入各自管理页。北京时间 22:23，本次 WeaveOps 会话针对以下对照确认实施，原话为「批准 v1，按此实施」。仅开发与隔离验证。线上、原始数据、权限设置、采集及 #210 其他建议均不在本次范围内。业务截图仅留在用户会话。

| 旧侧栏 | v1 侧栏 | 直接打开 |
| --- | --- | --- |
| 跟单台 | 跟单台 | 原首页 /workbench |
| 六个环节作为独立入口 | 订单流程 | /workbench?space=orders，只有报价权限时为 pricing |
| 报价试算 | 报价中心 | /quote-center 报价管理与对比 |
| 订单履约 | 订单中心 | /order-center 正式订单 |
| 采购协同、物料追踪 | 物料追踪 | /materials 物料台账 |
| 生产排单 | 生产排单 | /production-scheduling 排单管理 |
| 物流调度、出运批次 | 出运批次 | /transit 出运台账 |
| 经营核算 | 关账中心 | /closing-center 年度关账 |
| 款式档案 | 款式档案 | /styles |

[主导航](../../../components/foundation/app-shell.tsx)、[链接](../../../features/next-desk/flow-model.ts)、[功能说明](../../features/NEXT_DESK.md)与[发布影响](../../release/ui-changes/issue212-next-navigation-20261222.json)。桌面、手机与全局搜索的功能项共用同一份列表。工作区原六页签、明确选单与历史链接继续有效，业务实体的搜索结果仍按原单据定位。

## 工程基线与保护

独立工作树 `feat/next-order-flow-nav` 从已 fetch 及 GitHub 双重核实的 main `6dd3deb22b49dcd79d9c2014afe52411f10ba27b` 起步，初始暂存、未暂存与未跟踪均为空。原工作树 `feat/quote-workspace-requests` 的 HEAD 为 `884f055f29203e6e59dd09dfc9bf333dcaeee36b`，保留其未跟踪的 docs/AINUOKE_DATA_REQUESTS.md，SHA-256 为 `78d79f1bf20355cee87f9a1be065ce4157a0d8183c88f738696030c12ac079fc`。其他工作树保持独立。

截图对应 [bcf9ae2b](https://github.com/clearisok/zhixu-erp/commit/bcf9ae2bf93a687bf4f8dfd49ea255994eb2c076)，与本次 main 之间仅文档及清单有变化。复核旧版隔离构建的工作区模型与浏览器导航共 9 项通过。无数据库、存储、接口或部署配置变更。若需回退，恢复原应用导航增量即可，不回灌数据。

## 验收步骤

1. 在 1440 桌面、收起侧栏和 390 手机视口查看菜单，核对顺序与高亮。进入「订单流程」，从订单履约切至报价试算。再点「报价中心」，应直接看到报价列表和对比入口。依次点击其余管理项，每一项都应直接显示原管理功能。搜索功能名应得到相同目标。
2. 跟单台明确选第二份演练合同后进入物料追踪，应只有本合同的一行。后退，经履约路径进入采购协同，仍为同一行。清除选单后才恢复三行。从单据搜索返回订单流程后核对来源和合同，检查切换经营核算与历史返回不串单。
3. 验证仅报价权限和无可用环节的菜单。买手录入未保存的物料，尝试切换到订单中心，确认提示和原输入仍在。用旧链接核对静态浏览器标题、两份手册及 46 节本机图文。
4. 使用私有 Unix socket 的临时 PostgreSQL 16、合成订单、独立 Chrome 配置和现有 Node 24 运行时。实体手机、用户业务签收、合并及上线另行确认。

## 工程验收结果

2026-12-22 · [开发提交 f70ff32c8418b40ec0386b23c5facd208f49b381](https://github.com/clearisok/zhixu-erp/commit/f70ff32c8418b40ec0386b23c5facd208f49b381) 已核实远端。验收记录阶段从同一分支该提交的干净工作树开始，仅绑定 D212 的 Git 证据并更新文档。macOS，Node 24.24.0，Chrome 159.0.8154.113，临时 PostgreSQL 16.15，客户端 16.2。各组有交集，分别计数。

| 检查 | 实测结果 |
| --- | --- |
| 类型、lint、默认构建 | `npm run typecheck`、`npm run lint`、`npm run build` 通过。沿用现有项目 Node 解决内置运行时无法加载原生构建包的问题。构建仍提示个别分块大于 500 kB |
| 常规回归 | `npm test` 1098/1098 |
| 发布守卫 | `npm run check:release-baseline -- --base-sha 6dd3deb22b49dcd79d9c2014afe52411f10ba27b` 通过，13 页、68 项能力、V3 四个 UI 路径。 `npm run test:release-baseline` 191/191 |
| 本机 Next 和普通 Server | 本机版 13/13，普通 Server 导航 25/25。旧手册 46 节与历史图片保留 |
| Junto Next 隔离构建 | 干净提交生成 weaveops-next-junto-v5，构建标志 f70ff32c。Next 与 GPS 联合测试首次 61/62，时点恢复用例找不到 pg_dump。仅向该进程 PATH 加入已有客户端后全组 62/62，含备份恢复与附件比对 |

桌面 1440 × 1000 和手机 390 × 844 实测跟单台、订单流程、所有管理项与功能搜索。订单流程默认进入订单履约，切换六环节始终只高亮「订单流程」。直接打开管理模块时无流程页签。另测桌面收起、手机抽屉、仅报价可见、无环节可见、按合同返回与清空、单据定位和未保存离开保护。测试库仅为演练财务角色补充物料读取权限。报价新建按钮受该角色原有权限限制。

以下命令在独立工作树内运行，使用支持花括号展开的 shell 和已配置的 Chrome、隔离 PostgreSQL 及其客户端目录。每次构建后验证对应模式。

```sh
/bin/sh ops/junto-next/build.sh
PATH="$WEAVEOPS_TEST_PG_CLIENT_BIN:$PATH" WEAVEOPS_TEST_JUNTO=1 WEAVEOPS_DRILL_EVIDENCE=1 node --import tsx --test --test-concurrency=1 tests/next-*.test.mjs server/integration/{next-module-navigation-ui,next-cross-scope-ui,next-source-boundaries-ui,next-help-ui,next-finance-scope-ui,next-mobile-reconciliation-ui,next-order-toolbar-ui,next-contract-scope-ui,next-fulfillment,next-prelaunch,next-fulfillment-ui,gps-ui,gps}.integration.test.mjs server/integration/gps-model.test.mjs
/bin/sh scripts/next-local/build.sh
node --import tsx --test --test-concurrency=1 tests/next-flow.test.mjs server/integration/{next-module-navigation-ui,next-contract-scope-ui,next-cross-scope-ui,next-help-ui}.integration.test.mjs
NEXT_PUBLIC_ZHIXU_ORDER_READ=snapshot NEXT_PUBLIC_ZHIXU_MASTER_SETTINGS_AUTHORITY=server NEXT_PUBLIC_ZHIXU_QUOTE_AUTHORITY=server NEXT_PUBLIC_ZHIXU_QUOTE_WRITER_MODE=writable NEXT_PUBLIC_ZHIXU_IDENTITY_MODE=session npm run build && NAVIGATION_EVIDENCE_DIR="$TMPDIR/ordinary" node --import tsx --test server/integration/server-navigation-continuity.integration.test.mjs
```

## 评审材料与边界

本机会话交付的 WeaveOps-212.html 内嵌 30 张原始截图，可切换宽度和页面。逐图复核尺寸与载入，检查视口无水平溢出、放大和关闭。截图来自 f70ff32c 的实际 Chrome 页面及演练数据。原图、运行日志保留在仓库外。未更新历史截图基线。

| 本地文件 | SHA-256 |
| --- | --- |
| WeaveOps-212.html | f868f22eeefd7994782219dfaabdc3ba82be0741a824c5aebf06e6d9b8115664 |
| screenshots.sha256 | c8686a60284a810ce444d006f01054b1f3e8dd449a8b2267e2e27680c0301fbb |

[Project #1 筛选](https://github.com/clearisok/zhixu-erp/issues?q=is%3Aissue%20project%3Aclearisok%2F1%20label%3Aproduct) 已查到 #212。当前连接未能读取字段选项及写入状态，Start Date（2026-12-22）和 Review 待有权限时核对。以 Issue 记录批准、PR 和测试。未连接线上业务库，未更新在用应用，未合并、部署或恢复采集。实体手机与实际岗位待用户签收。
