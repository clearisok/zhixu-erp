## 2026-12-26 · Next 订单选价

[整单交期复核](QUOTE_FX_LEDGER.md)属于正式成衣订单。接纳后在「维护来源」选报价版本、颜色和方案，核对适用汇率、客户确认价及整单合计。缺交期可暂存意向。已有价格可从订单进入相应报价复核，交期、数量或来源变化使原预览失效。加工批次不使用这组销售价。

## 2026-12-22 · Junto Next 已上线 B 批

[新版交付](../tasks/active/phase13-junto-next-release-20261222.md)包含下述订单工具栏与金额范围调整。现用数据库和已有成交记录保留，试算依旧不入账。

## 2026-12-22 · #203 方案 v1 B 批候选

[验收记录](../tasks/active/phase10-finance-mobile-20261222.md)。正式订单查询区先为结果数留位，余宽不足时将订单范围、生命周期、来源、排序字段和方向收进原筛选弹层。入口数字为偏离默认值的条件数，搜索单独显示。改变侧栏和窗口大小不修改查询、页码、明细表列或其他页面的筛选。筛选弹层关闭后保留键盘焦点。

## 2026-12-21 · #192 v1 本地候选

Server 列表的数量、摘要、分页在请求中显示“加载中”，失败显示“加载失败”，成功为空时才显示 0 条。列表的 15 秒时限覆盖 fetch、响应体与解析，超时后可重试。查询、用户、权限变化和卸载时取消旧读取。保留单次预取消费、401 会话失效和 403 清空，无 Browser 回退。

物料提醒仅在同一批次的 RR 快照内复用同来源、账户、完整证据对应的目录、物料正文和目录适配结果。每单仍核实声明、版本、归属、身份、合同与时效。没有新增持久缓存，列表查询、排序、权限和业务计算不变。[隔离验证与限制](../tasks/active/phase2-20261221.md)。

## 2026-11-27 Issue177：用户批准 P1–P4 局部优化候选

关注区横排、删除指定常驻说明和计划归属重复对照；实际差异提示、精确交付行、作废历史、重新读取及维护保留。原工作台物料卡按真实自购需求项显示采购/入库记录覆盖、原状态完成率和已采购未入库明细；记录存在不表示完成，任一项完成未知则不展示整体比例，来源不可用不补0。复用原API/状态/缺口，没有修改规则、权限、关联、数据库或同步。保留快照过期时项数明确标上次来源，当前完成/缺口不作判断，旧缺口仅历史展开。非工作台共享调用保留原摘要。当前验证见[局部优化任务](../tasks/active/order-workbench-refinement-2026-11-27.md)；旧日期证据如下保留，不作为本轮结果。

## 2026-11-27 Issue177：正式订单工作台工程候选

用户已批准本地真实页面Demo、测试及PR，禁止合并/部署/真实数据变更。原详情保留加载、会话、来源/交期维护及未知请求保护，ServerOrderWorkbench负责精简身份、现有alert解释、前置交付、四执行模块、尺码矩阵及次级价格历史/诊断。提前GET交付不改所有权；尺码保留每槽原值、重复尺码槽位和异常，未知不补0、不合计。订单状态和艾诺科状态独立。

物料历史并入摘要操作区，来源与刷新按需展开。出货仅当前采集批次，不跨次累加。生产与关账复用原客户端/权限；未登记实际产量不显示0，分月不是财务确认数量。当前接口无整单变更时间线，明确未取得汇总，不补造历史。[实际运行入口](../tasks/active/order-workbench-demo-2026-11-27.md)与[工程/截图](../release/evidence/order-workbench-20261127/engineering.md)已提供，构建11053c10；真实API只读、维护保存用隔离库验证。工程/真实/人工/部署维度见[本轮任务](../tasks/active/order-workbench-2026-11-27.md)，用户体验及合并/部署仍待决定。以下历史保留原日期；0752不是本轮核实的当前线上版本。

## 2026-11-20 当前交付：订单删除与自动同步已验收

