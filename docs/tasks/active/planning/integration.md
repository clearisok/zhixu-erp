# 动态排单 V1 与物料追踪重构的集成方案

2026-12-24 · 待确认 · [本地范围与恢复点](README.md)

**建议先由物料追踪确定生效需求和单据身份，再接只读试算。** 采购跟单员在物料追踪修订需求，计划员在试算页核对停工影响，物流人员据此拆分候选批次。当前版本没有发运、调拨、占库或改正式排单的命令。

已核对本分支起点 `24e2190c860a8686ef065b9d6a421c5fc7166a7d` 的 [V4 物料追踪](../issue226-next.md)、[V5 需求确认](../issue226-demand.md) 和下列代码。#230 指并行的 `feat/230-material-follow-up`。仅按本次任务约定分工，未读取另一工作树未提交内容，未核实该分支最终字段、接口或部署状态。第 3 至 10 节中拟新增的能力均未正式接入。

## 1. 本模块文件

代码集中在仓库根目录的 [planning/](../../../../planning/)。完整增量可在本分支用 `git diff --name-status 24e2190c860a8686ef065b9d6a421c5fc7166a7d..HEAD -- planning docs/tasks/active/planning` 核对。

|职责|文件|
|---|---|
|输入与计算|`model.ts`、`schedule.ts`、`stock.ts`、`engine.ts`、`shipping.ts`、`compare.ts`、`incremental.ts`|
|工作台、时间轴、分色排单、试算与比较|`app.tsx`、`views.tsx`、`scenario.tsx`、`editor.tsx`、`style.css`|
|离线业务副本与回放| `local-source.ts`、`local-catalog.ts`、`local-catalog.test.ts`、`local-mode.ts`、`local-picker.tsx`、`local-freight.ts`、`local-manual.html`、`local-browser.mjs`|
|独立入口、合成样本、HTTP 与本机数据库|`index.html`、`preview.mjs`、`sample.ts`、`api.ts`|
|织序原页面本机演示|仅由 `preview.mjs` 加载 `demo-build.mjs`，`demo-shell.tsx` 和 `demo-context.tsx` 复用原壳、排单日历、物料页与批次，其他 `demo-*` 文件提供本地读取和操作。见[演示与文件清单](../../../features/LOCAL_PLANNING.md)|
|导出与独立复核|`excel.ts`、`check_excel.py`|
|回归与负载|`schedule.test.ts`、`stock.test.ts`、`core.test.ts`、`shipping.test.ts`、`compare.test.ts`、`api.test.ts`、`excel.test.ts`、`acceptance.test.ts`、`incremental.test.ts`、`browser.mjs`、`benchmark.ts`，附加用例按 `planning/*.test.ts` 发现|

P17–18 仅在 43862 读取配对的离线快照，真实来源与假设见[本机验收手册](../../../features/LOCAL_PLANNING.md)。归档读取器、来源标识、分色试分和模拟账户不可移植为正式业务权威。

P16 已在本机验证原组件承载试算和跨页查看的交互。预览构建中的模块替换、身份占位、样例数据和同源 `/api/demo` 只为演示服务。后续正式接入时应移除这些绑定，按下文合同和权限约束对接。

## 2. 可以复用到哪里

- [输入契约](../../../../planning/model.ts)与 [calculate](../../../../planning/engine.ts) 可直接用于规范化数据的只读试算。`schedule` 复用现有 `isCalendarWorkingDate`，`stock` 复用 `normalizeSourceUnit`，`shipping` 沿用 Next 的 `moveModes`，空运按 D224-A 的 6 个自然日。`compare` 只枚举同组、同合同、同完整款号相邻且未锁定的异色段。`incremental` 只在可分离时按合同、组别、库存池复用计算，权限或身份变化后应重建计算实例。`excel` 按已计算结果生成六表。
- `views.tsx` 等可复用表格、明细和操作逻辑。正式入口须接 Next 会话、数据范围、导航保护与权限，替换 `app.tsx` 的 `sample()`、整份输入提交及本机历史读取。`preview.mjs` 和 `api.ts` 只服务本机单用户预览。正式包不加载合成数据，不沿用本机同源检查充当登录。
- 现有累计排单、需求确认、来源归属、国内可发判断和整票物流继续由原服务维护。V1 的 `Result` 是方案计算结果，不能作为新的上游事实。

## 3. 物料追踪需要交付的字段

