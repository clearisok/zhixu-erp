# #309 · 面辅料国内领料自动识别

2026-12-30 · [方案 v1](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8209258114) · [用户批准的开发范围](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8209351997)。只限 Next 直采物料追踪。未授权启用额外报表、真实批量采集、合并、部署或代验收。

当前适用[批量补采修订](#修订批量补采与故障隔离)。以下为原版本记录。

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

- 在锁定依赖的 Node 24 环境按 Next 构建配置运行 `npm run build` 与 `npm run server:build`。运行 `npm run typecheck`、`npm run lint`、`npm test`、`npm run test:release-baseline` 和 `npm run check:release-baseline -- --base-sha 73311721246cfbeae0c3658262a166b67f30b0f2`。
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

## 修订批量补采与故障隔离

2027-01-02 · [用户决定](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8297239544) · [回退记录](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8288015563)。此次替代上文逐款补采与补采失败阻止原出运发布的处理。原出运自身失败时仍保留上个完整快照。无新增账号、权限、价格字段、用户操作或 UI 改动。

### 读取和核对

1. [主表](../../../tools/ainuoke-bridge/ainuoke_bridge/next_ledger.py)按原规则双读成功，立即返回原始账表。进程内保留本轮数据和已用额度。[出运同步](../../../server/local-edition/direct-sync.ts)继续读取发票、报关和六张适用账表，完成原有核验后才独立请求补采。重开目录、重读主表、原表失败或已尝试领取均使前次任务失效。
2. [精确合批](../../../tools/ainuoke-bridge/ainuoke_bridge/next_issues.py)只按本轮目录与主表共同核实的完整键授权。按可见出库明细去重数预估装批，不拿估算作分类证据。面料每批最多 24 个工厂款，辅料最多 48 个业务款。仅使用同字段精确等值。面料每个键分别附相同的类型条件，另查不带类型条件的全量，逐款核验两类互斥且覆盖全量。辅料直接核验逐行类型、工厂款和明细 id。任何错款响应都不能作为依据。
3. 超 750 行按完整键拆小，单键仍超限才按精确日期重读。逐级核对总行数、首页内容与出现次数，按日合并后再排查冲销。单日超页或覆盖不足保留待核。一个款号的类型异常不解除其待核，也不否定其他已独立核齐的款号。
4. [剩余额度](../../../tools/ainuoke-bridge/ainuoke_bridge/next_issue_stage.py)限制主表和补采合计 420 次、256 MiB、净执行 300 秒。其余独立报表耗时计入原 600 秒目录窗口。两项余时取小，补采预留 12 秒，Node 另有超时保护。SDK 重试照计，缺少准确大小的失败尝试按单页上限扣减可用流量。
5. [失败隔离](../../../server/local-edition/issue-capture.ts)只包围可选读取。补采不可用时发布原出运和本轮 v1 空证据。可选证据超出传输或组包限制时丢弃，不截断拼接。跨请求、身份异常、撤权、租约失效、原报表及接收校验错误仍阻止发布。原应用未确认本轮证据时不得标记已消费。原出库和成本、真实发货与到厂计算不变。

### 隔离验证与启用检查

- [预算与合批](../../../tools/ainuoke-bridge/tests/test_next_issue_stage.py)采用 1,008 份合成合同、30,240 行主表，216 个面料和 144 个辅料候选。模拟主表 84 秒、独立报表 300 秒、补采 132 秒。主表 84 次、面料 54 次、辅料 12 次，净执行 216 秒，总历时 516 秒。该结果仅说明给定数据分布下的行为。
- [链路故障注入](../../../server/integration/next-issue-tail.test.ts)以断网上游运行实际会话进程，校验九张原表全部完成后才补读。覆盖截断、超时、进程退出、无效证据、开关回退、跨批旧证据、身份及租约故障，核实新出运指针和应用消费确认。
- 启用时由整合方核对三端版本和开关、完整同步、原出运指针与消费回执。观察 [脱敏指标](../../features/NEXT_EDGE.md)，抽核面料国内、混合辅料、纯出运对照。零行或降级仍需回查，不以合成测试替代真实验证。回退沿用原三端开关协调关闭流程。

### 2027-01-02 修订复测

代码提交 [`06dd45db`](https://github.com/clearisok/zhixu-erp/commit/06dd45db79deb761dc78f0a5ea7d57d571de0c2e)，主线 `418778a833fa632f94588b9d93747387ab1285ba`。仅使用模拟上游和隔离数据库、浏览器。类型、静态检查、默认与 Next 构建、服务端构建、Next 构建标识和发布范围检查均通过，无 UI 路径变化。全量单测 1,169 项、发布基线 192 项、目录与同步 164 项、Next 专项 130 项、分项权限 11 项、网页 8 项均通过。各组有重叠。

Python 全套通过 309 项，按原条件跳过依赖独立工具的 12 项草稿测试。单独复跑 Next 与内网 59 项全部通过。交付脚本测试通过 94 项，跳过 1 项仅限 Windows 的入口测试。以上不代表远端检查、真实启用、样本核对或用户验收。

使用前述工程复核命令。目录组执行 `npm run test:ainuoke-catalog`，网页组和权限组沿用前述命令。Next 专项增加 `next-issue-tail.test.ts`。Python 在桥接目录执行 `python3 -B -m unittest discover -s tests`，另用 `-p 'test_next*.py'` 和 `-p 'test_edge*.py'` 复核。

### 同步合同附件防重主线

2027-01-02 · [#344](https://github.com/clearisok/zhixu-erp/pull/344) 从干净的 `f6e86e1079a898512e8c88023413dc3e9de217c9` 同步 [#340](https://github.com/clearisok/zhixu-erp/pull/340) 合入后的主线 `73311721246cfbeae0c3658262a166b67f30b0f2`。保留原补采和出运保护，保留 [合同附件防重 v1.3](issue326-batch-review.md)、分项权限、发送前核实及回执保护。仅共享文档和发布清单发生冲突。原测试结果属于同步前版本。

整合提交 [`b7857931`](https://github.com/clearisok/zhixu-erp/commit/b785793168ec8d653ec67e0972c4e85edf5fb5d4) 的非文档文件逐项与对应父提交核对一致。两侧历史证据全部保留，新增合并决策记录。类型检查、静态检查、默认与 Next 构建、服务端构建、Next 构建标识和发布范围检查均通过，无 UI 路径变化。

断网运行桥接器全套 321 项通过，包含上轮跳过的 12 项草稿检查。另复跑 Next 与内网 59 项。合同附件独立断网测试 37 项、工具中继与权限及页面 24 项（含 6 项浏览器场景）全部通过。工具测试沿用核验过的独立工具解释器，在仓库根目录执行 `"$WO_ASSIST_PYTHON" -B server/integration/edge-upload-check.py`，再执行下列命令。

```sh
WEAVEOPS_TEST_JUNTO=1 node --import tsx --test --test-concurrency=1 server/integration/{edge-upload.test.ts,edge-review-drafts.test.ts,edge-plan-drafts.test.ts,toolbox-edge-permissions.integration.test.mjs,toolbox-writes-ui.integration.test.mjs}
```

单测 1,169 项、基线 192 项、目录与同步 164 项、Next 专项 130 项及扩展网页 8 项全部通过。各组有重叠。故障注入确认补采超时、截断和证据缺失时，完整原出运正常发布并收到消费回执，身份、租约、跨批证据和原出运异常仍会阻断发布。交付脚本 94 项通过，仅跳过 Windows 入口 1 项。上述结果来自隔离环境，未启用真实补采，未执行部署或用户验收。