用户正式认可Staging订单删除和自动同步恢复；PR160已正常合并，main代码整合SHA 4e1f9a514c8ff6e9cf7289d724df33c32bc05368，实际Staging仍0752d64f309d68b6e52afbbd712d28e0d9db9c1e。删除合同仅凭完整成功目录双遍及历史身份/唯一BillNo证据进入source_deleted，保留业务历史，红色标签替代该来源过期而保留独立异常；重新完整出现才追加恢复事件。两真实合同无新自动任务、正常255合同两轮510/510成功，原142失败和未知保护保留。本轮无新业务规则或部署。[最终验收与保留限制](../tasks/completed/pr160-final-acceptance-2026-11-20.md)。下文各候选/未部署说明保持其原日期，不能覆盖本次最终状态。

## 2026-11-19 用户批准 v2：紧凑订单列表/详情（Staging待人工验收）

订单中心只保留订单列表。此前三Tab及迁入二级菜单的建议已由用户明确废止：移除款式进度列表、风险预警专用根路由/页面和入口，不开发Server接入，不删除数据库历史/共享接口。保留其他页面依赖的StyleProgressDetailPage、LegacyStyleProgressDetailPage、OrderStyleProgressSummary、MaterialControlTower及/order-center/style-progress/detail，共享详情返回订单列表。下文旧三Tab说明仅为历史，不可据此恢复入口。

Server列表删除重复hero、PostgreSQL/identity提示，原合同历史/加工导入迁现有顶栏。详情移除独立hero，工厂款号、SO/BillNo整合概况头部；状态及颜色/调价历史/物料等所有业务模块保留。来源/交期原按钮迁顶栏，原权限/弹窗/未知结果及保存保护不变。代码：server-order-center-page.tsx、server-sales-order-detail-page.tsx、app-shell.tsx、style-progress-pages.tsx。无API/schema/业务规则修改。[用户v2、依赖审计和部署验证](../tasks/active/compact-business-pages-2026-11-19.md)。实际Staging源码90de5b0a；未合并，不代表人工认可或来源恢复。

## 以下保留各日期历史

2026-11-10本地候选：现有Server订单中心默认按合同日期降序，缺失最后；同日按正式订单号和UUID降序，服务端排序后分页。API新增明确contractDate排序项，未指定时仍保留原orderNo升序默认。来源合同日期取原mirror.contract_date，加工单取原processing_batch.order_date，不以交期、updated_at或建单顺序冒充合同日期；既有列/筛选/权限/人工数据不变。[任务与用户要求](../tasks/active/ainuoke-directory-recovery-sort-2026-11-10.md)。尚未合并或部署。

2026-10-15 Gate5 B1本地候选：正式详情返回复用顶部小箭头；合同标题展示可信工厂款号，概况业务款号取来源styleNo并移除重复SO/BillNo。加工标题用其业务款号，不虚构销售合同；原准备未知请求保护仍适用于顶部返回与退出。未部署或人工验收。

2026-10-14 / D-117 Server列表新增用户批准的“异常”列，桌面/移动记录展示数量0、单位为空/冲突和来源时效提醒；不改Browser账本或生产路由。[范围与证据](../tasks/active/order-list-alerts-2026-10-14.md)。工程候选未合并/部署。

# 新订单中心

## 2026-10-24 Server保存来源展示（Gate4B本地前向候选）

既有详情在原分码未接线提示处新增默认折叠“查看颜色尺码”，只读已保存的6087105槽位证据，
区分未知、待确认0、明确0及原matrix异常；不自动合计。原颜色/价格表不变。
“来源与技术详情”展开后才GET织序交付计划，保留自有计划的精度、空日期、作废历史及与合同的独立对照。
回复绑定当前订单和登录会话；迟到旧成功/401不覆盖新身份。加工没有伪艾诺科对照；没有计划编辑或来源刷新。
6ef当前双构建/产物、after9与原P6/来源20已隔离PASS；新冻结证明6d53，未获新人工接受或部署。
新构建/浏览器/人工接受维度分别记录于[当前任务](../tasks/active/order-source-disclosure-current-2026-10-24.md)，
下面旧PR阶段叙述仍按原日期保留，不能当当前Server价格或来源规则。