|输入|已核实依据|对接要求与缺失处理|
|---|---|---|
|身份与范围|`server/cargo/contract-scope.ts` 的 `ownedContracts`、`gps-view.ts` 的 `matchContracts`|提供有效订单 ID、物理订单 ID、来源 ID 与合同号、完整工厂款号、品牌、稳定颜色 ID、色号、适用 PO / 尺码 / 体型。`Order.id` 代表唯一分行。内部单号和款号仅作业务属性。映射歧义时保留异常，不按简称或相似色借料。|
|生效需求|`demand-contract.ts` 的 `DemandRow`、`demand-model.ts` 的 `demandView().items`|提供 `key/version/fingerprint/status/reason/issue/quantity/unit`、申购明细 ID、原量、采用依据和适用件数。沿用 D226-V5 对厂供大身、条料、自购、客供和历史确认的判断。`auto` 与 `confirmed` 分列证据，`changed/review/blocked` 或有 `issue` 的行待核。旧确认值仍可展示，不作可靠齐套依据。`overseas` 单独处理，不生成国内出运建议。|
|物料与用量|`tracking-index.ts`、`tracking-values.ts` 的 `Material`，本地 `Material/Usage`|提供稳定物料及库存池 ID、品名、类别、规格、颜色、供应商、采购方式、用量来源、部位、工序、含损耗单耗或净耗与损耗率、固定量、最小批量、整批要求、计量粒度、换算方向和版本。若反推，先扣固定量并标参考。一个订单行对同池的重复用量目前待核，不可拆出两份相同库存。|
|国内及运输事件|`tracking-values.ts` 的 `d/ps/i/o/b`，`direct-freight.ts` 的逐明细去重和整票预计日|提供来源系统、单据类型、明细 ID、上游关联 ID、批号、原单位、数量、日期、撤销或冲销状态、预约日、拟发日、实发证据、方式、整票预计日、异常及到厂证据来源。入库、多余仓、出库、预约、实发分列。无归属冲销或单位冲突暂停建议。出运日期已过不能单独证明发出。|
|工厂库存与授权|本地 `stock.ts` 的 `StockEvent`，需仓库另供|每个独立池提供唯一盘点基准、截点、实收分录、锁定、领用、消耗及父子关系、授权合同、其他订单已占量和安全量。逐笔实收关联原出运，已领后消耗只推进状态。补录 ETA 不能替代实收。缺盘点或可靠扣减依据，工厂可用量未知。|
|时点和版本|`server/local-edition/direct-service.ts`、`tracking-page.ts`|提供业务日、时区、完整批次 ID、采集时间、发布状态、缺失原因、需求与换算规则版本、归属版本。刷新失败保留旧证据并标明过期。V1 的 `version/updated/stale/review` 不足以独立证明跨源一致性，正式接入须保留各来源版本。|

**映射示例。** 某批实发 900 条，后续分两次签收 200 和 300 条。保留一条 `ship` 和两条指向其 ID 的 `receive`。若两笔都在盘点后且已核实，工厂新增 500 条，余 400 条仅在时效有效时作为预计到货。盘点前的实收不可再次加库存。无法关联的签收先核对，禁止按整票 900 条追加。

## 4. 所需接口与一致性

当前 `GET /api/v1/cargo/gps/materials?view=tracking-v4` 由 [gps-routes.ts](../../../../server/cargo/gps-routes.ts) 分页返回，可能隐藏海外采购，`advice=1` 还会过滤行。`GET /api/v1/cargo/demand?orderId=…&key=…` 用于单行复核。两者保留现有用途。首屏、建议页以及逐行抓取详情都不能保证整批数据来自相同时点。

建议先做三项**服务端只读能力**，名称和对外路径待 #230 确认。宜在同一服务内批量调用，避免每种物料一次请求。

1. **批量取得需求。** 输入允许范围内的订单 ID 集合和业务日。返回完整性标记、归属与需求版本、规范化物料、采用明细、单位证据和例外。复用 `readDemandView`，不调用确认或撤销命令。
2. **按库存池取得可供事件。** 绑定相同版本，返回完整流水、授权范围、有效锁定和可追溯批次。库存池按工厂、规格、计量和授权边界隔离。跨合同共用须有明确授权，且必须纳入其他已占用或竞争需求。权限不足时仅返回许可的可分配量，无法安全确定就待核，不披露其他合同明细。
3. **按版本回查证据。** 由订单行、物料、来源明细 ID 回到原追踪详情。显示当前与试算时版本差异。无权、来源不可用、数据不完整与确认为零分别表达。

