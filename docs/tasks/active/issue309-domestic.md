# #309 · 面辅料国内领料自动识别

2026-12-30 · [方案 v1](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8209258114) · [用户批准的开发范围](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8209351997)。只限 Next 直采物料追踪。未授权启用额外报表、真实批量采集、合并、部署或代验收。

## 只读证据 v1

- [采集](../../../tools/ainuoke-bridge/ainuoke_bridge/next_issues.py)复用已验证目录窗口、会话、时限及请求和字节预算。只查询存在未关联出库的完整工厂款（面料 6086913）或业务款（辅料 6086356）。面料全部与两个互斥筛选按行和次数对齐，辅料不附加仅出运条件，核对每行 CKType 和明细 id。筛选仅从本轮 6087051 推导。单页双读，超页后按候选日期双读。整款总行数、首页明细及其出现次数须与分日结果核齐。单日超限、日期缺失或面料分组不完整时整款不分类。来源错误或双读变化保留上一完整批，禁止补用旧证据。
- [证据](../../../server/local-edition/issue-evidence.ts)作为 6087051 的可选 issues 表随同一快照和摘要保存。版本、请求、源行位置、合同、明细、报表和固定字段关联。只保留匹配依据，无金额、单价、操作者、原始响应或独立写入。传输计入页数和行数，按原目录校验，重放不访问来源。旧包缺依据不分类。目录范围摘要沿用原算法，旧读端忽略扩展，旧接收端不接收扩展包。
- 新规则由各环境 WEAVEOPS_NEXT_DOMESTIC_ISSUES 控制，默认 0。须另获授权后先升级读取端、接收端及采集端，再在同一环境协调设为 1 并重启。采集与接收配置不一致时拒收。首次完整同步重算，应用端关闭并重启即可恢复原算法，停止补读须将采集与接收同时恢复为 0。保留原始快照和人工记录。

## 页面范围和验收

[用户决定](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8209351997)批准 v1 的原位交互。出库明细「出运单号」由「未关联」改为「国内领料 · 无需出运」，全部事件使用同一标识。出运汇总有国内领料时增加对应数量链接，点按切回出库。纯国内用完的预计日期从空值改为「无需出运」。无新增主表列、人工核销或写接口。

- [隔离用例](../../../server/integration/next-domestic.integration.test.mjs)使用虚构的面辅料记录，覆盖重复、归属冲突、预约、证据更正、成本与单耗、普通和含余两种口径、导出数量和标识、权限及浏览器。入库 100、已发 70、国内 10、预约 5、其他待核 4，余额 20，可建议 11。国内领料不补足需求，到厂缺口继续显示。
- 另获授权后核对面料国内、辅料混合、纯出运对照款的原单和新旧数量。核对重复同步、迟到修订、失效回退以及在途与到厂情况。禁止上传原始单据。未作真实验收或发布。

## 浏览器实测

2026-12-30 · Next 构建 `2e2b76270a784f250473790bcd425aaff21026b2` · Chrome 临时用户目录、隔离 PostgreSQL 16、合成数据。打开物料追踪 `/materials`，点击未出运零值进入出运页。国内领料 90 米，切换含多余仓显示 91 米，未出运均为 0。点击国内领料核对原单号和数量，全部事件保留相同标识。按开工仍有 100 米需求缺口，其他角色无权查询时返回 403。浏览器测试结束后临时服务已关闭，线上版本未变。

[桌面出运汇总](issue309/domestic-1440.png) · [手机宽度出库明细](issue309/domestic-issue-390.png)

## 上线前检查

额外报表与原统计表共享现有的请求、流量与时间限制。常规单页面料每个候选完整工厂款最多增加六次读取，辅料按业务款增加两次，超页拆日与重试另计。单日仍超限的明细保留待核。整轮超过预算则保留上一完整快照。上线前先在获授权的环境核实日期条件、候选款数和实际耗时。需要扩大预算时另行评估。未经授权不读真实样本。

## 工程复核入口

- 在锁定依赖的 Node 24 环境按 Next 构建配置运行 `npm run build` 与 `npm run server:build`。运行 `npm run typecheck`、`npm run lint`、`npm test`、`npm run test:release-baseline` 和 `npm run check:release-baseline -- --base-sha d53734b2cf7525d6cdc9068258cfd668f0af7c38`。
- 在 `tools/ainuoke-bridge` 下分别执行 `python3 -B -m unittest discover -s tests -p 'test_next*.py'` 与 `python3 -B -m unittest discover -s tests -p 'test_edge_guard.py'`。完整目录、传输与回执使用 [窗口](../../../server/integration/next-window.test.ts) 和 [内网发布](../../../server/integration/edge-journal.test.ts) 隔离用例。仅开启开关的同版本应用可确认已消费新增证据。
- 构建后用 `node --import tsx --test --test-concurrency=1 server/integration/next-domestic.integration.test.mjs` 复核专项用例，使用仓库自带的一次性数据库和浏览器测试工具。可另设 `WEAVEOPS_DRILL_EVIDENCE=1` 留存隔离截图。

2026-12-30 复核结果 · 业务代码 `2e2b7627`。Next 与服务端构建、类型检查、静态检查通过。全量 1,158 项、发布基线测试 192 项（与全量有重叠）、Python 39 项、指定集成测试 111 项均通过，无跳过。发布范围以原 main 完整提交核对。集成组使用同一 Node 命令依次运行以下文件。