## PR93 联合整合 — 2026-10-12 / PR92 Draft

基于 main 070d958 普通 merge，原正式列表/P6结构保持；executionOnly 严格不发 CCT GET/PATCH、不挂载商业卡片/编辑器。非执行模式解析 commercial-terms-read.v1，sale/labor 各自 view+edit 才挂载对应输入并提交部分 PATCH，缺失字段不清空。单一请求 epoch 加订单/身份/权限/模式 scope，清理旧状态及草稿并忽略过期回应；按 scope 重新挂载物料摘要。实际合成 session/HTTP及私有 Chromium 已覆盖撤权、可控延迟和A→B→A，不接真实 Source或扩大普通角色权限。[本轮完整报告](../tasks/active/order-material-pr93-integration.md) / [原 UI 联合截图与computed styles](../tasks/active/evidence/order-material-pr93-integration/README.md)。

## Formal Server material execution slice — 2026-10-11 / PR #92 Draft

原有正式列表与详情增加 execution-only 详情模式及紧凑物料摘要，使用唯一 `order-material-read.v1` 投影。详情不读取 CCT；来源基本信息、已证明的颜色数量与物料执行事实通过正式 UUID 展示；分码尚未进入正式 DTO，页面明确提示未接线。摘要进入 `/order-center/style-progress/detail?orderId=<uuid>` 的 Server 只读 Control Tower，并以固定 UUID 返回原订单，不接受任意 return URL。采购来源单价/金额可见，销售价、工价、Quote 内部成本及利润不进入物料 DTO。

本轮仅完成实际组件、可信 session HTTP 与合成来源的隔离闭环；生产 Quote Server 路由白名单未开放，默认运行入口未安装 Source capability，没有 Browser 数据回退。既有 Order/Quote 商业金额 GET 的已知越权路径现已由合并 PR93 / Active D-103 修复，CCT 使用四键独立字段投影及部分 PATCH；团队订单可见范围、真实受控账号和生产接线仍须独立 Gate。工程验收不等于正式可用或真实艾诺科同步。[完整报告、测试与人工复验](../tasks/active/order-material-night-integration.md)。


## P6 原版展示恢复 — 2026-10-11 / PR #92 Draft

用户否决此前夜间 UI。根因是隔离入口未加载正式 `app/foundation.css`；补齐后仍直接使用原 ServerOrderCenterPage/Toolbar/DataTable，1440/1280 横排单表格、390 原移动记录。正式详情按基础事实 → 颜色摘要 → 物料摘要排序；UUID、版本、provenance、创建/更新时间默认收于「来源与技术详情」，展开保留事实。没有 API/schema/权限或来源所有权改动，也没有新增商业字段。三宽度 computed-style/真实浏览器检查通过，**原 P6/精简详情/只读物料 UI 已获用户人工验收 PASS（2026-10-11）**。[本轮报告与截图](../tasks/active/order-material-p6-restoration.md)。

## Formal Server C4.3 boundary — 2026-10-09

正式 Server 在既有 C3/C4.1 只读列表/详情和 C4.2 current terms 上增加独立 DeliveryPlan 领域；[Server persistence](SALES_ORDER_PERSISTENCE.md) 记录 0009、集合 CAS、永久人工所有权、stable IDs/null recovery、drift 与专属 GET/PATCH。只 disposable PG 验证，没有真实 activation、计划编辑 UI、通用 SalesOrder writer 或 Browser import。下文 Browser model/service/legacy 数量历史不自动成为正式 Server 规则，D-082/D-083/D-100 优先。下一步另立正式计划 UI/冲突 UX Gate，不增加 D-098 报价上线前置。

## Purpose

在 Quote Center 浏览器路径中提供可独立演进的单款订单领域：支持手工订单、报价转订单、翻单、确认、数量/交期/价格历史、附件引用、权限、搜索、日志、备份恢复及旧数据非破坏迁移。它不复用根路径 PostgreSQL 的旧订单模型；生产排单由独立 feature 引用 SalesOrder，不把排单事实嵌入订单。