服务端在同一只读事务核对当前会话、归属、排单和确认记录，另固定对应直采快照。跨页使用绑定该版本的游标。若来源被替换、授权变化、分页中断或关联版本不一致，停止生成新建议，保留旧方案及原因。每次读取、回查、保存和导出都重验 `order.view`、`style_progress.read`、`schedule.view` 及有效订单范围。需求历史沿用 `style_progress.view_history`。只提交允许更改的模拟参数，正式库存、归属、累计完成与身份由服务端重读。

## 5. 排单侧需要补齐什么

[正式排单接口](../../../../server/production-scheduling/routes.ts) 在 `/api/v1/production-scheduling` 下已有订单、组队列、排单和执行读取。`tracking-page.ts` 的 `trackingPlans` 仅取计划起始日与颜色，不能替代正式队列。拟通过现有排单服务批量提供下列信息。

|对象|映射与验收条件|
|---|---|
|订单分行|从物理 SO、稳定颜色、6087105 的 `sizeEvidence` 和已确认 PO / 体型取得行数。保留原始空值、待确认状态和明确 0。分色分码合计与订单总量核对。未指定颜色的整单排单需补数量分配，不能复制到每种颜色。|
|排单段|保留 `assignmentId`、版本、队列顺序、执行方、同组完整前序、日历快照和冻结原因。用首个实际可计划的生产日填 `Segment.start`。前段结束当天交接，后段不计完整工日。固定、已开工、已有执行或外发段禁止优化器移动。|
|数量|`Order.qty` 含已完成，`done` 为盘点截点前的已完成件数，`Segment.qty` 为本段剩余任务。取消保留既有产出，结束释放未做部分。举例，1800 件已做 300 件，再分 900 和 600 件，不重扣这 300 件。正式精确小数字符串无法无损表示成整数件时待核。|
|产能、报工与工序|组别关联地点和工作日例外，另需逐日产能、停工、加班、爬坡、历史效率样本和来源。计划日产、组内产能上限和实际报工分开。补每日分行产出、工序在制及领耗截点，不能把累计报工虚摊到过去各日。明确工序偏移、检验、安全缓冲、最小裁剪批量及整批规则。|

代码证据见 `server/production-scheduling/{repository,planning-preview,execution-preview}.ts`、`server/sales-orders/{color-identities,repository}.ts`、[排单计划](../../../features/SERVER_PRODUCTION_PLANNING.md) 和 [执行更正](../../../features/SERVER_PRODUCTION_EXECUTION.md)。

## 6. 数据库增量建议

本机分别用 `.tmp-planning-preview/scenarios.sqlite`、`.tmp-planning-real/scenarios.sqlite` 的 `planning_scenarios` 追加保存模拟输入与输出。本阶段没有新增 PostgreSQL 迁移，不导入本机方案。

- 继续用 `database/migrations/` 下 0034–0036 的资源、日历、排单版本与累计执行事实，0037 的仓库与线路，0071 的需求决定与定向换算历史。0039 是人工预计到仓计划，不能作为工厂签收凭证。
- 先核对新版来源已有持久化。对缺口再考虑前向增加分行与排单段分配、组日能力与工序参数版本、实绩和库存截点、事件父子关联与可追溯锁定。来源明细按系统和类型做幂等唯一约束，冲销关联原分录。同一实物量不能重复锁定、实收或消耗。
- 团队保存方案时另存方案所有者、可见范围、源版本集合、参数、计算和规则版本、结果与时间。原始事实、已确认占用和模拟分配分开。历史修订追加版本，复用现有操作日志，用户撤权后旧方案及导出同样受限。
- 仅当获批正式持久化后才确定迁移编号和索引，先检查与 #230 的迁移顺序。按订单、物料池、有效日期和事件 ID 支持批量读取。用隔离库验证前向重跑、最小权限、并发冲突和旧应用可读。应用回退时保留新增历史及旧记录。

## 7. 可能发生冲突的位置

以下是基线中需要协调的路径，不能据此认定 #230 实际改过这些文件。