```sh
node --import tsx --test --test-concurrency=1 server/integration/{next-domestic.integration.test.mjs,next-quantities.test.mjs,next-tracking-index.test.mjs,direct-freight.test.mjs,next-window.test.ts,next-direct.integration.test.ts,edge-journal.test.ts,edge-policy.test.ts,edge-runtime.test.ts,next-tracking.integration.test.mjs,next-ledger-viewport-ui.integration.test.mjs,next-start-follow.integration.test.mjs,next-follow-up.integration.test.mjs,next-material-changes.integration.test.mjs,cost-permission.integration.test.mjs}
```

## 2027-01-01 · 第三批整合

[整合授权](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8284024317) · [#313](https://github.com/clearisok/zhixu-erp/pull/313) · 主线 `4a1b2e22c2f493934e931bee2cb92ebb5342fe17` · 原分支 `712f9ef8d10827d772ded2de869ad8202977758d`。首段为原开发授权记录。本次只做整合、隔离验证和分支交付。启用、完整同步与样本核对按[另项授权](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8284041494)由整合对话处理。

[跨日冲销](https://github.com/clearisok/zhixu-erp/pull/313#discussion_r5094302530)在原提交可复现。整款超过 750 行后，仅取候选日期会漏掉其他日期的负数。新增[面辅料回归](../../../tools/ainuoke-bridge/tests/test_next_issues.py)覆盖分日完整、非候选日冲销、已知日期冲销、单日超限、总数变化、等量替换和类型分组缺失。按日期精确核对并保留重复次数。未扩大预算，默认关闭。

### 整合复测

整合提交 [`bf5a6dba`](https://github.com/clearisok/zhixu-erp/commit/bf5a6dba26a7e1a25f4523aac9e6c676ecdc57e8)。在上述主线基准下，保留两侧历史证据，追加业务规则和决策日志的合并记录。原截图未改动。类型检查、静态检查、默认构建、Next 构建及服务端构建、Next 构建标识核对均通过。发布范围检查通过。全量单测 1,168 项和发布基线测试 192 项均通过，两组存在重叠。

隔离数据库、模拟上游与临时浏览器下，Next 追踪、国内领料、成本、采集与接收等专项 128 项、分项权限 11 项、桌面与移动端网页 2 项均通过。Python 运行 `test_next*.py` 39 项及 `test_edge*.py` 10 项通过。各组均无跳过。未使用真实业务数据，不代表用户验收。

```sh
node --import tsx --test --test-concurrency=1 server/integration/{next-domestic.integration.test.mjs,next-quantities.test.mjs,next-tracking-index.test.mjs,direct-freight.test.mjs,next-window.test.ts,next-direct.integration.test.ts,edge-journal.test.ts,edge-policy.test.ts,edge-runtime.test.ts,next-tracking.integration.test.mjs,next-ledger-viewport-ui.integration.test.mjs,next-start-follow.integration.test.mjs,next-follow-up.integration.test.mjs,next-material-changes.integration.test.mjs,cost-permission.integration.test.mjs,next-demands.test.ts,next-field-groups.integration.test.mjs,next-order-capture.test.ts,next-order-cycle.test.ts,edge-network.test.ts,next-fulfillment.integration.test.mjs}
node --import tsx --test --test-concurrency=1 --test-name-pattern='^(edge upload and review|private account service|reconciled VAT draft|either endpoint|the independent generated number|only a scoped|a contract permits|stop revokes|only the closed|each mutation|manual PP)' server/integration/{edge-review-drafts.test.ts,edge-upload.test.ts,edge-plan-drafts.test.ts,toolbox-edge-permissions.integration.test.mjs}
WEAVEOPS_TEST_JUNTO=1 node --import tsx --test --test-concurrency=1 server/integration/{next-fulfillment-ui.integration.test.mjs,next-help-ui.integration.test.mjs}
```

### 同步侧栏切换后复测

[第一轮整合](https://github.com/clearisok/zhixu-erp/commit/66cf200f06e2ee7bd7ab9723d12b3f7d4e41c9c7)送达后，原分支从干净的 `66cf200f06e2ee7bd7ab9723d12b3f7d4e41c9c7` 同步主线 `d53734b2cf7525d6cdc9068258cfd668f0af7c38`。保留 [#339 侧栏切换](issue338-navigation.md) 的实现、测试和截图。沿用第一轮的国内领料实现与跨日冲销回归。网页组增加菜单切换、合同范围、跨模块范围和台账加载用例，核查离开保护和出运来源。

[同步提交](https://github.com/clearisok/zhixu-erp/commit/ccf86674014cd7018b830f6a2fea4310e62684ce) 复测通过。类型、静态检查、默认版、Next 与服务端构建、构建标识和发布基线检查均通过。全量单测 1,168 项、基线测试 192 项（与全量重叠）、Python 49 项、Next 专项 128 项、分项权限 11 项、扩展网页组 8 项均通过，无跳过。基线清单保留第一轮证据，在实际同步提交上复核同一份业务规则和决策日志。网页组命令如下。

```sh
WEAVEOPS_TEST_JUNTO=1 node --import tsx --test --test-concurrency=1 server/integration/{next-fulfillment-ui.integration.test.mjs,next-help-ui.integration.test.mjs,next-module-navigation-ui.integration.test.mjs,next-contract-scope-ui.integration.test.mjs,next-cross-scope-ui.integration.test.mjs,next-ledger-loading-ui.integration.test.mjs}
```