## Current behavior

- `/order-center` 一行展示一张单款 SalesOrder，支持订单号、客户 PO、款号、款名和客户搜索，以及状态/类型筛选。
- 列表列宽通过共享 Table Preference 按 `userId + moduleKey + tableKey` 保存；订单列表与报价列表互不覆盖，操作列在表格内部 sticky 到右侧。
- `/order-center/new` 只创建一个款式；`?reorder=<orderId>` 由一张旧 SalesOrder 生成一张新 SalesOrder。
- `/order-center/detail?id=<orderId>` 直接展示订单及其唯一款式、当前价格、客户交期、数量历史、价格历史、执行资料、附件和只读操作记录，不再存在款式列表中间层。
- 详情 Header 以款号为主视觉，客户/款名为辅助信息；系统生成订单号只读且弱化。客户 PO 位于单款执行资料，平均日产与工艺说明不在普通订单详情表单中暴露。未保存离开使用三向保护，并且“保存并返回”必须等待保存成功后导航。
- Quote Detail 的“生成订单”允许选择明确的 Quote Revision 与 PriceVersion，并直接生成 SalesOrder；未客户确认只提示，不阻断生成。
- 草稿通过完整性校验后可确认；交期不足/超额保持提示，不自动调整数量或交期。
- 页面读取正式排单与关账 Service，展示排单数、已排/完成数量、生产状态、交期风险、累计关账数量与加工产值，并可进入对应中心。“物料与运输”使用统一物流 Projection 展示动态 SupplyHub 到仓、齐套日、实际生产地点、开工日、封样提前期、最晚到厂、推荐方式、预计到厂和风险。
- 订单中心日常二级导航包含订单列表、款式进度和风险预警；艾诺科同步不再作为日常导航项。订单详情按 `salesContractNo` 查询 StyleProgress Projection，只显示面/辅料齐套、未采购、待入库、运输风险和最晚齐料摘要；Drawer 保持紧凑，完整明细与日期编辑通过 deep link 进入款式进度。
- Order Detail 不保存第二份 MaterialDemand 或 Event，也不允许款式进度按款号/品牌/数量猜测订单、创建订单或覆盖订单权威字段。
- 列表可按有效客户交期月份筛选。详情中的销售合同号、工厂款号和来源只读，客户 PO、客户与制作国家不在普通编辑区重复维护。
- 颜色级部分取消通过 append-only adjustment 保存；来源颜色行不变，Ainuoke 重同步更新来源数量时保留人工取消。
- 新手工订单的加工币种由系统 `defaultProcessingCurrency` 初始化，当前默认 USD；既有价格版本不随系统默认值变化。

## Business rules

- 一张 SalesOrder 只允许一个款式。相同客户 PO 可对应多张订单；`customerPoNo` 不是订单身份。
- 订单号去除首尾空格并大小写归一后唯一，继续使用既有 `suggestOrderNo` 规则。
- 来源类型为 `manual | quote | reorder`。Quote 来源 `sourceQuoteId/sourceRevisionId/sourcePriceVersionId` 直接属于 SalesOrder；翻单只使用 `sourceOrderId`。
- Quote 转单将选中 PriceVersion 的工价、币种、汇率和不含成本的面辅料执行资料深复制到 SalesOrder；Quote 后续变化不得污染订单。
- `initialQuantity` 是不可覆盖的原始数量。有效数量通过 `initialQuantity + SUM(quantityChanges[].delta)` 计算；部分/全部取消必须保留原因。
- 客户交期为 SalesOrder 下独立 `DeliveryPlan[]`；数量变化不自动重分配交期。作废通过 `voidedAt` 保留历史。
- 订单价格为 append-only `OrderPriceVersion[]`。P1 是初始价，后续 P2/P3 追加；`currentPriceVersionId` 是权威指针且损坏时禁止 fallback。
- 加工订单必须有工价与币种；经销订单可另存成衣销售价。价格变更原因必填。
- 翻单生成新的 SalesOrder 与价格 ID，只继承当前有效数量、当前价格、执行资料和附件引用；数量变化、交期和历史价格不复制。
- 附件只保存 ID 引用并复用统一 IndexedDB Blob，不复制二进制；订单移除引用不直接删除 Blob。
- 正式生产关系为 `SalesOrder → ScheduleAssignment[]`，实体存放在独立 `features/production-scheduling/`；SalesOrder 不保存 executionType、执行方、scheduledQuantity、completedQuantity 或可编辑生产状态。`ClosingAllocation.salesOrderId` 直接关联订单，`scheduleAssignmentId` 可空，实体与投影位于 `features/closing-center/`。