|范围|协调方式|
|---|---|
|`features/next-desk/{material-desk,material-tracking,material-demand,material-events}.tsx`、`material-desk.css`、`app/materials/page.tsx`|物料追踪维护表格、核料、单据及原出运建议。本模块只消费获批的明细定位参数。|
|`server/cargo/{gps-routes,tracking-index,tracking-page,tracking-values,demand-contract,demand-model,demand-routes,direct-freight}.ts`|物料团队维护来源和业务判断。重点复核直接依赖的 `lead/moveModes/offset/round`、需求状态和单位语义，即使 Git 没有文本冲突也须重跑。|
|`server/app.ts`、`features/next-desk/desk.tsx`、`components/foundation/app-shell.tsx`、`app/workbench/page.tsx`、`features/production-scheduling/components/server-production-scheduling-page.tsx`|最后由一个整合者接入口、跨页定位、返回及未保存保护，保留独立权限。|
|`database/migrations/`、`docs/{CURRENT_STATE,AI_HANDOFF,PROJECT_INDEX,DECISION_LOG}.md`、`docs/features/NEXT_DESK.md`、`docs/release/`|按已确认提交对齐事实和迁移顺序，保留旧版本证据，不能用任一分支整文件覆盖。|

## 8. 建议的整合顺序

1. 分别完成 #230 与本地 V1 的用户验收。取得集成授权后，在新任务分支核对最新主线、两边完整 SHA、共同祖先和提交差异。只使用明确选定的已提交版本。
2. 先接 #230 的最终需求、单位和事件契约，保存合成契约样例。随后引入 `planning` 内核和单测，新增只读适配层。与旧页按同合同、同来源版本对齐需求、净入库、预约、已发和待核原因。
3. 再接生产队列及工厂证据。两条结果并列复核，分别标明原页按最早适用开工日倒推、动态试算按每日分段倒推。口径不同导致的差异须能解释到用料日和批次。缺少工厂证据时保留模拟或待核。
4. 最后接工作台入口、历史、导出和移动端。先保持只读，异常时关闭新增入口并保留方案，原有追踪、确认与排单继续可用。未在本轮进行任何合并。

## 9. 整合后的复验清单

下列是后续联合验收项目，实际本地执行结果另见 [阶段记录](README.md)。

- 运行 `node --import tsx --test planning/*.test.ts`，复核 18 个业务案例、随机守恒、跨年、锁段和插单。优先人工复算 A1 首日执行 900 件、用料 1080 米、余 240 米，次日材料支持 900 件但产能 800 件，两日完成 1700 件。核实共享库存 10000 个仅分配一次、包装短缺不阻断车缝、预约量不重复建议。
- 复跑 `server/integration/{next-tracking-index,demand-model,direct-freight}.test.mjs`、`tests/next-{readiness,gps,material,reconciliation}.test.mjs`。新增适配测试覆盖刷新跨页、重复与冲销、厂供/客供/海外、同款不同后缀、变更未复核、撤销、无换算、跨合同和分票实收。
- 在隔离 PostgreSQL 和受控会话中复跑 `server/integration/{demand-store,next-direct,production-scheduling,production-execution}.integration.test.ts`、`server/integration/next-tracking.integration.test.mjs`。模拟归属切换、撤权、版本过期、断线、只读与写入失败，验证越权的详情、历史和导出都不可见。对比试算前后正式排单、物料、库存和出运记录保持不变。
- 真实浏览器复查桌面及手机端，从物料行进入模拟、定位批次、调整颜色、保存比较、刷新恢复、返回筛选、撤销并下载六表。用 `python3 planning/check_excel.py <下载文件>` 独立复核，只有原始合成样本加 `--sample`。对比 `node --import tsx planning/benchmark.ts` 的分规模结果，另测实际接口分页、并发、内存和导出。
- 执行类型、lint、默认测试、前后端构建、`npm run test:release-baseline` 及 `npm run check:release-baseline -- --base-sha <整合时核实的完整主线SHA>`。UI 变更按[发布守卫](../../../features/RELEASE_BASELINE_GUARD.md)记录精确路径和授权，保留既有截图。

## 10. 仍需业务确认及另行授权的范围

**业务确认。** 工厂确认盘点是否含已领、已耗、锁定和在制，以及日切时区与迟到补录方式。计划员确认色码分摊、历史效率、锁段、补产与换色损失。采购确认固定备用、反推单耗适用范围、替代料、跨合同调拨和海外采购。物流确认实发与实收证据、可用线路、截单、计费币种和最晚采购周期。未确认的参数仅供模拟，未知费用与日期保留待核。

**授权边界。** 接入真实物料、仓库、人员与排单范围，修改公共路由、权限、正式数据库和生产配置，启用采集或同步，落地正式占用、领耗、调拨、改排单、改预约、下单或发运，均在本地 V1 之外。远端提交、PR、合并、部署或访问 Junto 也没有本轮授权。涉及正式数据变更须另行明确目标、备份、恢复及验收安排。