## Data model

权威模型位于 `features/order-center/model/order.ts`：

- `SalesOrder`：订单身份、订单号/客户 PO、客户与人员快照、单一款式及可空 `averageDailyOutput` 参考、Quote/翻单来源、初始数量、执行资料、数量/交期/价格历史、当前价格指针、附件引用、状态和审计字段。
- `OrderPriceVersion`：通过 `salesOrderId` 归属订单，保存 P 序号、销售价、工价、币种、汇率依据、生效日期、原因和创建人。
- `OrderQuantityChange`：通过 `salesOrderId` 归属订单，保存 before/after、delta、类型、原因与创建信息。
- `DeliveryPlan`：通过 `salesOrderId` 归属订单，保存客户交期、数量、备注、创建/更新时间与作废时间。
- `FabricExecutionSnapshot` / `TrimExecutionSnapshot`：执行所需名称、规格、供应商等快照；不保存报价成本字段。

正式 Runtime Domain 不再导出 `OrderItem`。`features/order-center/migration/order-v5-to-v6.ts` 中的 `LegacyOrderItem` 仅用于读取第三批 v5 数据；旧 Item 到新 SalesOrder 的确定性映射只存在于 Migration 过程与结果中，不进入正式 SalesOrder 字段。

## Service and repository

- 领域服务：`features/order-center/service/order-service.ts`。
- Repository：`features/order-center/repository/order-repository.ts`。
- 稳定记录名：`sales-orders`，完整 key 为 `zhixu.erp.local.sales-orders`，升级不更换 key。
- Repository 提供 list/get/save、订单号唯一检查和附件引用检查；保存前验证所有 child owner 与当前价格指针。
- 浏览器 schema 当前为 v12；v5→v6 只迁移 `sales-orders` payload，后续版本新增独立排单/关账记录、在 v8→v9 提升 Assignment owner，并在 v12 加入颜色调整与默认加工币种兼容，不读取或修改根路径 PostgreSQL `orders/schedules`。

## v5 → v6 non-destructive migration

- 旧订单只有一个 OrderItem 时，保留原 SalesOrder ID 与 orderNo，将款式及全部历史提升到 SalesOrder。
- 旧多款订单按 OrderItem 拆为多张 SalesOrder；第一款保留原订单 ID/订单号，其余订单使用既有订单号生成规则，客户 PO 和合理订单头快照允许相同。
- 建立确定性的 `legacyOrderItemId → SalesOrder.id` mapping；旧 `sourceOrderItemId` 优先映射到正确的单款来源订单，再写入新 `sourceOrderId`。
- Quote 来源、价格/数量/交期历史和附件引用逐款迁移，不能串单；child owner 从 `orderItemId` 改为 `salesOrderId`，历史时间和值不重算。
- `currentPriceVersionId` 必须命中同一 SalesOrder 的价格版本。空 items、重复 ID、归属损坏或坏指针会明确报错并保留原始 localStorage record，不 Seed、不清空、不猜测 fallback。
- schemaVersion 与稳定 mapping 保证重复初始化不会再次拆单。

## Quote conversion, reorder and frontend

- Quote 转单由 `quote-to-order-modal.tsx` 发起，直接调用 `createOrderFromQuote` 生成一个 SalesOrder。
- 翻单调用 `createReorder`，形成 `SalesOrder → SalesOrder`，`sourceOrderItemId` 不再进入新模型。
- 页面位于 `features/order-center/components/order-pages.tsx`，附件面板位于 `order-attachment-panel.tsx`，路由位于 `app/order-center/`。
- Responsive 继续使用桌面表格、紧凑表单与 `<768px` 卡片/单列规则；没有为移动端创建另一套业务模型。
- 排单摘要只消费 `projectOrderSchedule(order, schedulingState)`；订单数量变化不会自动重写任何 ScheduleAssignment。

## Permissions, search and audit

- 继续使用 `order.view`、`order.create`、`order.edit`、`order.cancel`，没有重建 RBAC。
- OrderSearchProvider 直接搜索 SalesOrder 的订单号、客户 PO、款号、款名与客户；一张 SalesOrder 产生一条结果。
- 新订单日志只使用 `orderId`/SalesOrder 上下文，并显示“订单号 · 款号”。OperationLog 的 `orderItemId` 与 `entityType: OrderItem` 仅为第三批旧日志兼容保留，历史 payload 不改写。

## Backup and restore

- 新备份保存 v9 单款 SalesOrder、直接归属订单的 ScheduleAssignment、关账及生产与运输设置，不再输出正式 OrderItem 或 ProductionPlan Runtime 结构。
- 旧第三批备份中的 v5 `sales-orders` record 在完整恢复前通过同一迁移器提升/拆单；OperationLog、Quote、operations-settings、附件和模板记录保持原文。
- 恢复前校验 owner 与当前价格指针；损坏备份拒绝写入，并使用原有整体回滚保护。

## Tests and constraints

`tests/order-center.test.mjs` 覆盖单款提升、多款拆单、翻单映射、幂等/失败保护、手工单款、Quote 转单、翻单、数量/取消、多交期、P1/P2 指针、新旧日志、旧备份 record、附件、搜索、权限和 UI 契约。排单投影与风险由 `tests/production-scheduling.test.mjs` 覆盖。

- 不修改 QuoteRevision/PriceVersion 模型或报价计算公式。
- 不把旧 PostgreSQL 订单路径和新浏览器订单领域混用。
- 不物理覆盖数量/价格历史，不在指针损坏时猜测当前价格。
- ScheduleAssignment、ClosingPeriod、ClosingAllocation、排单中心与关账中心均由独立模块实现；订单只消费摘要投影，不复制这些事实。
- 当前仍是单浏览器、单 Origin mock 持久化，没有服务端并发控制、跨设备同步或不可篡改审计。
- Ainuoke Direct API 的 6086103/6086997 已通过 transport-neutral source adapter 接入既有 `AinuokeContractMirror` 与 `synchronizeAinuokeContracts`。API 读取后先在内存 Preview；只有用户明确确认且拥有 `ainuoke.sync` 才保存既有 Service 产出的 SalesOrder/Review/OperationLog，不存在 API row 直接写 SalesOrder 的旁路。6087050 Material commit 仍未开始。
- 本轮只是产品化 UI 与交互调整，没有改变 SalesOrder、价格/数量历史、排单和关账领域边界。

## 2026-09-04 Second Acceptance

- 详情 Header 是订单身份的主要位置；Overview 只保留有效数量、合同交期、生产状态与下一步，客户/PO 不在 Summary 重复。
- Business 区集中显示唯一权威事实。正式 Ainuoke-bound Order 的来源字段使用紧凑只读 Projection，不再用大型输入重复 Header。
- “交期计划与数量历史”不再作为正式 Ainuoke 日常模块；`QuantityChange`、`DeliveryPlan`、migration、OperationLog 与 Backup/Restore Domain 均未删除。手工/Legacy 入口降为折叠的低频 Secondary Action。

2026-10-14：用户批准退出统一收进AppShell右上角身份区域，悬停/聚焦/触屏打开；移除左下浮动和订单重复退出入口。复用可信logout，无布局重设计。P6只读物料行新增人工确认单位说明与工厂采购责任状态，表格结构不变；默认没有真实确认装载。见[菜单](../tasks/active/server-user-menu-2026-10-14.md)、[D-118](../tasks/active/material-confirmations-2026-10-14.md)。
