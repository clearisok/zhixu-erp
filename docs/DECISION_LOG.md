# 决策日志

### D357 · Next 销售合同取消与订单联动

2027-01-02 · Active · [方案 v1](https://github.com/clearisok/zhixu-erp/issues/357#issuecomment-8306925195) · [开发决定](https://github.com/clearisok/zhixu-erp/issues/357#issuecomment-8306940948)。仅替代 D236-C 的可信缺席长期待核，以及 D198 在 Next 保留订单活动状态的部分。已有来源删除事件和其他环境沿用旧规则。

[目录发布](../server/ainuoke-source/catalog-lifecycle.ts)按合同号和来源 ID 唯一复核。完整双遍明确取消或可信缺席时，[同事务](../server/ainuoke-source/next-cancellation.ts)记录订单取消、开放排单修订、冻结关账确认版本及来源凭据。历史事实保留。重现只恢复来源可见性。日常业务按有效订单筛选，共用批次保留其他订单的份额。[范围和验证](tasks/active/issue357-cancellation.md)。

### D371 · 恢复演练的停库与副本保留

2027-01-02 · Active · [用户批准 v1](https://github.com/clearisok/zhixu-erp/issues/371#issuecomment-8309709609) · [运行边界](features/NEXT_DRILL.md)。[受管任务](../ops/edge/drill/drill.py)在最后使用后关闭隔离服务，失败或中断时保留副本。个人服务保留独占锁并直接接收终止信号。试报期及期满后均禁止自动删除。正式备份始终排除，执行清理须另行明确确认。

### D359 · 付款资料核对 v1

2027-01-02 · Active，限 [#359 v1 获批范围](tasks/active/issue359-payment-materials.md)。工具箱第三项默认从一个完整 PP 只读核对。D279、D315 的收票、写入确认与历史继续由独立辅助入口承载。沿用 D326 的可见性和分项授权。付款核对不带写入许可，不创建或更新 PP，不自动补传，不送审、不付款。

只用本人连接和单据主键、报关项、开票行、完整实票号及实际附件核实归属。缺失、版本或分配未明、过期时拒绝下载。核对和取件重复校验，单次操作请求两份独立 PDF。证据见 [内网契约](features/NEXT_EDGE.md)、`server/toolbox.ts` 与 `server/integration/payment-materials.integration.test.mjs`。本决定不授权合并、部署或正式数据访问。

### D362 · 物料追踪固定平铺与按规格换算涤纶线

2027-01-02 · Active · [用户批准 v1](https://github.com/clearisok/zhixu-erp/issues/362#issuecomment-8307430487) · [范围、证据与回退](tasks/active/issue362-material-layout-spec.md)。部分替代 D226、D226-V5、D232-P、D239-P、D254-A 的物料追踪入口与按款交互。[列表](../features/next-desk/material-desk.tsx)固定平铺，保留订单权限、合计、全范围导出和 D351 视图顺序。去掉原核对顶部按钮、仅看待确认及分组切换。旧链接、行内确认及历史保留。出运口径保留选择，沿用原有默认值与实物核对。

仅涤纶线码与个由[直接来源](../server/cargo/tracking-index.ts)核实每筒长度。[需求](../server/cargo/demand-model.ts)按明确规格双向换算，原始单位和交易不变。同一申购证据不一致时待核。独立申购不同规格分别计量，不把既有整组确认分派给各条记录。原始依据变动遵循 D226-V5 的复核要求。此单位对不采用通用因子，[设置接口](../server/cargo/demand-routes.ts)拒绝写入全局估值。无数据库或账本迁移。

[后续决定](https://github.com/clearisok/zhixu-erp/issues/362#issuecomment-8308881091)保留 D358 的物料详情与出运建议连续浏览、版本校验、筛选合计和完整导出。D358 中按款小计的界面展示由固定平铺替代，原按款接口不变。

### D358 · Next 物料追踪连续浏览

2027-01-02 · Active · [v1 用户决定与对照](tasks/active/issue358-material-scroll.md)。仅替代物料详情和出运建议的手动翻页与物料详情底部三处横向定位。保留 D351 的字段视图顺序。两处主列表在[原表格内滚动](../features/next-desk/material-desk.tsx)，[分批读取](../server/cargo/tracking-page.ts)限制每批物料数，跨批保持完整款小计和筛选合计。版本变化不拼接。导出沿用全筛选结果，跟进与出运批次分页不变。

### D335 · Next 成本核算保存与查回

2027-01-02 · Active · [#335 v1](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8276178757) · [开发与 PR 边界](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8297238261)。延续 D217 的整款口径。仅托管核算按本人请求号[先登记后执行](../server/cost/hosted.ts)，沿用发起会话复核，在本人 SQLite 同一个[短事务](../server/cost/receipts.ts)追加报告与完成回执。历史不覆盖，按原号校验取回。网络异常仅重查。未确认受理需本人核对并封住迟到请求，已受理但未决时阻止新读取。换版与执行共用[数据库会话锁](../server/cost/lock.ts)，先等核算退出再关认证池。异常中断须独立确认原进程和读取均结束并超过安全期，禁止用超时替用户重采或推断未保存。

### D341 · 未报关快递独立成批及到厂栏核对

2027-01-02 · Active · [方案 v3](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8298272004) · [用户批准，包含独立快递](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8298319892)。对 D224、D238 追加仅限已核实未报关快递的路径。保持 D252 禁止将其人工归并到其他发票，沿用 D283 整组实际出库校验。用户在原组明确核实运单和全部明细后独立成批，另行按最晚出库日至上海当天登记。保留原组标识，运单不是发票。原单、运单及成员防重，出现后补发票、范围变更或归属冲突需复核，不自动继承或重复签收。

[独立快递投影](../server/cargo/express-batches.ts)不改原始快照。[核对结论](../server/cargo/shipment-decisions.ts)绑定依据，只有[成批](../database/migrations/0086_shipment_decisions.sql)能改变快递的登记资格。其他意见与既有移出、恢复、归并和签收分开，不能抵消业务阻断或把预计补录当实收。仅批准开发与隔离验证。

2027-01-02 · [用户验收与合并授权](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8303605330)。保留主线 0085 排单迁移。出运迁移从未上线的候选编号顺延到 0086，SQL 内容不变。原候选编号的预览库应在检测到账本冲突时停止，禁止改写既有记录。

### D334 · Next 生产排单 R16

2027-01-01 · Active · [#334 用户决定](https://github.com/clearisok/zhixu-erp/issues/334#issuecomment-8275841949)。Next 沿用原排单入口和订单、排段、实绩账本。R16 共享草稿与不可改写的操作记录由 [0085](../database/migrations/0085_production_board.sql) 持久化。审批范围仅覆盖迁移和提交 PR。取消练习数据和恢复初始数据功能，保留草稿撤销。订单和物料以服务端当前可见事实为准，缺少可靠日产时由计划员填写。[来源](../server/production-scheduling/line-source.ts) · [事务](../server/production-scheduling/line-session.ts) · [回读用例](../server/integration/production-board.integration.test.ts)

2027-01-02 · [整合授权](https://github.com/clearisok/zhixu-erp/issues/334#issuecomment-8298443594)。原候选的 0084 尚未在正式库执行，现顺延至 0085。保留主线 0084 工具箱授权、月度加工记录与国内领料识别。

2027-01-02 · Active · [下线与返排修订](https://github.com/clearisok/zhixu-erp/pull/336#issuecomment-8282595943)。[确认下线](../features/production-scheduling/line-feedback.ts) 以本段最终实产结束，按原排量记结束差额。取消单独短装确认步骤，保留旧记录。只有暂停把余量退回待排。差额不计实产，不触发出运或关账。日报盘点差异保留原核对规则。[排单命令](../features/production-scheduling/server/production-plan-client.ts) 复用原待核对机制，按用户和标签页保存请求，只有原回执查无结果时允许手动重试。

### D353 · 合同复核与上传授权分开

2027-01-02 · Active · [用户决定 v1](https://github.com/clearisok/zhixu-erp/issues/353#issuecomment-8299718091)。Next 内网面料、辅料合同的复核只加入当前批次待上传清单，取代此前复核后直接确认上传本份的交互。本人在批次清单确认后才可对列明的单据逐份授权。保留 D326-F 全部附件、主单与回执检查。扫描件金额减艾诺科总额为差额，缺值不作比较。见[复核记录](../tools/ainuoke-bridge/ainuoke_bridge/contract_queue.py)、[本人服务](../tools/ainuoke-bridge/ainuoke_bridge/personal_tools.py)和[隔离验收](tasks/active/issue353-contract-queue.md)。

### D351 · Next 物料详情的个人视图与全部列

2027-01-02 · Active · [用户指令与对照 v1.1](tasks/active/issue351-material-views.md)。替代 D239-P 中保留四个内置视图的规定。[物料详情](../features/next-desk/material-desk.tsx)先列个人视图和「更多字段组」，末尾只保留「全部列」。[v1.1 文案修订](https://github.com/clearisok/zhixu-erp/issues/351#issuecomment-8300220098)取消按钮上的列数，保持导出接口原有标识。恢复本机有效选择，无有效选择时显示全部列。沿用个人组顺序、账号隔离、字段键及导出计算。单据事件中的入库与出运仍可查看。

### D354 · 逐单申购变更按物料核验

2027-01-02 · Active · [修复 v1](https://github.com/clearisok/zhixu-erp/issues/354#issuecomment-8299816167) · [交接和验收](tasks/active/issue354-material-reconciliation.md)

仅调整 Next 逐单完整报表的历史缺行处理。先按同合同、物料和规格限制范围，以单位、数量及颜色核实唯一一拆多或多合一。无法核实时保留对应物料的可信旧行和时间，同组未确认的新行暂不计入。其余物料继续采用本轮已验证数据。报表为空、范围错误和来源不可信的原有处理不变。采集和接收[共用判定](../server/ainuoke-source/material-reconciliation.ts)，接收方用独立历史重算并核实公开索引。

### D348 · 本人会话恢复和按需重连

2027-01-02 · Active · [v1 用户决定](https://github.com/clearisok/zhixu-erp/issues/348#issuecomment-8298339824) · [范围对照](tasks/active/issue348-recovery.md)。仅开发和隔离测试。D221-P 和 D332 中关于连接触发时机的限制由本条替代，保留内存会话、空闲复用、本人隔离、拒绝暂停、限频和不覆盖登录。

[恢复队列](../server/personal-ainuoke/recovery.ts)在已授权的 192 个人通道就绪且服务重启后，仅为仍有有效站内会话、已启用自动登录的本人恢复连接。[工具箱](../public/toolbox-kit/desk.js)在本人发起实际查询或核对时按需连接。状态不明时拦截，刷新不发起登录。上传和付款单草稿仍由本人复核并独立确认。连接版本变化后旧确认不可用，不重发写入。

[后续发布授权](https://github.com/clearisok/zhixu-erp/issues/348#issuecomment-8298866738)以 CI 全过为前提。同步 #347 时保留[上海时区只读挂载和离线验证](features/NEXT_EDGE.md)。恢复个人连接不会触发附件上传或生成付款单。

### D342 · Next 登录前不显示工作台和操作指导

2027-01-02 · Active · [用户要求 v1](https://github.com/clearisok/zhixu-erp/issues/342) · [首屏对照与验收](tasks/active/issue342-login.md)

[Junto Next 入口](../server/app.ts)按可信会话决定根网址的首次跳转。[Next 页面](../features/quote-center/components/quote-server-boundary.tsx)在确认登录前不挂载工作台，失败可以重试。[登录页](../features/server-auth/components/animated-login-page.tsx)去掉账号使用说明和帮助链接。[手册和配图](../server/static-files.ts)由 Next 服务按当前会话读取，不允许共享缓存。已登录的导航、业务权限、普通 Server 和 Browser 保持原行为。

### D309 修订 · 批量补采与故障隔离

2027-01-02 · Active · [用户授权](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8297239544)。[原出运](../server/local-edition/direct-sync.ts)完整后，按候选完整键执行[终末补采](../tools/ainuoke-bridge/ainuoke_bridge/next_issue_stage.py)。主表与补采共用请求、净执行时间和流量预算，独立账表仍计入目录窗口。仅可选读取超时、超额或证据不足时，保留可信原出运，未证实明细继续待核，禁止跨批沿用。原表可信性、会话、授权、租约、接收与回执约束不变。保留默认关闭与 D309 的出库、成本口径。

### D326-F · 面辅料合同以实际附件清单防重

2027-01-01 · Active · [v1.3 用户决定](https://github.com/clearisok/zhixu-erp/issues/326#issuecomment-8284523259)替代 D326-E。所有面料、辅料合同都以指定 192 内网的完整附件清单为准。「已上传」标记仅供查阅和原有附件确认流程使用。唯一生效主单的附件明确为零才允许本人确认上传。任何已有文件、结果不完整、主单变化、已有提交或回执未明，均禁止再传。保留原有附件确认步骤，上传成功仍须核实附件与回执。发票、权限、付款规则不变。见[清单判定](../tools/ainuoke-bridge/ainuoke_bridge/contract_files.py)、[发送与回查](../tools/ainuoke-bridge/ainuoke_bridge/edge_upload.py)及[隔离测试](../server/integration/edge-upload-check.py)。

### D326-E · 旧件删除后的单份合同复核

2027-01-01 · Superseded by D326-F · [v1.2 决定](https://github.com/clearisok/zhixu-erp/issues/326#issuecomment-8284014488)仅涵盖开发和隔离测试。沿用 D326-R，限定本人原批次内获批的一份盖章合同。在报表仍标已上传、192 内网查得唯一生效主单且完整附件清单为空时，允许本人复核后单份确认。保留真实报表与历史提交证据，批量、自动、覆盖及重传均不放行。发出文件前再次核对附件，结果不明时只回查。其他合同规则不变。见[限定条件](https://github.com/clearisok/zhixu-erp/blob/bcc85be7ab11ddcfc5d1a7f5c20f700cf75624d1/tools/ainuoke-bridge/ainuoke_bridge/removed_contract.py)、[内网执行](../tools/ainuoke-bridge/ainuoke_bridge/edge_upload.py)和[隔离回归](../server/integration/edge-upload-check.py)。

### D309 · Next 面辅料国内领料

2026-12-30 · Active · [批准 v1](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8209351997) · [范围与回退](tasks/active/issue309-domestic.md)。细化 D226 未关联出库口径，保留 D230 的开工需求和 D283 的批次判断。[同批依据](../server/local-edition/issue-evidence.ts)先核合同、款号、单号、物料和明细唯一性，[逐行核实](../server/cargo/tracking-index.ts)后再合并。仅[余额、待核和建议](../server/cargo/tracking-values.ts)排除已核实的国内数量，实发、采购、库存、原始出库、成本及到厂保持原口径。无跨周期分类缓存。

2027-01-01 · [#313 审查](https://github.com/clearisok/zhixu-erp/pull/313#discussion_r5094302530)。整款超页时双读核实总行数与首页，按精确日期双读并核对完整行数和首页明细的出现次数。缺失日期可能有冲销，不能只按候选日的正数解除待核。沿用原请求、时间与字节上限，不扩大采集与分项授权。

### D315 · 已上传发票对账与分项授权

2027-01-01 · Active · [整合范围](https://github.com/clearisok/zhixu-erp/issues/315#issuecomment-8281715690)。选票沿用 D315 v3.1 的本人回执及双工具访问规则。写入按 D326 和 D326-R 的当前分项权限执行，原手动开通记录只描述当时的名单。选票、开票需求或上传均不授予建单权限。由当前获权人使用本人连接单独确认，仅允许指定内网草稿保存。见[门户](../server/toolbox.ts)、[个人服务](../server/personal-ainuoke/tools.ts)和[浏览器验证](../server/integration/toolbox-writes-ui.integration.test.mjs)。

### D315 · v3.1 已上传发票发起对账

2026-12-31 · Active · [用户决定](https://github.com/clearisok/zhixu-erp/issues/315#issuecomment-8248113395) · [范围](tasks/active/issue315-toolbox.md)

沿用[本人上传](https://github.com/clearisok/zhixu-erp/issues/315#issuecomment-8247486744)和[本人收票建单](https://github.com/clearisok/zhixu-erp/issues/315#issuecomment-8247998351)的分别授权。前两项正式开通记录取代此前两项未开放的运行状态，保留历史隔离验证范围。仅可从本人同时有资格访问的上传和对账工具选票。复核成功回执、原件及页段，一次仅核对同一供应商，重新读取待应付。选票不重发附件、不授权付款单。仍由本人对当前预览手动二次确认，只经固定 192 内网普通保存草稿，不送审或付款。此次仅开发与隔离验证。

### D275-V3.10 · 报价跟进待办先统计再分页

2026-12-30 · Active · [用户决定](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8212371889) · [方案和验收](tasks/active/issue275/quote-tasks-v310.md)

[列表读取](../server/quotes/list-summary.ts)在个人跟进、搜索、类型和状态范围内，按同一个只读快照分批计算[方案待办](../server/quotes/board-tasks.ts)及[在用订单待办](../server/quotes/board-order-tasks.ts)。计数按报价去重，单行优先展示所选待办。只返回当前页的授权提示，不存储新的业务状态。以现有确认依据、方案成本和逐色成交依据为准，保留原来的确认及订单更新权限。

### D326-R · 合同复核与工具箱切换

2027-01-01 · Active · [发布决定](https://github.com/clearisok/zhixu-erp/issues/326#issuecomment-8276756893)。D326 的开发范围扩展至 #329 复测及全部 CI 通过后合并、部署 Next。有效个人连接在 D332 下继续使用。重连后历史合同须经本次连接重新核对，由本人独立确认。保留分项授权、原单回查、去重和禁止送审付款的限制。

### D326 · 工具箱逐人授权和本人确认

2026-12-31 · Active · [v1 A 决定](https://github.com/clearisok/zhixu-erp/issues/326#issuecomment-8250021376) · [验证与切换边界](tasks/active/issue326-toolbox-grants.md)

启用此模式的 Next 站点由系统管理员在用户管理中独立授权合同及发票上传、发票对账生成付款单草稿。沿用 D315 的先核对再确认，禁用导入即上传。保留原两人的有效权限。角色、开票需求权限及普通工具访问均不授予新写入。[用户事务](../server/auth/team-access.ts)记录增减和版本，[工作进程](../tools/ainuoke-bridge/ainuoke_bridge/edge_upload.py)在交付前校验当前版本。仅限本人连接及指定内网。D289 的开票规则保持独立。仅开发和隔离验证，无正式切换。

### D332 · 个人连接取消空闲清理

自动重连的触发时机由 D348 部分替代。

2027-01-01 · Active · [用户决定及范围](https://github.com/clearisok/zhixu-erp/issues/332)。移除[内网个人连接](../tools/ainuoke-bridge/ainuoke_bridge/edge_personal.py)原有的 3,600 秒空闲清理条件。有效会话继续保存在内存，不额外请求上游或自动续登。上游声明的有效期、业务请求返回失效、撤销授权、断连和主动解绑仍生效。公共采集与织序自身登录不变。[空闲复用、过期及撤权测试](../tools/ainuoke-bridge/tests/test_edge_personal.py)。

### D330 · Next 采购入库差显示净数

2026-12-31 · Active · [用户确认的展示范围](tasks/active/issue330-net-receipts.md)。替代 D254-A 中 W24 的欠余并列展示。每行按可核对的采购单计算净入库减采购量，将带符号的差额相加，抵平为 0。[列表与排序](../server/cargo/tracking-values.ts)、[本款小计与筛选合计](../server/cargo/tracking-totals.ts)、[Excel](../server/cargo/tracking-export.ts)共用这一数值。只在同一单位内汇总。采购单明细和 D230-A 催料保留原归属及逐单判断。需求入库差、多余仓和齐套不变。

### D327 · Next 物料详情的成衣分色和含损耗单耗

2026-12-31 · Active · [需求和界面对照](tasks/active/issue327-material-fields.md)。扩展 D239-P、D254-A 至 [26 个可选字段](../server/cargo/material-fields.ts)。保留原物料颜色。按 D226-V5 选用的申购明细，在同一有效订单内[核对适用的成衣色和订单件数](../server/cargo/material-colors.ts)。采用 [申购净单耗与损耗百分比](../server/cargo/tracking-index.ts) 算每件含损用量。单耗只供对照，不以采购或需求总量反推，不改变 D-114、需求确认、库存或齐套。多色在同一行对应展示，三列均不跨物料合计。

### D289-V2.7 A · 双入口和原草稿独立确认

2026-12-31 · Active · [用户决定与验证](tasks/active/issue289-existing-pp.md)。替代单人限制。保留 D289-V2.5 的按回执回查及 D289-V2.6 的新单精度规则。新增[本人 PP 整单读取与更新](../tools/ainuoke-bridge/ainuoke_bridge/plan_existing.py)，内网开票专用权限面向所有登录用户。原单按来源唯一对应，核平确认后只补电汇与调整金额，保留原备注。已有分摊一致时保留，不重复保存。沿用[持久意图](../server/toolbox-plan-records.ts)及[内网逐步许可](../server/edge/plan-drafts.ts)，不给已有 PP 签发生成许可。禁止送审、付款及回执不明时重试。历史、个人账号及其他功能权限隔离不变。

### D315 · 手动上传隔离验收

2026-12-31 · Active · [用户决定](https://github.com/clearisok/zhixu-erp/issues/315#issuecomment-8246369339) · [隔离验证](tasks/active/issue315-toolbox.md)

本轮仅在隔离测试中给本人手动确认权限。保留 #289 的独立开票、回查及精度规则。上传资格本身不授予自动处理、补办旧批次或收票建单。导入只做核对，按本人当前连接和单据版本确认后才可提交。沿用[个人通道](../server/personal-ainuoke/tools.ts)和[内网复核](../tools/ainuoke-bridge/ainuoke_bridge/edge_upload.py)。测试替换内网传输与上游，不连接真实服务。

### D315 · 工具箱按业务动作独立开放内网写入

2026-12-30 · Active · [用户指定的开发与测试范围](https://github.com/clearisok/zhixu-erp/issues/315#issuecomment-8212771950) · [本机验收](tasks/active/issue315-toolbox.md)

保留 D284 的默认只读与 D289 的开票专用权限。按原 D279-V3 业务范围分别设置[上传](../tools/ainuoke-bridge/ainuoke_bridge/edge_upload.py)与[收票草稿](../tools/ainuoke-bridge/ainuoke_bridge/edge_review.py)的专用操作。原引擎负责本人确认和回执，内网端独立复核，按[当前任务逐步放行](../server/edge/relay.ts)。只普通保存，结果不明保留占位。此次不启用正式写入。

### D289-V2.6 · 付款单的报关金额精度

2026-12-30 · Active · [决定和验证](tasks/active/issue289-first-save.md)。补充 D289-V2.5。仅对付款申请明细的报关金额，允许精确原值或原值十进制四舍五入到两位。原始报关金额、上限和所有结算字段不变。[新单保存前后](../tools/ainuoke-bridge/ainuoke_bridge/plan_draft.py)与[历史只读回查](../tools/ainuoke-bridge/ainuoke_bridge/plan_readback.py)共用判断。任何已发起但结果不明的申请都不得自动重发。

### D289-V2.5 · 回查保留原回执

2026-12-30 · Active · [授权与范围](tasks/active/issue289-readback.md)。本人只能[按自己的记录](../server/toolbox-plan-records.ts)查已知单号。[个人工具](../tools/ainuoke-bridge/ainuoke_bridge/plan_readback.py)按 DocumentID 核实来源。即使当前分摊核平，也不追认此前的保存回执，不清除来源占用，不补写或重发。

### D289-V2.4 · 固定筛选报表的状态证据

2026-12-30 · Active · [授权与验证](tasks/active/issue289-filtered-status.md)。补充 D289-V2.2。仅限逐页校验过未对账且非已限制筛选的待应付报表。允许缺少对账状态列，允许限制状态列值为空。反向缺失、冲突或格式异常拒绝。保留金额、来源、占用和重复检查。[检查及确认规则](../tools/ainuoke-bridge/ainuoke_bridge/plan_draft.py)与[内网执行](../tools/ainuoke-bridge/ainuoke_bridge/edge_plan.py)分别重查，检查结果不能授权写入。

### D275-V3.9 · 核对草稿后显式保存

2026-12-30 · Active · [用户决定](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8207922024) · [验收范围](tasks/active/issue275/quote-recovery-v39.md)

[三方比较](../features/quote-center/model/draft-recovery.ts)按修订、方案、行和字段识别修改。关联的单位与单价、工价与币种等在单位变化时一起选择。[写入控制](../features/quote-center/server/quote-editor-persistence.ts)只在用户接受核对结果后替换本页基线，继续使用服务器版本检查。读取失败、未选择、取消均不解锁。确认价、历史、附件清单和独立估算以最新授权记录为准。

[附件队列](../features/quote-center/components/attachment-upload-queue.tsx)只在本页内存保存待传文件。[逐文件上传](../features/quote-center/model/quote-attachment-controller.ts)区分已明确拒绝、未发送和可能已写入三种情况。重试复用原文件令牌，不根据名称推断成功，不自动重发结果不明的命令。

### D289-V2.2 · 只读检查独立于建单确认

2026-12-30 · Active · [用户决定与范围](tasks/active/issue289-precheck.md)。补充 D289-V2.1。核平预览和本人可办理历史可以独立检查。仅查本人当前内网可见范围，报表未返回、查询不完整、已占用分别提示。[检查](../server/toolbox-plan-records.ts)不生成授权或占用，结果不随供应商稿发送。[实际生成](../tools/ainuoke-bridge/ainuoke_bridge/plan_draft.py)仍保留逐次确认及实时复核。

### D275-V3.7 与 V3.8 · 统一报价计算，分别确认锁版和成交变更

2026-12-29 · Active · [用户决定](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8187635108) · [范围与证据](tasks/active/issue275/quote-accuracy-v38.md)

[最终报价](../features/quote-center/model/quote-calculations.ts)在既定单耗精度上用十进制汇总并截位。原始成本及历史成交继续独立管理。[列表](../server/quotes/list-summary.ts)取当前修订各方案最新价格档，[内部汇总](../server/quotes/internal-summary.ts)按所选价格档显示独立成本及复核状态。试算只改变草稿。

[首次确认](../server/quotes/confirmation-readiness.ts)由普通确认和共享条款写入共同核对。当前无法计算时禁止确认，首次锁版的未复核或其他方案缺项允许有权人员说明原因并留档。[跟进选择](../server/quotes/fx-ledger/revision-orders.ts)补充 D275-V3.4，新修订即使未提供选择也记录为空，历史缺记录继续兼容。D275-V3.5 关于保留原手工改配规则的部分由[逐色采用](../server/quotes/fx-ledger/follow-up-adoption.ts)替代。同订单同映射经过相同选择，真实改配披露重置影响。原有同修订汇率调价不变。

### D300 · 内网订单详情与目录共同确认

2026-12-29 · Active · [#300](https://github.com/clearisok/zhixu-erp/issues/300)

[采集周期](../server/edge/order-cycle.ts)沿用公共租约，独立按合同调度。[接收](../server/edge/accept.ts)显式启用后接受额外证据，[发布](../server/ainuoke-source/next-order-publication.ts)与目录同事务，逐单记录更新、未变和保留原因。旧端回执无法确认含分色的批次。清单及业务原文不写入仓库或运行日志。

### D275-V3.6.1 · 保存期间的新修改自动续存

2026-12-29 · Active · [用户决定](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8178776952) · [编辑器](../features/quote-center/components/quote-editor.tsx) · [浏览器回归](../server/integration/next-quote-background-ui.integration.test.mjs)

用户发起一次 Next 报价草稿保存后，本次请求期间发生的修改合并为下一份草稿。每次成功后，按新版本重新校验同一报价、修订和方案，仍有新输入就继续串行保存。需要选择成本同步范围时等待用户选择。无新输入、写入失败、冲突或校验未通过时停止。单独上传附件不触发整份报价保存。

### D275-V3.6 · 区分报价与确认价，保护报价删除及保存中的新输入

2026-12-29 · Partially Superseded · 保存期间的后续输入由 D275-V3.6.1 替代 · [范围](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8176925163) · [金额口径](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8177003942) · [录入与保存](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8177151086) · [验收](tasks/active/issue275/quote-prices-v36.md)

[差额计算](../features/quote-center/model/quote-price-summary.ts)与[内部汇总](../server/quotes/plan-amounts.ts)按同一方案的确认价减含加成成本价。待确认不产生单件差额。订单成交独立保留。[删除保护](../server/quotes/delete-guard.ts)覆盖整份报价及历次关联，沿用原有权限、版本检查和逻辑删除。[编辑器](../features/quote-center/components/quote-editor.tsx)把输入、页内切换与提交分离。请求期间的新输入仍待保存，上传附件和保存草稿串行写入，冲突按原流程核对。

### D275-V3.5 · 跟进订单逐色核对后采用新版价格

2026-12-29 · Active · [用户决定](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8174621650) · [操作与验收](tasks/active/issue275/adopt-revision.md)。补充 D275-V3.4，保留 D-145 的订单独立成交记录。报价确认不会代替订单采用。按订单实际跟进的修订和所用方案核对。旧成交与原采用确认价不同时，由跟单员逐色明确选择用新确认价或保留差额。后者按新确认价加旧成交减原采用确认价计算。新确认价独立成为后续调价的基准。

[服务端核对](../server/quotes/fx-ledger/follow-up-adoption.ts)与[原成交事务](../server/sales-orders/color-commercial.ts)共同保护订单权限、逐色归属、适用价格、交期、冻结和锁价。提交时复核预览，任一项变化整单拒绝。此规则仅适用于从关联订单主动采用跟进修订。原手工改配及同修订汇率调价规则保留。2026-12-29 手工改配部分由 D275-V3.8 替代。

### D275-V3.4 · 创建报价版本时按订单选择跟进

2026-12-29 · Active · [用户决定](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8171696604) · [核验](tasks/active/issue275/revision-orders.md)。替代 D275-V3.2 自动提示新版的选择方式。已启用台账的经销报价从[来源修订](../server/quotes/fx-ledger/revision-orders.ts)中默认全选可跟进的整单。可取消部分或全部。创建时复核来源并在同一事务[留档](../database/migrations/0083_quote_revision_followups.sql)。未选则留在上一版，禁止越过未选版本。绑定采用来源或最近一次有效暂存，保留原成交价、暂存快照和逐色核对。旧记录无选择留档时延续原继承逻辑。成本设置仍维护加成参数，录入界面合并展示，不改变计算口径。

### D275-V3.2 · 按方案先填成本，改版跟进与成交分开

2026-12-28 · Partially Superseded · 跟进选择由 D275-V3.4 替代。[用户要求](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8155279089) · [范围和本机核验](tasks/active/issue275/entry-flow.md)。启用台账的 Next 经销报价按[基础资料、成本、报价](../features/quote-center/components/quote-entry-flow.tsx)录入。首次明确保存成本后，即使数值相同，[已复核内估](../server/quotes/plan-estimates.ts)也与后续报价编辑分离。保留 D275-V3.1 的确认保护和只读明细。

[跟进新版](../server/quotes/fx-ledger/quote-lineage.ts)仅对连续继承并能逐色匹配的未锁定在途订单提示。价格未确认时可跟进，原暂存、实际采用价与既有订单改价流程保留。此项补充不授予自动换价权限。

### D275-V3.1 · 首笔确认锁定修订，成本明细只读

2026-12-28 · Active · [用户决定](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8153094826) · [范围和核验](tasks/active/issue275/confirmation-lock.md)。启用台账的 Next 经销报价内，[确认保护](../server/quotes/pricing-lock.ts) 对同一修订的全部方案生效，包含共享条款确认。未确认方案可以继续确认。改汇或议价以独立调价追加，原确认和明细不改。修改明细需另建修订。

[成本明细](../features/next-desk/board/plan-estimate-dialog.tsx) 始终只读，相同的确认留档与当前估算合并展示。编辑入口放在首次确认前的报价明细。[内部 Excel](../server/quotes/plan-estimate-export.ts) 由服务端读取和复核已保存的方案估算，不改变客户报价导出。

### D275-V3 · Next 经销报价按方案独立估算与确认留档

2026-12-28 · Partially Superseded · 确认后编辑和成本入口由 D275-V3.1 替代。单件差额由 D275-V3.6 替代。

2026-12-28 · [用户批准本机 Next v3](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8143778389) · [开发与核验](tasks/active/issue275/implementation-v3.md)。限启用价格台账的 Next 经销报价。D-018 整单内估、D275 速览与 D204-V5 仅按汇率变化调价的对应部分由本决定替代。其他渠道、加工报价、订单采用、品牌政策及客户文件隔离保留。

[方案内估](../server/quotes/plan-estimates.ts)按报价、修订、方案追加版本，[确认留档](../database/migrations/0082_quote_plan_estimates.sql)与人工复核独立。[工作台](../features/next-desk/board/quote-price-inspector.tsx)突出默认修订、最新确认价、当前含加成估算和同方案差额。订单沿用实际采用和计价交期。[单方案调价](../server/quotes/fx-ledger/plan-adjustments.ts)支持同汇率议价与汇率变更。复核不改历史，议价不影响成本，美元工价随适用档重算。

### D275 · Next 经销报价速览与业务简称

2026-12-28 · Partially Superseded · Next 经销报价的方案内估、工作台和单方案议价以 D275-V3 为准。

2026-12-28 · Active · [用户批准 v2 开发](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8137713814) · [范围和工程检查](tasks/active/issue275/implementation.md)。仅替代 D218 的经销速览首格，个人归档、左侧列表、加工报价及明细试算沿用原规则。

[速览](../features/next-desk/board/quote-price-inspector.tsx)的估算总成本取同一报价已保存的当前估算。它可以独立修改，切换修订、方案和调价档不切换估算。下方[只读对照](../server/quotes/fx-ledger/price-summary.ts)按对应修订和方案取当档成本，先判完整再应用当时加成率，不计销售调价差额。保留实际报出价、客户确认及订单成交各自的来源。无快照或前档证据不完整时不得用当前值补历史。

[修订和方案创建](../server/quotes/version-workflows.ts)与[调价发布](../server/quotes/fx-ledger/events.ts)各自记录 1–5 字业务简称或短原因。按实际发布批次取原因，历史无值不推断。保留原系统编号、对客名称和完整原因。既有权限约束继续生效，不改变客户文件、订单、财务及汇率定价规则。

### D283-V3 · 按归档实际出库核验早期签收

2026-12-29 · Active · [用户决定](https://github.com/clearisok/zhixu-erp/issues/283#issuecomment-8170869596)。仅替代 D283、D-ARRIVAL-2 及 D270 旧签收核验中对审批生效与单位文字完全一致的要求，保留归档和当前整票双重核验、归并限制以及独立的数量规则。

[读取原始归档](../server/local-edition/historical-arrivals.ts)先核安装绑定、发布指针、采集时间、签收范围与原指纹。按归档时的实际出库判断，原登记日期只用于对应的唯一批次。用[含物料身份、出库明细和原单位的完整指纹](../server/cargo/shipment-scope.ts)与当前全票核对。缺失、内在矛盾或变更时不得继承。跨单据单位文字不同仍保留提示，跟进按原规则核对数量，不以签收日期代替单位换算。[隔离回归](../server/integration/next-follow-up.integration.test.mjs)覆盖原始记录不变、日期恢复和换出库明细后重新待复核。

### D289-V2.1 · 以本人会话核对开票申请

2026-12-29 · Active · [用户批准](https://github.com/clearisok/zhixu-erp/issues/289#issuecomment-8190820130)。替代 D284 中按个人与公共用户名相同即拒绝的判断。D221-P 的本人凭据边界、采集与成本的独占控制、D289 的个人草稿权限不变。两个角色仍独立登录，不能借用会话或覆盖登录。见[登录角色校验](../tools/ainuoke-bridge/ainuoke_bridge/edge_guard.py)、[逐次核实本人会话](../tools/ainuoke-bridge/ainuoke_bridge/edge_plan.py)和[断网回归](../server/integration/edge-plan-check.py)。

### D289-V2 · 单张付款草稿按票组核实用途

2026-12-29 · Active · [批准与验收](tasks/active/issue289-mixed-drafts.md)。修订 D289 的同用途限制。允许符合原交易条件的内销和退税候选合并为一张 PP，按票组检查来源与额度，混合备注分别列明两类金额。[新旧记录校验](../server/toolbox-plan-records.ts)保留原件并阻断旧确认。[内网侧](../tools/ainuoke-bridge/ainuoke_bridge/edge_plan.py)重新推导表头。保留 D284 的访问边界、一次确认、草拟普通保存和回查，不送审、不付款。

### D289 · 开票记录与专用内网付款申请

2026-12-29 · Active · [批准的 v1 本机开发和隔离验收](tasks/active/issue289-plan-records.md)。扩展 D286 的站内核算，保留原表不落库和上限管理边界。[本人确认快照与办理事件](../database/migrations/0081_toolbox_plan_records.sql) 只追加。先留档，再依据本人连接和当前规则核对来源，防止并发重复占用。未发起可重新核实，结果不明只回查。

保留 D284 默认只读及旧公网禁用。在[专用开票通道](../server/edge/plan-drafts.ts)逐步授权，不复开 D279-V3 的上传和收票写入。按[实际待应付明细](../tools/ainuoke-bridge/ainuoke_bridge/plan_draft.py)合并生成并普通保存一张 PP，不编造票号、不送审、不付款。真实使用仍需另行批准。

### D283 · 按实际出库核对直采分配

2026-12-28 · Active · [用户批准的 v2 范围](tasks/active/issue283-outbound.md)。部分替代 D-ARRIVAL-2、D269 对出运单状态与单位文字的限制。D238 的整票人工登记、D252 的显式核实归并、D270 的独立数量与单位判断继续适用。

[签收依据](../server/cargo/shipment-scope.ts)核实合同、物料、分配、出库明细、日期和数量。单据审批状态只供展示。文字单位差异单独提示，未知和冲突不得推算。[本票范围](../server/cargo/shipment-review.ts)区分待出库和待核对，允许在混合票中逐行移出明确未出库的分配，签收前允许恢复。保留原需求、库存与其他票。未恢复时暂停归并，避免失去恢复入口。补出库后重新核实，原签收证据不扩展至变化后的范围。

[处理记录](../database/migrations/0078_shipment_actions.sql)独立追加，移出、恢复、签收与归并在同一锁顺序下复核，拒绝过期版本。新签收绑定仓库明细及出运单位，旧凭据仅按兼容身份校验。见[隔离接口与浏览器回归](../server/integration/next-follow-up.integration.test.mjs)。

### D286 · 站内开票需求按项限额试算

2026-12-28 · Active · [用户指定范围与验证](tasks/active/issue286-invoice-plan.md)。延续 D279-V3 的本人隔离与整组确认。[站内适配](../tools/ainuoke-bridge/ainuoke_bridge/plan_limits.py)按所选原额权重、各项上限及分位余数核平，费用和其他内销冲突组保持原额。试算须确认，候选仍需实际依据。独立助手和收票对账不变。

[路由](../server/toolbox.ts)按已有工具资格和可信身份控制。[规则服务](../server/toolbox-plan-rules.ts)仅允许系统管理员按版本保存三项乘数，采用[只追加历史](../database/migrations/0080_toolbox_plan_rules.sql)。核算由服务端取值，拒绝过期版本。无原表持久化、正式库变更、上游写入或部署授权。

### D284 · 内网读取与唯一采集权

2026-12-29 · 部分替代。跨角色用户名限制见 D289-V2.1。其他采集与权限边界继续适用。

2026-12-28 · Active · [方案、权限和后续决定](tasks/active/issue284-next-intranet.md)。仅适用于已核验的 Next 安装。在核实公司许可、目标和既有来源、验证恢复并排空原执行权后，公共读取由受限采集节点完成。Next 继续保存原权限、订单绑定、历史和发布逻辑。[签名清单](../server/ainuoke-source/edge-policy.ts)分别绑定逻辑和物理身份。D109 仅记录旧入口授权，禁止据此回退。内网 HTTP 仍有明文风险，只接受单一固定目标。

[采集进程](../server/edge/worker.ts)与成本读共享同一会话所有者。[接收端](../server/edge/receiver.ts)核对代次、序号、目录与业务结果。未确认先保留，失联保留原有可信状态。个人工具继续遵守 D221-P，使用独立身份及[固定操作](../tools/ainuoke-bridge/ainuoke_bridge/edge_reads.py)。对本次部署，D279-V3 的上游上传和草稿在交接后暂停，保留代码、本人队列和回执，写入迁移另案。原独立应用不在本次变更内。工程决定不代表已部署或已完成人工验收。

### D279-V3 · 本人上传与货款申请草稿

2026-12-28 · Active · [用户指定的本机开发和模拟验收范围](tasks/active/issue279-toolbox-v3.md)。沿用 D279-V2、D221-P 和分人隔离规则，扩展到原助手的明确确认上传与普通保存草稿。保留 [v2 部署](https://github.com/clearisok/zhixu-erp/issues/279#issuecomment-8142439851)。本轮不对真实艾诺科写入，未批准发布 v3。

[网页](../server/toolbox.ts)与[个人服务](../server/personal-ainuoke/daemon.ts)各自默认关闭写入。两端都启用 `WEAVEOPS_TOOLBOX_WRITES=1`、具备对应入口资格且本人连接有效时，[受限通道](../server/personal-ainuoke/tools.ts)才允许写入。[适配层](../tools/ainuoke-bridge/ainuoke_bridge/personal_tools.py)沿用原引擎的核对、确认、防重和回执。在同一安装中串行执行最后检查和提交。换账号后必须重新核对。结果不明先查原单，不自动重发。草稿止于普通保存和回读，不提供送审或付款。

### D279-V2 · 站内工具与本人连接

2026-12-28 · Active · [用户批准的本机范围](tasks/active/issue279-toolbox-v2.md)。在站内模式替代 D279 独立跳转，保留 D221-P 的主体、授权、节流、暂停与凭据边界。仅为本人连接增加固定业务操作。独立站、旧队列与旧历史保留，两个模式互斥，站内故障不得切到共享账号。本机使用合成上游，禁止真实写入。

[站内路由](../server/toolbox.ts)复核员工会话和单项资格。[界面资源](../server/toolbox-site.ts)校验固定依赖并按内容版本缓存，个人页面和数据禁止缓存。首屏不等待外部站、批次历史或艾诺科登录。[受限服务](../server/personal-ainuoke/tools.ts)按用户运行独立的[单据引擎](../tools/ainuoke-bridge/ainuoke_bridge/personal_tools.py)。账号变化使旧请求失效。开票需求只在本人空间计算。

### D279 · Next 工具箱与独立助手的权限边界

Superseded（仅限站内模式）。独立模式继续适用下列 v1 约定。

2026-12-28 · Active · [v1 本机隔离授权与线框](tasks/active/issue279-toolbox.md)。沿用 D212 导航和 D221-P 个人连接边界。[工具目录](../features/toolbox/catalog.ts)只为有资格的员工提供任务入口，搜索结果只定位站内。单据上传和对账分别按当前会话的公开用户 ID 明确授权，默认关闭，原角色和管理员身份不附带资格。

[服务端](../server/toolbox.ts)在打开时再次核验，固定操作指向已配置的独立 HTTPS 主机。目标助手自行鉴权并保留业务确认、恢复和历史。织序不传登录信息、检索内容或单据，不读取助手处理结果。未启用真实地址，不改变物料对账、关账或报价附件。

### D269 · C2 直采出运日历与历史时效

2026-12-27 · Active · [批准的 C2 v1 范围](tasks/active/issue269-transit-calendar.md)。沿用 D224-B、D238、D252 和 D230-C1.1。仅在直采出运总表以[完整最终批次](../server/cargo/transit-times.ts)看待到厂记录，沿用整票预计日及上海快照日期，未来七天为次日起七个自然日。单独缺预计依据的批次可查看，不能由此开放登记。

运输时效另需历史查看权限。同一天、同一方式出库，有一致原登记或人工到厂实绩的完整票按组计一次。全期与最近十批分别计算自然日差中位数及票数，排除预计补录。统计不改变出运建议或开工四档。[界面与回查](../features/next-desk/transit-calendar.tsx)沿用原排单与整票登记权限，不新增写接口。

Partially Superseded（2026-12-28）。D283 替代下述审批状态与单位文字门槛。

整合 D270 时沿用每行生效出运、数量、单位与物料依据的核验结果。任一行未通过核验时，整票不计入日历或历史时效。

### D270 · Next 动态齐套与签收依据

2026-12-27 · Active · [交付范围](tasks/active/issue270-next-planning.md)。正式 Next 的试排复用本机 V1 引擎，凭正式会话读取当前生效合同与物料追踪口径。分色按订单色量试分，不代替确认单耗。没有真实在制扣除，试算与正式排单、签收、库存写入隔离。登录和授权仍由正式系统决定。本机免登录体验只在其原有隔离入口有效。

旧签收缺少物料身份时，只允许从登记当时已经发布的原始指针按安装绑定、内容摘要、采集时间、全票旧指纹、明细有效性重建内存核对依据。再以当前整票新指纹验证。任意环节失败保留复核，不反写登记。见 [原始依据](../server/local-edition/historical-arrivals.ts)。

### D-ARRIVAL-2 · 整票签收依据

Partially Superseded（2026-12-28）。直采审批状态与单位文字门槛由 D283 替代，历史存档的原始校验条件当时保留。2026-12-29 起签收归档的审批与单位文字条件由 D283-V3 局部替代。

2026-12-27 · Active · 本地到厂专项。整票手工确认和归并承接签收都要求每行对应唯一生效的出运分配，出库出运数量、单位、来源一致。新登记关联当时物料身份与发运日期。后续依据不符或旧登记缺少身份依据时保留原登记，暂停计入到厂并复核，禁止用新快照猜填历史。来源明确的实际签收沿用原优先级。证据见 [批次范围](../server/cargo/shipment-scope.ts)、[签收](../server/cargo/batch-arrivals.ts)、[归并](../server/cargo/shipment-merges.ts) 和 [隔离测试](../server/integration/next-follow-up.integration.test.mjs)。


### D-Local-Planning-3 · 分批备货与重算

2026-12-27 · Active，仅适用本机排单 V1。有效的国内现货先发，补料按各自可发日进入模拟口径，保留原库存和已发、预约、未关联出库的扣减。合并批次与自定义总量仍受各批可发量和可发日限制。依据见 [库存](../planning/stock.ts)、[运输](../planning/shipping.ts) 与 [单单试算](../planning/order-decision.ts)。

开始模拟发运后，再编辑排单、供料、在途或运输条件，先撤掉自动调拨，再按全部新条件重算。没有缺口时仍保留自动重算状态。人工到货、显式调整的模拟批次、载入和撤销的方案快照保持原值。模拟批次仅为备料建议，不能登记正式出运、签收或扣减真实库存。见 [重算](../planning/compare.ts) 和 [回归](../planning/dispatch-refresh.test.ts)。

### D-Local-Planning-2 · 已有订单与物流副本的本机试排

2026-12-24 · Active，仅增补 D-Local-Planning-1。用户在当前任务追加授权使用织序已有真实业务数据副本做独立 Demo。合成入口保持原状，正式权限、生产规则和版本发布均不变。

- [来源校验](../planning/local-source.ts)只读已安装本机版本的固定归档和配对物流快照。校验失败即停，禁止在线更新、还原到数据库或退回示例。独立回环端口及私有方案库，[方案版本](../planning/api.ts)隔离来源、选单与试排粒度。原始数据、试算库和浏览器实单证据均不入 Git。
- [试排投影](../planning/local-catalog.ts)按来源 ID 和合同匹配，保留物料池边界。使用合同需求和物流分配，排除多追踪歧义。订单按全量试排，工厂仅以到厂累计未领用为假设。分色可用订单件数比例试分。同正式确认需求、实际在制、实盘库存及发货指令分开。

### D-Local-Planning-1 · 动态生产物料试算

2026-12-24 · Active，仅适用于 [用户授权的本机 V1](tasks/active/planning/README.md)。不取代 D226、D226-V5、D224 或生产排单、库存及整票到厂规则。

- [独立入口](../planning/preview.mjs)仅回环，使用 [模拟契约](../planning/model.ts)、合成输入和本机 SQLite 追加方案，独立导出，不启用正式服务、来源、授权、导航或写回。
- [引擎](../planning/engine.ts)按授权池分配，区分计划、可执行、各工序与发运缺口。已发未到不能抵当前生产，生成新增物流建议须排除已发和预约，分批接收仅接受独立实验数据。调整工序与排序只适用于当前试算。实际业务口径待另行确认。


### D266 · Next 价格方案的单次复制与切换

2026-12-27 · Active · [用户决定](https://github.com/clearisok/zhixu-erp/issues/266#issuecomment-8116162005) · [评审对比与回读](tasks/active/issue266-next.md)。仅在 Next Server 报价明细用成本前的方案条和按需对比。保存整单时默认不向其他方案传播字段，需逐项勾选。本次选择不改变长期独立标记。遇到不唯一关联、跨单位或目标手改不复制，保留原权限与服务端发布保护。带草稿的方案切换仅在保存成功后执行。其他运行模式沿用既有规则。[编辑器](../features/quote-center/components/quote-editor.tsx) · [候选与应用](../features/quote-center/model/next-price-plan-sync.ts) · [回归](../tests/next-price-plan-sync.test.mjs)

### D263-3 · 获批新模块的独立工作树

2026-12-27 · Active · [用户要求与范围 v3](https://github.com/clearisok/zhixu-erp/issues/263#issuecomment-8113715791)。由接收批准的 Codex 主动调用[开工入口](../scripts/codex-console.mjs)，先核对用户对具体方案和范围的明确授权，再由[工作树脚本](../scripts/codex-console/module.mjs)核验本仓库 Issue、决定回执、远端主线和现有任务。每个新模块使用独立 Issue、工作树和分支。创建前按 Issue 互斥，创建后核对工作树身份与基线，重复命令只核实原绑定。开工后必须在目标目录操作。[进度事件](../scripts/codex-console/sync.mjs)拒绝错目录和错分支。保留既有任务与用户文件，旧任务不迁移。不轮询对话判定批准，不自动启动其他会话、合并或部署。[隔离回归](../scripts/__tests__/codex-console-module.test.mjs)。

### D263-2 · 在既有控制台发现对话

2026-12-27 · Active · [用户范围与方案 v2](https://github.com/clearisok/zhixu-erp/issues/263#issuecomment-8099612765)。补充 D263。[本机发现](../scripts/codex-console/discovery.mjs)只读本仓库独立对话的目录、名称、分支和活动元数据。对话活动不证明正在开发。明确任务事件或独立工作树可核验的提交与 PR 引用才建立本轮对应。复用 Issue，其他对话集中在原私有 Project 内一条[固定身份的草稿索引](../scripts/codex-console/github.mjs)。不读消息、工具内容或环境转储。历史关联不自动延续到新一轮，不生成开发心跳。验收、合并及发布边界仍按 D263。新主线 [#264](https://github.com/clearisok/zhixu-erp/pull/264) 的事件缺失保护对自动发现同样生效。发现关联不补造事件，不降低上次成功的事件数。

### D254-B · 车间月度登记和关账价格只读核对

2026-12-26 · Active · [#254 的 N1、N2](tasks/active/issue254-next-ideas.md)。[价格核对](features/SERVER_CLOSING_ANNUAL_READ.md)保留冻结金额与原单成交版本的区别。[车间清单](features/SERVER_PRODUCTION_EXECUTION.md)仅对有明确同月实际起止及可追溯更正的排单展示试算。跨月的登记差额仅供核查，不能代替月度实报。两者不互相推导，不新增实际完成、计薪、改价或关账写入。延续 D169–172 的价格和数量边界。

### D263 · 开发控制台的证据与写入范围

2026-12-27 · Active · [用户授权和方案 v1](https://github.com/clearisok/zhixu-erp/issues/263)。在原 [Project #1](https://github.com/users/clearisok/projects/1/views/7) 复用已有 Issue。一行可列多个 PR，每个 PR 可关联多个 Issue。原业务 Status 和自动化继续独立运作。同步限新列，不能批准、合并、关闭、触发部署或产生业务写入。

[进度](../scripts/codex-console/model.mjs)只认明确事件，开发活跃有时限。验收按用户原始决定，合并、CI 和冲突按 [GitHub API](../scripts/codex-console/github.mjs)，预览按本机工作树和监听进程，发布按真实回执及 [Next 构建](../scripts/codex-console/local.mjs)。任何一项都不能替代其他项。身份不明、缺证或过期的事实不补猜。凭据、未确认的映射和本机路径留在本机。

### D258 · Next 直采版独立出运页的来源和旧链接

2026-12-26 · Active · [v1-A 用户批准与验证](tasks/active/issue258-direct-transit.md)。补充 D209 的导航范围。[主导航](../features/next-desk/flow-model.ts)进入直采版独立出运页时仅保留明确合同。[独立出运页](../features/next-desk/desk.tsx)只展示艾诺科，原手工链接按原合同转至物流调度的手工台账。[跟单台](../features/next-desk/follow.tsx)手工入口直达该处，[物流调度](../features/next-desk/operations.tsx)取消返回独立手工页的回链。合同不可见时不扩大范围。保持原授权和历史记录，不跨来源匹配批次。物料追踪、生产排单及非直采版本沿用原规则。

### D217-F · 自购面料缺项按需求判定

2026-12-26 · Active · [用户决定](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8092951110)。延续 D217-11 及 D217-N，限本机开发和真实只读验收。[读取](../tools/cost/read_style.py)按销售合同及需求编号核实自购面料申购和采购凭证。[判定](../server/cost/model.ts)中，未采购且申购开放显示“待采购”，已结束且没有相应采购凭证显示“已结束未采购”，有采购依据而明细无法匹配时优先显示“采购关联异常”。没有可靠申购状态时保留待核。异常行不带入成本，不估价，不改写历史。已出库而无法核对采购、跨合同或金额冲突仍阻止同步。详见[核算口径](features/COST_TOOL.md)。

### D230-C1.1 · 未出运需求的四档时效

2026-12-26 · Active · [用户决定](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8090332554)。补充 D230-C1。沿用[出运建议](../server/cargo/tracking-values.ts)计算上海业务日到备料截止间能赶上的第一种方式。只对有正式排单、需求和可靠未发数量的物料显示。海运为常规运输，陆运为需加急，快陆为紧急出运，快递为开工风险。快递仍晚保持开工风险，明示超过截止的天数。[风险分组](../server/cargo/start-page.ts)保留部分发运中较重的在途风险，常规海运在显示全部中查看。

运输时效试算不构成可出库库存、到厂事实或预计覆盖。有预约、待核、逾期未登、按预计日补录或未关联出库时，不把不确定数量当作未发需求。维持 D224-A 的空运实发时效，不新增第五档。归并后[范围版本](../server/cargo/follow-page.ts)同时绑定分配、批次和预计日，旧详情先失效。

### D230-C1 · Next 开工与物料跟进

2026-12-26 · Active · [实施授权](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8083331127) · [方案 v1](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8083163136)。延续 D230-A、D226-V5、D232-P、D238。仅正式订单、物料进度和排单三项读取权同时有效时开放。按最早适用正式开工日及颜色核对，同日多段保留段明细，物料需求只计一次。各批按可靠日期累计，登记量与预计量分开，同日多票不归责于某一票。预约、过期未登、按预计补录和不可靠分配不作覆盖证据。

[按开工与反查](../server/cargo/start-page.ts) 以有权合同和核实的出运分配标识关联 V5 需求，整票登记仍独立执行。[只读详情](../features/next-desk/start-links.tsx) 验证版本及正式排单段，不使用存档或试排。原采购责任判断、团队备注和权限不变。

### D204-V5 · 同一报价修订保留独立价格

2026-12-28 · Partially Superseded · Next 经销报价的方案内估、工作台和单方案议价以 D275-V3 为准。

2026-12-26 · Active · [用户授权及方案](tasks/active/issue204-fx-ledger.md)。仅限 Next。[价格日历](../server/quotes/fx-ledger/calendar.ts)替代旧汇率事件每次新建默认修订的方式，保留 D206 同源隔离和 D-145 正式来源权限。一个产品修订下的同一价格方案可有多条已确认价格，适用档以已核实整单成衣交期和生效序号确定。客户确认、逐色实际成交、财务月份采用分别留据。品牌政策只作用于随后显式取值的报价。历史不能证明时不得推价。

[订单成交](../server/quotes/fx-ledger/orders.ts)按目标确认价加实际议价计算。未选、保价、锁价和目录核实分别记录。改期不自动改成交。新增或更正以[同事务批次](../server/quotes/fx-ledger/events.ts)追加，任何冻结月均保护整单。见 [数据结构](../database/migrations/0077_quote_fx_ledger.sql)、[操作与恢复](features/QUOTE_FX_LEDGER.md)及[财务核验](../server/closing/sale-review.ts)。

### D254-A · 筛选合计与入库数量核对

2027-01-02 · Partially Superseded by D362 · 平铺列表保留筛选合计，去掉分组标题和小计入口。

2026-12-31 · Superseded in part by D330。仅采购入库差的显示、排序和导出改用净数，其余规则继续有效。

2026-12-26 · Active · [用户决定及验收范围](tasks/active/issue254-weaveops-ok.md)。仅限 Next。扩展 D239-P 的 21 列上限为 23，保持原字段键及组顺序。[字段映射](../server/cargo/material-fields.ts)新增按采购单的净入库差额与含余实物。[入库核对](../server/cargo/tracking-values.ts)沿用 D226-V5 生效需求及 D230-A 的归属，含余对比仅供查验。[筛选算术合计](../server/cargo/tracking-totals.ts)按单位分列，供核对当前清单，不用于判断库存互换或冲抵。保留 D-133 和 D230-A 的多余仓、可发及催料边界。

### D217-11 · 两类款号联想与成本完整性

2026-12-26 · Active · [V1.1 本机范围](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8083476047)。沿用 D217-N 的管理员授权、按账号隔离、只读来源和历史记录。本次授权不包含发布。业务与工厂款号允许[搜索联想](../server/cost/search.ts)，匹配时可忽略大小写及常用分隔符。仅按精确归属重新核算完整业务款，不能按模糊文本合并订单。选中工厂只定位明细。

[核算规则](../server/cost/summary.ts) 保留原口径。缺工价时综合成本待核，已知小计按已知自购金额、分配运费、已有工价及其对应件数折算，不含客供。单价按同单位面料金额除以面料数量。同组差异仅取销售合同已生效且有成衣实出的合同，按出库综合成本减采购综合成本，差异率分母为同组采购成本。缺比较基础时不计算差异，分母为零时不计算差异率。差额不作为节约或损耗结论。

### D217-N · Next 系统管理员成本核算

2026-12-26 · Active · [用户批准正式发布，仅系统管理员](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8082856455)。取代前一阶段仅本机的范围。只在 Next 接入固定只读通道，沿用双口径与账号隔离历史。使用服务端受保护的系统管理员角色判断，限制可见入口、采集、查询、汇率与导出，授权不随角色复制转移。保留物料服务原有调度及暂停保护，网页容器不接收上游账号凭据。详见 [#217](tasks/active/issue217-cost-v1-20261223.md)。

### D217-COST 织序正式接入

2026-12-25 · Superseded，发布范围由 D217-N 替代 · [用户选定页面并批准正式接入](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8056898384)。在 Next 的出运批次与关账中心之间接入成本核算，沿用 D217-COST 双口径，限本机只读重新采集和验收。独立工具及预览保留。未授权上线或更改关账、报价、订单。

[同源核算接口](../server/cost/routes.ts)使用织序可信会话。来源按完整业务款读取，可能横跨多个工厂，须有[整款核算授权](../features/cost-tool/access.ts)、订单查看和工价查看。已有角色不批量授权。仅在显式配置的本机环境启用，按登录账号隔离追加记录，复用原 [Ledger](../tools/cost/ledger.ts)，不导入旧工具历史。采集完成时复核身份和权限，通过后才保存。

### D217-COST 织序页面版

2026-12-25 · Superseded，正式接入范围由同日 D217-COST 织序正式接入替代。依据 [#217 本机页面要求](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8056508654)，允许以当前 Next 页面的布局和组件提供另一种本机呈现。沿用原有 [双口径](../server/cost/summary.ts)、[本机历史](../tools/cost/ledger.ts)与只读边界。D210 单笔试算、正式导航、权限、关账和部署范围不变。

### D217-COST 修订 · 本机款号成本核算 V1 双口径

- 2026-12-23 · Active，[本次用户决定](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-7986264129)适用于独立工具后续同步。按销售合同取采购金额除订单数。合同生效即出清，另有实出时同时提供出库金额除成衣出运登记件数，包含国内领料和多余仓。可比汇总限定在同一组合同，另列全部采购。逐厂、逐合同先汇总金额和数量再相除。
- [明细复核](../server/cost/detail.ts)与[双口径汇总](../server/cost/summary.ts)按各自分母算单耗和工价。工价保留美元，以手填汇率折算。运费含部门承担的全部已填分配，币种暂按人民币，缺额标明待核。客供辅料单列，综合成本不含客供。未执行采购的自购辅料仅作提醒。
- [本机记录](../tools/cost/ledger.ts)保留既有采购版和所有原始依据。已保存的汇率调整追加记录。详见[使用与口径](features/COST_TOOL.md)。不改变 D210、织序数据、部署与关账范围。

### D217-COST 原版 · 本机款号成本核算 V1

- 2026-12-23 · Superseded，后续同步由同日 D217-COST 双口径修订替代，既有记录沿用原版。仅限 [#217 已批准的独立工具](tasks/active/issue217-cost-v1-20261223.md)。手动只读查询，按每份销售合同在已出足时用成衣出运登记数，未出或未出完按订单数。短装有依据时本机可确认完结，数量或出运记录变更后重新判断。逐合同确定分母，再按工厂款、业务款汇总金额和件数后相除。
- [按类型与采购明细去重并复核单据金额](../server/cost/model.ts)，自购面料、辅料与客供辅料单列，缺采购保留待核。仅限已知人民币采购金额。[本机版本](../tools/cost/ledger.ts) 记录同步、确认和撤回，不写入织序、艾诺科或报价数据。D210 试算及关账规则不变。此次未批准部署。

### D252 · Next 暂未报关原组的人工归并

2026-12-26 · Active · [v1 用户批准与验证](tasks/active/issue252-shipment-merge.md)。只对经用户明确核对的人工归并补充 D224-B、D238。仍须有唯一已核实的真实发票。按[完整分配身份](../server/cargo/shipment-scope.ts)验证当前归属及双方明细，使用[独立追加记录](../database/migrations/0076_shipment_merges.sql)保留操作者和依据。原到厂记录不可更改。仅[重放](../server/cargo/shipment-merges.ts)顺序、成员、日期和原票一致的明确新增范围才能继承已记到厂。目标票预计日沿用目标口径，最晚出库日取合并范围。预计补录不作为实收。上游补号一致时只计一次，冲突保留历史并待复核。不改变其他自动归批、独立手工台账或已确认数量规则。


### D236-D · Next 已验证合同的单独隔离

2026-12-26 · Active · [用户决定](https://github.com/clearisok/zhixu-erp/issues/236#issuecomment-8084691471)。仅限 Next 直采，补充 D236-C。身份已核实且能唯一定位的合同键、单位查询或明细缺陷只影响该合同。保留[原始查询和双读](../tools/ainuoke-bridge/ainuoke_bridge/reliable_capture.py)，单合同失败不推进成功时间。[货运](../server/local-edition/freight-isolation.ts)允许在完整核验其余范围后显式隔离，保留原目录绑定和失败状态。[应用](../server/cargo/direct-freight.ts)保护相关到厂登记。不得用遗漏代替空结果、将旧行冒充本轮结果或放行跨合同响应。无法归属的共享失败仍按 D236-C 处理。

### D236-C · Next 业务变化与故障隔离

2027-01-02 · 部分 Superseded by D357。可信缺席的已绑定订单改用取消联动。

2026-12-26 · Active · [批准 v5](https://github.com/clearisok/zhixu-erp/issues/236#issuecomment-8082864448)。仅限 Next 直采和 Next 私有目录入口，部分替代 D236-B 的目录异常分类及 D198 的缺席处理。完整可信目录中暂缺的合同保留历史，等待原身份重现。[目录核对](../server/local-edition/direct-sync.ts)持久保留双向绑定摘要，[应用消费](../server/ainuoke-source/catalog-lifecycle.ts)只确认重现，不能用缺席认定来源删除。原有非 Next 确认流程不变。

[来源校验](../server/ainuoke-source/next-directory.ts)允许在身份唯一时重新读取变化中的业务数据与可证明的分页错误。持续变化只推迟发布。合同号规范化不能合并两份合同。单份坏明细保留原成功值，货运失败保留整组。[调度和健康](../server/local-edition/next-schedule.ts)按通道记录成功，整批物料无成功须告警。保留手动暂停、真实冲突、来源权限、会话、证书及完整性保护。

### D236-B · Next 目录复用和分阶段重试

2026-12-26 · Active · [批准 v4](https://github.com/clearisok/zhixu-erp/issues/236#issuecomment-8059382160)。仅对 Next 直采进程，替代 D236 中逐单重读目录和整轮调度方式。[双读校验](../server/ainuoke-source/next-directory.ts)只接受同会话、同来源、同账号、未过期的完整凭据。可独立证实的一次分页首尾重叠只能拒发并重读。[串行调度](../server/local-edition/next-schedule.ts)保留共同的目录前提、各自的发布时间和故障等待。单合同失败保留上次可信记录，货运九表同批提交。身份或范围冲突、来源安全、证书及人工暂停仍阻断。沿用原有权限、字段、明细双读、历史和成功时间。

### D239-P Next 物料追踪的个人字段组

2027-01-02 · Partially Superseded by D362 · 字段配置改由右上角直接进入。

2027-01-02 · Partially Superseded by D351 · 四个内置视图的保留规则已由 D351 替代。可选字段数量见 D327。

2026-12-25 · Active · [用户批准 v1-P](tasks/active/issue239-material-fields.md)。延续 D232-P 的个人使用范围，字段配置只影响物料详情的显示列及顺序，四个内置视图保留。复用[分组编辑器](../features/next-desk/order-group-editor.tsx)，[字段键](../server/cargo/material-fields.ts)限定已有 21 列。品名保留明细入口，平铺时保留工厂款号。[0074](../database/migrations/0074_material_field_groups.sql)和[读写路由](../server/cargo/field-groups.ts)按当前账号追加版本，拒绝过期覆盖。[本机偏好](../features/next-desk/material-field-groups.ts)仅保留已选组 ID，切窗不触发重读。保持订单组与 D226、D230-A 的计算口径。

### D238 Next 艾诺科出运整批到厂

2026-12-25 · Active · [用户批准 v1](tasks/active/issue238-batch-arrivals.md)。补充 D224 及 D230-A。对已归批且全体成员可核实的出运，在[织序独立追加人工到厂记录](../database/migrations/0073_batch_arrivals.sql)。[登记与投影](../server/cargo/batch-arrivals.ts)以整票或按出库日合并的快递为单位，绑定当时有效的合同、来源分配明细与日期，排除重复登记和过期提交。仅成员一致时显示，既有日期或历史补录优先保留。人工实际日期可晚于来源快照，不能晚于上海当天。[跟进覆盖](../server/cargo/follow-coverage.ts)仅在原生效、单位与数量条件成立时计入，不把预计日补录计入实际覆盖。

### D236 · Next 工厂款号随可信目录更新

2026-12-25 · Active · [批准 v3](https://github.com/clearisok/zhixu-erp/issues/236#issuecomment-8053816008)。仅对 Next 物料进程和直采应用，前向替代 D180、D194 相关的工厂款号漂移即停规则。来源 ID 和销售合同号仍须双键一致。工厂款号是可变业务属性。同一批读数变化时拒绝该批，已核实的正常业务变化或短时请求故障按原两次重试后至少等一周期。其他来源保护、历史暂停和非 Next 路径不变。现行业务读取采用已接收目录，不回填历史。代码见 [重读](../server/ainuoke-source/material-recapture.ts)、[进程](../server/local-edition/material-worker.ts)和[当前查询](../server/sales-orders/effective-order-sql.ts)。

### D232-P Next 物料追踪的个人订单组

2027-01-02 · Partially Superseded by D362 · 物料追踪内的编辑订单组按钮移到右上角。

2026-12-24 · Active · [用户批准 v1-P 与验证范围](tasks/active/issue232-personal-groups.md)。同一账号在同一实例内共享个人定义，当前选中组保留在本机。只影响物料详情、出运建议、跟进和催料清单。保持 D230-A 和 D226-V5 的计算、复制和权限。

- [0072](../database/migrations/0072_personal_order_groups.sql)为个人分组、正式订单成员和版本审计增表。[独立接口](../server/cargo/order-groups.ts)沿用会话、写入边界及订单和进度读取权，校验账户、版本、可见目录和有效订单。目录暂时不可见的关联继续保留且不返回。[归属核对](../server/sales-orders/normalization-preview.ts)登记已知外键，排除个人偏好及计数，不以个人分组决定业务归属。
- [物料路由](../server/cargo/gps-routes.ts)先按完整有权目录排除归属冲突，再按稳定订单主键取并集，先筛后算。空组及失效组不能扩大成全部订单。[跟进预览](../server/cargo/follow-page.ts)绑定版本与有效成员。[切组](../features/next-desk/order-group-selection.ts)只留本机选择，保存草稿不改变原合同、库存、排单或人工需求。

### D230-A Next 物料跟进与单家催料

2026-12-24 · Active · [用户决定及验收](tasks/active/issue230-follow-up.md)。在 D226-V5 上增加只读视图。替换预计列可能将末批到厂显示为整单到齐的措辞。现有差额、出运建议、原核对及到厂原始记录不变。

- [分组](../server/cargo/follow-page.ts)在[现有路由](../server/cargo/gps-routes.ts)复核会话、订单归属、订单和款式进度读取权后使用 V5 生效需求。跨合同只累加可靠同料、同规格、同色同单位的正缺口。多余仓及其他合同的盈余不抵扣。
- [催料](../server/cargo/follow-up.ts)限明确自购、采购量为正、净入库严格低于采购的 99%，且净入库与上海当日已发各自都未覆盖需求。未来预约不算已发。按可唯一归属的采购单扣净入库，只列正余量。需求待核、来源过期、归属或单位不明不能催。仅预览一家，可复制全部匹配页，复制前重验权限及版本。
- [覆盖](../server/cargo/follow-coverage.ts)分开计算可信到厂登记和预计累计首次满足需求的日期。历史补录不作实收。仅有排单查看权时按最早适用正式排单和既有提前期提示风险。[跟进抽屉](../features/next-desk/material-follow-up.tsx)复用已有事件详情，不写回来源或排单。

### D226-V5 Next 物料的最终需求、确认和更新

2027-01-02 · Partially Superseded by D362 · 涤纶线码与个按明确规格换算，保留每行确认历史。

2026-12-24 · Active · [用户决定及范围](tasks/active/issue226-demand.md)。取代 D226 在 Next 追踪页的双需求列及条料试算，原核对、接入范围、批次与到厂和差额符号继续适用。上线待另行授权。

- [投影](../server/cargo/demand-model.ts)只在同一来源合同、完整款号、品牌和物料下处理相同颜色。仅明确厂供大身替代自购，只有条料时采用自购。采购方式空按自购。厂供辅料按海外采购，默认隐藏。用量修订、重复申购和不明确的厂供给出待确认建议，保留交易。指定两色按各自已核实的采购数量固定为历史确认，例外匹配完整业务键摘要，用户后续保存和撤销优先。两条获确认的空入库占位仍须逐项核验无后续单据。
- [确认](../server/cargo/demand-routes.ts)基于当前有效归属，在服务器按选择的申购行或采购记录重算，单次只允许同订单同完整款号。跨色只预选同版且唯一的同料厂供，数量分别计算。其他面料显式勾选，已确认行不得联动覆盖。原始数量和单据继续展示。差额用净入库减已生效需求。来源或使用的换算变化时保留原值，待复核前暂停该行差额及可发建议。
- [持久化](../database/migrations/0071_material_demand_decisions.sql)采用追加版本，撤销保留历史。确认需要款式进度编辑权，换算另需设置权，历史需要查看历史权。未核实单位不自动折算，优先使用核实入库单位，其次采购参考和申购单位。混合数量不相减，出运单位不一致不推断到齐。不改变上游、原权限分配或 Quote Center。

### D226 Next 物料聚合、差额和出运建议

2027-01-02 · Partially Superseded by D362 · 物料详情固定平铺，保留旧分组与核对接口。

2026-12-24 · Partially Superseded by D226-V5 · [用户批准及边界](tasks/active/issue226-next.md)。扩展 D214-U2 与 D224-B 已核实合同的只读明细范围，原核对、归批和到厂规则继续适用。

- [合并](../server/cargo/tracking-index.ts)限同一来源合同、完整款号、物料、颜色、单位及兼容规格。仅条料可按唯一大身关联。客供及歧义行保留。自购合计为基础，可靠的厂供大身替代自购，仅有条料时仍按自购。默认大身含条料，可临时试算另加条料。
- [差额](../server/cargo/tracking-values.ts)取入库数减实际需求。负值红色带负号，零和正数绿色无加号。多余仓单列。单据去重，预约和未关联出库不再建议发运。按最早适用排单的开工日减物料提前期，优先选能按时到厂的海运、陆运、快陆、快递。无权限或无有效排单时不推测日期。
- [持续只读](../tools/ainuoke-bridge/ainuoke_bridge/next_ledger.py)限既有指定会话、本轮目录和物料键。[列表与事件](../server/cargo/gps-routes.ts)仅对 Next 已验证直采开放，原核对和深链接独立保留。

### D224-B Next 报关资料优先与多号快递归批

2026-12-23 · Active · [v3 授权、验证与回退](tasks/active/issue224-next.md)。替代 D224 的发票候选处理，沿用 D224-A 及原截止日。

- [指定采集会话](../tools/ainuoke-bridge/ainuoke_bridge/next_logistics.py)双读 6086020 的 BillNo 与 InvoiceNo。保留原始报表隔离，未匹配、空号、主表不含的完整号均不能证明报关。只移除发票候选，保留原物料货量。
- [直采投影](../server/cargo/direct-freight.ts)按出库单、出运单、类别核实原号后截到 -CX，其他号仅去掉末尾一个 -A 或 -B。剩唯一主号直接采用。还存在多个不同主号时，非快递只选唯一的 CX 主号，快递按出库日形成“快递YYYY-MM-DD”批次。真实同名票与日期批次隔离。没有日期或仍无法确定唯一主号就留待复核。
- 没有有效号时 Express 记“未报关快递”，其他记“暂未报关”，分单列示，不推定到厂。有效批次仍取整批最晚预计日并统一判定，日期批次不借用同名发票的旧到厂日。

### D224-A Next 空运到厂时效

2026-12-23 · Active · 用户确认空运为 6 天。[直采投影](../server/cargo/direct-freight.ts)将 Air 按出库日加 6 个自然日，再依 D224 跨合同取最晚预计日。12 月 17 日当天不补录。大小写和首尾空格不影响识别，其他未知方式不推断。适用于 Next 直采，独立手工台账不变。[回归](../server/integration/direct-freight.test.mjs)覆盖跨月、整票和截止日。

### D224 Next 合同持续同步与整票到厂

2026-12-23 · Active（候选归票部分由 D224-B Superseded） · [v2 授权及验证](tasks/active/issue224-next.md)。仅启用在 Junto Next 的指定安装与服务账号。替代该实例原来按出库日和运输方式分批、允许同批部分到厂的快照口径。既有独立手工台账和原站不变。保留专用申购核对的人员和交期边界。

- [目录发布](../server/ainuoke-source/catalog.ts)按来源、账号、操作者及双读目录验证，使用已有建档事务，拒绝旧批和身份冲突。物料只通过独立快照通道供给，旧队列保持原状。
- [票级投影](../server/cargo/direct-freight.ts)按完整出库单号、出运单号、面辅料类别关联报关记录。去掉末尾一个 -A 或 -B 后只剩唯一主号才归票。不同主号无凭据分摊时单列复核。按物料类别与出运明细号计量一次，出库量不符时标记数量待核。
- 整票各明细均能确定预计日时取最晚值。严格早于 2026-12-17 时统一采用预计日，替代既有手工显示并保留原始证据。其他票只沿用来源身份、合同、单号和主号均相符的唯一有效日期。无日期历史标记不作为整票签收证据。备用恢复只切换应用、采集进程及开关，保留已登记订单。

### D214-U2 Next 申购单位、厂供核料与滚条预留

2026-12-23 · Active · [用户批准 U2 v1](https://github.com/clearisok/zhixu-erp/issues/214#issuecomment-7988412920) · [验证与发布](tasks/active/issue214-u2-20261223.md)。保留 D215 的隔离方式、D216 的范围和 D217 的跟进条件。D218 的 U1 试查只覆盖旧报表。#219 上线已有[独立授权和结果](https://github.com/clearisok/zhixu-erp/issues/219#issuecomment-7988138485)。

- [独立采集](../tools/ainuoke-bridge/ainuoke_bridge/next_demands.py)按合同、类型补查面料与辅料申购需求。[逐行对应](../server/ainuoke-source/material-demands.ts)后可在物料追踪显示申购单位。仅限 Next，禁止覆盖采购或入库凭证、跨数量单位推算及按名字猜测。
- [厂供核对](../server/ainuoke-source/factory-review.ts)保留同 ID 内容变更和同规格的多条原记录。核料变更仅提示可比差额。厂供用途、范围、包含与替代关系均待物控确认。滚条预留不默认追加到原需求，厂供不抵扣自购，未启用对外提醒或自动调整。

### D221-P Next 每用户个人艾诺科连接

自动连接的触发时机由 D348 部分替代。

2026-12-23 · Active · [用户决定](https://github.com/clearisok/zhixu-erp/issues/221#issuecomment-7987441403)。仅 Junto Next 使用真实登录主体管理个人账号，保留 D070 个人隔离，独立于 Windows 原型和 D215 物料来源。以[账号管理](../server/personal-ainuoke/accounts.ts)和[本人接口](../server/personal-ainuoke/route.ts)为准。验证通过后加密持久化个人凭据，令牌只留内存。无固定八小时硬上限，保留上游有效性、拒绝暂停及 D109 风险提示。未授权向工具共享令牌或增加真实业务读取。

### D218 Next 个人报价归档与页头

2026-12-28 · 部分 Superseded。仅 Next 经销工作台速览首格的加成前单件成本由上方 D275 的当前估算总成本替代。

2026-12-23 · Active，限 [#219 v1 个人版、物料来源在标题后](tasks/active/issue219-next-quote-workspace-20261223.md)，不授权上线。归档是登录账号对报价的个人跟进分类。[单独事件](../server/quotes/personal-archive.ts)只追加，按当前账号独立版本核对。仅报价中心显式请求的列表按此分类，报价本身的确认、可见权限、关联订单、附件及历史不变。新建与旧链接照常可用。页面默认视图按现有用户和浏览器偏好保存。单件成本沿用试算的加成前口径，已确认金额按该报价的有效确认展示。页级视图紧随标题，操作靠右。D217 的跟进参考保持不变，U1 未获可用补充单位。

### D217 Next 物料跟进参考与催料判断

- 2026-12-23 · Active，限 [#214 改版示意和 P0](https://github.com/clearisok/zhixu-erp/issues/214#issuecomment-7982399137) 的 Next 物料追踪。根据 6087051 同一需求全部行的 QtyUnit 和独立采购明细，建立只读跟进参考单位。没有依据、冲突和跨单位不计算。不将参考单位写入正式需求、收发流、手工账或齐套。D182、D187、D190、D193 的正式来源事实保持不变。不读 Cargo-GPS 在线数据作为应用输入。
- [独立核对](../server/ainuoke-source/material-units.ts)和[存档](../server/local-edition/material-feed.ts)同版本绑定。仅在单位可比、归属与规格明确、数据有效时，根据已记录数量显示需求入库缺口和采购未入库。只对明确自购、入库低于采购的 99% 且入库和已出运各自未满足需求的行提示催料，结合销售合同交期。出运日期按上海业务日，预约不计已发。到厂记录独立，缺记录不推断到厂。保留历史快照口径，不自动发消息。

### D216 Next 物料按销售合同交货期晚于 2026-12-01 筛选

- 2026-12-23 · Active，依据 [#214 日期确认](https://github.com/clearisok/zhixu-erp/issues/214#issuecomment-7981485865)。仅替代 D215 的实时日期下限。以艾诺科 6086103 DeliveryDate 的日历日比较，12 月 1 日当天排除，12 月 2 日起纳入。ContractDate 仍仅参与调度。保留三栏任一姓名匹配、原始 13 个安装校验样本、已采历史及现有权限。
- [实时筛选](../server/ainuoke-source/material-selection.ts)、[跨边界回归](../server/integration/material-trial.test.ts)和[单独指定采集版本](../ops/junto-next/compose.material.yml)。仅更新 Next 采集服务，原网站、历史快照、正式订单和人工数据均保留。

### D215 Next 独立同步符合条件的物料

日期下限已由 D216 取代，以下保留当时的决定。

- 2026-12-23 · Superseded in part by D216，依据 [#214 用户追加决定](tasks/active/issue214-material-trial-20261223.md#自动采集)。替代 D214 的固定范围、三栏全部命中和仅隔离验证限制，窄替代 D208、D203 对 Next 本次采集的限制。原 13 份保留为首次身份校验依据。合同目录的 userName、FSingleName、MSingleName 任一去首尾空白后精确等于指定姓名，且销售合同交期严格晚于 2027-01-01，自动纳入。姓名无需限定为经办人。
- [目录筛选](../server/ainuoke-source/material-selection.ts)、[独立进程](../server/local-edition/material-worker.ts) 和[版本留存](../server/local-edition/material-feed.ts)仅适用于 Junto Next。使用同一授权账号的独立普通会话，不接管或复用 Cargo-GPS 会话。只读来源，独立物料结果不改变正式订单、合同归属、人工账和原有同步队列。原始站点、本机、历史 GPS 和其他来源规则不变。实测与上线分开记录。

### D214 Next 物料试用与独立采集验证

范围部分已由 D215 取代，以下保留当时的决定。

- 2026-12-23 · Superseded in part by D215，仅限 [#214 v2 隔离开发与验证](tasks/active/issue214-material-trial-20261223.md)。[试用采集](../server/ainuoke-source/material-trial.ts) 和[合同范围](../server/local-edition/material-trial.ts)绑定 13 份已核对合同。经办人三个候选字段仅用于当前样本交叉验证。严格晚于 2027-01-01，未批准自动加单。保留 D187、D188、D190 和 D203。收发流分开核实，缺失明细保留旧结果，禁止混合 GPS 与织序数量。
- [物料视图](../features/next-desk/material-range.tsx) 允许切回全部有权合同，显式单据保留原范围。D208 的生产隔离继续有效。此决定未启用线上采集、改写存储、切换采集方或改变原站。上次 [PR #213 发布记录](https://github.com/clearisok/zhixu-erp/issues/212#issuecomment-7956405427) 独立保存。

### D212 Next 独立订单流程与管理入口

- 2026-12-22 · Active，限 [#212 用户批准的 v1 导航](tasks/active/issue212-next-navigation-20261222.md)，尚未部署。跟单台保留首页。主导航仅「订单流程」进入原六环节工作区，其他模块直达管理页。原工作区链接与 D209 的明确选单、来源约束继续有效。D210 试算和关账口径、D211 单据定位及静态标题不变。
- [AppShell](../components/foundation/app-shell.tsx) 共用菜单与导航保护，[deskLinks](../features/next-desk/flow-model.ts) 限定选单与来源参数，[浏览器验证](../server/integration/next-module-navigation-ui.integration.test.mjs)覆盖直达、权限和离开保护。原站和未启用 Next 的入口不变。

**2026-12-22 运行范围更新。** [第十三阶段发布](tasks/active/phase13-junto-next-release-20261222.md)后 D209 至 D211 已在 Junto Next 的 bcf9ae2b 生效。以下各条的候选范围保留为作出决定时的事实。沿用 D208 的独立副本、只读 GPS 和停用采集边界。此次没有新增业务规则。

### D211 Next 单据定位与同步状态证据

2027-01-02 · Superseded in part by D342。仅替代原帮助入口在登录前可见和手册匿名可读的部分。两版手册及登录后导航仍保留。

- 2026-12-22 · Active，限 [#203 方案 v1 C 批](tasks/active/phase11-search-help-sync-20261222.md)。物流只在本次授权页附加命中单据，使用分配 ID 在同合同、同物料下定位。页签只使用模块名，Junto 和本机手册独立。审计批次数、控制配置、副本时间、GPS 快照时间和最近成功提交分别取证。空列表或旧副本不能证明当前调度状态，查询不得触发采集。
- [物流只读投影](../server/cargo/gps-view.ts)、[导航](../components/foundation/app-shell.tsx)、[审计读取](../server/ainuoke-source/audit-routes.ts)、[状态与空页](../features/ainuoke-sync-audit/page.tsx)。原会话和数据权限不变，不修改调度、任务或历史台账。

### D210 Next 报价试算与经营核算范围

- 2026-12-22 · Active，限 [#203 方案 v1 B 批](tasks/active/phase10-finance-mobile-20261222.md)。全部订单范围不预选核算对象。单笔预估只对应明确选中的物理订单，沿用成交修订和方案，不将默认报价替代成交依据。全公司按归属年的关账与单笔试算独立。
- [报价与核算](../features/next-desk/commercial.tsx)、[试算价格来源](../features/next-desk/flow-model.ts)、[跨单与权限验收](../server/integration/next-finance-scope-ui.integration.test.mjs)。报价试算按方案数量和原精度计算，确认价为零仍有效，临时价格和额外费用不入账。未改变成交、调价、权限或正式关账规则。线上仍沿用 D208。

### D209 Next 显式合同、风险来源与独立分批

- 2026-12-22 · Active，限 [#203 方案 v1 A 批](tasks/active/phase9-contract-source-20261222.md)。明确选单用物理订单 ID。自动预览不锁定首行，指定但不可见的合同不得改用另一笔。显式来源独立于合同，提醒保留各自日期、分母与去向，本站数据不写回 Cargo-GPS。
- [导航](../features/next-desk/flow-model.ts)、[提醒](../features/next-desk/gps-model.ts)、[需求登记](../features/next-desk/editor.tsx)、[台账定位](../features/next-desk/desk.tsx)。同请求重试沿用已有回执。不同请求即使内容相同仍可经确认独立分批，不自动合并，不从相似记录推定库存或采购数量。适用于开发候选，线上仍沿用 D208。

### D208 Junto Next 独立站点

- 2026-12-22 · Active，仅限 [#201 新站授权与实测](tasks/active/junto-next-20261222.md)。原站继续运行。Junto Next 使用同机独立副本，保留原有账号和角色，排除原会话。后续写入、口令和权限变化均不在站点间传播，人员变更须逐站处置。Cargo-GPS 为按合同匹配的只读快照，保持自动采集关闭。本机版继续执行 D207。
- [运行入口](../server/local-edition/server.ts)仅显式使用独立参数和安装标记才接受[新站固定来源](../server/local-edition/junto.ts)。[服务编排](../ops/junto-next/compose.yml)限本机隧道回源，PG 使用独立 socket，无对外端口。登录令牌与原站和本机版分开。部署运行与公网连通、人工验收分别记录。

### D207 本机整合版与运行环境独立

- 2026-12-22 · Active，仅限 [#201 用户授权的本机整合版](tasks/active/local-edition-20261222.md)。从 Junto 正在运行的 WeaveOps 只读取一次业务快照及配对附件，独立空库向前升级。保留原业务身份、权限、历史与时效，使用本机口令、独立会话和本机附件写入。远端账号的登录材料不迁入。原部署、Browser、演示库和默认 Server 启动方式不变。
- [独立入口](../server/local-edition/server.ts)复用现有 Server、会话、业务服务与物料只读接口。只允许回环访问，启动不执行迁移或 Seed，不运行同步任务或回写远端。本机操作不代表 Junto 已更新。Cargo-GPS 只读联查严格区分来源与手工登记，不能自动转写采购、库存、到厂、关账或成交。

### D206 汇率调价只联动当前成交来源的同一报价修订版本与方案

- 2026-12-21 · Active，依据 [#199 第六阶段 v1 用户批准](tasks/active/phase6-next-fx-20261221.md)。相同方案 ID 可以出现在不同修订版本，不能单独证明同一成交来源。切换默认版本不重定价，汇率调整也不替订单重新采用新报价版本。
- [调价入口](../server/quotes/fx.ts)将调整前的来源修订版本纳入预览指纹和新事件计划。[订单匹配](../server/sales-orders/sale-adjustment-service.ts)按当前商业版本、报价、来源修订版本和选中方案核对到行，预览与提交共用并在锁下复核。未选颜色保留实际成交价，来源不明或不一致时拒绝。历史订单、旧事件及原凭证不回写。普通手工议价和独立来源改配继续沿用各自权限与命令。

### D205 Next 单笔物料对账只读并列证据

- 2026-12-21 · Active，仅限 [#197 获批 V2 本机范围](tasks/active/phase4-material-20261221.md)。沿用 D-187 和 D-190。单号相同可以供人比对，不能据此写入关联或合并数量。需求、流水各自证明单位，厂供和客供不抵减自购。
- [台账读取](../server/cargo/reconciliation.ts)按物理订单切分手工分配。来源、报价及排单保留独立读取边界。[核对逻辑](../features/next-desk/reconciliation.ts)只在已采用的颜色、件数和报价版本可核实时试算。多接口无法保证同一数据库时刻，保留各自时点，订单版本不一致时拒绝对照。无新持久化、来源激活或部署。

### D204 工程整合保留报价迁移身份

- 2026-12-21 · Active · [第一阶段授权与验证](tasks/active/phase1-integration-20261221.md)，仅工程整合，不部署。
- 本机 Next 账本已验证报价 0068、0069。同步分支仅有一次性验证记录，其新增 SQL 在整合版使用 [0070](../database/migrations/0070_ainuoke_capture_integrity.sql)，内容逐字保留。原两条 Git 历史独立保留。
- [迁移程序](../server/db/migration-runner.ts) 继续按版本、文件名、校验和严格核验。发现已应用原同步 0068 的库，停止并单独设计向前兼容方案。禁止改账本、覆盖业务库或启动旧版本回退。既有 Next 本机台账范围及 #193 发布限制保持。

### D203 艾诺科同步可靠性与完整性修复授权

- 日期：2026-12-06；状态：Active（工程实施授权，真实发布另批）。
- 依据：用户本聊天《WeaveOps 艾诺科同步可靠性重构与数据完整性修复》第0–7节；[Issue193](https://github.com/clearisok/zhixu-erp/issues/193)。
- 决定：500为待实测的统一分页目标，50历史证据显式保留原代际；纯排序不等于内容变化，业务行多重性不得在缺少可靠身份时丢弃。完整性不足不发布、不覆盖上一可信指针；合同/报表故障隔离，真正来源身份/租户/越权及未知提交结果保持强保护；保留有界重试和调度，完整关联受控诊断和只读历史审计。
- 范围：窄替代D179–D197中的硬编码50及普通合同错误过度全局化技术规则，不改变合同身份、需求/交易ID映射、单位、金额/人工字段或正常R调度；D199–D201保留策略及现有历史保护不变，当前cleanup关闭。
- 发布边界：不访问Production、不修改Junto，不自动写真实业务库、部署或恢复Worker；没有独立会话真实证据不称500支持或样本审计已通过。历史selected_source_invalid具体原因仍未知，不推断4400历史遗漏。
- 代码证据：共享pagination-policy.json及ainuoke-pagination.ts、Python分页模块；后续完整实现与验收以[阶段记录](tasks/active/ainuoke-reliability-20261206.md)为准，不用授权条目冒充功能完成。

### D202 Junto迁移阶段A最小适配授权（不部署）

- 日期：2026-12-03；状态：Active / 阶段A。Codex转录本会话用户决定：“现在立即开始阶段A，不要重新编写迁移方案，不要重复之前已经完成的调研。”[Issue189](https://github.com/clearisok/zhixu-erp/issues/189)记录原授权边界；此前M0–M6压缩为准入/适配、隔离演练、正式切换三个阶段。
- 仅只读服务器准入、本地最小适配、独立分支及PR。默认先Tailscale，不以公网Tunnel、额外Access/监控/硬件升级阻塞；TLS、全量业务/权限/备份可恢复、唯一writer与安全回滚仍必须满足。
- 复用五服务与现有业务版本，新增窄的Junto origin、tailnet接口绑定及精确PG16.15镜像校验；不改应用业务/SQL/依赖。公网域名加入allowlist不等于发布授权。
- 阶段B的Junto依赖安装/容器/最新完整配对及隔离恢复与阶段C写入冻结/切换分别审批。本条不恢复Worker、不启用cleanup或艾诺科同步、不删除旧数据/备份/fault、不操作Production，不自动合并PR。详[短任务](tasks/active/junto-stage-a-20261203.md)。

### D201 Issue174 v2第一、第二阶段实施授权

- 日期：2026-11-24；状态：**Active / 实施中**。Codex转录[用户本次聊天授权](https://github.com/clearisok/zhixu-erp/issues/174#issuecomment-7127626591)：“批准 Issue #174 精简整改方案 v2，以选择性迁移、建立新的来源历史起点作为最终实施方向。”“直接实施 v2 第一阶段和第二阶段，不再重新调研、制定方案或逐阶段征求我的批准。”D200/v2中的待审批执行边界由本条窄替代，历史文本保留。
- 获批：统一工程候选，原则两张新表；明确资源后使用现有配对备份隔离恢复、选择性迁移、筛选及演练库清理；无业务引用/无保留义务的整改前旧来源历史可不迁入。全部业务保护、7/30/90天、备份自正式验收成功起90天、同步频率和必要门禁不变。
- 未获批：实际Staging切换/历史删除/自动清理启用/Worker恢复/旧库或备份退役；不得自动合并、部署Production或覆盖其他Staging整改。阶段三另交一次性审批清单。不得旧库覆盖新写。
- 工程baseline：main `10b9a7d827e1c09f152ead58c21f26712d49a619`；独立`feat/issue174-storage-v2`从该基线前向包含批准文档`dee3d6800d718d67ac91494ec56c76b89ef11caf`。原工作树冻结测试并全部182项通过；一次批准交付尝试结果NETWORK_DEGRADED、REMOTE_UNVERIFIED，独立远端分支检查为空，不重复失败通道，不冒称PR已建立。
- 演练：D盘新建私有任务目录，约133GB可用/60GB预算；独立Docker PG16.15、network none、无端口/源站配置，2CPU/4GiB，现有成功配对备份`20261124T023509Z-089bb129`约3.83GB/13对象，manifest及58文件SHA256匹配。Staging仅有界只读备份/挂载/磁盘元数据核对，无源请求/配置或Worker操作。容量与业务等价尚待实际恢复和迁移验证。

### D200 Issue174选择性迁移与新来源历史起点

- 日期：2026-11-24；状态：**Active（本轮用户保留方向）；精简技术方案v2 Proposed / 未实施**。来源：本次Codex聊天，用户明确“允许将本次整改作为新的来源历史记录起点，整改后的真实来源变化按照新结构长期保留”，且“本轮仍为方案评估，不授权实际删除、迁移、部署或恢复暂停的Worker”。Codex转录，不冒充用户GitHub评论。
- 窄替代D199：整改前已证明无正式业务引用、无其他保留价值/义务的旧来源变化和重复过程正文可不迁入；不要求全量E1无损转换。T后真实变化仍长期保留，原时间不改，不把迁移伪装同步。
- 不变保护：正式业务/人工计划/员工权限/附件、当前有效源与绑定、正式业务引用闭包、删除恢复、异常/unknown/在途/恢复/必要幂等及法律保留全部完整；未知不丢。7/30/90天、解决时间起算、专项原始配对备份自正式迁移验收成功起90天、日常备份及同步频率均不变。旧触发器/恢复门禁未被解除。
- 推荐而非实施批准：两张新增职责表（共享正文/每日汇总容量），取消通用pins及独立incident平台，复用FK/固定JSON引用枚举/现有任务状态；三阶段合并工程与验收；统一目标格式，只转换保留集合，不做全量旧历史/通用反向转换。开放新写后不得旧库覆盖新写；回退能力取舍及具体清单/资源/窗口另批。
- 证据与限制：[简明v2](features/Issue174-精简整改决策方案-v2.md)、v1.1§3、0039到料snapshot FK、0053任务/观察/状态、0055目录chunks、0060生命周期run引用及实际reader/worker。沿用原调查，本轮未连接数据库、未执行源站请求；容量/工作量均为有标注的规划估算。

### D199 Issue174来源正文共享与分级保留业务输入

- 日期：2026-11-24；状态：**Partially Superseded（整改前无引用旧来源历史范围由D200替代；其余用户输入继续有效）；技术方案v1 Proposed / 未实施**。来源：[用户附件原文](tasks/active/issue174-design-request-2026-11-24.md)、[Issue174设计授权转录](https://github.com/clearisok/zhixu-erp/issues/174#issuecomment-7124298028)。用户只批准设计，不批准代码、迁移、历史删除、配置、部署或恢复当前暂停Worker。
- 决定：相同来源正文只保存一份；真实业务内容变化才产生新的业务历史，采集时间/同步成功不自动构成变化；每次必要成功/尝试/新鲜度/调度/幂等仍准确持久。保留现有频率、源站完整双遍/身份/一致性和全部订单/金额/数量/单位/商业/财务/生产/关账规则。
- 保留：业务、人工/权限审计、真实变化长期；当前有效来源及必要证明持续；普通成功、无变化详细证据、临时诊断/检查点7天；解决失败自解决起30天；每日汇总90天；专项原始迁移备份从正式验收成功起90天，非日常备份策略。未解决/unknown、在途/恢复、必要幂等、所有正式业务引用、共享正文有效引用及法律保留例外优先。全部具体起算/例外见[方案§10](features/Issue174-同步存储架构整改与数据库容量治理实施方案.md)。
- 兼容：这是D180/D194/D197“过程证据无统一期限”的目标保留规则前向补充，旧代码的不可变保护仍保持；只有未来批准的受控机制才可让合格过程数据到期，不直接废止历史保护或替换过去日期/结果。架构推荐复用0055＋共享合同正文＋业务/采集双hash＋轻量确认＋引用保护TTL，仍是待审批方案。
- 代码证据：service.ts:161–169无条件内嵌目录/物料、sync-worker.ts:67/77–87重复发布/观察、catalog-evidence.ts共享目录、reader.ts/source-adapter.ts用页时间判新鲜度、0039到料FK及0058/0059不可变审计。细节/逻辑引用、迁移/回滚/空间预算和验收范围见[完整设计](features/Issue174-同步存储架构整改与数据库容量治理实施方案.md)。本轮未实现或验证任何收益。

2027-01-02 · D198 在 Next 的订单状态保留规则部分 Superseded by D357，原来源事件保留。

2026-11-20 D198（Active，用户明确批准实施；候选未部署）：来源合同在历史完整成功目录出现，新的认证完整双遍均缺失、身份/账号/6086103空查询范围/分页一致且BillNo唯一绑定local SO时，记录source_deleted及不可变确认事件；不物理删除订单/生产/报价成本/物料/出运/快照，不改本地业务生命周期与数量。重新完整双遍出现追加source_restored，恢复既有调度，不重复建单。旧invisible不由迁移推断，缺证/单遍/局部/物料/认证/范围异常不判删除。停止该合同新自动任务，其他独立来源和Price隔离/30分钟/未知保护保持。UI仅原异常列新增同尺寸红色订单删除、替代该来源过期而保留独立异常；本轮代码/测试/本地演示/独立PR，不合并、不部署/写真实状态。代码catalog-lifecycle.ts、0060、catalog-capture.ts、catalog.ts、sync-queue.ts、sales-orders/repository.ts/order-alerts.ts及order-center标签。详见Issue159/当前任务。此条窄补充D180/D188/D191的来源不可见性，不授权清数据或取消本地订单。

2026-11-19 D197安全收口（Active，用户最终执行授权）：稳定重采decision与发布前审计异常须在业务提交前明确failed并完成任务，不留running或伪报unknown；真正进入业务事务的不确定结果仍沿原保护。复杂Price只记录类型/长度/hash；重采页计划绑定来源账号、原capture/batch任务成员及6086103，页面数据始终本次新读。默认5合同共享目录拒绝后，其他合同仅凭自己的新完整稳定证据继续；不在异常目录上拼页发布。已授权正常合并PR158、仅Staging部署/0059/正式恢复/两轮自然验收，不改变Production限制或数据/备份/回滚/Gate前置，历史限制不删除。证据见catalog-mutable-recapture-2026-11-19任务及Issue157授权评论。

2026-11-19 D197（Active，用户明确批准，工程候选未部署）：6086103的Price是可变业务字段，不属于id/BillNo合同身份，也不成为织序Quote/PV/CCT价格。字段出现/消失、null/空串、数值/类型/格式/精度差异须保留原状态并进入有限重采，不能冒称identity/scope变化。复用1/5分钟退避、总计最多三次采集；定向读只诊断，最终仍需全新完整before/details/after，原预算不扩大，不能拼页/取最后值/部分发布。仅已确认可变字段及既有hsid例外可重读，未知结构/字段、身份、范围、分页及未知结果继续阻断。依赖同一完整目录的任务无法用旧目录隔离，三次仍不稳定明确mutable_field_unstable并保全；其他合同也必须有自己的新完整稳定证据才能发布。0059追加不可变差异/定向页/最终决定，原失败/成功/暂停不改。历史Price原值不存在，不推断具体合同或差异类型。此条窄补充D181/D194的已知可变字段和诊断，未授权合并、部署、真实暂停解除或艾诺科改写。代码：catalog-consistency.ts、catalog-diagnostics.ts、catalog-capture.ts、sync-worker.ts、session-collector.ts及Python selected_source_once/server_source/session_worker；范围与恢复设计见tasks/active/catalog-mutable-recapture-2026-11-19.md。

2026-11-19 D196（Active，用户v2，Staging候选待人工验收）：用户确认订单中心只需订单列表，废止此前迁三Tab至二级菜单的要求。永久移除款式进度列表/风险预警专用根路由、入口和前端列表展示，不开发其Server API；保留共享物料详情/summary/control tower、其他业务依赖和全部数据库历史/共享接口。此条仅替代旧三Tab导航及专用列表需求，不删除物料业务。报价/订单重复hero和技术提示移除，原操作迁既有顶栏；正式详情工厂款/SO/BillNo整合概况，状态/全部业务模块保持。计算价和真实PV/CCT确认价独立，三态/多价/未知、金额权限和算法不变。代码证据：app-shell.tsx、server-order-center-page.tsx、server-sales-order-detail-page.tsx、production-quote-list-page.tsx、server-list-cell.tsx、style-progress-pages.tsx。完整用户授权与依赖审计：tasks/active/compact-business-pages-2026-11-19.md；功能契约：features/ORDER_CENTER.md、features/QUOTE_CENTER.md。候选90de5b0a已按授权部署Staging，不自动授权合并/Production/清除来源安全暂停。

2026-11-18 D195（Active，工程候选，未部署）：用户明确授权接入真实 recovery_evidence、隔离 Docker/PostgreSQL 验证并创建 Draft PR。备份失败与业务同步状态分离；普通失败只有在匹配发布身份、terminal receipt、新正向清理证明、原服务恢复、独占备份锁、当前Docker exec、DB/完整migration/admin/任务未知结果/现有advisory lease检查都满足时，才能复用原worker启动并验证新心跳。缺证据/超时/信号/未知容器后代继续阻断；管理员和认证/身份暂停不自动解除，unknown不转failed重试。旧回执不补造证据，只能在后续批准部署后保留旧故障并进行新受控配对备份取得新证明。本条窄替代旧“备份一旦失败即永久停止”的监管行为，不改D179/D188/D191频率和业务规则，不授权真实部署/数据库状态操作。代码证据：scripts/ainuoke_sync_supervisor.py、scripts/ainuoke_paired_backup.py、scripts/ainuoke_recovery_gate.py、server/ainuoke-source/sync-health.ts；验证与限制见docs/ops/ainuoke-catalog-sync-supervisor.md。

2026-11-12 D194（Active，本机候选，尚未部署）：用户明确要求永久艾诺科同步台账和可恢复暂停。所有已接入报表经现有业务路径记录独立批次/逐表读取、真实事务提交确认、稳定来源记录版本差异及安全请求回执；不更改订单匹配、数量、认证owner或R分档。没有明确源端时间或旧运行提交时刻的值保持不可获取，历史台账补录不算今日源站刷新。此条窄补充D180/D181/D191/D192：身份、范围和字段集合不变的非身份内容漂移，只授权有限重新取得完整稳定双遍；原1/5分钟三次突发耗尽后按原目录周期退避再评估，不接受不一致批次。已证明hsid-only且分页完整的旧复合暂停同样只允许重新读取；hsid业务含义不推测。管理员停用、认证/证书/权限/身份/查询范围/未知结果仍不自动解除。单合同失败保留原成功数据与独立恢复任务。证据、计数边界与维护入口见features/AINUOKE_SYNC_AUDIT.md、tasks/active/ainuoke-sync-audit-2026-11-12.md。没有staging或生产部署授权。

2026-11-12 D193后续明确展示修订（仅本机）：用户要求总览删除物料名称整列，替代仅隐藏文字。颜色成为第一列，原名称/搜索/分组/详情和厂供/流水结构不变。只改展示，不改业务计算或来源；具体13列及验收见tasks/active/material-color-first-result-2026-11-12.md。未授权部署。

2026-11-12 D193（Active，仅本机候选）：用户批准物料总览七项调整。单位列展示已可靠关联的采购单位，不将其写入需求单位/差额或齐套；缺失/冲突保持待核实。多余仓num_dyc沿既有入库明细独立事实逐笔展示，不累加入库或库存。总览移除采购不足/物料出库但保留底层字段、状态和明细视图；来源时间移至表后，重复名称仅视觉去重，右侧动作固定。D133/D187/D190的身份、单位及计算边界不变。字段及真实样本证据、原数据保护和限制见tasks/active/material-seven-acceptance-2026-11-12.md；主报表直接采购单位字段尚无当前真实证据，不猜字段，不授权部署。

2026-11-10 D192（Active，本地候选，尚未合并/部署）：用户反馈今日新单停更并要求合同日期最新优先。现有订单中心默认改为合同日期降序、缺失最后、同日正式单号/UUID降序稳定分页；其他未指定排序的API调用保留原默认。目录在完整双遍间安全新增合同，且原身份、固定/未知字段及范围未改变时，允许沿用原1/5分钟、总3次有限重采；不接受不稳定批次，不放松删除/身份/未知字段/认证保护。该窄例外补充D180/D181/D191，失败回执保存封闭差异摘要。10:16旧失败原因仍只能证明复合拒绝码，21:48新核验不冒称重现旧差异；现有正式预览/hash服务已安全恢复正常定时任务，未清队列或重写成功时间。事实和代码见tasks/active/ainuoke-directory-recovery-sort-2026-11-10.md。此条不授权自动合并main、部署新候选或生产操作。

2026-11-09 D191（Active，用户新增合同自动发现目标）：已授权staging来源的正常目录任务每30分钟自动接纳新销售合同，沿用D188的R调度和单个认证owner。销售合同号及来源id必须唯一一致；款号、工厂款号、数量、日期、颜色和物料不是订单存在前提。非身份字段缺失保留未知并标记待补，不填零；完整空明细是同步成功。失败的单个建档保存订单任务，不回滚其他安全合同；身份冲突仍全源停止。源站没有经过验证的新增时间增量过滤，故固定空条件双遍完整目录全重叠核验，绝不按合同日期或id水位删减；只对新单或正常到期单采集业务明细。共享不可变页证据保存分页检查点；仅同账号5分钟内已失败的目录前缀可复用，必须重读首页并完整重新读取第二遍，双遍不一致不发布。故障/未知/认证暂停不自动解除。计划备份碰锁由正常tick补跑同一受保护备份，验证后才恢复。代码：catalog-checkpoints.ts、catalog-capture.ts、catalog.ts、sync-worker.ts及ainuoke_sync_supervisor.py；真实执行结果见tasks/active/ainuoke-order-discovery-2026-11-09.md。此条扩展D188本机运行范围至本轮明确批准的staging，不授权生产、删除订单或新的来源写操作。

状态说明：

- **Active**：当前实现仍遵守的决定。
- **Superseded**：已被新的实现或决定替代，仅保留背景。
- **Deprecated**：为兼容仍可能存在，但新代码不应继续依赖。
- **Partially Superseded**：只保留条目明确列出的保护；被替代的交互/写入口不能据旧段落恢复。

2026-10-19 校准：main `996dfedc12da3527343cd3ff2aa5eea35497e10e` 已包含 PR108–119。下列旧条目的“未合并/本地/待UI”是其记录日期的阶段事实；当前工程入口见 CURRENT_STATE 与 SYSTEM_OVERVIEW。合并不代表部署、真实激活或人工接受。

2026-10-24 合并事实：用户仅批准#123以merge commit进入main e01a11952b648024c0bd6bf4259de429374981e2；#121/#122原提交随祖先保留，GitHub自动收口，分支未删除。D146/D147以下“尚未合并”等语句继续表示其原记录日期，不能据此恢复旧规则；其余PR、部署、账号/业务库、来源和入口切换授权不扩大。

### D-043 ScheduleAssignment 直接归属 SalesOrder，生产计划层退出 Runtime

- 日期：2026-08-28
- 状态：Active；替代 D-041 的三层关系，但保留其数量分离、混合执行、Service Projection 与权限边界。
- 决定：正式关系改为 `SalesOrder → ScheduleAssignment[]`。Assignment 保存 `salesOrderId`、队列、工期口径、日产量快照、工作日、计划/实际日期与 dateMode；ProductionPlan 只留在 v8→v9 legacy migration、迁移测试、旧日志兼容和已替代文档。
- 迁移：v8 ProductionPlan 只用于解析 owner，原 ScheduleAssignment ID 不变，确保 ClosingAllocation.scheduleAssignmentId、锁账快照和产值不变；稳定 namespace 不变，schemaVersion 升为 9。
- 排期：内部生产组按 ProductionSite 的可编辑 ProductionCalendar 串行排队；同日交接不计完整工作日；manual_fixed、已开工和已完成记录不自动移动。完成后用户明确选择是否重排后续，联动日志共享 operationId。
- 物流：物料齐套要求面辅料均到 SupplyHub；SupplyRoute/TransportMode 按自然日给出满足时效的最慢运输建议，不反向修改排期。报价 ManufacturingPreset 与实际 ProductionSite 分离。
- 证据：`features/production-scheduling/`、`features/operations-settings/`、schema v9 migration、订单/排单页面和 `tests/production-scheduling.test.mjs`。

## Active

### NEXT-FLOW-20261221 · 订单范围与跨模块流转

2026-12-21 · Active · 仅 WeaveOps Next 本机版。

[用户决定及证据](tasks/active/next-flow-20261221.md)。六个工作区共享物理订单范围，正式成交依据独立于默认报价。试算不入账。按成交颜色带入用料须核实版本、确认供料与数量。合并自购合同使用现有本地单据，同一事务校验各行，不跨单抵减。拖动进入原重排预览和确认链。缺少成交或版本不符时不估毛利。正式关账与产值按原客户端读取，保持权限和独立币种。代码证据见 features/next-desk/{workflow,commercial,operations,capacity,timeline}.tsx、flow-model.ts 与 server/cargo/service.ts。

### NEXT-FOLLOW-20261221 · 订单跟进与全局搜索

2026-12-21 · Active · WeaveOps Next 本地版。

[用户决定与验收](tasks/active/next-follow-20261221.md)。跟单台直接复用原物料、出运、报价、排单和权限边界。聚焦订单和实际未收明细，逾期、当日、缺预计日期先于普通缺口。排序只用于显示。按业务关联定位，不根据同名款号借用报价或款图。快捷填入数值始终可以修改，仍由操作员保存并触发服务端校验。复制只写剪贴板。导航继续使用未保存保护。代码证据见 features/next-desk/follow.tsx、finder.tsx、model.ts、editor.tsx 以及 components/foundation/app-shell.tsx。

### NEXT-STUDIO-20261221 · 报价工作区与物料单据

2026-12-21 · Active · 仅限本机 WeaveOps Next。

[范围与验收](tasks/active/next-studio-20261221.md)。新版复用原编辑控件与方案计算，改为款式、交期、成本构成与单行编辑。物料需求行独立记录采购、入库和出库单。采购凭证未知时不推算。出库可先于发运，分配到已有出库单的批次不再扣库存。旧批次沿用仓内直发口径，未来直发只占用可用量。保留累计校正、作废记录和原服务端权限。未改变正式 ERP、Quote Center Browser 或 Cargo-GPS 数据。

代码证据见 features/next-desk/quote-studio.tsx、material-ledger.tsx、server/cargo/service.ts 与 scripts/next-local/cargo.sql。

### NEXT-BOARD-20261221 · 上线预览与备料提示

2026-12-21，Active，仅限本地 v2。沿用 NEXT-LOCAL-20261220 的手工台账写入边界。按用户要求在订单、生产队列与排单预览中只读联查本地物料和出运，参考 Cargo-GPS 2.3 的默认提前天数和分批覆盖。计算以服务端给出的计划上线日为准，拆单仍只提示整单需求。预警不改排单、不成为保存前置条件，也不进入报价、财务或收货记录。证据见 [本地验收范围](tasks/active/next-board-20261221.md)、features/next-desk/readiness.ts、features/next-desk/timeline.tsx 和 tests/next-readiness.test.mjs。

### NEXT-LOCAL-20261220 · 本地版隔离与手工跟进

2026-12-20，Active，仅适用明确请求的本地 v1。由显式构建及本机启动器同时启用。款式按报价展示、订单按真实商业版本映射，报价方案数量并列显示。Cargo-GPS 物料出运跟进只写本地独立表，不进入采购来源、成衣出货、排产或关账。证据见 [本地范围](tasks/active/next-desk-20261220.md)、features/next-desk、server/cargo/service.ts、scripts/next-local/cargo.sql。旧部署与业务计算口径不变。

### LOGIN-20261106 可选保持登录五天

- Active；2026-11-06 用户明确选择“保持登录5天”。正式登录页增加默认不勾选的选项；勾选后会话固定432000秒，普通登录保留现有配置（默认43200秒）。仅替代正式v1会话固定12小时这一限制，不改变legacy登录。
- 同一服务端配置同时决定数据库expires_at和HttpOnly/SameSite=Strict/Secure Cookie有效期。读取只更新last_seen_at，不滑动续期。密码、会话令牌不写浏览器业务存储；无需数据库迁移，不更改已有会话。
- 登录限流、可信身份/权限、退出以及管理员停用、归档、改角色、重置密码、撤销会话继续有效。rememberMe只接受可选boolean，不能由客户端指定任意期限。
- 代码：server/auth/session.ts、server/app.ts、features/server-auth/components/animated-login-page.tsx；证据见tasks/active/login-five-days-2026-11-06.md。代码验收、远端CI和部署分别记录。

### NAV-20261105 会话内基础资料缓存与导航读取交接

- 日期：2026-11-05；状态：Active；范围仅本次性能候选，不改变业务和部署授权。
- 基础资料客户端内存缓存120秒，按登录身份及权限集合隔离；退出、重新认证、权限变化及资料写入前后失效，不落盘、不共享Server缓存。其他用户修改最多延迟120秒可见。
- 报价/订单列表不采用分钟级缓存；仅在未保存保护允许导航之后与RSC并行读取，供首次挂载一次消费，完成后最多保留5秒。直接深链仍走原会话恢复链。
- 缩略图浏览器缓存必须重新鉴权；ETag只能在原身份/权限/关联/生命周期校验之后响应。仅502/503/504有限退避，不重试鉴权或内容校验失败。
- 证据：features/server-auth/session-read-cache.ts、components/foundation/server-navigation-data.ts、server/attachments/routes.ts；测量与未验收边界见 tasks/active/staging-navigation-latency-2026-11-05.md。


### D-190 真实流水与可比较需求差额分开展示

- 2026-11-07，Active。用户明确批准本机物料页业务及视觉升级，沿其顶部统计、自购/厂供独立表、可点数量抽屉、字号与配色具体方案实施；仅63051，不部署staging，不更改自动同步/认证。
- 已取得采购/收发数量按各流自身单位可读；需求单位未知不抹掉已取得流水。差额必须同单位、明确归属且无未分配共享流水。缺/混单位保留分笔，不跨单位合计；无记录、未取得、待关联、完整空区分。
- 6086354实际缺MainID。仅该表缺此字段时，可用同一明细ID、入库单/数量、采购单、工厂款号、采购名称/规格/颜色全部吻合的替代证据取单位；实际冲突仍拒绝，其他报表保持主单校验，不猜GoodsID或需求ID偏移。
- 各节点保留源明细ID/需求引用/单号；共享流水总体计数一次、逐需求待分配。缺量/缺单号保留核实原因。厂供独立，不抵减自购；缺需求单位/出库业务类型仍待核实/未提供，人工确认继续走原精确私密证据服务，不自动从采购单位推断需求单位。
- 部分替代D182/D187“需求单位未知也暂停已取得流水展示”的限制及6086354必须MainID的错误字段假设；身份、时效、完整性、发布、审计和权限不变。批准及对账见tasks/active/material-business-view-2026-11-07.md。

### D-189 本机实机演示直接进入既有只读身份

- 日期2026-11-07，Active。用户明确要求以后本机演示直接提供业务页链接，无需寻找或输入账号密码；不改变普通/staging/生产登录方式。
- 仅显式本机runtime的私密配置localDemo.enabled=true时启用，固定既有预览账号的public ID与username。连接两端及Host均为回环，拒绝代理/转发头和跨Origin的自动建立；普通createApp/server:start无此入口。
- 匿名业务文档或正常会话恢复通过既有v1随机令牌、摘要存储、HttpOnly/SameSite=Strict cookie建立8小时会话，原深链接不改写。有效普通会话保持原身份；预览账号停用、归档、身份不符或超出已核实只读权限时失败关闭，不创建或提升角色。
- 自动演示会话有独立令牌用途标记但仍是原v1会话；热关闭入口后，此类会话在下次请求撤销，普通会话不受影响。权限继续来自数据库，所有业务写入及刷新来源仍受原服务端鉴权；没有前端密码、匿名管理员或local-single-user替代。
- 打开页面只读本机快照，不触发来源采集；现有617订单、人工数据、历史及独立后台同步保留。不部署其他环境。代码server/auth/local-demo-entry.ts、server/local-ainuoke-runtime.ts；启动/验收见现有本机自动执行任务。

### D-188 本机分档自动执行、目录建单与后台恢复

- 日期2026-11-07，Active / 本机明确批准；启用证据见tasks/active/local-ainuoke-automatic-2026-11-07.md。本条替代D179按交期单独分档及目录不自动建SO的限制，其他部署默认与受保护业务权威不变。
- R=max(有效交期,合同日期+3自然月)，按R的3/6/12月边界分档，边界当天归较高频。30分钟、每日02:00、周一03:00、月初04:00，Asia/Shanghai。关键日期缺失/无效或明显异常保守高频，详见任务中的具体判断。用户交期计划取最后有效一期；不覆盖人工计划。
- 目录每30分钟正常完整双遍，未验证源站增量前不猜过滤；显式本机自动接纳选项复用正式建单/绑定服务，销售合同足以成立订单，颜色未取得保持not_fetched。完整空物料继续按档复查。原144首次恢复免重采不适用于日常到期同步。
- 一个持久认证owner、串行有界多合同组、每单事务/回执/快照；同单唯一在途，手动优先，高频优先历史积压，完整组才发布，不叠加错过周期。历史页数只用于批量预算，80报表/4000行/180秒真实上限保留。
- 本机显式服务可在持有worker租约且确认原进程已终止后，对running只读任务按原链最多三次恢复；目录提交按不可变run核对。认证/身份/证书暂停、结果未知及非running不自动清除。旧成功时间、指针、人工记录保留。
- 单单超时重试耗尽不停止独立订单或后续正常周期。仅有诊断证据的目录网络/超时故障耗尽短重试时，等待完整目录周期后重新评估；业务不稳定、认证、身份、证书及未知结果不走此路径。后台启动按受控容器标签/卷/loopback绑定重新识别数据库端口，不改订单或来源成功时间。
- Windows隐藏后台独立于Codex/浏览器，登录且Docker就绪后恢复；计划任务注册被操作系统拒绝后，实际采用当前用户登录启动项与隐藏watchdog，单实例锁防止重复。原tmpfs库保留，以配对备份恢复到独立持久卷，禁止重置旧库。后台故障保留状态，不强制覆盖源站会话。仅localhost，不含staging部署。

### D-187 自购需求与厂供独立展示的最终口径

- 日期：2026-11-07；状态：Active；依据用户本轮最终确认，替代D184的厂供修订关系待确认和D186对应读取口径。
- 一销售合同一订单，不依赖后续业务存在。仅明确“自购”的需求按稳定需求明细ID计为自购需求，无采购也保留。厂供记录独立展示原物料、规格、颜色、单位及数量，不并入、替代、冲减自购，不计算自购缺口；D1992涤纶线同样执行，不再等待替代关系。
- 采购、入库、出库、出运仍各按独立稳定明细ID去重，保留来源单价、门幅及关联；只对关联明确、需求和流水单位一致的已知数量计算自购差额。未知不补零，不猜需求单位。原canonical物料key、计划及人工确认不变。
- 完整成功空来源计入采集完成，物料节点截至来源时点未开始/进度0；不据此判定其他节点或全订单为0。未采集/失败/分页不全不冒充空结果。
- 当前固定617张，本机实施。保留原144完成及原恢复队列，优先失败样本和4张目录单，持续任务复用D185认证；不部署staging。具体真实结果见任务 ainuoke-final-supply-rules-2026-11-07（文件名去空格）。


### D-186 已保存完整来源的历史发布与全来源需求追溯

- 日期：2026-11-07；状态：Active；用户明确允许在不新增登录的情况下，将已保存完整真实来源经正式或历史流程接通现有订单页面。
- 历史发布只接受不可变、采集任务已完成且账号指纹/目录合同/绑定订单一致的 observation；校验其原始采集时点的完整分页、哈希及10分钟窗口。保留原采集时间，不作为新采集，不完成待刷新任务，不放宽正常新发布时效。
- 复用正式发布事务生成 run、snapshot、审计和 head；仅填补没有成功 run 的读取位置。已有成功 head 不替换；最近失败原因和尝试时间不清除。重复执行返回原 head。身份、权限或可见性异常仍停止该单。
- D184扩展至正式 Server 订单读取的6087050历史来源：厂供记录同样可追溯，未知需求关系不推断替代或相加，厂供有效缺口/齐套保持未知。旧 Browser/Excel写入及生产到料计划规则不因这次读取修复改变。
- 代码：historical-material-publication.ts、service.ts、cli.ts、projection.ts、read-service.ts。运行及验收见 tasks/active/ainuoke-offline-history-2026-11-07.md；不表示 staging 部署或全部最新同步完成。

### D-185 持续采集的进程内认证复用

- 日期：2026-11-07；状态：Active；用户要求认证生命周期与逐单事务分离，业务需求待确认不得阻塞其他合同。
- 正式sync-run在同一Python进程内保存认证，订单仍独立任务、证据、事务和回执。JWT仅留内存，沿用原Authorization/Token/Cookie协议，不逐单退出重登，不强制覆盖会话。
- JWT明确到期或报表明确认证失效才允许有界重新认证；每次合同采集最多1次登录，复用中失效最多续认证1次并重读同页。新登录立即失效或认证拒绝停止，不自动重启进程规避限制。身份或配置变化停止。
- 部分替代D180的“认证失效不自动重试”：仅上述已建立会话的明确失效可续认证；认证拒绝、证书、权限和未知结果仍停止。原页数、总请求、时间、完整性和归属校验保持。
- 内部诊断增加时间、固定接口名、isOk、业务码和脱敏text1/message；不保存密码/JWT/Cookie。原业务API诊断摘要字段保持不变，旧回执兼容。
- 代码：session-collector.ts、capture_session.py、session_worker.py；并不据此认定145次登录是此前拒绝根因。真实复用效果需单独验证。

### D-184 合同物料来源完整追溯与厂供修订核对

- 日期：2026-11-07；状态：Superseded by D187；以下保留当时的厂供修订核对要求，原始追溯与不改写保护继续有效。
- 替代D061在6087051正式订单只读页面的厂供排除行为；旧Browser/Excel路径不在本次变更范围。供料标签本身不能证明工厂采购责任、替代关系或可以累加。
- 保留全部独立需求ID、计划、原始数量及原交易关联。未经确认的修订顺序/范围不自动合并，原始数量与当前有效需求区别处理，未知缺口不输出成0或已齐套。
- D1992主面料四条厂供用户明确答复“不代替，也需要展示”；分别展示，不推断可累加。涤纶线四条及用途/生效关系待确认，不仅按GoodsID、颜色、ID大小、日期选最新。
- 依据：本轮用户指示；projection.ts、material-control-tower-read-only.tsx；任务记录ainuoke-material-revision-review-2026-11-07.md。原始快照、时间、订单和流水不改写。


### D-183 正式物料发布闭环与已发布历史查看

- 日期：2026-11-06；状态：Active。用户本轮明确批准本机全量接入及历史可读；仅替代旧实现“过期或最新失败即隐藏已发布明细”的行为，保留新发布时效及身份/权限/完整性保护。
- 正式建单/重放发现绑定订单没有成功快照时，以正常同步队列安排新采集；先采集后绑定与先绑定后采集共用发布事务。任务必须验证对应订单head、来源关联、版本及快照后才能报告published。
- 历史只读保留真实来源时间；过期或安全的最新失败仍展示此前成功事实，但不宣称最新同步成功，不再判定当前齐套。账号/身份/权限/可见性或归属冲突仍拒绝；不直接拼装head，不补改时间。
- 单合同可重试故障最多三次，耗尽保留失败回执并处理其他独立合同。全局目录刷新耗尽与认证/证书/身份/未知结果仍暂停；失败分页不能拼成完整批次。
- 恢复通过material-recovery.ts与正式CLI排队，固定范围及恢复ID可重放；不重复完成任务。原始证据及旧成功指针保留。
- 证据：server/sales-orders/service.ts、server/ainuoke-source/{material-publication-request,material-recovery,sync-worker,reader}.ts、server/integration/ainuoke-material-closure.integration.test.ts；[本轮记录](tasks/active/ainuoke-material-closure-2026-11-06.md)。

### D-182 6087051合同物料行与独立单位证据

- 日期：2026-11-06；Active / local engineering，用户批准知识库接线及订单中心展示，顶部业务合计全部排除，数量单位尝试独立表匹配，缺失项待核对；不扩展退货或国内国外处理。
- 6087051按ExpContractNo contains固定查询，返回完整合同号精确校验；同合同旧/新款号仍是同一订单。需求id和采购/入库/出运/出库明细ID分层去重，同流水联表重复不累加，不同流水相同数量保留；跨需求共享流水不猜分摊。
- 6086405/6086408采购、6086875/6086354入库仅在7051引用存在时读取，以明细ID＋主单ID＋单据号＋数量核对单位；仅赋给对应流水，不推断需求或其他流水单位，不换算。缺失单据状态不推断齐套，原始数量仍可读。
- 替代旧文档“固定目录仅四报表”的绝对限制，仅增加本条固定Server读取；6087050的InsideOrderNo查询、同口径单位规则和旧Browser历史保持。7051须私密配置materialReport显式选择，默认不变；旧Browser提交不能消费新报表。
- 顶部业务合计不保存/消费/对账，分页总行数仍用于完整性。保留不可变来源证据和旧数据，复用既有领域管线/权限，不写报价CCT、订单成交价、工价、排单或关账。D147真实授权、D179调度、D180/181预算和停止边界不扩大。
- [模块契约](features/AINUOKE_IT_MATERIAL_SOURCE.md)、[授权与验收](tasks/active/ainuoke-it-material-2026-11-06.md)。本地合成工程不等于真实核验、来源启用、远端CI或部署。

### D-181 身份与范围不变的目录业务字段有限重采

- 2026-11-05后续用户确认：目录允许有限新增至1400张，原610张sourceId/完整合同号身份必须保留，真实明细仍原243高频+1月频；没有自动扩大明细或重置截止/额度。此条替代下文初始固定608目录范围。工程目录每遍28页、两遍最多56报表，合同组合仍总80报表/4000行/180秒；明细单表仍20页/1000行，旧selected/bound协议预算不变。
- 同日用户明确“无需从艾诺科拿取图片”：固定采集器仅在6086103目录行生成新证据前排除`ImageFile`，不请求图片文件、不保存新目录图片引用，不改写旧证据/已上传报价图片。其余字段完整保留；未知字段仍停止。该投影不是增加图片变化重试白名单，也不忽略整个来源原文。目录业务身份与分页继续严格验证。

- 日期：2026-11-05；Partially Superseded by D-183：仅单合同业务字段有限重采耗尽后的全局暂停改为保留失败并继续独立任务；全局目录、身份及其他保护不变。用户明确批准“身份与范围不变、仅业务字段变化”时有限重采及固定范围复验。对D180的业务校验不重试规则仅作本条窄例外，其他保护继续有效。
- 两遍完整目录的账号指纹、可见集合、总数、sourceId与BillNo、InsideOrderNo及分页元数据保持；只允许DeliveryDate、ContractDate、Num、Status、GoodsDesc、Brand、CustomerName变化。任何未知字段、身份或范围变化仍停止。整行sourceRowIdentity/页snapshotHash是内容指纹，不是稳定合同身份；不因这些指纹变化丢失原记录。
- 不稳定目录仍拒绝发布，分类catalog_business_content_changed。沿用首次加两次新采集、1分钟/5分钟退避及父/根回执，三次仍失败即持久暂停。手动合并已有重试不重置次数，不能绕过暂停。认证、证书、权限、身份、分页、未知结果不适用该例外；新一轮必须重新取得完整稳定证据。
- 本次固定复验仅恢复副本：当前608身份集合、当日243高频两真实周期及一月频单单刷新，总限140登录/11200报表/70分钟；不强制覆盖网页、不重采608首轮、不无限调度。先核目录，范围变更即停；成功后再继续已授权长期试用升级，不授权merge main。原库、报价、用户、附件及旧资产保留。
- 代码：server/ainuoke-source/catalog.ts、sync-diagnostics.ts、sync-worker.ts；协议负向和持久队列回归分别见catalog-business-change.test.ts、ainuoke-sync-resilience.integration.test.ts。工程/CI/真实验收/部署分别记，批准不是通过证明。

### D-180 来源有限恢复与共享不可变目录证据

- 日期：2026-11-04；Active approved target / local engineering；其中业务内容变化不重试部分由D181窄例外补充，其余不变。用户批准执行慢请求定位、有限恢复、共享证据、小范围稳定性/全量分批覆盖及分档启用；没有艾诺科管理日志入口，深层服务端/链路原因保持未验证。
- 同日审计修复（不改变批准规则）：非暂时性采集错误除禁止重试子任务外，统一持久化暂停，阻断后续调度/手动队列继续；单合同独立校验失败仍不撤回其他合同的成功。见[项目复审](tasks/active/project-audit-2026-11-04.md)及`server/integration/ainuoke-sync-stop.integration.test.ts`。本地修复不代表已部署或来源恢复许可。
- 每次capture仍零内部网络重试、最多1登录/80报表/4000行/32MiB/180秒（目录40报表）。仅明确暂时性超时/连接/DNS/HTTP429或5xx允许排队进行新的有界尝试；默认首次加两次，间隔1分钟、5分钟。旧失败回执保留，新任务有不可变父/根链，成功合同不重置。认证、证书、身份、权限、分页/业务校验或未知结果不自动重试。定期目录连续三次暂时失败暂停待显式核对，不能静默自动恢复。
- 手动刷新只唤醒当前合同，可提前执行已经排队的重试，不重置该链的三次上限；未知结果仍先核回执。界面显示最近成功、待处理/待重试、失败及可理解的原因；统计不随搜索筛选改变。
- 0055/0056前向扩展：目录页内容按Source和内容哈希共享，逐次时间/页序/分页元数据不可变保留；新合同观察引用共享证据，旧v1观察与原快照不改写。读取/接纳重建并校验哈希及账号身份，历史时点不会变成当前事实。不以删除旧记录或跳过完整目录校验换取容量。
- 新服务保持默认disabled，工程、隔离真实观测、GitHub交付/CI及宁波替换分别验收。没有自动合并main或修改真实账号的许可；既有长期业务/附件/备份和03:20–03:50安静窗口保持。见[执行任务](tasks/active/ainuoke-sync-resilience-2026-11-04.md)。

### D-179 全量合同可查与按交期分档同步

- 日期：2026-11-02；Active approved target / local engineering in progress。用户已确认实施“全量可查，活跃订单持续跟进”，随后明确以下调度规则，替代本任务初始的手选近12个月/历史停同步建议；不扩大既有价格、生产、出货、关账来源权威。
- 全部账号可见合同保存在来源目录；查阅、自动刷新和手动刷新不会自动创建正式SO、报价、排单或关账记录。已有SO继续复用正式合同/颜色刷新与唯一物料投影。当前跟进/历史查阅只控制业务列表，不能停掉历史合同的自动同步。
- 北京时间，合同交期为今天/未来或过去不超过3日历月，默认每30分钟；超过3至6月每日02:00；超过6至12月每周一03:00；超过12月每月1日04:00。每天/来源交期变化后重算。月界以原交期增加3/6/12个月、目标月缺该日时取月底，边界当天归较高频档。时间与间隔为可配置默认，不能以日期自动判定业务完成。
- 所有合同均可单独手动刷新，不受自动档位限制。手动任务优先且不携带其他合同的详情采集；重复点击复用同单在途任务，结果未知先核对。展示本次结果与最近成功时间，失败不伪造零值或覆盖成功时间。
- 自动调度错过时点补一次，不追赶每一个错过周期；每次尝试无网络重试。认证异常、未知提交暂停待核对；某一合同发布失败不破坏其他合同成功指针。用户已确认：缺失/无效交期按30分钟同步并标注“交期待核对”；补齐有效交期后自动重新分档，不采用仅手动回退。目录默认每30分钟更新一次，确保发现新合同和交期变化；目录更新本身不生成正式业务订单。
- 0053/0054只前向扩展来源目录、每单发布指针、队列、接纳与采集回执；迁移和API启动不会开启worker。目录采集、同步worker和未知结果恢复共用进程租约，已结束回执不可覆盖。真实采集、宁波备份/升级/调度替换均须精确范围与运行验收，不把本地通过视作已上线。见[任务接力](tasks/active/ainuoke-full-catalog-followup-2026-11-02.md)。

### D-178 受控 staging 浏览器 Origin 与本机健康探针分离

- 日期：2026-10-29；Active engineering，承接已批准的最终镜像与宁波体验准备，不改变业务规则或扩大真实部署/Source额度。
- 复用 `ops/quote-trial` 唯一持久化栈，默认仍为 local。只有显式 `TRIAL_ACCESS_PROFILE=staging` 与完整 `https://staging.weaveops.top` 一起配置时，应用浏览器 Origin 才采用该域名；`TRIAL_HTTPS_ORIGIN` 仍须是与端口一致的 loopback HTTPS，继续供本机与网关健康检查使用。
- 实际 Compose 的应用 allowed Origin、网关 probe Origin 必须分别精确匹配已验证配置；未知模式、默认模式携带公网值、域名/路径/端口/列表及继承环境漂移均拒绝。原 session、Secure cookie、CSRF、TLS信任、镜像身份及私有存储/端口保护不变。
- 这不是公网路由、真实Source接纳或调度激活。确切新目标、路由、TLS/Host/cookie和附件验收另行收口；不复用旧staging数据库或卷。main5c8镜像及其9/9恢复仅证明其精确版本，不冒称包含本后继配置或未来main。[当前证据](tasks/completed/2026-10-29-main-image-staging-profile.md)。

### D-177 配套关账入口与无产出执行归属显式恢复

- 日期：2026-10-28；Active approved business/UI scope，用户对三项此前具体方案答复“全部确认”；实现与验收逐片记录，不因批准宣称完成。
- 三处界面采用已列明的来源数量复核、执行方匹配及报价中心USD工价采用/历史；精确提案与原型hash见[批准记录](tasks/completed/2026-10-28-closing-support-and-pr130-approval.md)。复用D175显示协议、原月份/CCT/订单商业服务，成本/售价/工价权限继续独立，不增加订单中心价格写入口。
- 对尚无实际产出的合法改色/换执行方，受影响开放月份片段仅经明确预览/确认返回未分配，再走原匹配；数量、月份、价格、排单/产出事实和旧版本保持。确认/锁定先取消确认/重开，已产出归属不得借此恢复。原409保留于普通调月/匹配路径，只有本明确恢复命令可解除相应无产出漂移。
- 原请求、fresh RBAC、事务锁/CAS/hash、审计、未知COMMIT核对和冻结边界沿用；实现将增量扩展服务/数据库约束/严格客户端，并覆盖负向验收。没有自动恢复、自动来源采集、自动换汇或历史财务重算。
- 本次同时仅批准并完成PR130 merge commit进入main6479a713e2b80228f008049519ebbd50d10601a8，保留原历史；不扩大到其他PR合并、真实Source、现有账号/业务库、正式部署/切换或旧资产退役。

### D-176 关账终审修复冻结片段与年度读取上界

- 日期：2026-10-28；Active engineering corrective，落实既有D169–D175冻结/守恒/有界读取，不新增业务口径或UI批准。
- 调月只归并本次实际调入目标的颜色/执行方scope；所有未触及月份和其他scope逐行身份/数量保持。0051只前向比较confirmed/locked月的原版与新版完整行集合，覆盖初始化及既有动作；重开后仍按原权限可调。原财务manifest、旧SQL与历史不重写，无自动历史修复/回填或现有库升级。
- 年度读取在单一RR、fresh权限后、完整resourceFacts载入前，对全部候选按assignment重复引用累计预算。开放最多3次、纯冻结2次预留同一8MiB，为保守上界而非实测用量；超限完整422，不截断汇总或变换价格/数量。15秒SQL超时不冒称总请求时限。D175沿用共享常量，无原API字节变化。
- 模型/实际PG红测及修后分源结果、非空升级、SQL负控见[终审阶段](tasks/active/closing-chain-correctness-review-2026-10-28.md)；源码质量、完整相关回归和最终复审/门禁另记，不预报通过。三处配套UI、归属漂移恢复、远端/CI、显式切换与全项目终审独立待办；无真实Source、账号业务库、merge/部署或资产退役。

### D-175 关账复核的只读名称与期间状态

- 日期：2026-10-28；Active engineering，实施D170/D174已规划的非金额显示读取，不批准尚待确认的具体UI，不改变归属、价格或冻结规则。
- 原月份GET仅显式view=display扩展；原无参数/年度读取和严格客户端保持。fresh既有读取权限与单一RR只读事务关联当前Source、不可变颜色身份、assignment/hash/type/executor快照及全部计划/default月份期间；不自动初始化、取Source网络或授予金额权限。
- 旧identityName与当前Source名分别标记，歧义/缺失保留未知；执行方只取精确hash验证的不可变资源facts名称，不以基础资料当前名伪造历史，不返回联系人/备注等无关字段。显示参考不是冻结财务名称；税率/金额不进入本投影。完整数量、原预览/命令/回执及快照字节不变。
- 行数/资源facts总bytes/输出大小有界拒绝；新客户端按同单颜色/执行依据/所涉月份完整集合核对，不截断、不写浏览器存储。见[当前读取切片](tasks/active/closing-month-display-read-2026-10-28.md)。初次测试错误假设和修正保留，最终类型/发布/复审另记；无正式DOM/schema、真实数据、Hosted/远端、merge/部署/退役声明。

### D-174 变化来源的关账数量显式复核

- 日期：2026-10-27；Active engineering，实施D169已批准的数量/颜色复核，不增加业务口径或真实Source额度。复用同一月份preview/commands/原回执，新增`reconcile_source`及无金额当前Source观察；保存时锁后重读、CAS、fresh RBAC与预览指纹核对。
- 原片段只能减量或零删除，ID/颜色/执行方/月保持；增量始终待分月/未分配。同色不得先减再加覆盖旧归属，每色与全单精确对应可信来源；未知、歧义或不完整来源不能推算。确认/锁定原行保持，开放量不足先按旧权限处理。
- 0050增加新动作与不可变`source_observation`，旧行SQL NULL、无回填；原版本/basis、创建交期、完成量、报价/商业与财务历史保持。新版本basis只移除无行引用者，保留者原字节不动。延迟SQL约束以version-1重建原命令变换，不读前移head。
- 原move/match遇来源变化仍阻断；本动作不调月、分配生产、输入价格、换币或同步财务。严格客户端单独验证新预览，未挂载新复核UI。镜像恢复夹具必须对同一真实合成刷新订单显式复核，不换SO/清库绕过。见[契约](features/SERVER_CLOSING_SOURCE_RECONCILIATION.md)及[阶段](tasks/active/closing-source-reconciliation-2026-10-27.md)。
- 已有61104及用户输入保持；新owned合成库验收不代表用户业务接受、Hosted、远端交付、合并、正式部署或旧资产退役。Git/ref STOP独立保留，完整目标未完成。

### D-173 退役新手工财务数量，历史核对与月份权威保持

- 日期：2026-10-27；Active engineering，实施已批准D169。新create/update allocation在服务层统一409；解析保留用于既有原命令/hash核对，历史成功回执仍先按fresh权限回放，不再执行数量写入。没有新的兼容开关、schema或历史迁移。
- 新确认/锁定必须有完整月份依据：所有active无link记录均阻断，包含legacy-only及另一SO的混合期间；缺0049 schema明确503。旧manifest、读取、原请求、review/void与带原因重开保持，不能把复核当作月份来源认证。linked作废仍由sync负责。
- D169/G1和D171/G2b“旧入口尚未整体退役”为原阶段事实，本片前向完成新手工数量写退役。新量只来自已初始化月份计划及明确sync，不改生产、价格、期间税率或冻结历史。[契约](features/SERVER_CLOSING_WRITE_RETIREMENT.md)与[阶段](tasks/active/closing-write-retirement-2026-10-27.md)区分实际检查、旧失败和后续新镜像恢复。
- 保留G2e运行中的合成演示，不把它冒称当前后端热更新。无真实Source、既有账号/业务库、远端/Hosted、合并、正式部署、切换或旧资产退役授权；Goal继续。

### D-172 全年两项产值同范围只读投影

- 日期：2026-10-27；Active engineering，实施已批准D169/D171，不改价格、税率、月份、生产或冻结事实。session-only `GET /api/v1/closing/year`明确year，按相同scope、生产参考状态和空格且搜索先过滤，再汇总12月/全年并分页；没有年度写命令、Browser回退、Source网络调用或页面激活。
- 开放月份只读当前已采用订单商业行，标明参考值；confirmed/locked只读原manifest财务版本，不因当前报价/Source变化重算。税率/价格/工价币种不适用保持blocked、总额null及可见已知小计，已确认0与未知分开。加工不产生销售价；内制/外发/未分配用已保存归属，未分配不猜内制。
- 生产状态来自当前实际累计/已记录执行，仅参考，不按完成日期或排单量摊月。冻结片段复用原生产更正比较：confirmed提示复核，locked保留金额并提示后续更正；刚锁定无更正不误报。当前订单参考信息与冻结身份有显式标签，缺数量/落入冻结默认月的未定量新SO仍显示待分月，不冒充冻结记录或0。
- 复用原价格资格、精确金额与fresh字段权限；500订单/5000片段/1MiB响应有界拒绝，不截断汇总，尚无500订单压测结论。当前只读HTTP/模型，原请求客户端、正式UI/浏览器验收和旧写入口整体退役后续；完整发布/Hosted/远端与本机工程分开。见[年度契约](features/SERVER_CLOSING_ANNUAL_READ.md)。

### D-171 月份数量显式采用既有财务快照

- 日期：2026-10-27；Active engineering，实施D169/D170的0045财务衔接，不改变两项产值目标、数量独立、报价中心价格所有权、税率或冻结规则。修订UI已批准，但本片不挂载页面，也不把旧三项汇总冒称全年两项视图。
- `sync_month_outputs`复用既有ClosingIntent、preview/commands/原回执和0045不可变商业金额快照。仅提交期间版本、所选sales/work及原因；服务端从当前月份计划选择完整适用数量，不接受SO、颜色、数量、价格或汇率输入。加工不适用sales；非USD实际工价只阻断所选work，纯sales先排除加工再核对适用合同。
- 0049只增加不可变月份片段→既有财务allocation的精确引用及SQL保护，不回填旧记录、不复制第二套价格。每片段每渠道分别保存，不能将两条财务行的数量相加。已采用值不会随调月或议价静默更新；开放期明确重采所选渠道，另一渠道保持原版本。跨渠道片段集合不一致时总件数未知/待同步，不能取第一条、平均或相加。
- 月份可在开放期调整并令财务依据过期；原确认/锁定入口同样检查当前月份完整覆盖、新增订单和稳定归属，过期须显式同步。后续完成更正仍沿用原复核，锁定manifest/金额保留。已关联SO不能经旧手工create/update或作废linked记录重复记账；未关联旧有效记录先核对，不自动搬移，旧兼容入口并未整体退役。
- 一个期间所选渠道原子保存，fresh权限、CAS、全局锁、原请求幂等/未知COMMIT和审计保持。分拆行共享的自由文本可能含双渠道金额，linked详情/历史保守要求双金额查看权；金额字段仍分项投影。数量/返回字节逐项有界，具体契约见[月份财务关联](features/SERVER_CLOSING_MONTH_FINANCIAL.md)。
- 没有真实Source读取、现有账号/业务库、远端写、合并、部署或旧资产退役。年度两项只读模型、HTTP月份计划、正式UI、完整旧入口收紧及新镜像恢复继续后续；不借用旧G1/Gate8F结果。原Git/ref STOP根因仍未定。

### D-170 关账月份执行归属与本次匹配观察

2026-10-27衔接进展：下文保留本片记录时事实；0045财务关联与旧写保护现由D171接续，匹配/数量/归属规则继续有效。

- 日期：2026-10-27；Active engineering，承接D169，不改变两项产值、数量独立、精确商业源或期间冻结。用户已[明确批准修订UI](tasks/completed/2026-10-27-closing-adjustment-ui-approval.md)，替代D169记录时仍pending的界面状态；独立USD采用UI不在此次范围。
- `match_executors`仅明确拆分未分配数量，保持每个颜色/月量和已有执行归属。真实同单assignment与颜色校验；未分配不猜内制，不按排单比例摊月。计划/完成量超量或取消仅warning，不能成为独立关账数量的上限。
- 0048为月份版本增加原生产观察证据。首次匹配固定稳定归属；再次追加在新版本保存本次观察，旧版本和未选中观察不变；调月不刷新。当前归属漂移明确409/回执，避免合法未开工改色触发数据库500；后续异常归属更正不冒称已完成。
- 与0047共用fresh RBAC、全局锁、CAS、幂等、审计及COMMIT未知恢复，无新价格/财务账本。全年金额、0045一次性消费/冻结、Source更正、HTTP/客户端、正式UI及旧写入口收紧仍后续。见[契约](features/SERVER_CLOSING_EXECUTOR_MATCHING.md)与[分源阶段](tasks/active/closing-executor-matching-2026-10-27.md)。无远端写、真实Source、现有账号业务库、部署、合并或退役，Git原STOP独立保留。

### D-169 订单默认归月、两项产值与关账调整

- 日期：2026-10-27；Active approved target / Gate8G1 local engineering。用户否定旧三项/手工新增方案，并确认加工产值包括内制及外发，切换范围时明细与汇总同步。仅替代D162/D163/D167/D168的手工归属交互与三项展示目标；成衣CNY公式、显式期间税率、工价USD资格、商业版本唯一价格源、快照冻结和原请求保护保持。
- 新SO在原可信创建事务中按成衣交期默认归属全部量；合同读总交期，加工读确认批次交期。缺交期或默认月已冻结时保留待分月，不猜当前月或阻断SO。未确认价格/税率不补0；没有Source真实请求、历史迁移或收入确认授权。
- “关账调整”部分/整单跨月须原子守恒，不重写订单/排单/完成量。生产状态和全年12月两项金额作参考；显示开关不写账本，未分配不猜内制。交期变化不覆盖人工分月，数量/颜色变化显式复核。已确认/锁定期间先按旧权限取消确认/重开，原锁定历史保留。
- 本片0047四张空表只持久未定价月份数量；初始化、preview/execute/receipt复用fresh权限、全局锁、CAS、幂等和既有OperationLog。完整PG结果预算、逐颜色/执行方守恒、COMMIT未知及完整历史引用盘点见[契约](features/SERVER_CLOSING_MONTH_PLAN.md)。无HTTP/UI激活，年度两项金额/执行方对账/0045财务消费关联和旧写入口收紧仍后续；不能声称原三项summary已改完或旧API已退役。
- 原三项草图已由本需求替代；修订可交互草图仍待具体批准，外发范围答复不等于批准页面。报价中心USD采用UI也仍pending。旧原状态和草图见[input-state](tasks/completed/2026-10-27-closing-month-plan-input-state/README.md)，本轮工程与未来验收分开，Git/ref STOP和真实环境边界不变。

### D-168 Server关账原请求无界面编排

2026-10-27状态：Partially Superseded by D169（手工新增/三项展示目标）；原请求存储、核对、会话/权限保护与历史工程证据继续保留。

- 日期：2026-10-27；Partially Superseded by D169，实施D167原命令恢复，不改变D162/D163手工口径、税率/币种、金额来源和冻结规则。复用原client/pending、同一九类ClosingIntent和回执；不新增价格、税率更正、schema或日志系统。
- 月份列表仅创建期间，详情仅操作本期间；另一期间未决可核对但不能换新命令绕过。编辑/确认/锁定/重开分别复用原动作权限，渠道并集仍由Server原子鉴权。写撤权可只读核对，读撤权隐藏；金额可见性变化撤掉旧预览，不新增隐式金额授权。
- 完整保存读回后只POST一次，再GET原hash/CAS终态；unknown需显式确认且原slot完整，才原UUID/body重试。损坏/未来/竞争原件不覆盖，ack失败保留已核结果和原请求。串行、取消/超时、owner对象代际及回调复核保护晚响应和ABA；构造/刷新不发请求。
- 当前仅renderless controller/state，未接真实session、React、导航或离开提醒。原关账及USD采用具体UI答复仍pending。新owned合成库验收和精确源码另记于[阶段](tasks/active/server-closing-controller-2026-10-27.md)，不凭WIP或父PASS声称新验收。Git/ref STOP根因UNRESOLVED，不授予真实Source、合并、部署、现有库操作或旧资产退役。
- 精确S4dfcd44e03b2c6949fa9140aadd4d9b0471f2719，3079blob owned归档，52相关/根类型/lint/Vite browser通过；busy同步销毁P2定向复现并修复，原分类器误判保留，独立终审0P1/P2。见[冻结工程](tasks/completed/2026-10-27-server-closing-controller-engineering.md)。811/旧构建/144未重跑，新守卫及远端分别收口；不提升UI/68能力状态。

### D-167 Server关账浏览器契约与原命令回执绑定

2026-10-27状态：Partially Superseded by D169（手工归属/三项展示目标）；原协议和回执保护保留，新分月协议尚未接浏览器。

- 日期：2026-10-27；Partially Superseded by D169，实施D162/D163，不改变手工数量/月份、CNY成衣/USD工价、快照冻结、税率创建后固定或权限。原contract去除间接Node依赖，同一parseClosingIntent/Command在Server与浏览器共用；Buffer等价Unicode检验保留BOM/未配对代理项语义。read-query规则原样抽出，不另建价格计算或Browser仓储。
- 原关账回执增加commandHash并复验存储command/request/hash，仍只按当前actor原UUID读取，坏存储不造证明；不返回原命令或金额。历史绑定entityType/entityId，发生时时间统一ISO，原对象/身份/版本不改。
- 浏览器白名单投影覆盖basis/月份/明细/历史/preview/result；手工归属/CAS/hash/分页和三桶金额独立。1MiB、fresh会话owner lease、无自动POST重试、原UUID终态核对；sessionStorage只保存本actor/tab的一条原命令，坏字节不覆盖，无旧Browser账本/Seed/IndexedDB读写。
- 当前只有协议和原请求存储函数，低层submit不负责存储，不宣称UI save→POST编排或真实session/provider/导航接线完成。具体[关账UI草图](tasks/active/server-closing-ui-proposal-2026-10-27.md)已征询且仍pending；USD采用UI原问题也不被替代。精确源码及验证见[阶段](tasks/active/server-closing-browser-protocol-2026-10-27.md)。远端STOP未解除，不授予来源、合并、部署或现有库操作。
- 精确S1 48a41fb6957c7353415e690863af48ec704c9a2e：82受影响、811项目、lint/构建通过，类型失败原件保留；S2 45a5b087b4b3ed19ae448188257146a516d75bf4：38受影响、类型/lint/浏览器编译通过，实际父为S1，不混同阶段基点e5f。独立复审两项P2已修，0剩余P1/P2，见[冻结工程](tasks/completed/2026-10-27-server-closing-interface-engineering.md)。完整关账体验、最终守卫及远端交付分别记录，不因源码验收完成而提升能力状态。

### D-166 USD采用无界面原请求控制器

- 日期：2026-10-27；Active engineering，实施D165恢复约束，不新增业务/价格规则、权限、schema或页面设计。复用原client/pending与同一Server命令、商业版本和回执。
- 构造只恢复不请求；先清旧预览再校验新意图。完整存储读回后POST一次，再GET精确原终态；unknown仅在显式确认且slot精确存在时允许原UUID/body重试，不以新命令绕过未决。损坏/未来版本原字节保留。
- 实际session/权限/Quote代际须新owner对象，包括A→B→A；read撤回隐藏，write撤回保留只读核对。串行、取消和超时lease保护晚响应，业务回调前再次核owner；终态ack失败保留待核。
- 具体三步UI批准仍pending，只提供状态/navigationBlocked，未接React、真实session或导航。见[契约](features/ORDER_USD_LABOR_INTERFACE.md)、[阶段](tasks/active/usd-labor-controller-2026-10-27.md)；验证按精确源码另记，原冻结证据保留，远端STOP不因新SHA解除。

### D-165 USD采用查询、原请求核对与历史身份

- 日期：2026-10-27；Active engineering，D162/D164配套协议，不改变仅CNY→USD、报价中心owner、原产品/售价/批次/关账保护及写权限。
- 新查询仅按当前采用Quote列物理订单，含加工；稳定颜色与原消费依据，20条分页、字面搜索、fresh工价读取授权、1MiB投影。候选与写入共用CCT包括null优先的USD解析；候选不能替代可信后继/产品/CAS预览，也不代替用户确认产品未变化。
- 回执绑定原订单及完整命令摘要；history以actor/request区分合法同UUID，发生时姓名只读匹配的不可变审计，缺失不借当前姓名补造。客户端协议不做枚举强转，坏响应/错owner/未知提交保留原命令且无自动重发。
- sessionStorage仅存每actor/tab的原身份/意图/hash及用户原因，完整读回才允许POST，不保存价格/CCT快照或凭据；损坏/未来版本不覆盖，无Browser账本/Seed/IndexedDB迁移或清理。见[配套契约](features/ORDER_USD_LABOR_INTERFACE.md)。
- 具体V2采用页签仍待本轮三步交互答复；本切片没有DOM/CSS/导航变化。精确S60c2a6a2848978af1bb9ebe72184de97f4b14450的41项受影响/811项目、类型/lint/构建与Vite浏览器编译通过，独立静态复审0P1/P2，见[冻结工程](tasks/completed/2026-10-27-order-usd-labor-interface-engineering.md)。发布门禁及远端另记，不等同部署、来源激活或完整Goal完成。

### D-164 明确采用 USD 工价复用原商业版本与可信报价确认

- 日期：2026-10-27；Active engineering，实施 D162，不改变其币种、手工关账和历史冻结规则。只在报价中心显式选择当前订单/颜色，仅允许CNY→USD；已USD只有金额与完整凭据完全相同的no-op，混合选择越界整单拒绝。不提供一般USD→USD再采用、自由工价、自动换汇、不同产品/Quote/PV换绑或订单侧写入口。
- 新 PV 确认保存服务端观察的确认时币种，旧缺失不推断；已有确认不得直接改 PV 币种。CCT（包括空值）优先，其关联规则保持。新采用要求可证明 USD，零有效，缺失拒绝。可信后继逐步匹配专用创建审计，创建身份不可改；普通 PUT/版本名称不能伪造后继。
- 原 source/product/hash、售价、未选颜色、数量快照、加工批次/消费与关账历史保持。新工价只追加原订单商业版本并独立保存精确确认来源，后续售价调整不得丢失；加工原统一版按精确消费证据转换订单级行，不重建 SO/批次。
- 0046 空增量、fresh RBAC、共享商业请求锁、CAS、真实 jsonb 字节预算、原子审计/回执、未知 COMMIT 核对及暂停边界见 [Gate8C 契约](features/ORDER_USD_LABOR_ADOPTION.md)。本地工程分源192定向/811项目、类型/lint/构建通过，独立静态复审0 P1/P2；发布门禁按后续收口记录，UI仍后续。不代表远端、部署或真实来源授权。

### D-163 Server关账持久快照、渠道与原子命令

2026-10-27状态：Partially Superseded by D169（手工新增与三项汇总目标）；0045过渡命令、不可变价格快照、期间冻结和原历史保持，旧写入口尚未退役。

2026-10-27接续：[Gate8B独立契约](features/SERVER_CLOSING_COMMANDS.md)为当前入口；原SERVER_CLOSING/BUSINESS_RULES中的Gate8A实现状态按原日期冻结保存，不表示当前仍无写入。两条无main根的未验证修订候选永久退休，原对象和bcab历史保留，规则与守卫不放宽，见[证据澄清](tasks/completed/2026-10-27-closing-command-evidence-reconciliation.md)。

- 日期：2026-10-26；Partially Superseded by D169，实施D-162已批准口径；不替代其业务公式、币种或手工确认。D162下文Gate8A“尚无写入”是原切片事实，当前本地Gate8B进展由本条及独立契约接续。
- 一份归属一份手工数量，销售/工价/两项渠道显式选择；加工仅工价，单列服务产值。BigInt有理数精确计算，汇总后half-up显示6位；不自动换汇、不以累计生产分月、不回写报价/订单/排单。税率创建时显式确认，本切片固定；税率更正、USD新工价采用与UI后续，不能以SQL替代。
- 0045只加七张空Server表，版本/身份不可变，head前进；精确商业、稳定颜色、原计划/执行版本与请求FK。既有实际采用价格为唯一金额来源，新建/修改预览采用当前版本；复核只更新reviewBasis，作废保留原快照。无跨期搬移命令、历史导入、seed或旧迁移改写。
- open/confirmed/locked独立，确认和锁定以完整版本清单冻结。重开需原权限与原因，原locked版本仍可读。生产更正后未锁须复核；锁等待后READ COMMITTED重新核对实际事实，不使用陈旧RR预览。旧新渠道权限并集用于间接修改及期间状态操作；独立金额投影覆盖摘要、历史、备注/原因与回执。
- 复用原effective fence、生产/resource锁、fresh身份、OperationLog、expected版本和actor/request幂等。快照/head/审计/回执原子提交；稳定拒绝有回执，未知COMMIT保持unverified，原请求读取等待在途锁。已有真实执行方停用不妨碍作废/重开，不改原执行方事实。preview/execute在任何领域应用前核对真实PG jsonb字节预算，SQL限额不放宽；NUL和不可表示Unicode拒绝。
- 归一引用清单包含closing直接引用及heads/period/history/commands/audit全行摘要；旧锁定历史仍要求财务核对，不启用归一执行。新owned合成库演练非空44→45及完整备份恢复，未碰现有库或Docker卷。
- 代码证据：`database/migrations/0045_server_closing_snapshots.sql`、`server/closing/{contract,snapshot,repository,service,read-service,routes}.ts`及三组新测试；[契约](features/SERVER_CLOSING.md)。本地工程、精确守卫/独立复审、远端交付、UI/人工接受分别记录；无新真实Source/激活、Hosted CI、合并、部署或旧路径退役。

### D-162 Server 关账口径、手工确认与依据更正保护

2026-10-27状态：Partially Superseded by D169（手工新建月份/数量归属目标）；币种、公式、显式税率、依据更正和历史冻结继续有效。下文是原日期决定，不覆盖新默认归月要求。

- 日期：2026-10-26；Partially Superseded by D169。补齐 D-147/D-152 当时保留的关账口径；D-042 及下列 Browser 描述仍为历史路径，不作为 Server 的默认值或迁移来源。
- 用户确认：成衣销售产值为手工确认数量 × 订单实际采用的 CNY 成交单价 ÷（1＋期间税率）；税率每个期间显式填写并确认，不预填 13%、不继承 Browser 设置。月份、数量、颜色和执行方归属由用户确认；累计生产完成与 6086979 成衣出货仅作参考，不自动分月、确认收入或改变四个独立数量口径。
- 加工订单没有成衣售价；加工服务产值单独统计，不进入成衣销售产值。工价口径要求 USD，实际采用 CNY 的工价先阻断其工价关账，须在报价中心明确确认、采用新的 USD 商业版本后再纳入；不自动换汇、不换币种标签、不覆盖旧商业版本或批次创建依据。加工服务与工价维度引用同一金额事实时不得重复相加。
- 引用的生产完成数量、日期或依据版本变化后，未锁定记录须复核，复核前不得确认或锁定；已锁定快照保持，只展示后续更正。版本变化后数值回到原值也不视作从未更正；取消剩余排单不删除原执行方的已完成数量。
- 当前工程仅 Gate8A：`GET /api/v1/closing/orders/:id/basis` 复用已采用订单商业版本、稳定颜色、原物理 SO 和生产执行版本；可信会话、fresh RBAC、三项读取权限及独立金额投影。加工批次仅承认精确 consumption/commercial 引用的统一快照；历史合同统一价不补造颜色。没有期间/关账记录写入、税额计算、确认/锁定、UI 切换或旧路径退役。见 [Server 契约](features/SERVER_CLOSING.md)。
- 后续写入须追加不可变快照、原子审计/幂等回执、乐观版本和原子依据复核；不能把本次纯复核策略当作已实现的确认/锁定命令。真实库、部署、来源读取和入口切换边界不扩大。

### D-161 / D-159 当前成衣操作者复用原配置与单次采集服务

- 原2026-10-23工程决定，2026-10-25向当前main受控前移，Active engineering；D147既有范围。新增的是原源码CLI接线，不另建模型、SQL、HTTP、权限、Catalog或调度；D158/D160中无CLI继续表示其冻结切片。真实目标启用与新Source请求额度不由工程入口、hash或确认短语授予。
- plan/collect/原回执与target plan/apply/原回执显式分开；target独立确认短语、明确时效、无凭据。停用和历史核对不依赖秘密/证明/当前目标状态。0043/0044分账，旧enable不重启，COMMIT/报告未知不报成功、不自动重试。保持原服务fresh权限/意图/CAS/原子审计与严格字符串证明。
- 当前CLI只导入纯garment-filter-evidence，不恢复旧IO诊断；共享报告仅固定garment-operator kind/prefix，秘密检查不放宽。当前[独立契约](features/SERVER_GARMENT_OPERATOR_CURRENT.md)/[阶段任务](tasks/active/server-garment-operator-current-2026-10-25.md)记录新精确源码；最终8cf受影响20项、79f原27/52/71及质量检查已通过，准确分源见[冻结工程证明](tasks/completed/2026-10-25-garment-operator-current-engineering.md)，不借原c54的PASS。无真实凭据/Source/激活、现有库或部署操作。

### D-160 成衣目标配置复用原目标并保存独立原子历史回执

- 原2026-10-23技术契约，2026-10-24向实际main e01a11952b648024c0bd6bf4259de429374981e2当前候选前移；Active engineering。D147既有范围内，不改变D152数量/日期、D153观察与D158单次采集。仅内部plan/apply/receipt，无CLI/HTTP/Catalog/调度或真实激活。
- enable复验具体原C1/C0/C1过滤证明、profile账号、唯一可信合同/原物理owner/有效归属、版本及明确时效，不提供默认策略或换绑target账号。disable不依赖证明/profile/合同/颜色/head健康，可停止历史alias；不存在为no-op，不建目标。旧观察/原时效和全部历史保持。
- 四项既有fresh权限、实际DB/actor/UUID/意图/期限/hash与原publication锁统一。配置无外部IO，0044只建空completed-only不可变回执；target、原审计与回执一次事务。锁等待后重核期限与范围，未知COMMIT只读核对原UUID，不暂定成功或自动重试。
- 新审计operationId同时含actor及UUID，不把两人相同UUID的不同SO操作合组。历史enable回放仅返回当时结果；原SO/物理owner双引用及完整行进入归一指纹，不开放归一执行或移动流水。
- 当前代码：garment-target-control.ts、0044、目标控制/0043非空升级测试及[独立契约](features/SERVER_GARMENT_TARGET_CONTROL.md)。原代码存在不证明本轮验收；新源码/QA按[当前任务](tasks/active/server-garment-target-current-2026-10-24.md)冻结，该条初记时未运行；当前40a/e19分源结果见[冻结证明](tasks/completed/2026-10-24-garment-target-current-engineering.md)，不借旧20/954/134。
- 真实启停、来源额度、现有库升级、部署、50426切换及旧环境退役均需具体授权，本轮不执行；hash和工程预览不是人类操作授权。


### D-158 单SO成衣采集使用持久单次回执与原子发布

- 原2026-10-23技术决定，2026-10-24当前受控前移，Active；D147/D152/D153已批准Server工程，不改变Num/outdate、价格、完成、关账或跨次事件。0043只新增空技术命令，不seed/回填/启用target，不开放HTTP/公开CLI/Catalog/调度。
- 本账号/本合同完整C1/C0/C1过滤证据重建，绑定实际库/actor/可信合同/原物理owner/target/颜色/head及request有效期。仅两遍完整首页100行；1登录+2报表/3HTTP、4MiB单响应/8MiB报表/180秒/零重试是工程天花板，不授予新真实请求或多页范围。
- started提交确认后才调用唯一worker，等待后重核expiry；网络不持DB锁，started不回收。原0040发布提为同owner事务primitive，snapshot/颜色/head/审计/成功终态原子；COMMIT未知只核原请求，不重采或把回滚尝试当已失败。
- 原actor/request回执fresh鉴权、封闭形状/hash重建，过期/target变更后仍返回历史；未知计数不补0，凭据/原文不入回执。双SO引用加入完整归一指纹，不开放执行。
- 当前12原输入精确加2命令手工整合，包含d99282晚expiry/回执修复，41旧SQL保持；见[独立控制层契约](features/SERVER_GARMENT_COLLECTION_CONTROL.md)和[当前任务](tasks/active/server-garment-collector-current-2026-10-24.md)。新source/隔离QA后另冻证据，不借旧31/181或#125CI；未激活/部署/人工接受。

- 2026-10-24初次14路径预核漏纯依赖，ee210未做QA；当前按原函数块前移严格JSON/完整过滤证据与Python筛查，排除旧CLI/凭据/报告入口，新增负向验收，具体范围见独立控制层契约。

- 2026-10-24原纯提取函数枚举强制转换P2已定向复现2项失败；当前只收紧result/workerStage为真实字符串，不改变合法证明或预算。修复后新QA另记，原d2ff结果不改写。

- 2026-10-24当前7f严格枚举修复后的43新检查及d2ff原280+18/811/152范围证据见[当前证明](tasks/completed/2026-10-24-garment-collector-current-engineering.md)。2红测与依赖发现保留，无新前端/真实Source/自动激活声明，发布/最终守卫后置。

### D-156 Server交付计划维护沿用原领域和原请求恢复

- 2026-10-22，Active；用户对原call_d4696fa532a64295ba294304d8404abf回复“按草图实施”。
  [冻结批准](tasks/completed/2026-10-22-delivery-plan-maintenance-ui-approval.md)限定标题小按钮、
  Foundation弹窗增改作废、预览保存、来源只读与数量差异提示；不改变D100/D154后台规则。
- 复用原GET/PATCH/原完整body receipt。仅实际变更提交；默认0/null不被强制改为人工正数，
  作废历史和行身份保留。交期与商业/生产事实独立，来源维护和交期维护独立owner后合并退出保护。
- actor/tab技术pending先完整存读后发送，不是Browser账本或回退。未知不清缓存、不自动重写；
  为避免发送前断网后永久未知，只有精确unknown回执才开放二次人工确认的同UUID/CAS/body重发。
  再次发送前核对原槽完整相等，一次确认最多一发；重发后旧许可失效，错误/切单/换会话不沿用。
  此为已批准“先核对、不盲目再保存”的恢复实现，不新增业务写入口或产生新计划身份。
- 规范SO UUID贯通缓存/当前GET/旧披露刷新；实际session对象在layout失效，防同用户ABA和迟到401。
  processing不把仅来源镜像的null伪称加工资料未记录。完成/取消状态沿用原DeliveryPlan编辑权限。
- 证据：`features/order-center/server/delivery-plan-*`、maintenance hook/组件、原详情及Foundation Modal。
  原2026-10-22工程/失败记录保留在2a19960a8f9810062f15b87e18214505aa74f8c5原提交，不作为本轮PASS。
  当前[source任务](tasks/active/server-delivery-plan-ui-current-2026-10-24.md)及独立UI契约记录新工程/远端/门禁边界。
  工程通过不代表部署或人工接受；原决策阶段快照与失败保留，不改D100/D154规则。

- 2026-10-24当前受控前移：原批准字节/原型hash已核，16非workflow原输入一致；沿[独立UI契约](features/SERVER_DELIVERY_PLAN_MAINTENANCE_UI.md)验收，不借旧2a结果。后台3e869保持，不带D155覆盖投影或0043。

- 2026-10-24产品56b/driver0e12的新隔离工程结果见[本轮证明](tasks/completed/2026-10-24-delivery-plan-ui-current-engineering.md)：失败及分阶段联合保留，发布/最后守卫仍后置，不借原工程或#125CI。

### D-155 交期覆盖基于当前登记事实，不重建历史产出

- 原2026-10-22技术决定、2026-10-24受控前移，Active；承接D043/D147/D151和既有累计交期比较。当前全部已登记产出（含取消排单）保留原物理SO/执行方；只有未取消、未结束的正剩余按计划结束日形成预计供给。
- 既有生产订单GET在同一READ ONLY REPEATABLE READ追加deliveryCoverage；有效交期同日合并并保留全部planIds，累计需求和供给只计一次。未知日期单列未评估，不用来源日期替代。不将累计产出按一个实际结束日期摊到某日，不扣减6086979观察；非历史准时率、库存、成衣出货或关账。
- fresh order.view+schedule.view，原500排单/1000有效交期/完整1MiB响应及精确十进制边界保持；超限明确422不截断，不读金额、不写计划/执行/回执/审计或新表。不以生产planVersion冒充独立DeliveryPlan集合的CAS。
- 证据：delivery-coverage.ts/test、同一service订单GET及[独立契约](features/SERVER_DELIVERY_COVERAGE.md)/[当前任务](tasks/active/server-delivery-coverage-current-2026-10-24.md)。新工程结果后置，旧ff8b/483be及#125CI不作本轮PASS；无UI/部署/真实来源或人工接受。

- 2026-10-24当前source558345的47相关/类型/Node/相关lint实际结果见[新工程证明](tasks/completed/2026-10-24-delivery-coverage-current-engineering.md)，无新UI/SQL/134或旧结果替代；最后精确守卫后置。

- 2026-10-24严格客户端V0受控前移：同一GET白名单保留coverage、复用纯D155投影验证同响应，缺失/null保持服务未提供；不另建公式或显示面板。见[独立客户端契约](features/SERVER_DELIVERY_COVERAGE_UI.md)，本轮新验收后置，不扩张D156批准。

- 2026-10-24严格客户端source fc103fb8实际62及新双构建/原排单built UI通过，smoke runner失败保留，见[本轮证明](tasks/completed/2026-10-24-delivery-coverage-client-current-engineering.md)。V0不引面板、Source请求或第二计算owner，最终精确守卫后置。

### D-154 DeliveryPlan沿用原命令并保存可核对回执

- 原2026-10-22技术决定，2026-10-24受控前移，Active；D147已批准Server收敛范围内的可靠性，不改变D083/D100的来源/人工所有权、系统默认0、人工正数、独立集合版本和历史计划规则。原PATCH/writer/响应保持，0042只新增空不可变请求回执，不回填或重建计划。
- 可选显式UUID与旧body确定性身份共用actor-scoped ledger；首await前复制原SO与全部规范命令，同请求返回原完整结果，不同请求保留CAS。缺表无无回执写旁路，历史结果不因后来Source/CAS/alias重判，但始终fresh user/roles/grants。
- POST原完整命令只读核对，unknown不证明失败、不自动重发。计划、可信审计、成功回执同事务，仅writer固定409/422保留拒绝；连接/SQL/审计/锁超时不伪造终态。COMMIT结果未知须核对，回滚尝试不证明未提交。
- 完整结果含作废历史，compact JSON和PG实际JSONB16MiB，超量SAVEPOINT撤销计划/审计后存小拒绝，不截断历史；新原SO外键纳入既有完整引用指纹，不搬身份/生产/价格。
- 证据：delivery-plan-service.ts、delivery-plan-request.ts、0042和[独立契约](features/SERVER_DELIVERY_PLAN_REQUESTS.md)、[当前任务](tasks/active/server-delivery-plan-requests-current-2026-10-24.md)。新工程验收按当前source另记，不借旧12cf；无UI、真实采集/来源激活、环境迁移、部署或人工接受，Goal active。

### D-153 成衣出货先保存不可变观察

- 原2026-10-21技术决定，2026-10-24受控前移，Active；D147批准工程范围内实施0040，不改变D152业务口径。默认关闭的独立target/快照/颜色匹配/head，只证明指定查询两遍观察一致，不把contains首页样本当完整合同或Source已激活。
- 复用可信合同、有效归属和既有稳定订单颜色；冻结实际物理来源SO/link/归属/订单版本/颜色依据。数量变化不换颜色身份，重名/改名/缺失不猜，历史不追随当前镜像。行ID仅捕获内查重，不跨快照累加，不以消失/空结果作取消或清零，不以负数作冲销。
- fresh权限锁、profile与完整物理SO冻结、CAS/同事务审计及原捕获精确回执；新发布180秒预算不阻止已有回执核对。历史只取不可变标量，详情重建；实际JSONB容量预检超限422且无业务残留。COMMIT响应丢失保持未知并核对，不声称catch回滚证明未提交。
- 证据为garment-shipment-observations.ts、garment-shipment-store.ts、0040及[当前契约](features/SERVER_GARMENT_SHIPMENT_OBSERVATIONS.md)；本轮新QA按当前任务另记。收集器/UI/事件ID/撤销语义及真实激活另Gate，不新增真实查询额度。

### D-152 成衣出货采用Num及outdate

- 用户2026-10-21明确确认、2026-10-24前向记录，Active。6086979成衣出运登记明细的Num“本次出库数”为逐笔数量，outdate“出运日期”为业务日期；FDate、indate、DeliveryDate分别保留，缺失不回退或填今天。
- 原D1933固定首页仅是限定样本，不借本条重读或放大为全表验证。ycyNum/UsableNum等累计字段独立，不代替Num或逐行相加。6086941同名Num为采购数量，物料出运不能代替成衣出货。
- 可信销售合同和颜色按既有身份核对，工厂款号contains只找候选；出运billno不是销售合同BillNo或SO号。来源观察不覆盖合同数量、生产完成、商业版本或价格，不自动确认收入/付款/开票/关账。wxprice或币种未知不补零或默认USD。
- 该答复只解决D147的出货数量/日期；加工产值、关账stale、已采用CNY工价处理保持待决，不据工程预算新增真实读取/绑定/激活/调度/部署许可。


### D-151 实际产出归属与完成后明确重排

- 原批准2026-10-20；2026-10-24向当前main前移，Active。执行D147/G6C及用户明确答复：仅登记本单需完成权限，联动后续重排必须同时具备完成与排单编辑权限；preview/command/原请求回执同样fresh检查，无差异不豁免。
- 已产出保留原Assignment/物理SO/执行方/颜色/采用资源；取消剩余或换执行方创建新的剩余任务，不搬产出。已有执行更正为0也不解锁归属；减量/日期更正/重开保留原因及不可变历史。实际、计划、客户交付、价格/出货/关账各自独立，无记录不造实际0或今天日期。
- 0036前向execution head/history/技术epoch与同一命令事务；完成及明确后续重排原子提交，原计划/固定/执行/前序及历史只读保护保持。旧0035/Browser历史不改，技术0升级不补造业务完成。
- [Server执行契约](features/SERVER_PRODUCTION_EXECUTION.md)及[当前任务](tasks/active/server-production-execution-current-2026-10-24.md)按精确源码记录本轮工程；原27b/旧CI不作新验收。没有扩大真实DB/账号/Source、目标激活、合并/部署或关账授权。

### D-150 Server排单计划版本与采用资源事实

- 原批准2026-10-20；2026-10-24向当前main前移，Active。实施D147/G6B，延续D043直接SO→Assignment；计划与客户交付、实际完成、金额/关账独立。可信合同或已消费加工批次计划不以认领、负责人或商业采用为前置，不宣称完整生产闭环。
- 单条、SO集合、组队列分别CAS；完整预览后明确提交，跨组首版用单个事务锁串行化。资源事实完整不可变，普通编辑不追随master，明确重排才采用最新日历；固定日期及纯内核执行保护保留，6C真实执行接线另行实现。
- 0035前向新增、不回填旧数据/权限。逐次准确计划版本、actor/request回执及同事务OperationLog受SQL保护；稳定颜色共用非金额算法。全部有效组物理SO按UUID先冻结，来源子集先锁父，历史source owner不被搬单/搬交期。批量议价预览同批冻结以免相反锁序，不改任何成交价。
- 新计划引用/成功回执/快照纳入归一只读盘点；外部生产/财务覆盖仍unavailable，拒绝回执不冒称成功SO桥接，不恢复公开归一写入口。没有外发裸价/币种推断，也不扩展未来关账规则。
- 当前代码及边界见[Server排单](features/SERVER_PRODUCTION_PLANNING.md)、0035、production-scheduling与color-identities/freezePhysicalOrderGroups。工程验收按[本轮任务](tasks/active/server-production-planning-current-2026-10-24.md)精确SHA记录，旧919结果不作新验收；真实部署/来源/账号业务库及资产退役授权不扩大。

### D-149 可信订单创建报价参考与商业采用分离

- 原批准2026-10-20；2026-10-24向当前main前移，Active（业务/架构边界，当前验收独立记录）。执行D147已批准Gate5窄接线，不替代普通D102或D145报价唯一来源/加工批次规则。合同首次来源选择可进入既有new页；服务端核实当前有效SO、稳定合同和保存事实，明确创建经销草稿，复用原编号/writer/Editor，不按名称猜master ID。
- 0033不可变创建参考与Quote、actor/request、原SO同事务；不自动创建SO/CCT、采用价格或限制报价服务其他订单。已采用、完成/取消、历史alias及已消费加工订单不能由此换绑；后续Quote/Source变化不覆盖创建参考。
- 幂等含上下文，原普通hash保持；已知业务拒绝保存rejected，未知/缺回执不许可自动重POST。恢复只读，session/layout owner保护、来源二次核对/镜像锁与金额权限保持。
- 代码：creation-order-context.ts、creation-workflows.ts、0033及相关API/真实构建驱动。当前候选与实际结果以[本轮G5](tasks/active/order-context-quote-current-2026-10-24.md)为准；不借旧54/aaf结果宣称新验收、部署或人工接受。

### D-148 Server 导航连续性与退出保护

2027-01-02 · Superseded in part by D342。仅 Next 在身份等待和失败时移除工作台框架。登录后导航连续性和退出保护不变。

- 2026-10-20，Active；执行用户已批准的 Server 收敛 Gate3，恢复既有导航/布局，不新增菜单或开放路由。可信根边界持有唯一 AppShell，页面只注册精确路由/身份作用域的标题、返回目标和现有回调；身份等待/失败局部展示，匿名态移除受保护内容。Browser 原路径和长期存储保持。
- `.rsc` 使用 component MIME 与 no-store，避免误作普通二进制导致整页重载。早期脚本只包装公开 History API 并保留调用方 state 语义；不修改框架内部、不依赖 Navigation API、不存业务数据。可证明历史索引先恢复再确认，取消不丢 Forward。
- 未保存、处理中、提交结果未知均由原业务组件登记；保存/核对命令仍归领域组件，不自动重试。异步离开许可绑定挂载 owner 和可信身份，旧响应不得打断新登录。无索引历史不猜方向、不覆盖其他 entry；保留输入并明确地址可能不同，下次已确认跳转重新加载文档，原生离开保护保留。
- 无 schema、来源范围、公式、金额权限、角色目录或创建语义变化。当前仅工程候选；部署、人工接受、来源激活分开。证据：`server/static-files.ts`、`components/foundation/server-navigation-history.ts`、`server-navigation-protection.tsx`、`app-shell.tsx`、`quote-server-boundary.tsx` 及实际 Chromium 导航测试；完整结果见[Gate3](tasks/active/server-convergence-gate3-2026-10-20.md)。

### D-147 Server 收敛、空数据目标与关账币种

- 2026-10-31后继确认：用户对待确认的PR138精确合并与最终入口两项答复“全部同意，尽快打通艾诺科”。PR138按merge commit合并；最终人工验收统一为staging.weaveops.top，替代50426的目标入口要求。此选择不批准停止/删除旧50426、3001或其他资产，也不追认人工业务验收已完成。已消耗的具体真实采集额度不恢复，新的范围/调度仍按下述边界单独冻结。当前实现与闭环维度看[收口账本](tasks/active/server-convergence-closeout-2026-10-31.md)；下述2026-10-20“尚未/待确认/Browser owner”等为原Gate0时点证据，不是2026-10-31当前实现状态。

- 日期：2026-10-20；状态：Active（用户批准的目标与执行边界；本 Gate 只有文档，尚未实现 Server 关账）。D-146 已由未合并 #121-123 使用，本项不替代角色管理决定。
- 用户批准全项目收敛计划，并确认目前没有业务数据需要迁移。延续 D-096：新目标从空业务库建立，不导入旧 Browser、Legacy、演示报价/订单、账号或来源样本。无需迁移不等于授权清空、删除或证明旧库没有记录；3001 必须保留，50426 为待核实持久化目标。
- 新 Server 关账目标：成衣销售产值币种为 CNY，工价为 USD；金额与币种共同保存、分别展示汇总，不直接相加、不新增自动换汇。不是把现有 Quote/PV/CCT、采购来源或历史快照批量改成 USD，也不修改既有报价公式。
- Gate 1 改为准备全新持久化空环境，不搬历史业务数据。旧体验数据原地保留；已有入口替换、删除资产、合并 PR、正式部署、真实账号或新艾诺科采集/绑定/激活/调度仍需具体授权。
- 成衣出货定义、加工服务产值是否计入成衣销售产值、完成变化引起的关账 stale 仍待确认；币种决定不批准税率、确认时点、收付款或利润规则。现有 color-commercial.ts 允许 CNY/USD 工价，Gate 8 前须明确已采用 CNY 工价的处理方式，不得只改币种标签或套用默认 USD。D-042 的 Browser 历史保持；未来 Server 不能把原币混合总数标成 RMB。
- 依据：用户 2026-10-20 明确批准；[Gate 0 资产/能力账本](tasks/active/server-convergence-gate0-2026-10-20.md)。代码事实：closing-service.ts 新记录 legacyFxRateApplied=false、原币与 RMB 命名汇总并存，closing-repository.ts 仍为 Browser owner；本阶段未改变代码。

### D-146 可配置角色与独立用户管理

- 2026-10-19，Active；用户批准[系统设置管理方案](tasks/active/system-settings-administration-2026-10-19.md)，替代D-104的固定预设、组合角色分配及旧管理布局限制；保留可信session、金额独立授权、审计和历史保护。
- 服务器管理员是唯一可管理角色/用户的受保护角色。其他预设与自定义角色可编辑/归档；库中授权为准，启动、读取和用户编辑不得覆盖。保存角色权限撤销使用者会话。管理权限不能授予自定义角色。
- 新建/明确改角色只选择一个；旧多角色不隐式清理。删除用户为可恢复归档，保留账号和业务引用；恢复停用，确认有效角色并重置密码后启用。不能自锁，至少一名启用管理员。
- 密码至少6个Unicode字符，不限组合，不trim，bcrypt72字节上限。既有密码/限流不变。
- 导航与角色页为Phase1；用户页和日志按独立后续阶段交付。三阶段均只隔离验收，尚未合并或生产部署。
- 证据：server/auth/managed-roles.ts、admin-guard.ts、0031_managed_roles.sql、server/integration/managed-roles.integration.test.ts。


### D-145 报价确认权威与订单实际成交价独立

- 2026-10-17，Active，用户批准[完整实施范围](tasks/active/quote-order-price-coordination-2026-10-17.md)。新业务只保留报价来源；合同类可信合同与加工批次身份保持。后续来源弹窗/颜色映射/报价中心议价取代D144对应交互，历史不删除。
- 报价确认权威由CCT是否存在决定：存在时空值也不回退；不存在时使用可证明的保存PV确认。SO使用关系不抹除确认事实。解析器供列表/汇总、导出和商业采用复用；详情无CCT时仍走PV确认命令，已有CCT拒绝第二写入源。
- 订单价格仅来自独立不可变商业版本。在报价中心对指定订单追加成交价版本；不修改共享CCT、不新增PriceVersion、不换汇/重算成本，加工仅工价。Phase1确认解析器、Phase2稳定颜色/逐色商业版本及报价唯一来源、Phase3统一订单议价及只读历史已实现；Phase4加工同步推送、纯工价投影/导出与左侧选择模式已实现；已随 PR119 合并至 main；部署、真实激活及人工业务接受仍须独立证据。
- 代码：server/confirmed-commercial-terms/confirmation-source.ts；server/quotes/business-source.ts、customer-export.ts、service.ts；commercial-source.ts。只用一次性合成库，无真实迁移、采集、合并或部署。


### D-144 无负责人订单与合同后业务来源维护

- 日期：2026-10-17；状态：Partially Superseded by D-145（独立翻单入口与来源侧栏已替换，其他保护保留）。明确用户要求替代D121认领/转交、合同前准备与独立首单血统操作；D129/D130准备采用流程退役。合同类仍先可信艾诺科接纳，加工批次独立入口经用户再次确认保留。
- 历史 D-144 原文（下述翻单、侧栏及价格变化必须重报已由 D-145 替代）：正式订单无负责人。业务来源只有来自报价或来自翻单；首次和产品/工艺/价格变化使用确认报价，完全沿用历史已确认条件才是翻单。顶部维护来源侧栏替代大卡片；加工导入/推送改紧凑标题操作，取消归一/复核UI及公开写操作，历史数据不删除。
- 0027追加不可变产品条件快照，与既有订单商业版本同事务；翻单保存原单/原版本并精确复制规格、工艺及价格。旧商业历史无产品证据不自动回填，报价后改不覆盖已采用订单。确认价格、金额权限、并发CAS、幂等、冻结和创建身份保护继续。
- 代码：business-source-service.ts、product-snapshot.ts、0027、OrderBusinessSourceButton及对应集成测试。旧内部历史服务与权限key仅兼容历史，不开放旧HTTP写入；新API按操作权限，不按负责人控制。
- [用户批准范围](tasks/active/order-business-source-approved-scope-2026-10-17.md)与[功能说明](features/ORDER_BUSINESS_SOURCE.md)。仅合成/新隔离候选验证，不自动合并、部署、真实账号/业务库迁移或新的来源采集。


### D-143 两合同订单/物料单次采集的固定预算

- 日期2026-10-16；Active，D121后续隔离演示的内部工程准备，不增加真实读取、首绑、迁移、启用或部署授权。复用原SDK、固定Catalog、可信Discovery、selected binding与Material Pipeline；不改变原普通模式兼容行为，不新增HTTP/CLI/调度入口。
- 新内部selected-bindings/selected-materials只接受两个不同的规范销售合同号；完整6086103前后发现仅用于新鲜身份核对，详情只读选中两单。颜色仍用原6087105查询但逐行要求精确BillNo；物料6087050仅用Discovery给出的InsideOrderNo，返回逐行ExpContractNo须对应本单。查询成功或字段存在都不是映射正确的证据。
- 每次最多1登录、80报表/81HTTP尝试、180秒；每页50、每报表20页/1000行、全worker4000来源行、单响应4MiB/worker32MiB。网络重试和认证续期均为0；超限前阻断下一请求。失败保留已尝试计数但不返回可发布的部分bundle；进程被终止/无回执时不得把未知计数当0或自动重采。
- Node再次验证来源账号指纹、规范选择、固定预算、封闭错误、计数与完整分页，并交由既有previewSelectedBindings/validateBundle校验身份、稳定性与时效。内部函数只读来源/纯验证，无DB写入；正式绑定/快照继续由已有事务和fresh DB权限执行，不接受请求提供的SO身份代替可信库解析。
- 理论115.50和采购118、未知量、缺单位、重复来源/采购事件以及num_dyc保持原事实；不修改TotalNum/cgnum含义、齐套计算、单位换算或CCT。合成实际Python stdout、一次性PG并发接纳与四流读回为工程验收；真实小范围演示须另有具体目标和新读取/写入许可。

### D-142 财务来源显式操作入口与持久化单次回执

- 日期2026-10-16；Active，D139–141工程接线，业务数量/金额、角色授权及真实范围保持。复用原可信两合同选择、6086941固定worker和不可变快照，新增0026仅记录技术命令，不回填、启用或更改真实数据。
- DB-only目标计划与显式启停绑定实际库/连接、操作人、账号、精确SO/合同、有效归属、目标版本、代际、证据hash及请求有效期。启用须重建已有完整两遍过滤证明；该历史证明不是新快照、完整业务映射或人类授权。停用不依赖新来源读取、profile启用或无关历史绑定健康。管理员既有bind/sync/import/read权限新鲜校验，不新增真实角色授权。
- 两目标启停/审计/终态回执同事务；目标版本前移使旧快照不再可读，旧启用命令重放只返回历史回执，不重新启用。采集须在worker前持久化started；同操作人/请求ID只能消费一次，started和终态都不能作为再读许可。崩溃/提交回执丢失先只读检查，不自动收回lease、重试、重采或断言零写入。
- 每次只采集一次，原8报表/9HTTP/180秒上限不变；请求有效期至多10分钟，只限制本次启动，不新增持续scheduler/HTTP写入口、迁移或账号bootstrap命令。显式源码checkout CLI复用私密文件策略，job/报告须受保护且Git忽略；仅collect-once读取独立凭据文件，计划/启停/回执不读凭据。真实DB/目标/新读取仍单独授权。
- 第一核心13项、完整入口21项合成/一次性PG回归通过，包含真实COMMIT成功后故意丢回执、缺迁移零升级、非空0025升级不改旧事实及旧schema拒绝回退；原财务112、完整PG261通过。类型/Server编译/源码lint通过；最终基线/干净入口/构建与CI按后续证据读取。工程证据见tasks/active/ainuoke-payment-operator.md。当前未合并/部署/真实启用；D141中“尚无操作入口”为其原阶段事实，由本阶段只在验收完成的工程范围前向扩展。


### D-141 货款申请固定范围一次采集与逐SO发布

- 日期2026-10-16；Active，D121 Gate5/D137–140的内部工程接线，不增加真实读取、目标启用、迁移或部署授权。既有两个已选合同worker、账号/三字段见证、每合同最多2页/两遍、8报表/9HTTP及180秒预算保持；不注册进HTTP、Source catalog、原物料scheduler或新账号入口。
- 只读plan绑定实际数据库身份及连接目标、操作人、来源账号、精确SO/合同、目标版本、有效归属和发布代际。执行前必须精确匹配plan；hash不是人类授权。全部目标在唯一worker调用前prepare，所有原文/两遍/快照验证通过并再次检查全范围后才逐SO发布。旧采集不能冒充新范围，未知币种/单位/付款事实不继承旧样本确认。
- 复用已有prepare/publish事务，不重建来源或计算。单SO内原子，两个SO间不承诺分布式原子；后项目标/权限变化返回部分成功、停止余项，保留已接受历史。发布连接异常无法证明回滚时返回UNVERIFIED及candidateSnapshotId/expectedGeneration，不假称零写入，不自动重试、重采或删除。
- 回执不含原行、合同/采购号、账号凭据或金额。待核实项用现有DB-only GET的snapshotId/generation独立核对；当前为空、过期、目标关闭或版本已前移均不能据此断言从未提交，需要保留候选和范围计划等待获准检查。
- 22新增合成/一次性PG测试通过，相关172/172回归、类型、Server编译、完整源码lint通过；实际Python进程仅使用FakeTransport无上游请求。包含真实COMMIT成功后故意丢回执、并发双采集、源中途失效、精确decimal/未知值与原client读取。最初新增提取器类型和测试unknown类型收窄失败已修，未降低断言；无额外真实读取。
- 代码payment-request-collection.ts、contract-probe已校验页提取、对应新测试/Source CI。完整root/基线/默认构建/精确守卫后续记录在任务ainuoke-payment-controlled-collector.md；0025/UI/既有私有报告及原Source/G5树保持。操作CLI、目标启用及真实过滤仍待后续独立Gate，不因内部函数存在声称财务来源已激活。

### D-140 合同级货款申请来源面板与保守客户端时效

- 日期2026-10-15；Active，D121/D134/D139的既有事件Drawer接线候选，不扩大真实财务来源或部署授权。只在原对账tab复用Foundation/表格，明确合同级、未逐行关联选中物料、申请金额非银行实付；无新导航或物料匹配推断。
- 静态50字段共用且顺序保持；显式wire v1加入服务端evaluatedAt，原0025存储字节不改。客户端仅同源GET/no-store/有界32MiB/关闭重定向，严格SO/逐行合同/完整性/金额/单位与追踪形状，精确值作文本，unknown/0/负调整/重复来源行分别保留，不汇总、不推CNY/个或银行付款。
- 按服务端剩余寿命和整段请求/解析延迟保守计算单调deadline，不依赖浏览器Date.now；到期隐藏，订单/身份/权限/失败隔离旧响应，关闭/切换取消迟到结果。恢复可见/焦点只重读织序DB，不读取上游或激活Source。客户端不是授权或hash证明，真实权限/不可变证据仍由D139服务端执行。
- 150客户端/旧探测与实际PG/API回归通过；原物料UI9项、新财务UI9项实际Chromium通过（1920/1536@125%/1440/1280/900/390、七角色、局部滚动、展开字段、单调到期、撤权/启用代际、取消/焦点、无CCT/Browser回退）。渲染源码cefe951d1de1a32763a1e7298e69b2560b1c282d、build20261015-231629；新截图另存，不覆盖旧证据，像素人工验收仍待。
- 已记录真实失败：初轮render读取performance.now违反React纯度，移到异步/定时；前后端并行共写dist导致ENOTEMPTY，改串行构建通过；首次UI迟到响应测试将带数量的采购tab误当纯文本，修定位并增强展开可见性/浏览器时钟偏差断言，新9项重验通过，产品代码不为此改动。原日志/截图保留。按vite默认short推断新CI元数据断言会拒绝，Source CI现显式github.sha，Hosted结果须真实交付后核实。
- 完整root/基线/默认Browser构建及最终精确main守卫在本任务后续登记，不能以局部PASS冒称全部完成。新feature AINUOKE_PAYMENT_REQUESTS与任务ainuoke-payment-read-panel提供恢复点；真实过滤/分页、新SO接纳/目标、采集/迁移/写入/激活及物料级关联仍独立待Gate，不触账号/真实库、旧演示/窗口、宁波18443/18444，不合并或部署。

### D-139 6086941逐SO隔离快照、有效归属与只读接口

- 日期2026-10-15；Active，D121 Gate5/D135–138的工程实施，不扩大真实读取、迁移、写入或启用授权。新增0025只建独立目标/不可变观察/发布指针，零回填；目标逐SO默认关闭，既有物料Source启用不激活财务目标。Session读取开关默认disabled，无HTTP写入或启用入口。
- 内部prepare固定来源链接、原owner/有效SO、账号、归属代际、目标版本、预期发布代际及采集前时间；publish固定调用前输入后重新查数据库权限、目标与归属，不能将旧采集直接转挂新归属。精确重试不重建，不同捕获并发只允许一个成功；SQL保护不可改删、单调代际、归属与观测时间，读取从原页重建校验防损坏。
- GET仅接受SO UUID，以fresh DB的order.view/ainuoke.view/style_progress.read沿用已批准艾诺科全可见；不查询织序CCT/内部测算成本。逐行原数值/数量含义、未知币种/单位保持，不求和、不换汇、不认定银行实付。十分钟从最早页起，到期隐藏明细，返回只是观测时点事实，不是实时承诺；加工不适用，历史别名不静默重定向财务数据。
- 归一预览与完整证据新增财务目标、双重SO引用快照与指针清单，保留原身份，只输出计数/hash；观察不是执行流水或冻结账目。新内容使旧证明过期，外部生产/财务覆盖不省略；三表全缺的旧演练可继续，部分schema拒绝。
- 新19项隔离PG/session/七角色定向通过；最终Source/纯模型/归一/归属219项中218通过、1项Linux CLI在Windows跳过；typecheck、Server编译、完整源码lint通过。初轮upsert先触发INSERT代际检查，修为独立INSERT/受限UPDATE；迁移断言改用runner实际文件名而非版本号。进一步补齐损坏证据、NULL约束、输入修改和历史别名负向检查。完整root/基线/最终精确门禁后续结果记录任务，不覆盖原失败日志。
- 代码0025、payment-request-store.ts、app/index、normalization-preview/full-evidence及新集成测试；[本阶段任务](tasks/active/ainuoke-payment-snapshot-storage.md)与冻结storage-engineering-2026-10-15报告提供范围。真实过滤/分页、目标清单授权、实际采集/发布和侧栏仍未完成。旧Source/G5及私有报告保持，Git网络恢复规则不撤销，不合并或部署。

### D-138 6086941显式合同页与完整快照纯模型

- 日期2026-10-15；Active，D121 Gate5的技术实施决定，不是新增业务规则、正式映射认可或真实操作授权。旧首页v1/page1与读取次数不扩大；新v2逐页模型复用原字段/精确小数/未知值逻辑，保留真实page和局部rowIndex。
- 完整快照构造只接可信Bridge已校验的精确字符串页；显式账号/销售合同/三字段见证，最多200行/2页/两遍。缺页、混单、计数/顺序/两遍变化、重复整页和来源过期拒绝；重复业务行保留，不把id当跨时间事件主键。
- 时效按最早页固定10分钟，不以较新尾页续期；只表示观察到的两遍一致，不是上游事务或授权边界。未来持久化/有效SO/来源profile/fresh权限和真实过滤核验均仍需独立Gate，当前无SQL、HTTP、Source接线或激活。
- 不汇总Num/金额，不推币种/单位或银行实付，不把理论与实际采购差异当冲突。D136的精确旧观察证明不向新capture或其他金额字段传播。
- 代码payment-request-observations.ts显式v1/v2与payment-request-snapshot.ts；104相关Node（原79＋新25）、typecheck/Server编译/增量lint合成通过。首轮回放样本先触发时间倒退，改为单页隔离重复capture断言；初始类型收窄错误已修，旧失败不覆盖。完整根/基线与精确门禁后续按日志收口。
- 原Source48b63101、G5c54a和全部真实私有报告保持。所有真实读取次数用完，新许可尚未收到，未访问凭据/报表/业务DB或环境；快照纯模型不能宣称6086941已接通。



### D-137 两合同完整分页只做有界技术核验

- 日期2026-10-15；Active，落实D121 Gate5/D135–136，不扩大真实读取授权。新增ReadContracts显式动作，与原首页模式互斥；未注册Bridge/持续Source catalog，未接UI、正式快照或DB。
- 两份已人工确认的私有样本按文件hash与来源账号指纹固定，ExpContractNo/is为待真实验证的查询候选；所有来源行精确合同归属、完整分页、正向样本和两遍内容必须一致。最多2合同×2页×2遍、100行/页、8报表/9HTTP；4MiB/响应、16MiB累计报表预算、180秒。空/混单/缺页/重复整页/变化/超限失败，不去重或补0。
- 失败只保存安全、可解析且秘密筛查通过的私有原文；闭合代码/阶段/计数离开进程，拒绝证据不作为正式来源。Windows物理路径、ACL/hash/忽略目录和匿名stdin复用；原首页仍2HTTP/1report，不改数量、币种、CCT或正式齐套。
- 79Node/114Python及类型/Server编译/lint为合成工程与原文件离线检查；没有新HTTP或凭据读取。全部真实次数已用完，下一次运行需给出具体固定范围并获得新明确授权，成功也不自动写业务DB/绑定/激活/部署。
- 范围、私有选择hash、代码与后续Gate见tasks/active/ainuoke-payment-contract-probe.md及冻结contract-probe-engineering-2026-10-15证据。不是全表财务验收、跨时间分录去重或银行实付确认。




### D-136 货款申请出运分配数量与逐行币种证据

- 日期2026-10-15；Active，细化D121 Gate5/D135。用户核对两个受保护样本，确认6086941.OutStoreNum是本次申请关联的实际物料出运分配数量，两行以个计量；采购合同币种为人民币/CNY，申请采购金额、应付金额、本次申请金额沿对应采购合同币种。两行的单位/币种值不推广全表。
- Num/OutStoreNum/bgNum/kpNum与所有金额各自保留；数量不同是合法业务事实。RMB/人民币只规范为CNY标签，不新增汇率换算；缺币种/预付款继续unknown，不默认0或已付。6087050同名字段仍独立命名空间。
- 最小后续工程先做离线、精确decimal文本和逐行来源观察；来源id未证实前不生成稳定财务事件、不去重求和。人工确认绑定来源指纹、采集时刻、raw hash、页/行、完整行hash及采购合同，来源变化/冲突不自动沿用。该确认输入只属于可信集成层，不作为客户端权限声明。
- D135的读取范围/次数及安全边界保持；尚未证明固定合同过滤/完整分页、全量币种/单位或跨时间明细身份，不能解除正式对账侧栏“待接入”。没有新真实读取/账号/DB/绑定/激活/部署授权。
- 公开用户确认与原报告hash见tasks/active/evidence/ainuoke-payment-request-probe/row-context-confirmation-2026-10-15.md；真实行身份只在本机受保护报告。代码payment-request-observations.ts、Python同名模块及同名负向测试，工程范围见tasks/active/ainuoke-payment-request-read-model.md。



### D-135 货款申请明细先独立有界只读核验

- 日期2026-10-15；Active，落实已批准D121 Gate5的6086941接入方向。本阶段只交付合成工程，不扩大真实Source范围，不代表获得新报表真实读取授权。
- 复用现有AinuokeClient登录和报表契约，固定6086941第1页100行；不注册进Bridge/持续Source catalog，不发现合同、不翻页、不重试、不连接织序数据库。单响应4MiB、子进程120秒，禁止代理与重定向。
- 用户提供的49业务字段与id、vDom_PayRegister、样本公式均为候选。原始响应UTF8数值文本保留；Num/OutStoreNum/bgNum/kpNum、Price/kpprice、cgGoodsAmount/GoodsAmount、BGAmount/kpamount各自独立。未知、零、负值和重复行原样保留，不默认币种、不把申请付款认定银行实付。
- 凭据仅由显式-ReadFirstPage的私密终端进程消费；raw仅保存在新建、Git忽略、owner/SYSTEM ACL保护报告。公共回执只给静态字段覆盖/计数/日期/hash，秘密字段和密码/token回显拒绝；字段存在不表示映射正确。
- 代码8655a052f22458506094fa0941ba7344fbff9bff：server/ainuoke-source/payment-request-probe.ts、Python同名模块与私密PowerShell包装器；37项Node、83项Python及24项既有预检为合成验证。真实读取先批准固定范围，字段/单位/币种/身份核实后才做正式映射与UI接线。详见tasks/active/ainuoke-payment-request-probe.md。


### D-134 团队物料展示排序与来源事件侧栏

- 日期2026-10-15；Active，落实已批准D121 Gate5，不改变正式数量、齐套、商业权限或真实Source范围。
- 面料优先并按需求数值作临时展示排序，不持久化跨单位合计；辅料按团队关键词第一个字面匹配优先，未匹配及相同优先保持来源顺序。空配置不猜默认，设置不可读时保留来源顺序并提示。
- 团队设置管理员/物控可维护，其他有订单/物料查看权的角色读取同份状态。0024仅提供空设置表/不可变请求回执和精确preset权限；CAS、actor幂等、新请求撤权复核和审计同事务。只在一次性DB演练，不修改真实账号。
- 展开仅控制颜色/规格表格，事件移入原Foundation Drawer；逐需求/逐事件保留身份、数量、单位、去重与源采购价格，多余仓沿D133，理论与实际分离。对账未接通明确标识，不假造付款状态。
- 新进度设置页受Server snapshot默认关闭能力约束；生产/关账路由未开，未知保存输入锁定并用原请求确认，导航/退出保护未保存输入。批准范围与验收要求见tasks/active/evidence/material-source-integration/material-display-approved-scope-2026-10-15.md；代码features/style-progress、server/material-progress-settings及0024。新像素仍待测试和人工验收，不冒称合并/部署。


### D-133 入库多余仓作为独立来源事实展示

- 日期2026-10-15；Active。用户逐单核对确认rknum31条之外另有num_dyc1条，二者均为条；保留实际到货32的解释，不把该样本扩展为库存公式或正式齐套改动。
- 既有6087050 Adapter保留原始字段；最小只读Projection仅按入库事件sourceReferences取一致num_dyc，重复行不求和，空值未知、非法/负数/冲突/部分缺失分别标识。单位沿用可信逐需求QtyUnit或已有精确人工确认，缺失不默认个、冲突不提供可汇总数值。
- DTO将多余仓与rknum分开，includedInInbound=false；不改TotalNum/cgnum/rknum、事件身份、理论与采购事实、正式齐套和数据库。单据明细增加已批准列，后续侧栏复用；原历史报告和私有业务标识保护。
- 用户确认、旧来源哈希与技术边界见tasks/active/evidence/material-source-integration/num-dyc-confirmed-scope-2026-10-15.md；代码excess-warehouse.ts、projection.ts及合成负向回归。工程/远端/真实激活/人工验收分别记录，不扩大任何操作授权。


### D-132 旧Source成果与订单身份/商业/历史归属受控整合

- 日期2026-10-15；Active，实施已批准D-121 Gate5，不扩大真实来源、写入、窗口或部署授权。
- 合并保留D113–120与D121–131：单位人工确认仍私有且限定源/账号/具体SO/完整证据，不因有效归属自动迁移确认；数量0颜色保留来源null及待确认语义，物料unknown不变0。
- 列表/详情物料读取按请求在同一只读RR事务捕获权限、有效归属、来源run及快照上下文；批量不跨run、不回退历史epoch。新请求重验数据库权限。合同业务类型决定是否读取来源，不能用原始创建入口漏掉已归一有效合同；历史别名不展示当前物料提醒。
- 顶部退出沿用用户批准菜单，额外复用报价未保存弹窗与准备未确认请求保护。退出失败保留内存草稿/会话，不静默丢弃。旧共享Order CCT写价和经销报价直接SO不恢复。
- 两支发布证据保留：当前G1–G4线性链保持；Source21da完整manifest归档，非决策冻结工程报告以原日期/hash加入清单；DECISION统一以后续前向版本记录，不将两条决策历史伪造成线性祖先或覆盖旧PNG。守卫同时保留完整链、唯一叶、Git祖先与全部负向用例。
- 代码：server/ainuoke-source/reader.ts、read-service.ts、order-alerts.ts、AppShell/QuoteEditor及相关回归；本地工程与最终精确提交验收分开，范围见tasks/active/material-progress-integration.md。没有真实采集/迁移/部署/合并。

### D-131 共用物料Normalizer以完整元组校验短哈希身份

- 日期2026-10-15；Active，落实来源身份可信及不错误汇总要求，不改变已批准业务规则或ID。
- 32位短哈希仅作索引，同批相同ID须有相同结构化规范身份元组；需求/四类事件/Raw任一碰撞阻断整个Preview。真实重复来源继续归并，356两来源一采购事件、115.50理论与118实际独立。静态错误不含业务字段。
- Excel/API共用入口实施，Server只读继续复用既有incomplete清空保护；不重写历史ID、Browser namespace/schema、单位或正式计算。不将合成碰撞推定为真实异常根因；跨批与artifact hash仍另行评估。
- 代码及验证：material-normalization-pipeline.ts、material-identity-collision.test.mjs，16项定向及根840通过；完整类型/Server编译/lint通过。未真实读写、部署或合并。完整边界与原红测证据见tasks/active/material-identity-collision-guard.md。
### D-130 翻单准备现有页面接线与未核实请求恢复

- 日期2026-10-15；Superseded by D-144，落实已批准D121/D129，不改变合同唯一创建、加工批次或商业版本规则。
- 既有Foundation准备弹窗可显式选择未确认经销Quote/Revision/PriceVersion；可信合同SO认领后由owner/admin选择准备补血统。准备需求和合同数量可不同，拟报价不采用CCT或金额。缺拟用依据、撤权不可见、来源删除/变更分别提示。
- 未核实创建/采用先写入独立tab-scoped Server命令缓存；不读写Browser账本/Seed/IndexedDB。刷新仅恢复原请求，人工GET回执核对或精确重试，不自动POST、不换requestId覆盖；损坏/未来缓存保留。缓存边界与关闭标签页限制见DATA_LIFECYCLE，不把sessionStorage称长期业务存储。
- 明确稍后核对可保留请求再离开，未知结果直接关窗阻断；成功回执不代表当前血统，重新读取当前状态。只释放精确本人请求，不全局清缓存。服务端依旧fresh权限、CAS、唯一receipt和原子审计，缓存不是身份授权。
- 实际浏览器暴露多个相邻详情组件共用同key，状态变化时重复挂载卡片/弹窗；按语义前缀独立key修复，并断言始终一份认领卡片。不是布局改版。
- 新只读v2准备页/本人创建回执/允许的报价名称投影与条件搜索；Source CI加入客户端和合成浏览器命令。工程结果独立冻结于阶段报告，不声明远端CI、人工验收或真实部署通过。
- 代码：preparation-client/outbox、PreparationQuotePicker/AdoptionDialog、ServerOrderPreparationCard、preparation-adoption.ts和order-preparation-ui.integration.test.mjs。不新增SQL、不操作真实账号/DB/Source、宁波或18443/18444，不自动合并。

### D-129 翻单准备关联与合同后采用、可信加工身份读取

- 日期2026-10-15；Superseded by D-144，落实D121已批准的准备、血统与商业独立规则；目前后端候选，未真实激活。
- 0023前向新增拟报价精确上下文、不可变采用receipt和profile当前准备引用；没有SO创建、数量/交期、Source或价格写入，没有旧准备/类型回填。未确认Quote可作意向，后续金额必须独立显式采用。手工血统修订清当前准备指向，旧采用历史不删。
- 工程选择：准备是参考意向、不是客户下单批次。不同可信合同SO可显式参考同一准备/Quote，不做全局去重；同SO当前重复采用及请求重试有独立处理，仍保持一可信合同一有效SO。
- owner/CAS/fresh角色/血统锁、防环与原子审计复用；新引用进入归一逐行hash及普通SQLfence/alias/pause保护。旧proof不自动改hash或重签。当前报价上下文失效只显示提示，不静默覆盖实际价格。
- 实际红测发现processing标签无合法消费也能通过商业preview，identity facade现与列表同用可信consumed批次/精确来源语义；历史未证实类型保持unclassified且原字段/价格保留。不是把DeliveryPlan冒称生产模块或自动历史修复。
- Source CI补上有效归属/受控执行/暂停/历史来源/复核及准备采用测试；权限contents:read、Hosted合成测试、无部署/凭据入口不变。具体代码server/sales-orders/preparation-adoption.ts、preparation-source.ts、identity-service.ts与0023；回归order-preparation-adoption.integration.test.ts。UI与远端交付另行收口。

### D-128 Gate4 发布复核方案、当前权限与相关血统指纹

- 2026-10-19 状态：Partially Superseded by D-144。岗位复核公开写入口退役；既有证明、历史读取、权限与覆盖证据保护保留，下文不是重新开放入口的依据。

- 日期2026-10-15；原批准范围：落实D121已批准独立复核/历史保护，不改变正式创建路径、数量、货币或实际操作授权。
- 复用0019不可变proof，管理员内容键幂等发布并事务审计；可信生产/财务岗位读取待办、精确方案/当前签名状态及历史分页。默认未配置真实Adapter/permit，发布和状态查询不授权执行。
- 全库身份/血统hash会错误使无关新SO触发全员重签，改为拟root可达引用链、缺失叶边及相关身份epoch；相关变化/循环与所有目标完整引用/外部冻结数据仍守卫。原hash/proof不改，新指纹须新复核。
- Fresh role/order.view/授权tuple保护；财务复核说明沿用金额字段权限，作者身份不绕过撤权。NaN不能绕过冻结来源或一小时许可。旧成功发布可回历史receipt，失效状态独立校验。
- 代码normalization-review-access/workspace、execution-service/full-evidence/coverage及app；21合成工作区、30执行/45归属及[模块边界](features/ORDER_NORMALIZATION_REVIEW.md)。UI还未接线，未远端交付/真实迁移/归一/部署。


### D-127 Gate4 历史来源原身份与采集上下文

- 日期2026-10-15；Active；落实D121已批准的原身份、来源绑定及历史流水保护，不改变单位/数量/创建路径或真实操作授权。
- 历史material快照按原sales_order_id/run_id查询，不自动改向当前root或相加；提供当前归属仅供导航。历史投影保留数量/事件，但不作当年或当前齐套判断。
- 未发布0022为新采集保存完整scope/source_link/order version；旧NULL上下文保持未知、不用当前事实回填。已知来源合同绑定/镜像身份不可删除重写，当前非身份观察仍可更新。
- Server session/fresh权限、固定profile及readonly事务、字节/分页/hash/epoch/合同身份校验；默认未接通关闭，不网络取数/接触凭据或CCT，不扩大真实Source范围。
- 代码证据0022、server/ainuoke-source/history.ts及service/reader/app/index；17项定向/45项归属合成回归。[模块边界](features/ORDER_SOURCE_HISTORY.md)。浏览器历史UI/整个G4及真实验收仍待，不能把本阶段当作完成归一上线。


### D-126 Gate4 新命令暂停与兼容回退

- 日期2026-10-15；Active，落实D121已批准回退边界，不扩大真实写入授权。
- 0021单行DB控制及不可变模式历史，暂停新SO、价格采用/当前头、归一/纠正和旧订单CCT写入。模式变化CAS/原因/数据库actor，持行锁排空已有事务；不移动任何业务历史。
- 当前进程enabled/frozen配置只能收紧，HTTP不提供控制写入。readonly/准备及既有来源刷新仍可用；首次绑定/新增需要新SO时被DB统一阻断。不是全库只读，Browser/legacy及外部writer不由它假称覆盖。
- 原main Server实际编译/启动校验拒绝新schema，不能直接回退旧镜像；支持使用已验证兼容的新schema候选关闭新命令，真实暂停/重开/切流/恢复仍须具体授权。没有实际改环境变量、账户、DB或部署。
- 代码：0021_order_command_control.sql、command-control.ts、server config/index/app；18项控制/原Server演练及[模块边界](features/ORDER_COMMAND_CONTROL.md)。旧Docker/Browser及真实恢复不冒称通过，历史Source/UI与整个G4仍待。

### D-125 Gate4 有效归属与普通SQL写入保护

- 2026-10-19 状态：Partially Superseded by D-144。归一不再是公开业务操作；有效归属解析、SQL 防绕过、不可变身份/流水保护继续保留，不执行真实归一。

- 日期2026-10-15；原批准范围：落实已批准D-121归一/历史保护计划，不扩大真实操作授权。
- 0018保留原UUID/绑定/流水，0019完整有界证据及独立复核，默认执行关闭；0020在已声明Server表增加普通DML防绕过。来源事实仍写不可变原owner，当前快照按有效根和精确generation发布；不搬移或加总旧计划/价格/流水。
- 新订单商业/执行不能写历史别名；参考记录可以保留历史身份。加工批次身份不能与合同归一，后补可信绑定也必须维护合同唯一。过期RR快照用事务write epoch阻断，数据库约束不能证明所有旧镜像功能兼容。
- Source证据不可改删，旧null scope/epoch历史保留，新发布不冒称旧快照当前。此条记录时点运行态关闭策略仍待，后续本地实现见D126；历史Source/UI、真实外部覆盖、恢复演练及具体授权仍待，整个Gate4不提前标完成。
- 代码/测试：0018–0020、effective-attribution.ts、normalization-execution-service.ts、effective-attribution-write-guards.integration.test.ts；[当前阶段](tasks/active/order-effective-attribution.md)。只在独立工作树/一次性合成PG验收，未PR交付、合并、部署或真实迁移。

### D-124 Gate4 历史订单复核案件与覆盖证据

- 2026-10-19 状态：Partially Superseded by D-144。公开归一案件/复核写入口退役；未知外部流水不推断无流水、原历史保留和内部防护继续，下文交互仅作历史。

- 日期2026-10-14；原批准范围：落实D121批准计划的预览/案件阶段，不扩大真实操作授权。
- 来源观察、交付计划和商业版本不等于生产执行；无法覆盖Browser/外部生产或财务时维持unknown，禁止以Server无行推导“无流水”。有限引用摘要不是归一执行令牌。
- 规范化SO对唯一案件、不可改写事件、fresh受信管理员权限、请求幂等/CAS和事务审计；撤回/重开保留历史，不改订单有效归属、创建身份或执行记录。
- 复用现有订单中心Foundation管理员弹窗；保存结果不确定保留原请求，证据变化要求重新预览。不新增生产route或实际归一按钮。
- 证据：0017_order_normalization_cases.sql、normalization-preview.ts、normalization-case-service.ts、normalization-case-dialog.tsx及[模块边界](features/ORDER_NORMALIZATION.md)。36定向/5浏览器为本地合成验证；完整Gate/远端/人工验收另行记录。此条证据为预览交付时点；后续有效归属/受控执行进展见D-125，不承诺整个Gate4完成。


### D-123 Gate3 加工下单批次与双入口共用消费

- 日期2026-10-14；Active，落实已批准D-121，不扩大真实写入授权。
- 一次客户下单使用稳定批次身份；同报价/同PO可有多次合法下单。相似性仅提示，不能替代批次唯一消费。0016为前向增量，真实迁移未执行。
- 登记/确认/取消与消费独立授权，fresh DB grants及基础订单/报价/工价查看共同保护。每批独立事务，SO、processing身份、不可变商业采用、消费与审计原子提交；重试/双入口/并发不能重复建SO。
- 订单中心导入及报价中心推送共用弹窗/API；参考订单搜索仅建立血统；当前版本名称不是历史价格快照。终态不能回改，未消费内容改变采用取消后另登记，旧记录保留。
- 来源类型/精确版本变化阻断未消费批次，已消费记录仍返回原SO。工价零与未确认严格区分，不伪造艾诺科合同或流水。
- 代码：0016_processing_order_batches.sql、processing-batch-service.ts、processing-batch-dialog.tsx；验证及限制：[Gate3证据](tasks/active/evidence/processing-batches/gate3-results.md)。未合并、未部署、未人工验收；G4历史归一/G5来源页面仍独立。


### D-122 Gate2 独立订单商业版本与基础来源读取边界

- 日期2026-10-14；Active，落实用户批准D-121 Gate2，不扩大真实写入授权。
- 报价CCT是确认来源；订单当前价仅来自明确采用的不可变版本。旧Order CCT写接口拒绝，未采用不回退共享价；D-084/D-087共享当前价在订单读取部分由本项替代，报价确认与权限保护保留。
- 采用精确Quote/Revision/PriceVersion及来源版本指纹，记录来源确认时间与采用时间。每单CAS、请求幂等、金额权限与审计原子提交；修改报价或另一订单不覆盖已采用值。
- 用户批准计划中的差异预览/显式采用界面，复用Foundation；路径范围见release/ui-changes/order-commercial-versions.json。合成浏览器通过不等于人工验收。
- 基础来源创建/刷新不依赖认领侧表，冻结旧工具不暗中扩大迁移；正式列表/详情继续展示认领。此修复必须回到Gate1独立交付基线。
- 证据：0015_order_commercial_versions.sql、server/sales-orders/commercial-version-service.ts、commercial-source.ts、commercial-legacy-preview.ts、server-order-commercial-card.tsx。当前仅本地工程，最终发布门禁/全回归仍以CURRENT_STATE记录为准。
- 真正Server关账及历史归一另行Gate，不宣称已有完整冻结接线；真实历史价格回填另行批准。

### D-121 订单创建身份与商业依据分离（已批准，分Gate实施）

- 日期：2026-10-14；状态：Partially Superseded by D-144。合同/加工创建身份和历史保护继续；认领、转交与合同前准备已退役。
- 用户明确执行修订版最终计划。合同类SO仅可信合同接纳；加工类按稳定下单批次，两个入口共同幂等；同报价多次真实下单合法。
- 保留不可变创建历史、来源唯一约束和执行流水。新增侧表认领、独立血统与翻单准备；准备不能承载正式执行。
- 替代旧未批准经销报价直接建SO方案；D-084/D-087及后续金额权限中共享CCT的订单读取策略由Gate2替换，权限保护继续有效。Gate1代码仍未实现该替换，不提前宣称价格隔离。
- 用户批准现有订单页新增认领、转交、血统与准备操作及列表待认领状态，复用Foundation；不授权其他页面重设计、真实迁移或部署。
- 代码证据：0014_order_identity.sql、server/sales-orders/identity-service.ts、server/app.ts、server-order-identity-card.tsx。13项领域/HTTP回归及七角色权限验证是当前工程证据；浏览器5项/隔离升级已验证，最终门禁待收口。
- 完整规则、后续G2–G5及安全边界：[订单身份计划](tasks/active/order-identity-program.md)。旧工作树/旧决策证据保留，真实历史分类及归一另行批准。

### D-120 隔离四单两小时有界采集
- 日期：2026-10-14；状态：Active。用户明确授权现有隔离四单每10分钟一次、2小时后停止。固定四单、原独立目标，最多12次，无自动续期/扩单/新增绑定；失败停止，保留数据。此授权不涉及宁波/18443/18444、正式账号、main合并或部署。
- D119首绑/原两轮历史记录保留，新窗口单独绑定目标/时间/操作工具身份；到期停止采集，应用仍可访问，快照正常过期。证据[scripts/isolated-source-window.mjs](../scripts/isolated-source-window.mjs)、[窗口结果](tasks/active/ainuoke-bounded-window-2026-10-14.md)。

### D-119 显式小范围首次绑定
- 日期：2026-10-14；状态：Active；用户要求继续实施小范围首绑，真实写入/激活前具体范围确认。
- 完整当前账号可见Discovery保留，只抓显式1–25个合同的颜色；复用既有selected mapper及首绑事务，独立hash域绑定所选范围，空账本/精确重试不变。不得截断Discovery、借受控新增绕过首绑或扩大重试范围。
- 不自动启动scheduler；首次写入与两轮真实刷新仍需隔离目标授权。代码server/ainuoke-source/binding.ts、cli.ts；[工程证据和待授权清单](tasks/active/ainuoke-selected-first-binding-2026-10-14.md)。

### D-118 需求级人工单位与采购责任确认
- 日期：2026-10-14；状态：Active；依据用户对限定单位/两次采购/工厂自购的明确回执及继续推进要求。
- 复用原始6087050 Adapter/Pipeline，人工事实与来源原值分开。确认须匹配合同、需求及来源单位/身份/采购范围，记录确认人/时间/引用；来源变化失配不应用。缺单位不默认个；只支持经确认的1:1语义，不增加换算公式。
- 两笔采购事件保持独立，理论数量不加倍；该批单位等价不证明尺寸错误首批可用于生产，齐套仍待可用性确认。工厂自购需求/来源自购原值/流水保留，只从国贸跟进范围排除，不虚构到料或采购0。
- 当前是只读候选和默认关闭的可信注入端口，无真实确认持久化或激活，无HTTP确认写接口。代码features/ainuoke-material-progress/confirmed-facts.ts、projection.ts、server/ainuoke-source/reader.ts；证据见[tasks/active/material-confirmations-2026-10-14.md](tasks/active/material-confirmations-2026-10-14.md)。

### D-117 待定颜色记0与订单异常列
- 日期：2026-10-14；状态：Active；用户明确要求颜色数量未定时设置0，订单列表新增异常小框“数量0”“单位为空”等，并提供示意图。[批准与工程范围](tasks/active/order-list-alerts-2026-10-14.md)。
- 替代D-116中“具名空数量在织序保持null”的条款：仅当具名颜色SizeNum和所有SizeN均空，织序投影/新首绑颜色量为0；原始Snapshot及sourceQuantity:null保留，quantityPendingConfirmation:true记录暂定语义。不把负数、非法值或已有分码的空总数变0；无名全空仍排除，物料未知数量规则不变。
- 异常列为明确批准的局部UI新增，不改其他列/导航/布局策略。标签可扩展，但只能展示已有可信判定；当前数量0/单位为空/单位冲突/来源过期/来源未就绪。不把失效来源显示为无异常，不泄露物料详情或商业金额。
- 不授权真实数据库写入/回填、Source首绑或持续激活、部署或合并。工程证据为纯Adapter、一次性数据库/HTTP、隔离Chromium和旧私有报告离线重放；旧订单颜色不会被调度自动改写。

### D-116 重复有效采购与空颜色占位规则
- 日期：2026-10-14；状态：Active；用户明确确认。曾因客户首次提供的标签尺寸不正确再次采购，两笔采购均有效且均已付款；不能把不同采购单仅因物料/数量相同而去重、作废或抵销。真实单号只在本机受保护核对清单保留。
- 用户随后确认这批标签中“只/个”严格1:1；此结论仅适用于私有核对清单限定的物料与批次，不是全物料别名。正式受控映射尚未接入，现有逐需求冲突保护保持，下一候选须同时保留原始单位、原始事件及确认范围。不得据已付款推断首批物料仍适合生产，不把理论用量加倍。
- 用户规则：有颜色名称的行必须保留，即使数量为空；颜色和数量均空的占位行可从实际订单颜色中排除。实现保守检查 CnColor、SizeNum 及所有 SizeN 均为空（非零、非非法值），仅排除投影，保留全部原始行/数量/身份和排除原因。纯空占位重复身份不再错误阻断；有真实颜色的身份冲突仍阻断。
- 历史条款（具名空数量保持null）已由D-117用户新决定替代；本条重复采购、原始来源保护、单位范围与纯空占位规则仍Active。旧时点的阻塞和验证事实保留在Git证据中。
- 代码及负向验证：6087105 Adapter、`tests/ainuoke-garment-color-size-source.test.mjs`、`tests/ainuoke-material-progress.test.mjs`、`server/integration/ainuoke-continuous.test.ts`。不授权真实数据写入、Source首绑/持续激活、UI改版或部署。
### D-114 采购双数量事实与持久隔离本机演示
- 日期：2026-10-13；状态：Active。接续用户本轮任务书。采购合同实际执行数量与理论用量是两个不同业务事实；差异不是自动冲突、错误、超采或浪费。没有完整采购目标契约前，不全局替换TotalNum/requiredQuantity，也不改正式齐套与去重公式。
- 已确认三个用户样本的理论与实际采购均正确，356两来源行仍归并一事件。最小定向原始验证证明这些样本的 `Num*(1+Lost/100)*StyleNum` 对应用户确认理论；此样本不授权把全量TotalNum都叫理论，或把全量Num字段语义声明已人工确认。新增只读来源测算明确unverified/observation-only，缺失、不一致或单位不可信时不作跨口径差值。业务主数量和四流独立保留。
- 用户已授权Codex自行用本机受限CredentialFile执行必要的固定报表只读诊断，凭据仅由短命进程消费，不进模型/argv/env/报告/Git。成功全量证据不重复读取。原始问题字段与真实标识只入受保护ignored私有明细；公开仅匿名结论。
- 用户本轮授权：先验证实际本机daemon、资源不存在、归属、镜像/源码与数据库身份，再新建独立Docker project/DB/network/持久volume，使用合成或明确获准脱敏fixture运行真实Server/P6。停止保留卷，不使用两小时自动删除。未授权任何现有业务库/真实账号变更、真实Source激活/持续采集、宁波/18443/18444部署或自动合并。
- D113的原无DB预检阶段及历史执行边界保留；本条仅更新后续有限诊断与新隔离fixture演示授权。真实持续展示、人工业务验收与宁波晋升仍单独记录。证据见[质量与数量Gate](tasks/active/evidence/ainuoke-live-demo-readiness/quality-and-quantity-gate-2026-10-13.md)。


### D-113 本机真实演示先完整无数据库预检
- 日期：2026-10-13；状态：Active。用户授权合并#107，随后“继续”接续本机真实Source演示准备；原UI/真实账号/织序业务DB/部署/新PR不自动合并边界保持。此项不授权初始化任何真实或演示数据库。
- AI工程选择：复用既有bindings及material collector、正式Bootstrap Preview和Material Projection，完整读取当前账号全部可见合同的颜色及四流；两个worker各沿用600秒/100000行/32MiB与10分钟freshness，不按状态排除或抽样、不中途缩小首绑范围。前后及跨阶段Discovery事实不一致、超预算、漏页/合同失败关闭；缺颜色按enrichment保留，未知数量/单位不填零或“个”。
- 真实读取由用户在私密终端执行；凭据经匿名stdin，不进入Codex上下文、argv/env/DB/Git/报告。可由用户自己选择严格权限的本机两行凭据文件，助手不提取密码；宽权限拒绝，不修改原文件。Windows报告使用当前用户/SYSTEM DACL及ignored目录，Linux保护沿用owner-only；不需SeSecurityPrivilege/SACL修改。
- 完整只读收据只证明读取/映射技术范围，不授权操作人或激活Source，不声明演示就绪。新本机目标检查仅生成plan，不创建容器/DB；实际镜像/端口/资源归属需执行前核实并另行取得具体目标授权。后续停止保留数据，不将合成脚本两小时自动删除用于真实验收。
- 推荐首轮演示在明确授权的独立本机账本完整首绑/持久快照与2–3次刷新、3–5代表订单核对之后；24小时/故障重启/备份/六角色与受控新增作为宁波晋升前AI建议，不要求填完全部Excel或实现生产/关账。代码/测试/限制见[本轮任务](tasks/active/ainuoke-live-demo-readiness.md)、`server/ainuoke-source/live-preflight.ts`/`demo-plan.ts`、`scripts/ainuoke-live-preflight.ps1`。

### D-112 首轮上线前受控接纳新增艾诺科合同
- 日期：2026-10-13；状态：Active。用户决定首轮上线前支持受控新增合同。
- main `064e3afaf7d08b3cb62907d4402f97d9c292f1e5` 已按用户授权合并PR107（head `31b5f28862d032fc954b3f831888005f14060a1c` 三项CI成功）。调度只刷新已绑定四流，不自动建单或更新主信息/颜色；已合并工程提供完整Discovery差异、显式选择1–25合同、只读预览、来源重取、事务内幂等接纳与可信审计。精确重试核对已存镜像；来源/接纳互斥与权限重验。尚未真实激活或部署。
- 来源缺失、身份漂移或权限变化阻止接纳，绝不硬删旧订单；既有订单主信息/颜色自动刷新仍是后续独立范围。代码/负向测试与执行边界见 [D-112 工程任务](tasks/active/ainuoke-controlled-new-contracts.md)。
- 此决定不授权真实 DB 写入、来源持续激活或部署。[原决定证据](tasks/active/evidence/ainuoke-targeted-diagnostic/pr104-merge-reconcile-2026-10-13.md)。

### D-111 6087050 QtyUnit 只读逐需求单位映射
- 日期：2026-10-13；状态：Active。用户转述 IT 确认 `QtyUnit` 是每条物料需求的计量单位，同时约束 `TotalNum`、`cgnum` 以及该需求下入库、物料出运、出库数量；用户在艾诺科界面人工核对了目标三行编码。此确认是用户提供的业务证据，不冒称 IT 原始书面回执或全量合同抽样。
- 已核实的私有 6087050 定向报告中，目标三需求四来源行的原始 QtyUnit 均为“个”，三组物料身份/数量与界面核对一致，356 的两来源行仍只是一笔采购事件。公开仅保留脱敏计数与报告 SHA，见[单位确认](tasks/active/evidence/ainuoke-targeted-diagnostic/qtyunit-confirmed-2026-10-13.md)。
- 工程选择：API Adapter 映射 `quantityUnit <- QtyUnit`，只读投影按 demand 检查所有来源行；一致非空才展示单位，空白保持未知，冲突停止该需求的投影数量汇总及状态判定并报告。不同 child Demand 不跨单位求和，不从规格推断，也不改变 `TotalNum`、`cgnum`、理论用量、事件去重或正式齐套公式。历史 Excel 单位列仍无可信映射。
- 证据：`features/style-progress/source/ainuoke-material-api-adapter.ts`、`features/ainuoke-material-progress/projection.ts`、`tests/ainuoke-material-progress.test.mjs`。PR106已按用户授权合并为main `957fe1a6eedfd6a92020ef2cf82d710a4162cda0`；不等于真实Source激活、正式持久化单位模型或宁波部署。


### D-110 全合同只读核对与四流代表合同验证
- 日期：2026-10-13；状态：Active；用户明确授权合并PR103，并继续全合同只读核对及采购、入库、出运、出库的代表订单验证；保持UI，不修改真实账号/数据库，不部署，凭据私下输入。
- PR103已在精确head `1de3078dfd0bcb540d87f792f0b43273f294a615` 三项CI成功后，于2026-10-13T00:02:33Z合并为 `8b3f3d811d05182ea1a7f3214eae9d530056fa04`。不把合并视为环境更新。
- 接续D109永久HTTP决定；新增独立显式只读audit，完整读取当前账号可见6086103前后两遍，不按合同状态过滤，核对分页/唯一身份/前后一致。账号可见全集不等于证明账号拥有上游全公司权限。
- AI实施选择：按合同号排序均匀选最多80合同，完整读取其6087050分页，再复用现有页面纯投影，为四流各找最多3个有正数量、日期与单据号的代表合同；80与3是本轮验证预算，不是业务规则或上线验收承诺。不能将抽样说成全部合同物料全量核对。
- 独立audit限900秒来源读取、2000报告请求、100000行/32MiB，原首页probe仍90秒。无DB/HTTP监听/绑定/调度，未知数量不当零，单位未映射不跨物料加总。真实单号与明细仅写本机ignored私有报告；Git证据仅脱敏计数。密码不保存、不传聊天或argv/env。
- 工程/真实回执/不足项见[本轮任务](tasks/active/ainuoke-readonly-validation.md)。新PR不自动合并；首次绑定、持续写入和部署仍另需具体授权。

### D-109 永久接受现有艾诺科 HTTP 传输风险
- 2026-10-13后续：PR103已获明确授权并合并，D110允许更广的独立只读audit；下方90秒/三首页是原probe边界，HTTP永久接受与账号/DB/部署保护保持。
- 用户决定日期：2026-10-12；核实/工程更新：2026-10-13；状态：Active。
- 用户原话：“我永远接受 HTTP 接入的风险，直接推进。同时修复 PR #98 的冲突、过时方案和失效链接，CI 通过后合并。保持现有 UI，不修改真实账号或数据库，不部署。”
- 对已确认来源 `http://61.164.81.194:9043` 的 HTTP 风险接受长期有效，不设置到期时间，不为同一地址反复要求确认。只替代 D105/D108 的该来源 HTTPS/安全隧道强制前置；原订单、权限、UI、数据库和部署边界保留。
- 工程配置使用 `transportPolicy=user-approved-http-d109`，Node 与 Python 独立校验原地址/端口；不全局接受任意公网 HTTP，不改变 TLS 校验、禁止重定向及固定只读报表范围。输出如实标明 `user-approved-plaintext-http`。
- 增加本机私密终端输入：密码隐藏、不保存、不传 argv/env/聊天，匿名 stdin 交短命 worker；不读取旧 Windows 凭据。Linux 持久操作配置仍是仓库外私密文件。探测最多一次登录及三固定报表首页，90秒总限，不连接织序 DB。
- 2026-10-13 用户回传只读探测结果：认证成功；6086103 首页50/总数558，首个可见合同6087105为5/5、6087050为0/0。此为用户执行回传证据，不是助手独立重跑；不证明全部558条覆盖或全部合同物料为空，不代表 Source 激活/持续运行/人工业务验收。
- PR98 已在当前三项 CI 成功后按授权合并；本 HTTP 工程 PR 不自动合并。代码证据：`server/ainuoke-source/collector.ts`、`readiness.ts`、`tools/ainuoke-bridge/ainuoke_bridge/server_source.py`、`scripts/ainuoke-readonly-probe.ps1`；[任务与证据](tasks/active/ainuoke-approved-http.md)。

### D-108 真实来源接入先做无数据库只读探测
- 2026-10-13部分 Superseded：下方历史传输前置仅对现有艾诺科地址由 D109 替代；不连接 DB、首页范围及非激活边界仍 Active。
- 日期：2026-10-12；状态：Active。用户接受统一本机合成演示并明确授权合并 PR100、开始真实艾诺科接入；PR100 于 2026-10-12T14:57:34Z 合并为 `21fbe3b1a7a5968253f923bc904ea067315f00cd`。这不是实际来源、真实账号或上线验收。
- 用户确认仍用原公网 HTTP 地址，其他通道待查；不推断这是放宽 D105 传输规则的授权。现有禁止真实账号/数据库修改、部署及自动合并新 PR 继续有效。
- 工程决定：新增独立 `source:ainuoke:readiness`，先校验私密文件/账号目标，再显式一次登录及固定三报表首页读取；不接业务 DB，不绑定、不持续采集、不激活 Source。零 Discovery 时不声称颜色/物料已核实，不输出原始行或凭据。
- 来源安全传输沿用 D105：HTTPS 或已独立证明端到端保护的字面量 loopback；SSH 到宁波后再访问公网 HTTP 不构成保护。未知通道时继续合成工程，真实凭据探测保持未执行。
- 证据：`server/ainuoke-source/readiness.ts`、固定 Python `probe`、`server/integration/ainuoke-readiness*.test.ts`、[真实接入任务](tasks/active/ainuoke-live-readiness.md)。D106 首绑/调度边界及 D107 登录设计保持。

### D-107 正式 /login 与范围限定的动画登录页
- 日期：2026-10-12；状态：Active；用户决定。
- 用户原话：“要有正式的一个页面，然后正确的路由杠 log in 使用 animatd - login……我希望我的登录页有趣一点。”
- 授权仅覆盖正式登录入口：独立 /login、现有可信 session、安全回到原页面、动画/响应式/可访问性。其余页面继续 D-099/D-102/P6；没有全站重设计、真实账号/数据库/部署授权。
- 用户随后指定 katavii/animated-login（https://github.com/katavii/animated-login；参考 SHA 62f0b80c7694c3dfe07b39c7a85bdd832ff4bb15）；对齐蓝色分栏和四角色互动，以原生 CSS/React 独立实现。2026-10-12 用户随后确认“登录页可以”，批准 PR101 合并；此项只验收登录视觉，不等于订单/物料或真实上线验收。
- 保留 Browser/legacy 与 local-single-user authority，不替换后端、不扩张生产业务路由；凭据仍只经现有 API。
- 代码证据：app/login/page.tsx、app/login/login.css、features/server-auth/components/animated-login-page.tsx、login-route.ts、features/quote-center/components/quote-server-boundary.tsx；回归 server/integration/animated-login-ui.integration.test.mjs。
- PR101 已合并至 3456fe5fc6e213c2e896e4e6a509e28751f1798c；用户授权将 PR100 整合至同一本机合成演示，保留 D-106。当时 PR100 未获合并授权；后续明确验收/合并由 D108 记录，无真实账号/数据库/部署操作。

### D-106 首次订单绑定、持续采集与原P6页面接线
- 日期：2026-10-12；状态：Active。用户明确要求“合并 PR #99，然后从最新 main 建独立 worktree，继续做首次订单绑定、持续调度和现有页面接线。保持现有 UI，先用合成数据测试，完成后提交 PR 并复审。暂不修改真实账号、数据库或部署，不自动合并新的 PR”。
- 本条接续D105首次绑定/调度开发Gate；D105宁波持续展示后上线、D104来源全团队可见、D103织序金额权限不变。首绑复用现有订单/Source Link/6087105，不引入库存账本。
- 受控首次空订单账本绑定：fresh完整Discovery+颜色→预览→目标/previewHash明确确认→fresh核对→整批事务/权限/审计。相同首绑凭证才能幂等重试；旧账本、部分集合、换账号不自动接管。来源缺颜色不等于订单不存在。
- scheduler显式启动，只更新已绑定订单的物料来源快照；错误凭据/授权撤销停止，网络错误有界退避。首绑后新增合同、现有主镜像/颜色刷新仍需后续独立范围，不能冒称自动全生命周期。
- UI接线只复用P6列表/执行详情/物料Control Tower，默认disabled候选开关，保留CSS/列宽/布局/断点；既有入口可用性随能力改变，未支持页面disabled。用户授权功能接线，不授权重新设计。
- 默认API启动不采集；无真实凭据/迁移/账号/部署/人工验收。本机临时合成演示不属于真实上线。
- 证据：server/ainuoke-source/binding.ts、scheduler.ts、cli.ts；server/integration/ainuoke-continuous*、ainuoke-binding*、order-read-capability.test.ts；[功能](features/AINUOKE_SERVER_SOURCE.md)、[任务](tasks/active/ainuoke-continuous-material-display.md)。


### D-105 宁波上线以前持续展示艾诺科订单物料来源

- 2026-10-13部分 Superseded：下方“只允许HTTPS/安全loopback”及“凭据仅Linux文件”的约束，对现有来源按D109接受HTTP并允许不落盘的私密终端探测；其余业务和发布规则保持。
- 2026-10-12后续工程范围由D106接续：首次绑定/调度/页面接线开发已获授权；下方“无scheduler”等为PR99阶段实现记录，真实激活仍未授权。

- 日期：2026-10-12；状态：Active。用户明确批准 feat/ainuoke-server-source、独立worktree、合成测试/PR/复审；禁止真实账号/DB/部署/自动合并。
- 发布决定：报价当前暂时OK；宁波Ubuntu在艾诺科采购、入库、物料出运和出库持续按订单展示后再上线。暂不做独立库存台账；不将生产/关账全部Server化追加为首版前置。
- 仅更新D-098的宁波发布时序，以及D-096“不自动同步艾诺科补数据”的未来开发范围：允许受控Server来源采集与只读展示开发。旧账本不导入、数据不删除、独立DB/volume、明确运维授权仍有效。本阶段不自动创建或修改正式订单；首次绑定与调度留待独立Gate。
- 来源沿用D-073唯一算法与固定catalog，不调用D-074 Browser commitImport，不覆盖手工Effective/ExpectedArrival。独立来源快照不是另一套业务库存账本。首次上线六角色同见已授权Source与采购价，D-103织序金额规则不变。
- 凭据仅未来Linux私密普通文件/执行用户权限，不进聊天/Git/业务DB；原Windows Credential Manager不变。只允许HTTPS或已验证安全通道loopback，不放宽旧公网HTTP。首轮本人账号“全部合同”的用户陈述须真实核实。
- 实现：server/ainuoke-source、0012来源三表、固定Python worker、既有Material DTO；默认disabled、原子发布、过期/失败关闭。无scheduler、无生产路由开放；候选合成PASS不等于真实Source/持续运行/人工验收或部署。
- UI保持D-099/102/P6。本轮上线参数（建议5分钟/30分钟/24小时）为AI建议，待真实速率与业务验收确认，非用户已确认承诺。
- 证据：[功能](features/AINUOKE_SERVER_SOURCE.md)、[任务与复审](tasks/active/ainuoke-server-source.md)、server/integration/ainuoke-server-source*。

### D-104 宁波首批六角色与可信账号管理

- 日期：2026-10-12；状态：Partially Superseded by D-146（固定预设及旧管理交互限制）。来源：用户批准“先用合成账号完成六角色测试…保持现有UI…不修改真实账号、数据库或部署…不自动合并”。真实账号以后用户自行创建。
- 六角色：系统管理员、管理者、报价经理、物控经理、生产经理、财务经理。登录团队可见已授权采集的艾诺科订单/物料/来源采购价；织序金额沿用D-103独立保护。首轮来源使用用户本人账号，覆盖全部合同是用户陈述，未实测；不保存真实凭据。
- 接受建议后的矩阵：管理者/财务只读金额+导出审计；报价经理报价/金额/主资料；物控无织序金额；生产只有工价查看，不授成本/售价。精确keys见server/auth/team-roles.ts。未接Source/Order/Production/Closing不因权限键存在而上线。
- 复用session/RBAC/表/审计/密码基础；设置页/API只允许可信授权管理。缺失预设由显式写入安装，已有差异fail closed，不自动提权旧账号。CAS、自锁/最后管理员保护、修改撤销会话，无匿名注册或硬删除。
- UI只做授权功能接线，保留MasterDetail/Modal/CSS/断点；Server allowlist只加user-permissions设置页，不开订单/物料/排产/关账生产路由。D-099/102/P6保持。
- D-103“角色管理尚未实施”的工程状态由本条更新，金额规则不废止。无新migration或真实账号/DB/部署。合成测试不等于人工验收。
- 证据：server/auth/team-access*.ts、team-roles.ts、features/permissions/server/、server/integration/team-access*；[任务与复审](tasks/active/ningbo-first-team-access.md)。

### D-103 Server 商业金额的独立查看与修改授权

- 2026-10-19 状态：Active（金额字段授权）；订单共享 current 语义由 D-122/D-145 替代，D-104 已补角色管理，D-145 已补逐色价格与加工仅工价。下文旧阶段范围不限制已批准的新实现。

- 日期：2026-10-11；来源：用户 PR93 Gate2 正式批准。金额授权、精确金额、历史与币种保护继续。
- 新增 `commercial.sale.view/edit`、`commercial.labor.view/edit`。正式 Server 管理员默认拥有四键，其他角色默认不增加；不能从 quote.cost、quote.confirm、order.edit 或客户端角色名称推导。既有可信 `role-server-admin` 由目录同步幂等补授；新管理员复用 bootstrap。未绑定可信管理员角色的旧账号不会按名称自动提权。
- 修改某类商业金额同时需要其 view+edit 及原领域动作权限。CCT PATCH 按实际提交字段授权，未提交字段由事务锁定的当前行保留；显式 null 为合法清空，零为有效值。Quote 端仍检查已保存来源资格、Quote CAS、CCT CAS；linked 工价币种仍由 PV 所有，不能通过空值绕过币种保护。
- GET/PATCH 返回 `commercial-terms-read.v1` 的 sale/labor allowed 或 restricted；无权不返回 value、不伪造 null/0。Quote 历史确认字段、列表、客户文件、内部汇总和日志同样投影/授权，数据库历史与审计不改写。Quote 内部成本仍是 quote.cost.view/edit；物料采购执行价格不纳入商业金额授权。
- 无 schema/migration 新增，不改已发布 SQL。Server 角色配置 UI/API 尚未实施，本次不以 Browser mock 冒充；可信角色关联仍由既有受控运维路径管理，普通角色不会自动获权，也不开放新的生产路由。代码：server/auth/permissions.ts、server/confirmed-commercial-terms/、server/quotes/quote-response.ts 与 commercial-save.ts、server/operation-logs/query.ts。
- 本决定不授权真实角色写入、部署、18443/18444/真实数据库/COS操作或合并；当前标量不是未来颜色级价格模型。
- 2026-10-11 用户最终展示补充：测算销售单价/系统最终报价由 `commercial.sale.view` 保护，不归入 cost.view 单独授权；仅 sale.view 也不授予内部成本，列表 garmentPrice 继续 cost.view + sale.view。详情摘要/sticky、PV 卡片、确认弹窗、历史概览、价格构成统一；销售价减 Estimate 汇总还需 sale.view，服务端生成前拒绝越权。保留原成本输入与计算，无法阻止获授权成本用户自行推算，不宣称数学不可推导。补充本条，不新建重复决策；此前待定口径保留为历史记录。证据：QuoteEditor、quote-metrics-view-model、quote-business-view.columnPermissions 与[本轮验收](tasks/active/commercial-amount-read-security.md#最终价格展示权限收口2026-10-11)。

### D-102 普通电脑新建立即保留 Server 草稿与可信创建默认值

- 日期：2026-10-10；状态：Active。来源：用户 PR #91 Preview 验收修正明确授权；不是新的计算规则。
- 普通电脑点击“新建报价”即通过可信原子命令创建有编号的草稿，直接进入现有 QuoteEditor；空草稿返回后保留。挂载、刷新、返回及未点击不创建；双击与未知结果使用同一 receipt 核对，不重复 POST。
- 仅替代 D-101 普通电脑两步向导及“取消/返回零创建”的交互要求；加工材料显示不改公式、历史与 linked 来源保护、主数据/预设校验、无预设待完善及 Intake 未实施边界继续有效。原两步验收保留为历史，不作为新交互 PASS。
- PostgreSQL 全局设置保存可空默认报价类型、可空默认制作国家及已有默认预设；预设须 active 且国家一致，多预设不自动选首个。未配置类型仅使用明确标注的经销技术回退；无国家/预设不猜汇率、加成、运费。默认变更只影响未来新草稿的独立 PV 快照。
- **第二轮人工反馈确认（同日）**：正式 Server 设置仅“制作方案管理 → 新建报价默认值”；方案代表工厂/标准，可同国多 ID，横向选择明确 ID 并兼容维护国家。移除系统默认费用/工序 UI，停止未来 Server 创建及品牌资料解析中自动套用这些不可见系统值；保留旧字段原始精度、旧 Quote/历史、单据级与品牌/业务员默认费用。此项仅替代 D-089 的 Server System 自动费用回退及旧全局工序继承，不改变 Browser 兼容规则、公式或既有费用。删除详情两块重复摘要，必要加载重试局部保留；列表首次/主动恢复默认铺满，已有偏好不自动改写。用户确认范围，不是新增推测政策。
- 本轮类型摘要只读；已有类型切换仍 NOT IMPLEMENTED，generic PUT 不开放类型修改。制作参数沿用现有权限及 PV 编辑器；全局保存仍为 settings.global.edit、Bundle CAS/单事务/审计。
- 工程入口：creation-defaults / creation-receipts、QuoteCreationRecovery、QuoteEditor、GlobalQuoteSettingsPage；新增 forward-only 0011，0001–0010 SQL 不改。本决定不授权18444 migration/更新或自动合并。

> D-101 的普通电脑两步交互部分由 D-102 替代；下列原实现及验收是历史证据，其余六项业务目标保持 Active。

### D-101 Quote Intake V1 与共同两步报价创建

- 日期：2026-10-10；状态：**Active 业务目标 / 普通电脑两步交互由 D-102 Superseded；Intake/转换及已有类型切换 NOT IMPLEMENTED**。来源：用户《Quote Intake V1 最终契约固化与实施任务拆分》确认 QI-01–QI-06，后续授权普通电脑两步创建（历史实现）及 D-102 验收修正。Intake字段、状态、权限键及图片方案仍是实施提案，不由此升级为新业务政策。
- Intake 独立于 Quote/Revision/PriceVersion；不生成 Quote 编号或历史，不自动创建 SalesOrder。默认本人范围，可信 session、显式团队权限、一次转换、原图与来源冻结保留。
- 普通新建与 Intake 转换复用两步流程：第一页类型/国家/可用预设，第二页确认参数并完善资料；取消/返回不创建。制作预设维护独立页面，继续要求 settings.global.edit。最终创建复用原 Quote Service/allocator/Repository/审计，保留旧 POST {}。
- 加工隐藏材料不改公式；确认前明确切换当前可编辑 Revision，确认后新 Revision 切换。linked CCT/SalesOrder 事实不清空，generic PUT 必须防绕过。无预设可建待完善草稿，技术币种默认不等于已配置。六项完整规则见 BUSINESS_RULES。
- **精确关系**：补充 D-003 的历史保护与新 Revision 清确认、D-035 的 PV 参数快照、D-088 的 Server 编号及旧 POST、D-090 active preset、D-096 空设置不猜默认、D-084/D-087 共享确认边界。D-029（新建报价主数据 Quick Create）仍适用于品牌/业务员，不适用于将制作预设维护嵌入新建页；未废止其显式保存与保留成本保护。D-097/D-099 的 POST{} 后加工 PUT 是当前实现/历史过渡，新的两步原子命令实施后仅替代新 UI 创建路径；旧 API 仍兼容。D-057 是订单/关账默认币种，不作为 Quote 新默认依据。
- D-100 已由现已合并的 PR #87 使用，本条不重用。电脑端实现复用原Service/allocator/Repository/审计：server/quotes/creation-contract.ts、creation-workflows.ts、server/app.ts、QuoteCreationWizard；0010提供可信用户隔离的持久预检/回执。普通创建两阶段校验业务员/品牌、预设/国家及受审版本；取消不创建，无预设CNY仅技术默认。实施证据见 [两步创建](tasks/active/quote-two-step-creation.md)，原 [实施契约](tasks/active/quote-intake-v1-implementation-contract.md) 的未实施部分仍是目标。
- 本决定本身不授权真实migration、部署、真实数据读取或自动合并。本轮只disposable验证/候选构建，18444新增migration需另行批准。



### D-100 C4.3 DeliveryPlan collection ownership and source-null recovery

- 日期：2026-10-09；状态：Active。落实 D-083；数量与 null 边界由本任务用户明确确认。
- 首次 Ainuoke 创建有有效来源日期时初始化唯一默认行，数量固定为首次 source quantity（含 0）；后续数量变化只投影 short/matched/excess，不自动重分配。首次无日期不建默认行，后续出现日期不自动补建。
- untouched 默认日期清空时保留 UUID/数量并变为无有效日期，日期恢复复用同一 UUID。任何人工 upsert/void（包括同值提交）将整个集合永久变为 user_managed；source 更新不能重新取得所有权。
- 技术：0009 独立集合/行表，集合独立 CAS；source date/quantity 更新在 Mirror 同事务触发器中推进集合版本，防止弱底层 upsert 绕过 D-083。用户命令与内部 source-refresh 依次锁 order root、mirror（仅 refresh）、collection；可信 audit 与业务同事务。行只能作废，不删除/换 owner/重建默认 ID。
- 旧订单无所有权证据保持 uninitialized；migration 无 backfill，首次人工命令可创建 user_managed 集合，不伪造 untouched。
- 证据：`database/migrations/0009_sales_order_delivery_plans.sql`、`server/sales-orders/delivery-plan-*.ts`、`server/integration/delivery-plans.integration.test.ts`。仅 disposable PG；不代表真实 activation、UI 接线或通用订单写入。

### D-099 Quote 原版视觉基线与 Server 能力底线

- 日期：2026-10-09；状态：Active，用户明确批准 UI Baseline Restoration / Server UI Convergence。
- PR64 merge `7658663038b1da504c95086711f627b6dce5c7a0` 的 Quote Center 是视觉/信息架构基线，当前正式 Server 是数据、安全和业务能力基线；Server 化不得成为重新设计 UI 的理由。
- 优先级：数据安全 > 正式业务行为 > 原版信息架构 > 视觉一致 > 代码整洁。复用共享组件；不得回退 Browser 数据/权限、改公式/API/schema、覆盖个人列设置或开放未支持动作。
- 组合单元格只呈现有权限且个人允许显示的正式字段，导出仍使用独立业务字段；缺失缩略图与列表制作快照不猜测/不逐行请求 aggregate。
- 后续用户列表验收明确授权三项修复：组合列宽与独立字段宽度分离、拖动单列不压缩其他列、从合法默认 Revision 附件关系接通只读款式图。沿用受保护读取，不新增存储架构；这是 D-098 允许的实际反馈范围，不追溯改变首轮缩略图延期记录。[修复证据](tasks/active/d099-list-acceptance.md)。
- 这是 UI/架构边界，不是报价计算规则；工程浏览器回归与用户人工 UI 验收分开，真实部署另需授权。D-096/097/098 保持。
- 证据：用户本轮指令；`tasks/active/quote-original-ui-convergence.md` 的版本/代码审计与后续隔离验收。

### D-098 优先形成可使用的报价试用版，由实际使用反馈驱动后续范围

- 2026-10-12范围更新：宁波上线时序由D-105接续，须先持续展示艾诺科物料来源；其余范围控制/验收分维度原则保留。

- 日期：2026-10-09；状态：Active。用户明确要求按可使用版本组织工作，尽早实际完成报价，不无限追加功能。
- 首轮范围使用已合并的基础资料、新报价/成本、Revision/PV、Estimate、确认、附件、客户 Excel/ZIP、内部汇总和只读日志。整单复制/删除、Revision 删除、转订单、完整 Order/Scheduling/Closing、高级模板管理、缩略图暂缓，不自动成为首次试用前置。
- 工程验证、候选构建/隔离部署、真实部署、人工业务验收分开记录；人工未执行就是 NOT RUN。用户反馈证明必要的范围再单独实施。
- D-096 空数据、旧环境保护、Quote-first、权限/CAS/事务/备份与历史不可变不变。范围锁定不是迁移冻结；新环境和真实部署必须明确目标/授权，不能用 Local Single-User 公网试用。
- 证据：用户 Quote Trial Release Preparation 指令；CURRENT_STATE、AGENTS 与本轮候选验证/交接记录。发布和 Git 参数约定属于工作/运维文档，不是计算政策。

### D-097 Fresh Start Quote authority 显式选择与正式 UI 基本闭环

- 日期：2026-10-08；状态：Active。用户授权聚焦接通正式 Quote list/new/detail，非部署、非历史导入、非全模块重写。
- `NEXT_PUBLIC_ZHIXU_QUOTE_AUTHORITY=browser|server` 独立于 masters authority 和 writer mode，默认 browser；server 必须 masters=server、writer=writable，build-info/runtime 一致性检查 fail closed。普通构建不得默默切旧环境。
- Server 入口复用现有 Session/Identity/RBAC、正式 QuoteEditor、exact adapter、Q3 master dependencies 与唯一附件 panel/controller；不初始化 Browser 业务 namespace/mock permissions，不以 localStorage/IndexedDB 兜底；不支持的模块直接 URL 也不挂 Browser 页面。
- 创建页恢复既有 processing/distribution 用户选择；不改 POST `{}`/Server 默认经销。加工通过已返回 ID/version 正常 PUT 初始化，失败保留 ID、停止重复 POST、明确类型未确认；仅补创建入口，不放开详情或历史 Revision 类型编辑，不改变计算/权限政策。
- 每个编辑器持有版本/保存 baseline，aggregate 与专用附件命令共用写锁；成功才推进版本，409/不确定结果保留草稿、停止自动重试，精度不可无损读写即拒绝。当前 UI 只支持明确列出的基本动作；Revision/PV workflow、Estimate、客户确认、导出、复制/删除、转订单与日志查看仍待独立接线，不更改旧 Browser 行为或历史不可变规则。
- D-096 historical import NOT REQUIRED 不变；D-093 local-only 与未来远程认证要求不变。代码 merge 不部署、不激活真实 0008/新 DB/storage。
- 证据：`quote-authority.ts`、`production-quote-pages.tsx`、`quote-server-boundary.tsx`、`quote-editor-persistence.ts`、`server/quotes/list-summary.ts` 与 disposable actual Chromium `quote-server-ui.integration.test.mjs`。

### D-096 新系统全部业务数据从空开始，旧环境保留

- 2026-10-12范围更新：D-105允许受控Server来源读取开发；仅替代下文“不自动同步艾诺科补数据”的未来开发限制，不授权真实同步/建单/删除/部署，其余空账本与保护边界不变。

- 日期：2026-10-08；状态：Active，用户明确确认：“新系统所有业务数据，包括基础资料和订单，都从空开始。”
- 新系统不导入旧品牌、客户业务员、面辅料、制造预设、业务设置、Quote/Revision/PriceVersion、订单、排单、关账、款式进度、附件关系、Browser OperationLog 或旧业务账号，不自动同步艾诺科来补数据。保留功能、模型、算法与 API/UI，不重写 ERP。
- Q5 historical import 对当前上线为 **NOT REQUIRED**。Fresh Browser source、迁移专用 freeze、historical rehearsal、Q5 VerifyOnly/Execute 不再是当前上线前置条件；旧工具/测试与历史 PASS 留存。已发生的 Q3 import/cutover 不被撤销。
- “不导入”不是删除授权：旧数据库、volume、Browser namespace/IndexedDB、备份和 COS 对象原样保留。新环境必须使用独立 DB/volume/访问入口，不复用旧 dump 或自动恢复旧 Browser 数据。
- 技术初始化可包含 schema ledger、权限目录、必要角色、显式新建管理员；业务设置无记录即未配置，不自动填公司汇率/加成/运费/预设。新产生的历史 Revision 不可变、null/zero、快照、正常事务/权限/审计/备份规则不变。
- D-091 仍约束真实 schema activation 等运维执行证据与禁止伪造 CRUD；历史 source/projection/rehearsal 字段只适用于不再采用的历史导入路径。D-093 仍仅允许本机开发，无认证 Local Single-User 不可用于 LAN/WAN/多人。D-094 仅是保留的历史附件投影规则，不授权清理源或 COS。D-095 仅在另行授权的历史迁移路径中要求迁移 freeze，不是新空系统上线条件。
- COS real preflight 已 PASS，沿用 PR #73 来源受限的真实证据；不重做 COS 联调，不宣称 runtime storage 已激活。多人/远程认证授权及 Quote-first 逐模块 Server 能力验收仍必须完成。
- 证据：用户本轮明确决定；`server/integration/fresh-start.integration.test.ts`、`server/startup.ts`、`server/auth/bootstrap.ts`、现有 0001–0008 runner 与 Server-only clients；详细空库边界见 `features/FRESH_START_FOUNDATION.md`。

### D-095 Quote migration freeze is independent of Q3 master/settings authority

- D-096 适用范围补充：保留历史迁移 engineering safety contract；迁移专用 freeze/source 时序不再是当前空数据上线前置条件，不改变旧 Browser 数据保护。

- 日期：2026-10-07；状态：Active。落实用户 Q5-C 指令，仅工程实现，不授权真实冻结部署或迁移。
- Build-time `QuoteWriterMode=writable|frozen` 默认 writable；独立于 `MasterSettingsAuthority`。目标组合是 Q3 `server` + Quote `frozen`，不能拿 Q3 frozen 代替 Quote freeze。
- Frozen Quote 只读现有 canonical schema v13 envelope；无 seed、normalize/migration rewrite、legacy merge 或删除。缺失/无效 source fail closed。Repository 和 Quote attachment controller 双层保护；Quote surface 的共享条款和转订单动作也停用。Q3 Server 编辑、无关 Order 附件及 UI preference 不受全局冻结。
- 标准 full backup 保持既有格式且不改 Quote raw bytes；restore/reset 拒绝。旧 URL、附件引用和 IndexedDB 源不清理，D-094 仅作用于 Server projection。
- Frozen preparation 不声称 capture 后无变化，旧标签页关闭必须 operator 显式确认；capture 后才可结合 raw SHA 一致性生成 Q5-B v1 freeze proof。真实窗口和 Execute 另行授权。
- 证据：`features/quote-center/authority/`、`server/quotes/freeze-readiness.ts`、Q5-C repository/export tests 和 isolated Chromium harness。

### D-094 Q5 historical Quote migration clears legacy attachment URL compatibility fields

- D-096 适用范围补充：仅用于 dormant historical projection；当前新系统不导入旧附件/URL/关系，不要求执行此投影，也不清理旧来源。

- 日期：2026-10-07；状态：Active，用户明确确认。Q5-A 只建立工程投影与一次性数据库排练，不授权真实导入或删除 Browser 数据。
- 旧 Browser QuoteRevision 的 `garmentMedia`、`quoteDocuments` 在 Server historical projection 中均清空为 `[]`；正式附件 ID 引用同时依既有排除规则投影为 `[]` / `[]` / `null`。Preview 分别统计源引用与受影响 Quote/Revision；源 Browser backup、localStorage 和 IndexedDB blob 不修改、不删除。
- 这不是附件损坏判定，也不是新的 Server attachment relationship。Q4B 的共享历史附件 metadata 改名/名称快照规则仍是独立的 USER DECISION REQUIRED，不由此决策推导。
- 证据：用户 2026-10-07 明确确认；`server/quotes/historical-preview.ts` 与 Q5-A synthetic/disposable tests。

### D-093 Development phase uses a local single-user identity; real authentication is deferred

- D-096 适用范围补充：空业务数据不降低此模式的本机限制；新远程/多人系统必须先完成真实 authentication/authorization Gate，旧账号资料不复制。

- 日期：2026-10-04；状态：Active、临时开发架构决定；用户明确确认。此决定取代当前开发阶段 Q3B2I-C2 B3/B3-R 的登录/Cookie/session 验收要求，不是生产安全模型。
- 本地 Server Authority 必须显式选择 `ZHIXU_IDENTITY_MODE=local-single-user`，确认无认证风险，并限制 Browser origin 为 loopback。编译产物 `build-info.json` 与运行时模式必须一致；默认 `session`，缺少显式选择不会暗中开启无认证模式。执行状态（2026-10-05）：真实 3001 已部署 PR #64 根路径/正式基础设置统一侧栏修复并通过用户真实浏览器验收，Q3B2I-C2 CLOSED / PASS；本条架构决定保持 Active。
- 每个请求由单一 Server `IdentityAuthority` 提供同一个 `TrustedIdentity` 与完整 `PermissionKey` 目录。`app_users` 既有 admin 行只作为 OperationLog 非空 FK 的技术兼容 actor，公开身份显示“本地开发用户”，不暴露为登录账号，也不要求密码或 session。业务 service 的权限、事务、Origin/`X-Zhixu-Request` 与可信 actor 边界保留；body/header 不能提供 actor。
- 当前 UI 不提供账号密码登录、logout、测试账号切换或用户权限管理入口。旧 `app_users`/`app_sessions`/RBAC schema 与 session 实现保留为 dormant compatibility infrastructure，不清理真实数据或 migration 历史；未来正式多用户认证须独立重新设计、实施和验收。旧根路径 ERP 登录组件保留供非本地身份模式兼容；Local Single-User 的 `/` 已跳转 `/quote-center`，Browser Quote aggregate 仍由 Browser Repository 持有。
- D-076 的 Node/PostgreSQL/migration/逐领域切换与 OperationLog 完整性仍有效；其中“当前必须由 trusted session 派生 actor”仅对旧 session 模式及历史 Gate 有效。D-026 的 Browser mock 账号切换只保留兼容代码/历史数据，不再是当前 local-single-user UX。
- 证据：`server/auth/identity-authority.ts`、`server/config.ts`、`server/app.ts`、`server/index.ts`、`vite.config.ts`、`features/server-auth/`、`features/permissions/components/permission-provider.tsx` 与 disposable PostgreSQL/前端测试。

### D-092 Q3 maintenance serves the reviewed frozen bundle without a database writer

- 日期：2026-09-29；状态：Active engineering safety decision，非真实 cutover 授权。
- Q3 master/settings 的 Browser freeze 与真实 DB writer freeze 必须同时成立。原 Node Server 既提供 `/build-info.json` 又持有 DB client，因此停掉 writer 后，不能由同一容器继续证明 frozen bundle 在线。
- `frozen` 正常 Server 与 maintenance-static 必须使用**同一 image ID**、reviewed revision、build ID/time 和编译进前端的 authority，交接前后保持操作者明确指定的同一 Browser origin。交接脚本核对镜像/端口/运行中 build-info，停止精确匹配的 writer，使用 standalone、无 DB env/volume/Compose DB network 的 static-only 容器继续服务并再次核对 build-info。静态模式不加载 DB config/pool/migration/RBAC/admin，不提供 API；`/maintenance-health` 只表示静态服务在线。不得通过忽略任意容器来放宽 writer guard。
- Docker build 仅接受 `browser | frozen | server`；默认仍为 Browser。生产 runtime 配置与已编译的 build-info 不符时 fail closed；新的静态、构建、handoff 路径被纳入 import/rehearsal reviewed-source guard。真实 Browser profile、独立 D-091 保管位置和实际部署交接仍需后续确认。
- 2026-09-29 split-topology 补充：若 Browser provider 与 DB writer 不同（现场 3001 Windows host frontend、3002 Compose writer），不把二者假装成同一镜像。操作者先释放原 3001；独立、不可变的 `frozen` image 以无 DB 凭据/卷/Compose DB network 的 maintenance-static 占用原 3001。关闭旧 Browser tabs 并签署 freeze evidence 后，另行验证并停止精确匹配的 3002 writer；3001 static container ID、image ID、revision、build ID/time、authority、origin/port 在停止 writer 前后必须相同。容器重建使原 freeze continuity 无效；重新关闭旧客户端并生成新的 freeze evidence。既有 colocated topology 仍使用 same-image handoff。两种模式均不放宽 writer guard，也不授权真实部署或导入。
- 证据：`Dockerfile.server`、`vite.config.ts`、`features/basic-settings/authority/master-settings-authority.ts`、`server/maintenance-static*.ts`、`scripts/Invoke-Q3MaintenanceStaticHandoff.ps1`、`scripts/Invoke-Q3GuardedMasterImport.ps1` 与 `scripts/__tests__/q3-maintenance-topology.test.mjs`；测试只用 disposable 容器。

### D-091 Historical migration/import uses migration-level evidence, not fabricated runtime CRUD audit

- D-096 适用范围补充：schema activation/运维安全证据及禁止伪造 CRUD 继续有效；历史 source backup/projection/导入排练证明只用于另行授权的历史迁移，不作为当前空数据上线 blocker。

- 日期：2026-09-28；状态：Active，用户已确认。此决定不授权任何真实 migration/import。
- Server runtime `OperationLog` 只表示可信 runtime 身份下实际发生的业务 mutation。历史 migration/import 不伪造逐 row CRUD、Server session 或 actor，不导入 Browser 历史 OperationLogs，也不为 49 条 master/settings row 生成 49 条伪日志。
- 每一次受控 execute attempt 对应一份独立的 migration-level execution evidence。最低内容为 execution identity/type/outcome、startedAt/finishedAt、operator identity、授权/checkpoint 引用、repo commit、target fingerprint、脱敏 database identity、migration ledger/filenames/checksums、rollback backup SHA-256；适用时还包含 source backup file SHA-256、sourceHash、projection/content hash，以及 planned/committed/readback counts 与 readback hash。失败 attempt 同样留存脱敏 failure evidence，不能把未提交事务表述为成功。
- Evidence 不得包含 password、DATABASE_URL、raw backup 或敏感业务 payload，也不得冒充普通业务 CRUD OperationLog。正式保管载体（DB table、append-only artifact 或其他 durable storage）留待未来 guarded execute-runner Gate 根据既有架构审查；本决定不擅自新增 production table。
- 证据：用户本轮明确确认；`server/db/migration-evidence.ts` 的纯 typed validation/serialization contract 与对应测试。该 contract 尚未接入真实 execute runner，未写真实数据库。

### D-090 制作预设默认关系只能引用 active preset

- 日期：2026-09-22；状态：Active，用户已确认。Server 是本规则的最终 authority，不得只依赖 Browser UI。
- `defaultManufacturingPresetId` 只能为 `null` 或当前 `status=active` 的 Manufacturing Preset。单独 Global Settings 写入与 settings bundle 都必须拒绝不存在或 inactive preset；`resolveDefaults` 遇到旧数据中的 inactive reference 必须 fail safe 为无制作预设默认。
- 当前 default preset 从 active 停用时，preset 状态更新、Global Quote Settings default 自动清为 `null`、各自 optimistic version 与两条 trusted OperationLog 必须在同一个 PostgreSQL transaction 中完成；任何一步失败全部 rollback。Bundle 同时停用当前 default 时也自动清空，但显式选择原本 inactive 或本次新建即 inactive 的 preset 必须拒绝。
- inactive preset 重新启用只恢复可选状态，不自动恢复历史 default；用户必须显式重新选择。Browser candidate draft 在停用当前 default 时同步清空，默认下拉只列 active presets；migration preview 将 inactive default 安全投影为 `null` 并给出 warning。
- 停用、重新启用或修改 preset 绝不改写已有 Quote、QuoteRevision 或 PriceVersion 中的制作预设、国家、币种、加成率、运费等快照。
- 证据：`server/quote-masters/service.ts`、`features/quote-center/model/quote-settings.ts`、`features/quote-center/components/global-quote-settings-page.tsx`、`features/basic-settings/server/master-settings-migration-preview.ts` 与 Q3A/Q3B regression tests。

### D-089 默认其他费用按作用域最多一条并作为报价快照复制

- 日期：2026-09-21；状态：Active（Server System 自动回退部分于2026-10-10由 D-102 第二轮确认替代；Browser/品牌/业务员及历史保持）。本决定取代 D-009 对默认设置 0..N 的旧定义，但不改变 Quote `OtherCostLine` 的 0..N 明细语义。
- System、Brand、CustomerSalesperson 每个作用域最多保存一个 nullable `DefaultOtherCost`；非空对象只包含业务 `name` 和 nullable `amount`。解析优先级保持 CustomerSalesperson > Brand > System。
- 默认值应用到新 Quote 时必须复制成具有独立身份的 `OtherCostLine` 快照。之后任何作用域的默认设置变化均不得回写已有 Quote；历史 Quote 中已保存的多条 `OtherCostLine` 必须原样保留。
- 旧版 0..N 全局费用只作为 legacy migration source；沿用现有兼容投影，只取首条 enabled 且 name 或 amount 有效的记录作为新的 `DefaultOtherCost`。该投影不授权修改 Browser 数据，也不把 enabled、note 或旧设置 ID 带入新默认模型。
- 证据：用户确认的 Q3A 业务规则、`features/quote-center/model/quote-settings.ts` 的 legacy normalization、`features/basic-settings/model/basic-settings.ts` 的 `DefaultOtherCost` 与新报价默认值复制逻辑。

### D-088 Server owns immutable Quote business numbers and runtime Quote identity

- 日期：2026-09-21；状态：Active，用户已确认。本规则不是 AI 建议；Q2B2B 实现不等于真实数据库 activation。
- Runtime authority：新建 Server Quote 的技术 ID、初始 Revision ID、初始 PriceVersion ID 均由 Server 生成 UUID；Quote business number 也只能由 Server 生成。Browser/API caller 不得选择、编辑、覆盖、回收或复用 ID/编号，`quoteCode` 创建后不可变且数据库唯一。
- 编号格式为 `QT-YYYY-MMDD-NNN`。日期取 Server creation instant 在 `Asia/Shanghai` 的年月日，Browser 时钟/时区不参与。数字后缀来自一个 Quote Center 全局、单调递增、永不按日重置的 PostgreSQL BIGINT sequence；最小显示宽度为 3，超过 999 自然扩展。并发分配必须安全，rollback/失败可留下永久 gap，已消费值绝不回收。
- Schema：migration `0006_quote_number_sequence.sql` 使用独立的 `quote_center_quote_number_seq`，避免与 legacy 根 ERP 已存在的 `quote_number_seq` 混同。初始化取既有合法 `^QT-[0-9]{4}-[0-9]{4}-([0-9]+)$` 编号最大 suffix + 1，无合法值时从 1 开始；allocator 若遇到已占用 exact candidate，只消费下一值，不修改历史行。
- Runtime/import 分离：`POST /api/v1/quotes` 只接受 `{}`，trusted Server session + `quote.create` 触发 neutral draft、Server identity/number 与同 transaction trusted OperationLog。Q1 internal aggregate persistence 继续保留给未来受控 Q5 migration，且不是 Browser HTTP endpoint。
- Historical migration：Q5 必须原样保留 Browser Quote/Revision/PriceVersion/cost technical IDs 与 `quoteCode`，不得调用 runtime allocator 或重编号。import 前必须扫描 exact legacy `quoteCode` 唯一性，duplicate 时 fail closed；import 后按最大合法 suffix 校准 sequence 并验证下一 candidate，collision-skip 是最后防线。
- Activation boundary：规则已确认且 Q2B2B implementation 提供 0006、runtime create 和 isolated lazy-create UI；真实 0004/0005/0006、真实 Quote migration 与 production `/quote-center` cutover 均未授权/未执行。
- 证据：`database/migrations/0006_quote_number_sequence.sql`、`server/quotes/numbering.ts`、`server/quotes/draft.ts`、`server/quotes/service.ts`、`server/integration/quote-numbering.integration.test.ts`。

### D-085 Quote Q1 persistence preserves owner-scoped identity and snapshot values

- 日期：2026-09-20；状态：Active engineering decision within Q1, not production activation.
- `0005_quote_foundation.sql` uses a distinct `quote_center_*` table family; legacy `quotes` is not the new model. Existing TEXT IDs survive, with Revision/PriceVersion/cost identities scoped to their owners because a new Revision legitimately reuses child IDs.
- Monetary/decimal fields use NUMERIC and typed decimal-string boundaries without new rounding. Metadata remains snapshot-owned, including dangling master IDs/names, missing country/preset, legacy fields and historical confirmations. No master FK or recomputation may destroy historical values.
- Internal aggregate transactions enforce optimistic version and immutable historical Revision/Estimate content. Trusted production aggregate API authorization/audit remains Q2. Shared current ConfirmedCommercialTerms is a separate domain implemented by migration 0004, not duplicated in Q1.
- Version 4 owns ConfirmedCommercialTerms; version 5 has no dependency on it. The runner supports either explicit application order while retaining checksum/missing-file guards. Integration validation used disposable databases only; real 0004/0005 activation remains separately unauthorized and unexecuted.
- Evidence: `server/quotes/`, `server/integration/quote-foundation.integration.test.ts`, `database/migrations/0005_quote_foundation.sql`, `docs/features/QUOTE_PRODUCTION.md`.

### D-086 Server startup verifies migrations but never activates schema

- 日期：2026-09-20
- 状态：Active；M0 migration activation safety gate。它约束所有现有及未来 server migrations，包括 0004/0005，但不授权任何真实 migration。
- 决定：正常 `server:dev`、`server:start` 与生产容器启动不得执行 migration DDL 或初始化 `schema_migrations`。启动只在 read-only transaction 中验证 ledger、applied filename/checksum、missing-file 与 pending 状态；缺失 ledger、pending migration、checksum mismatch 或已应用文件缺失都必须在 permission catalog sync、admin bootstrap 与 HTTP listen 前 fail closed。
- Activation：schema 只可由经过单独授权的 `npm run db:migrate` 显式激活。该 apply path 继续使用 session advisory lock、逐 migration transaction、checksum ledger、失败 rollback 与 rerun skip。标准顺序为 backup/preflight → explicit migration → read-only status verification → server startup，不允许用启动/重启隐式升级数据库。
- Operator UX：`npm run db:migrate:status` 只报告 ledger existence、applied、pending 与 integrity，不写 schema。pending 错误只含安全 migration filenames 与显式 operator action，不含 DB URL、password 或 credential。
- 证据：`server/db/migration-runner.ts`、`server/startup.ts`、`server/index.ts`、`server/integration/migration-activation.integration.test.ts` 与 `tests/server-migration-activation-safety.test.mjs`。M0 只在 disposable PostgreSQL 16 验证；真实 0004/0005 与任何业务写均未执行。

### D-087 ConfirmedCommercialTerms uses a shared Quote-provenance context with explicit SalesOrder associations

- 2026-10-19 状态：Partially Superseded by D-122 / D-145。保留 CCT 报价确认域、精确 provenance、CAS、币种与审计；所有 SO 共享读写 current row、order-owned writer、订单端改工价不再适用。订单只读独立采用版本，下文保留原实现历史。

- 原状态（2026-09-14，已部分替代）：Active（implementation complete in PR；real migration not authorized）
- 日期：2026-09-14
- 决定：`ConfirmedCommercialTerms` 使用独立 PostgreSQL UUID identity。完整 `quoteId + revisionId + priceVersionId` 是可选的精确 provenance，并在 terms context 上唯一；一个该 context 可关联一张或多张 formal SalesOrder，所有关联订单因此读取/修改同一个 current row。没有 Quote provenance 的 SalesOrder 使用一对一的 order-owned context，绝不填充伪造 Quote 字段。
- 金额：客户确认价格是 CNY/件；确认工价使用 PostgreSQL `NUMERIC` 并携带 `CNY|USD` qualifier。API 以 decimal string 传输，不引入浮点或新舍入规则；`NULL` 与 `0` 严格不同。
- 币种所有权：linked context 的工价币种由 exact Quote PriceVersion 建立和变更。Order surface 只能保留该 qualifier；双向变更或未建立时由 Order 发明币种均返回 409，且不产生 terms/OperationLog。unlinked order-owned context 仍允许 Order 明确选择 `CNY|USD`。
- 并发与审计：terms 自有 optimistic `version`，Quote/Order mutation 都要求 `expectedVersion`，stale 返回 409。terms 与单条 append-only `OperationLog` 在同一 transaction 提交，actor 只来自 trusted Server session；SalesOrder aggregate version、source mirrors 与 sequence 不变。
- 边界：Q1 `quote_center_cost_snapshots.confirmation_*` 只保存 Quote aggregate snapshot，不是共享 current writer；ConfirmedCommercialTerms mutation 不回写 Q1 Quote aggregate。未关联当前 Quote 仍走 legacy local confirmation；精确 linked current Quote 只读写 Server terms，不回退写本地 numeric copy。Quote linkage integration 由默认关闭的显式 build-time activation gate 控制；关闭时禁止形成正式 Quote-linked SalesOrder 是 rollout prerequisite，开启后 anonymous/unavailable/未完成 lookup 均视为 unknown 并禁止 local fallback。0004 无 backfill，真实 `zhixu` activation/data migration/Browser write acceptance 均需后续单独授权。
- 代码证据：`database/migrations/0004_confirmed_commercial_terms.sql`、`database/migrations/0005_quote_foundation.sql`、`server/confirmed-commercial-terms/`、`server/quotes/`、`server/app.ts`、`features/confirmed-commercial-terms/`。

### D-084 Linked Quote and SalesOrder share only current confirmed commercial terms

- 2026-10-19 状态：Partially Superseded by D-122 / D-145。订单共享当前金额及两端编辑已替代；报价确认的单一权威、精确金额、可信审计、历史不回写仍保留。下文决定为原时点记录。

- 原状态（2026-09-14，已部分替代）：Active；确认 C4.0 审计 C4-D10，取代“Quote 与 Order 的当前客户确认价格和确认工价各自独立维护”的旧 AI 建议。C4.2 implementation 由 D-087 落地，真实 activation 尚未授权。
- 日期：2026-09-14
- 决定：在同一业务流中已稳定关联的 Quote 与 SalesOrder，“客户确认价格”和“确认工价”分别是一个共享的当前业务事实，不得在 Quote 与 Order 各保存一份可独立漂移的当前值。Quote Center 与 Order Detail 都可编辑这两项共享当前值，任一表面的修改都必须在另一表面读到同一结果。概念上可称为 `ConfirmedCommercialTerms`，本 docs-only 决策不锁定 SQL 表名或 API 名称。
- 审计/历史：每次修改必须通过可信身份记录 actor、timestamp、old value 和 new value，遵守 server OperationLog 原则。Quote Revision / PriceVersion 历史快照仍为 immutable historical facts，共享当前值变化不回写历史快照。
- 边界：不对 Quote PriceVersion 与 Order PriceVersion 做全量 live-link。面辅料成本、margin、汇率、加工假设、Quote 制作国家及其他 PriceVersion 事实仍相互独立。未关联 Quote 的 SalesOrder 不得伪造 Quote 关系。
- 现状证据：Browser `PriceVersionConfirmation` 与 `OrderPriceVersion` 仍是保留的 legacy/independent structures；C4.2 通过 D-087 的专用 Server domain 实现 linked current authority，不把两套 Browser numeric fields 作为 shared writer。

### D-083 Ainuoke source delivery date and Zhixu DeliveryPlan are separate domains

- 日期：2026-09-14
- 状态：Active；确认 C4.0 审计 C4-D09，取代“将单个业务确认交期标量或每次 source refresh 重建的计划直接作为未来交付真值”的旧 C4.0 AI 建议。C4.3 Server 领域由 D-100 落地；真实 0009 activation 未执行。
- 决定：Ainuoke 工艺单/合同交期是不可由织序用户覆写的 source fact。`DeliveryPlan` 是织序拥有、可编辑的客户交付要求/计划集合，支持多行；Order Detail 必须能展开多条计划，同时以弱化的次要文字保留 source delivery date，不得因用户修改 DeliveryPlan 而改写 source mirror。
- 初始化：Ainuoke SalesOrder 首次创建且存在有效 source delivery date 时，初始化一条日期相同的默认 DeliveryPlan。当且仅当用户从未编辑、拆分、新增或其他手工改动整个集合时，该 untouched system-derived default 才可在后续 source delivery-date 变化时同步。
- 用户所有权：一旦发生任何用户介入，整个 DeliveryPlan collection 转为 Zhixu-owned；后续 Ainuoke refresh 只更新 source fact，不覆写用户计划，有差异时显式呈现 drift/reconciliation evidence。后续实现必须能确定性区分 untouched derived default 与 user-managed collection，本条不预设具体 flag/列名。
- 现状证据：`features/ainuoke-sync/service/ainuoke-sync-service.ts` 的 Browser legacy 行为仍在 refresh 时重建 `source="ainuoke_sync"` 行并保留 manual rows；它不具备上述 collection-level 所有权切换，不是本决策已实现的证据。

### D-082 Ainuoke-backed SalesOrder source facts remain authoritative and read-only

- 日期：2026-09-14
- 状态：Active；确认 C4.0 审计 C4-D01、C4-D03、C4-D06 和 C4-D07，取代与本条冲突的旧 AI 建议。C4 实现仍未开始。
- Source authority：对 Ainuoke-backed SalesOrder，已由真实 report metadata/rows 证明的 Ainuoke 字段是权威 source facts，织序不得直接覆写。需要不同运营/业务值时，必须建立可区分的 Zhixu-owned 字段或独立 domain；source drift/conflict 显式呈现，不通过改写用户业务值静默解决。当前已证明范围包括 BillNo/SalesContractNo、InsideOrderNo、source lifecycle、contract/process delivery date、source quantity、source style/customer/brand/company 与 6087105 color enrichment；具体映射仍必须逐字段有实际证据。
- Customer PO：业务所有权属于 Ainuoke，织序用户不可编辑；它不是唯一订单身份，也不得成为用户维护的替代值。但 6086103 `QuotationNo` 已证明不是客户 PO，当前 Direct API 具体 source mapping **NOT YET PROVEN**；在真实 metadata/rows 证明前，server/UI 值必须保持 null/只读，不得猜测映射。
- Quantity：正式 Ainuoke-backed SalesOrder 的 source order quantity 为 Ainuoke-authoritative 且不可由织序用户编辑，不建立可编辑的商业数量 baseline。Scheduling quantity 是独立事实；order quantity 变化不自动改写 schedule quantity。未来 source quantity 变化可产生 drift/reconciliation evidence，但不授权人工改写 source quantity。
- People/country：SalesOrder 的业务“业务员”是品牌/客户侧人员，不是织序 authenticated user，不得映射 `app_users`；未来可采用 customer/brand personnel master + order-time snapshot，具体 schema 未实现。理单员若与该业务员语义不同，继续 pending。Production country 只属于 Quote/Quote PriceVersion；不新增、不迁移 `SalesOrder.productionCountry`。Scheduling `ProductionSite`/实际执行地是不同概念，不得重命名或混同。
- 未决边界：Customer/Brand master mapping、orderDate 语义、source style 向 Zhixu Style master 的长期关系、超出当前 source/adjustment 规则的颜色人工模型、settlement basis、execution snapshots、attachments、process/customer requirement/inspection/remark 语义和 Browser retirement 细节仍未确认，不得由本决策推导。
- 现状证据：`server/sales-orders/model.ts`、migration `0002`、`features/ainuoke-sync/source/ainuoke-contract-api-adapter.ts`、`features/operations-settings/model/operations-settings.ts`、D-035、D-043、D-056、D-077–D-081。当前 Browser `SalesOrder.productionCountry` 及其 legacy sync default 只是已存在的兼容/测试行为，不是正式 server 目标模型。

### D-081 PostgreSQL owns immutable global SalesOrder numbers; final Preview includes non-usable color enrichment

- 日期：2026-09-11
- 状态：Active；实现 D-078 的编号政策并完成 Phase 2B2.3 final fresh Preview。它不授权或执行 real bootstrap / Browser cutover。
- Number allocator：`0003_sales_order_number_sequence.sql` 使用 PostgreSQL sequence + insert trigger 生成 `SO-00000001` 格式编号。UUID 仍是技术 identity；官方 create input 不接受 `orderNo`，显式 override 与 update 均拒绝；rollback sequence gap 允许且不回收。
- Candidate：每个 fresh Discovery BillNo 都形成 candidate。6087105 usable 写完整 color mirror；missing/invalid 写 `colors=[]` 并保留 sanitized reconciliation metadata。SizeRule/Size1..26/SizeNum 只作为 typed evidence，不新增 size relational schema。
- 证据：fresh before/after Discovery 511/511、hash 相同、BillNo blank/duplicate 0/0；6087105 511/511 success，usable/missing/invalid 505/0/6，drift 8，quantity parity 505/0/0。Disposable PG16 通过 0001/0002/0003 创建 511、幂等返回 511、trusted logs 511、rollback probe 1，编号 `SO-00000001`…`SO-00000511` 且无重复/复用。
- 边界：Ainuoke reads 533；Ainuoke/real PG/Browser/Quote/Style Progress/Scheduling/Closing writes 0。6086997 legacy support 保留；disposable container/database 已销毁。

### D-080 SalesContractNo / BillNo 是 Ainuoke SalesOrder 稳定跨报表关联键

- 日期：2026-09-11
- 状态：Active；补充 D-077/D-078，并约束后续 Ainuoke SalesOrder bootstrap / refresh。它不授权真实 bootstrap 或 Browser cutover。
- 决定：`SalesContractNo` / `BillNo` 是 Ainuoke SalesOrder 稳定业务关联键；PostgreSQL UUID 继续是正式技术 identity，immutable source binding 继续由既有模型承担。完整 6086103 Discovery 必须建立 normalized、non-empty、unique BillNo index；duplicate BillNo fail closed。
- InsideOrderNo：只作为 mutable source attribute 和某些旧 report 已证明支持的 transport lookup key。同一 BillNo 下 InsideOrderNo 变化不得新建 SalesOrder、替换 UUID/order_no、解除 source binding、丢失 source-owned details 或形成 identity conflict；跨报表差异记录为 `inside_order_no_drift` informational evidence。
- Query audit：6086103 `order_discovery` 使用 empty query；6087105 已证明支持 `BillNo contains`；6086997 与 6087050 当前 catalog 只证明 `InsideOrderNo is` / `insideorderno is`。未证明 BillNo transport contract 的 report 不得猜测 fieldName/compareType，可由 Discovery 取得当前 InsideOrderNo 查询，但结果必须回绑原 SalesContractNo / SalesOrder UUID。
- 证据：Phase 2B2.2 全量只读验证的 before/after Discovery 均为 511、hash `dbc00320725a981e248dfda1fdfd08b105385ad02c9de4b90c20d768d7b1be78`；511/511 BillNo queries 成功，8 个旧 missing 全部以相同 BillNo 找回且全部产生合法 drift；PI2512-121 从 Discovery `5384/086-1(46021-N)` 对应到 6087105 `5466/086(46021-N)`，颜色数量 9000 与合同一致。

### D-079 6087105 正式取代 6086997 作为 SalesOrder 颜色/分码来源

- 日期：2026-09-11
- 状态：Active；用户已明确批准 source replacement。
- 决定：6087105 是正式当前 SalesOrder color/size source，固定 query 为 `{ salesContractNo }` → `BillNo contains`，返回后 exact normalized BillNo filter。6086997 catalog、adapter、tests 与 Phase 2B2 证据保留为 legacy / historical，不再作为正式当前 SalesOrder color source。
- Missing/invalid：6087105 没有 exact BillNo rows 时为 `missing`，关键行异常时为 `invalid`；两者都是颜色 enrichment 状态，均不得阻止 SalesOrder 创建。InsideOrderNo drift 既不 invalid 也不 missing。
- 边界：本决定不执行真实 PostgreSQL bootstrap、不切换 Browser Order Center、不写 Ainuoke/Browser/Quote/Style Progress/Scheduling/Closing。当时的下一步 fresh Bootstrap Preview 已由 D-081 完成；real bootstrap 仍需另行授权。
- 证据：Phase 2B2.2 全量验证 511/511 query success、511 exact BillNo orders、1390 exact rows、505 usable、0 missing、6 invalid、505/505 usable quantity parity；before/after stale guard stable。

### D-078 正式 SalesOrder 编号、bootstrap scope、source disappearance 与 retention policy

- 日期：2026-09-11
- 状态：Active；补充 D-076/D-077 在真实 bootstrap 前待确认的业务政策，但不授权真实 bootstrap、Browser cutover 或 6087105 source replacement。
- `order_no`：由 server/PostgreSQL 全局递增生成 `SO-00000001`、`SO-00000002`……，用户不可编辑。PostgreSQL UUID 仍是真正技术 identity；InsideOrderNo 与 SalesContractNo 是独立 source facts，不得代替 UUID 或互相推导。
- Scope：正式 bootstrap 组织范围为 `current_account_visible`。每次必须使用 fresh complete Discovery；505、507、511 等历史/当前 total 都只是观察快照，不是固定业务常量，Status 继续不参与 inclusion/exclusion。
- Disappearance：正式 SalesOrder 建立后，source 从 Discovery 消失不触发 hard delete、auto-cancel、UUID replacement 或 source unbind。系统标记 missing、保留历史；source 重新出现后恢复 seen。
- Retention：长期保存 normalized current source mirror、source/discovery hash、fetchedAt/lastSeen/missing 等必要时间和 reconciliation metadata；默认不长期保存完整 raw upstream payload。
- 证据：用户对 Phase 2B2.1 的明确规则确认、`docs/BUSINESS_RULES.md`、`docs/features/SALES_ORDER_PERSISTENCE.md`。Sequence 已由 D-081 / migration `0003` 实现；tombstone schema 与真实 bootstrap 写入仍属于后续独立 Gate。

### D-077 PostgreSQL SalesOrder 采用稳定 aggregate + immutable source binding + current source mirrors

- 日期：2026-09-11
- 状态：Active；落实 D-076 的逐领域 server persistence 与 clean-bootstrap 方向，但不授权真实 bootstrap 或 Browser cutover。
- 决定：Phase 2B1 使用 PostgreSQL UUID 作为正式 SalesOrder identity；`sales_orders` 保存规范化唯一 `order_no`、不可变 creation provenance、Zhixu lifecycle 和 optimistic version。Ainuoke source identity 通过 `sales_order_source_links` 唯一且不可换绑；当前合同头与分色事实存入独立 typed mirror tables，refresh 只替换 source-owned slice，不覆盖 aggregate identity/provenance/version。
- 事务/审计：`createAinuokeSalesOrder` 在 source-scoped advisory lock 和单 PostgreSQL transaction 中完成 aggregate/link/current mirrors/server OperationLog。重复 source identity 幂等返回既有 ID/version；任一步失败整体 rollback。OperationLog actor 只能由 TrustedIdentity 注入，不能从业务 input 或 request body 接受。
- API/边界：本阶段只开放带 Trusted Session + `order.view` 的 list/detail GET，返回 composed DTO。Browser Order Center 仍使用 Browser Repository；没有 live Ainuoke read/write、真实 505 bootstrap、Browser migration/dual-write/cutover，也没有 Quote、Style Progress、Scheduling 或 Closing migration。
- 下一步：Phase 2B2 只构建 Discovery/detail-read → bootstrap candidate → reconciliation → preview report，不执行真实正式 bootstrap。真实写入、cutover 与 Browser retirement 均需后续独立 Gate。
- 证据：`database/migrations/0002_sales_order_foundation.sql`、`server/sales-orders/`、`server/app.ts`、`server/integration/postgres.integration.test.ts` 与 `docs/features/SALES_ORDER_PERSISTENCE.md`。

### D-076 正式持久化采用 Node/TypeScript API、可信 RBAC 与逐领域切换

- 日期：2026-09-10
- 状态：Active（Node/PostgreSQL/migration/逐领域切换）；当前开发身份/session 要求由 D-093 临时替代。此决定替代 D-002 作为未来正式生产目标，但 legacy static + `api_dispatch` 路径在独立退役 Gate 前继续兼容运行。
- 决定：正式架构为 Browser → same-origin `/api/v1/*` → Node/TypeScript application/repository → PostgreSQL 16。新业务规则留在 TypeScript，不扩展通用 SQL/表名/op dispatch 或复杂 PL/pgSQL controller。
- Migration：`database/migrations/NNNN_*.sql` 只前进；`schema_migrations` 保存 filename/checksum/applied_at/duration，advisory lock 串行化 runner，每文件 transaction，checksum drift/missing file/failure fail closed。没有自动 down，回退使用 forward fix 或经授权的已验证 restore。
- Identity/RBAC：`app_users` 是唯一 identity source，以不可变 UUID `public_id` 对外；V1 session 只持久化 token digest。授权关系为 users/roles/permissions/user_roles/role_permissions，权限目录复用现有纯 TypeScript `PermissionKey`，只按 key 授权且没有角色名/admin bypass。
- Audit：server `operation_logs` 与 legacy `audit_logs` 分离；actor 使用内部 FK + stable public ID/name snapshots，由 trusted session context 注入，数据库拒绝 update/delete。现有 browser OperationLog 在领域 cutover 前继续独立运行，不做长期未对账双写。
- Cutover：每个业务领域必须独立完成 schema/repository/service transaction/authorization/OperationLog/backfill/reconciliation/read-write cutover 后才能退休 browser store。Phase 1 不创建 SalesOrder/Quote/Scheduling/Closing/Style Progress/Ainuoke/附件业务表，也不迁移浏览器数据。
- 证据：`server/`、`database/migrations/`、`Dockerfile.server`、`server/integration/postgres.integration.test.ts` 与 `docs/features/SERVER_PERSISTENCE.md`。

### D-044 业务表格采用 Fit-first 个人布局，工作台身份信息去重

- 日期：2026-09-04
- 决定：正式 `DataTable` 的列宽与稳定列顺序按 `User + Table` 保存；旧 width-only 偏好向前迁移，删除列忽略、新列按默认顺序追加。Preferred Width 参与可用宽度比例 fit，不得把主业务列表的横向滚动当作默认交互。
- 决定：Desktop Sidebar 支持按用户保存的展开/折叠；基础设置与系统设置菜单只因用户动作打开，pathname 只负责高亮并在切换时关闭临时菜单。
- 决定：订单 Header 负责身份，Summary 只保留有效数量、合同交期、生产状态与下一步；正式 Ainuoke Order 不提供普通数量/合同交期覆盖入口。生产排单移除重复摘要与大异常 Banner，组选择器压缩后固定在 AppShell 唯一主滚动的顶栏下方。
- 边界：报价成本录入矩阵、关账分组汇总、Ainuoke 对照表和附件表等具有固定业务语义的自定义表不允许任意重排；它们仍须 fit-first 或使用窄屏 Record/Card，不能用隐藏 scrollbar 伪装溢出。
- 证据：`components/foundation/data-table.tsx`、`table-preference.ts`、`sidebar-preference.ts`、Quote/Order/Production/Closing UI、Second Acceptance tests 与截图目录。

### D-042 关账归属保存月度事实快照，锁定后只允许有原因地重开

- 日期：2026-08-28
- 决定：正式关系为 `SalesOrder → ClosingAllocation[]`，`ClosingAllocation.scheduleAssignmentId` 可空；关账数量独立于订单数量、排单数量和完成数量。内部、外发与待分配可在同一订单、同一月份并存，关账事实不得写回 SalesOrder 或 ScheduleAssignment。
- 决定：`ClosingAllocation` 在保存时冻结订单类型、销售单价、加工单价/币种、汇率、税率和执行方；加工产值原币为 `quantity × closingProcessingUnitPrice`，USD 按关账汇率快照折算 RMB，经销销售产值为 `quantity × salePriceSnapshot ÷ (1 + taxRateSnapshot / 100) ÷ 10000`，加工订单销售产值不适用。计算集中在 Closing Service。
- 决定：`ClosingPeriod` 生命周期为 `open → confirmed → locked`。锁定拒绝普通 mutation；重新打开需要 `closing.reopen` 与原因。排单变化不静默改写既有关账，Service 以 ScheduleBasisSnapshot 识别 stale，用户显式同步或保留快照。
- 决定：浏览器 schema 升至 v8，只新增稳定 `closing-center` record；v7 其他 payload 原样重封装。关账动作复用唯一 OperationLog，权限、SearchProvider、订单投影与 Backup/Restore 同步接入。
- 边界：不实现应收应付、发票、付款、总账、利润核算或 PostgreSQL 关账表；根路径旧 ERP 数据库不修改。D-041 中“关账尚未实现”的阶段性边界自本决定起被替代，排单领域决定本身继续有效。
- 证据：`features/closing-center/`、`app/closing-center/`、订单详情关账投影、ClosingSearchProvider、数据生命周期接入和 `tests/closing-center.test.mjs`。

### D-041 排单事实独立于单款 SalesOrder，并由 Service 统一投影（Superseded by D-043）

- 日期：2026-08-28
- 决定：正式关系为 `SalesOrder → ProductionPlan[] → ScheduleAssignment[]`。Assignment 通过 `productionPlanId` 归属计划，不重复保存 `salesOrderId`；内部执行只引用 ProductionGroup，外发只引用 OutsourceFactory，一单允许多计划、多执行方和内部/外发混合。
- 决定：SalesOrder 不保存执行方式、执行方、排单数量、完成数量或生产状态。订单有效量、计划量、排单量、内部/外发量、完成量、执行模式、生产状态与 DeliveryPlan 累计交期风险全部通过 `production-scheduling-service.ts` 计算。订单数量变化不自动修改排单，超额只提示不截断。
- 决定：schema 升至 v7，仅新增稳定 `production-scheduling` record；v6 其他业务 payload 原样重封装。排单动作复用 OperationLog 和现有 schedule 权限，SearchProvider/Backup/Restore 同步接入。停用基础资料不能用于新排单，但历史引用保持可读。
- 边界：不创建 ClosingPeriod、ClosingAllocation、关账中心、产值计算、锁账或重开；不修改旧 PostgreSQL `orders/schedules/audit_logs`。
- 证据：`features/production-scheduling/`、`app/production-scheduling/`、订单详情摘要、ScheduleSearchProvider、数据生命周期接入与 `tests/production-scheduling.test.mjs`。

### D-040 一张 SalesOrder 只允许一个款式

- 日期：2026-08-27
- 状态：Superseded by D-043。数量口径、混合执行、Service Projection、权限与旧 PostgreSQL 隔离继续有效；ProductionPlan 中间层和 Assignment.productionPlanId 已被替代。
- 决定：SalesOrder 同时承担订单身份与单款执行单位，不再拥有 `OrderItem[]`。Quote 来源、款式、初始数量、执行资料、附件、DeliveryPlan、OrderQuantityChange、OrderPriceVersion 与 `currentPriceVersionId` 均直接属于 SalesOrder；当前价格只能通过该指针读取，损坏时禁止 fallback。
- 决定：Quote 直接生成 SalesOrder；翻单关系为 `SalesOrder → SalesOrder`，只保留 `sourceOrderId`，`sourceOrderItemId` 正式废弃。相同 `customerPoNo` 可以对应多张不同单款订单，不能因此合并。
- 决定：v5→v6 的单款 payload 迁移保持有效，稳定 `sales-orders` key 不变；当前整体 schema 已由 D-041 升至 v7。v5 单 Item 保留原订单 ID/订单号，多 Item 逐款拆单；确定性旧 Item→新 SalesOrder mapping 保护翻单链路、诊断和旧日志展示。旧 OperationLog 不改写，新日志不再写 `orderItemId`。
- 后续：`SalesOrder → ProductionPlan → ScheduleAssignment` 已由 D-041 实现；`ClosingAllocation.salesOrderId` 与可空 `scheduleAssignmentId` 仍只是未来边界。本决策不创建 ClosingPeriod、ClosingAllocation 或关账中心，也不修改旧 PostgreSQL orders/schedules。
- 证据：`features/order-center/model/order.ts`、`migration/order-v5-to-v6.ts`、Order Service/Repository/UI、OrderSearchProvider、订单日志/备份适配与 `tests/order-center.test.mjs`。

### D-038 订单、排单与关账先共享稳定基础设施，业务实体延后实现

- 日期：2026-08-26
- 决定：先建立独立 `operations-settings` 领域保存生产组、外发厂、默认销售产值税率和月度生产目标；生产组/外发厂以稳定 ID 引用、允许同名并通过停用保留未来历史引用。浏览器 schema 升至 v4，v3 → v4 只增加独立记录并保留既有 payload 与未知字段。订单、排单和关账权限键先进入统一 RBAC，但报价员和查看员的既有权限不自动扩大。
- 决定：审计继续扩展唯一的追加式 `OperationLog`，设置写入使用一次业务操作一个 `operationId` 并保存字段级 `changes[]`；新上下文 ID 只作未来关联预留，不新建第二套 `AuditEvent`。未来订单、排单、关账业务对象仍需独立设计和实现。
- 决定：`OrderType` 复用 `processing | distribution`，执行方式为 `internal | outsource`，关账期间状态为 `open | confirmed | locked`。外发厂引用未来应落在排单分配；订单数量、排单数量、完成数量保持独立。默认税率只作为创建关账快照时的来源，已确认/锁定月份不得实时读取全局设置。
- 原因：先稳定跨模块身份、权限、审计和数据保护边界，避免未来订单/排单/关账各自复制一套主数据或在没有正式模型时污染现有报价和 PostgreSQL 旧表。
- 证据：`features/operations-settings/`、`features/shared-domain/model/operations.ts`、权限与 OperationLog 扩展、local data v4 migration、`tests/operations-infrastructure.test.mjs` 和 `docs/features/OPERATIONS_FOUNDATION.md`。

### D-037 面料单耗统一为四位正式业务值，审计日志扩展到设置与批量导出

- 日期：2026-08-26
- 决定：kg/meter 面料公式先计算原始值，再在 `quote-calculations.ts` 统一按第五位四舍五入到四位；面料成本、UI、正式 Excel 和占位符 Excel 都消费该值。当前架构的单耗是明确的计算派生值，因此不在 FabricCostLine 冗余保存第二份 raw/stored 字段，也不原地改写历史 Revision；历史导出按同一读取规则规范化。Excel 写 number，格式为 `0.0000`。
- 决定：审计继续使用唯一 `OperationLog`，扩展品牌、客户业务员、系统报价设置、制作预设和 PriceVersion 预设切换事件。批量导出只保存完整的最小业务快照清单，不保存 Quote/Blob 大对象。
- 原因：单耗必须在成本、显示和导出间可解释一致；关键主数据和系统设置写操作也必须能按稳定 ID 与字段差异追溯。
- 证据：`quote-calculations.ts`、两个 Excel exporter、`settings-operation-logs.ts`、批量导出日志接线及相关自动化测试。

### D-036 USD 工价人民币折合使用固定 1.13 系数

- 日期：2026-08-26
- 决定：当 PriceVersion 加工币种为 USD 时，统一由 `convertedLaborRmb` 计算 `原始 USD 工价 × PriceVersion 汇率 × 1.13`；固定 `1.13` 与 PriceVersion 的 `markupRate` 是两个独立业务概念。CNY 工价直接使用用户录入人民币值。详情摘要、Sticky、Excel 和其他消费者读取 calculator 结果，不自行重复公式。
- 原因：USD 加工单价需要遵循明确的固定折算口径，同时保留各制作预设独立的报价成本加成率，避免两种“13%”语义混淆。
- 证据：`quote-calculations.ts`、`quote-presentation.ts`、报价摘要/加工费组件、Excel export mapper 和 `tests/quote-calculations.test.mjs`。

### D-035 制作预设与全部报价计算参数属于 PriceVersion 快照

- 日期：2026-08-26
- 决定：制作预设只在系统设置维护，但 `manufacturingPresetId`、预设名称、制作国家、加工币种、USD/CNY 汇率、`markupRate` 和运费策略均以 `PriceVersion.pricingParameters` 完整快照保存。应用预设只更新当前 PriceVersion 及其预设运费行；复制 PriceVersion 深复制该快照并清除客户确认。计算、展示和 Excel 导出只读取目标 PriceVersion 快照。旧 Revision 级参数仅在 schema v2 → v3 读取迁移时使用，迁移后不再保存。
- 原因：同一 QuoteRevision 必须同时支持不同制作国家、币种、加成和运费口径，且系统预设后续变化不能污染任一已有或历史 PriceVersion。
- 证据：`quote-view-model.ts`、`quote-settings.ts`、`quote-calculations.ts`、`mock-quote-repository.ts`、报价设置/导出组件和 `tests/price-version-manufacturing-preset.test.mjs`。

### D-033 面向客户的最终成衣报价统一截断到一位小数

- 日期：2026-08-26
- 决定：内部成本与成衣销售单价计算保持原始精度；所有面向用户的最终成衣报价显示及客户 Excel 输出统一调用共享 formatter，保留一位小数并使用截断而非四舍五入，例如 `41.25 -> 41.2`。空值继续显示/导出为空，明确 0 显示 `0.0`。
- 原因：这是客户报价口径，不能由 React、列表和不同 Excel exporter 各自格式化并产生舍入差异。
- 证据：`features/quote-center/model/final-quote-format.ts`、报价展示组件、`features/quote-center/export/` 和相关测试。

### D-032 Quote Center 浏览器数据采用稳定命名空间与非破坏性迁移

- 日期：2026-08-25
- 决定：Quote Center 与新订单中心所有可序列化长期数据写入稳定 `zhixu.erp.local.*` localStorage namespace，当前 `schemaVersion = 6`；旧报价 sessionStorage、旧 envelope 和旧带版本 localStorage key 只作为迁移来源。启动时优先读取已有稳定数据，其次迁移旧数据，只有空 namespace 才执行一次 Seed。附件与用户模板继续使用原 IndexedDB database/store，并纳入显式 JSON 备份/恢复。自动流程不删除旧 key，数据清空只允许在数据管理页二次确认执行。v4 增加 `operations-settings`，v5 增加 `sales-orders`，v6 仅迁移多款订单 payload，其他记录不重写。
- 原因：DEV 3001 已承载长期人工验收数据；sessionStorage、版本化 key 和解析失败后静默回退 Seed 会让数据在关闭标签页、版本升级或数据异常时丢失或看似消失。
- 证据：`features/data-management/`、各 browser repository、`tests/data-lifecycle.test.mjs`、`docs/features/DATA_LIFECYCLE.md`。

### D-031 Quote Detail 宽表按内容宽度铺满，半屏操作固定四列

- 日期：2026-08-24
- 决定：成本 Card 实际内容宽度 `>=1040px` 时使用单行 Wide renderer，面料/辅料/其他费用采用 `table-layout: fixed` 与业务权重百分比，不设置会超过 Card 的固定最小宽度；`700–1099px` viewport 保持完整两行 Compact 编辑，True Mobile 规则不变。全部 Compact/Tablet 的普通与 Sticky 操作区使用四列等宽 Grid，只有 `>=1440px` Large Desktop 自然横排。顶部常驻操作移除“操作记录/删除报价”文字按钮，两项能力连同权限和 handler 收进复用的“更多”入口。Sticky 触发状态源与时机不变。AppShell 客户端模式在浏览器绘制前解析，避免服务端 Desktop fallback 在列表/详情切换时闪现展开侧栏。
- 原因：在 1920×1200、系统/浏览器缩放后的约 1230px CSS viewport 中，实际 Card 只有约 1091px；旧 1230/1160px 固定表宽必然产生无意义横向滚动。半屏操作使用 flex 时也不能稳定控制行密度。
- 证据：`cost-table.tsx`、`quote-editor.tsx`、`quote-center.css`、`responsive.css`、相关响应式测试及 DEV 浏览器 1920/1230/785 实测。

### D-029 新建报价主数据采用嵌套就地创建与显式保存边界

- 日期：2026-08-24
- 决定：品牌和当前品牌下的客户业务员通过 SearchableSelect 的条件创建项打开 Quick Create Modal；品牌默认辅料选择器可在 Modal 内继续打开 body Portal Drawer，并把新记录写入正式 Trim Library。只有主数据 repository 在用户明确保存时写入；报价草稿仍遵守 Lazy Create。新建资料立即选中，默认辅料只保存 Library ID 与长期 override，应用报价时再生成新成本行快照。已有用户成本数据时继续使用保留、应用、取消三向保护。
- 原因：用户需要在新建报价上下文中补齐缺失主数据，同时不能丢失草稿、复制伪 Library 数据、污染历史 Revision 或因快建而产生空白报价。
- 证据：`components/foundation/searchable-select.tsx`、`components/foundation/drawer.tsx`、`features/basic-settings/components/quick-master-data-create.tsx`、`features/basic-settings/components/master-data-forms.tsx`、`quote-editor.tsx` 和 `tests/quick-master-data.test.mjs`。

### D-028 ERP 全局搜索使用权限感知的 Provider 注册表

- 日期：2026-08-23
- 决定：全局搜索 UI 只负责 Command Palette、键盘选择和导航；各业务模块通过 `SearchProvider` 提供查询与结果投影，由 `SearchRegistry` 在查询前执行 Provider 权限判断。第一阶段 Quote Provider 复用 QuoteRepository，只返回列表级非成本字段；最近访问按 mock userId 隔离并再次经过 Provider 权限过滤。
- 原因：把报价查询硬编码在 Palette 会阻塞订单、排单、采购等模块扩展；在查询后才隐藏结果会产生权限信息泄露和不必要数据读取。
- 证据：`features/global-search/`、`components/foundation/app-shell.tsx`、`tests/global-search.test.mjs` 和 `docs/features/GLOBAL_SEARCH.md`。

### D-027 Quote Center 日志在保存事务后独立追加

- 日期：2026-08-23
- 决定：Quote Center 第一阶段 OperationLog 使用独立模型和 localStorage repository，不写入 Quote、QuoteRevision 或 PriceVersion。日志以 repository 保存成功为边界，对上次已保存快照与本次快照生成字段差异；repository 只暴露追加和按报价读取，时间线没有编辑/删除入口。
- 原因：输入过程不是已落地业务事实；把日志塞入 Revision 会污染报价快照并让日志与被审计对象互相嵌套。保存后差异既能记录成本前后值，也避免逐字符日志噪音。
- 证据：`features/operation-logs/`、`quote-editor.tsx`、`tests/operation-logs.test.mjs` 和 `docs/features/OPERATION_LOGS.md`。

### D-026 Quote Center 第一阶段权限使用可扩展前端 RBAC

- 日期：2026-08-23
- 决定：Quote Center 第一阶段建立独立的 `User -> Role -> PermissionKey[]` mock 权限模型。Foundation Button 统一接收权限键并保持无权限操作可见 disabled；复杂编辑区同时使用权限上下文进入只读状态。权限状态只存 localStorage，不写入报价快照，也不与根路径 ERP 的 PostgreSQL 账号体系静默合并。
- 原因：订单、排单、采购等未来模块需要稳定权限目录；把角色名称判断散落到页面会堵死扩展，也无法统一无权限反馈。
- 证据：`features/permissions/`、`components/foundation/button.tsx`、用户权限路由、Quote Center/基础设置接入和 `tests/permissions.test.mjs`。

### D-001 双报价路径暂时隔离

- 日期：2026-08-21 前已形成
- 决定：根路径 ERP 报价继续使用 PostgreSQL API；Quote Center 使用自己的领域模型和 mock repository，不连接旧 `/api/quotes`。
- 原因：两者的数据结构、Revision/PriceVersion 语义和计算口径不同。
- 证据：`app/page.tsx`、`database/001_schema.sql`、`features/quote-center/repository/`。

### D-002 本地生产运行使用静态应用 + PostgreSQL

- 日期：当前仓库基线
- 决定：本地 Docker 由 PostgreSQL 容器保存业务数据，Shell 静态服务器将 `/api/*` 交给 `api_dispatch`。
- 证据：`Dockerfile`、`docker-compose.yml`、根目录 `docker-entrypoint-app.sh`、`docker-serve.sh`。

### D-003 Quote Revision 是完整快照

- 日期：2026-08-21 前已形成
- 决定：Revision 保存某次完整报价状态；PriceVersion 是 Revision 内的并列价格口径。新 Revision 深复制并清除客户确认，历史 Revision 只读。
- 证据：`features/quote-center/model/quote-view-model.ts`、Revision 管理和测试。

### D-004 默认 Revision 使用稳定 ID 指针

- 日期：2026-08-21 前已形成
- 决定：`defaultRevisionId` 是当前默认 Revision 的权威指针；读取旧数据时才兼容 `currentRevisionId`。
- 证据：Quote view model 和 revision helper。

### D-005 Quote Center 统一使用 markupRate

- 日期：2026-08-21 前已形成
- 决定：Quote Center 报价加成使用 `cost × (1 + markupRate / 100)`；不复用旧 ERP 的毛利率除法公式。
- 证据：Quote Center calculation 和测试。

### D-006 默认辅料引用库，报价使用快照

- 日期：2026-08-21 前已形成
- 决定：品牌/客户业务员默认辅料保存库 ID 和长期 override；应用到报价时生成带新 row ID 的独立成本行，用量保持空。
- 证据：`features/basic-settings/` 默认资料服务和测试。

### D-007 基础资料与 Quote Revision 解耦

- 日期：2026-08-21 前已形成
- 决定：品牌、客户业务员、面料库和辅料库不放入 Revision；Revision 只保留使用时的报价快照。
- 证据：基础设置模型、Quote view model 和快照测试。

### D-008 列表偏好按用户隔离

- 日期：2026-08-21 前已形成
- 决定：Quote Center 可见列配置带 `userId`，当前 mock 用户也不得写成系统唯一全局列配置。
- 证据：Quote list preferences repository 和测试。

### D-009 全局费用允许多条并保护覆盖

- 日期：2026-08-21 前已形成；状态：Superseded by D-089（2026-09-21）
- 决定：全局费用为 0..N 条，通过稳定设置 ID 同步到当前默认 Revision；用户覆盖过的行不被静默覆盖。
- 取代原因：正式默认设置模型已收敛为每个 System / Brand / CustomerSalesperson 作用域最多一个 nullable `DefaultOtherCost`，并在新建 Quote 时复制为独立快照；Quote 自身的 `OtherCostLine` 仍为 0..N，历史明细不变。
- 证据：global cost model/service 和测试。

### D-010 表单提交优先使用 HTML form 语义

- 日期：2026-08-21 前已形成
- 决定：局部 Modal/Form 由 Foundation FormShell 统一 Enter 提交和防重复规则；整页报价不因普通 Enter 保存。
- 证据：`components/foundation/form-shell.tsx`、`form-enter.ts` 及测试。

### D-011 详情页使用 query id 兼容静态导出

- 日期：2026-08-21 前已形成
- 决定：报价详情路由为 `/quote-center/detail?id=...`，与当前静态导出方式兼容。
- 证据：`app/quote-center/detail/page.tsx` 和 Quote Center 导航代码。

### D-012 附件二进制与 Revision 引用分离

- 日期：2026-08-21
- 决定：QuoteRevision 保存图片/文件附件 ID 快照和款式图 ID；纯前端阶段由 AttachmentRepository 的 IndexedDB 实现保存 metadata 与 Blob，不将大文件写入 localStorage/sessionStorage。
- 原因：Revision 需要复制引用而不是复制文件，历史版本必须保持可下载，同时为未来 Object Storage/API repository 留出替换边界。
- 证据：`model/quote-attachments.ts`、`repository/attachment-repository.ts`、`repository/indexeddb-attachment-repository.ts` 和附件测试。

### D-013 正式报价以模板驱动的按需 Excel 导出

- 日期：2026-08-22
- 决定：Quote Center 的正式 Excel 导出以 `templates/quote-export-template-v1.xlsx` 为唯一版式基准；用稳定标签解析模板并动态扩展五个成本区域。一个 Revision 生成一个 Workbook，一个 PriceVersion 生成一个 Sheet。ExcelJS 只在用户打开导出流程后动态加载，导出数值来自现有 Quote Center 计算函数和快照，不新增 Excel 公式口径。
- 原因：保持正式模板外观、历史快照和应用内计算一致，同时避免 Excel 库进入报价页首屏依赖。
- 证据：`features/quote-center/export/`、`quote-export-modal.tsx`、`tests/quote-excel-export.test.mjs` 和导出验收工作簿。

### D-014 批量图片先确认再写入附件仓库

- 日期：2026-08-22
- 决定：剪贴板或拖放加入的多张图片先保存在 Modal 的临时待添加列表中；用户确认后才通过 AttachmentRepository 批量写入。批次中途失败时补偿删除本批已写入项，已有款式图绝不被自动覆盖。
- 原因：避免粘贴/拖放瞬间产生不可见持久化和半批次状态，同时保留 Revision 附件引用与底层 Blob 分离的既有边界。
- 证据：`attachment-panel.tsx`、`quote-attachment-upload.ts`、`quote-attachments.ts` 和 `tests/quote-attachments.test.mjs`。

### D-015 Excel 工价双列复用系统人民币计算结果

- 日期：2026-08-22
- 决定：CNY 工价只写 RMB/件；USD 工价同时写系统计算得到的 RMB/件与原始 USD/件。导出映射层读取现有计算结果，导出器不自行执行汇率换算。
- 原因：确保 Excel 与 Quote Center 页面只有一套工价换算口径，并保持空值与显式 0 的区别。
- 证据：`quote-export-mappers.ts`、`quote-excel-exporter.ts` 和 `tests/quote-excel-export.test.mjs`。

### D-016 导出模板使用版本化 Definition + IndexedDB Blob

- 日期：2026-08-22
- 决定：模板 metadata 使用通用 `TemplateDefinition`，用户 xlsx Blob 由 `TemplateRepository` 存入 IndexedDB；现有正式报价模板继续作为内置默认和读取失败 fallback。
- 证据：`features/template-settings/`、模板设置路由与测试。

### D-017 客户报价模板硬隔离内部 EstimateCost

- 日期：2026-08-22
- 决定：客户模板验证拒绝 `estimate.*`；Customer Quote Export 输入模型不包含 EstimateCost，现有“实际成本”列也保持空白。
- 证据：template validation、quote placeholder exporter、模板/估算测试。

### D-018 EstimateCost 是 Quote 级独立快照

2026-12-28 · Partially Superseded · Next 经销报价的方案内估、工作台和单方案议价以 D275-V3 为准。

- 日期：2026-08-22
- 决定：Quote 同时最多一个 active EstimateCost，并可保留多个历史；它由用户从指定 QuoteRevision 主动生成，不属于 Revision 或 PriceVersion。重新生成归档，恢复通过 Clone。
- 证据：`model/estimate-cost.ts`、`estimate-cost-panel.tsx` 和测试。

### D-019 批量汇总复用 QuoteList 单一列定义

- 日期：2026-08-22
- 决定：Quote Center UI 与内部汇总 Excel 共用 `quote-list-column-definitions.ts`；每款模式使用 aggregate/range，每 PriceVersion 模式读取版本自身。
- 证据：quote list、batch exporter 和批量导出测试。

### D-020 报价详情只保留一个 Sticky 状态源

- 日期：2026-08-22
- 决定：报价摘要、操作按钮、快速导航由一个 sentinel、一个 IntersectionObserver 状态和一个 sticky container 同步控制；普通快速导航不再独立 sticky。
- 证据：quote editor、quick navigation、Quote Center CSS 和导航测试。

### D-021 DEV 与 PROD Docker 使用明确的版本边界

- 日期：2026-08-22
- 决定：DEV 固定为 `127.0.0.1:3001`，直接运行当前源码并支持 HMR；PROD Docker 固定为 `127.0.0.1:3000`，只有显式 rebuild 才更新。Docker 必须在 builder 阶段从当前 build context 构建源码，不能复制宿主旧 `dist`。两套环境都自动生成并暴露 Build Info；HTML/Build Info 不长期缓存，hash 资源可 immutable 缓存。
- 原因：消除“源码已更新但浏览器仍显示旧 production 容器”的判断歧义，并让运行实例版本可以直接核验。
- 证据：`vite.config.ts`、`Dockerfile`、`docker-compose.yml`、`docker-serve.sh`、`scripts/dev.ps1`、两个 rebuild 脚本与 `tests/local-runtime-observability.test.mjs`。

### D-023 全局设备模式由 viewport 与交互能力共同决定

- 日期：2026-08-23
- 决定：全局 Navigation Mode 不再使用纯 width 判定。True Mobile 必须同时满足 viewport `<768px`、`pointer: coarse`、`hover: none`；细指针且可 hover 的窗口在 `<1440px` 时进入 Compact Desktop，包括 650–900px 的笔记本半屏。触摸设备 768–1023px 使用 Tablet。AppShell 将共享 helper 结果写入 `data-responsive-mode`，Bottom Navigation 只在 React 判定为 Mobile 时渲染。Quote Center 的搜索、类型、状态在全部模式保持单行 6:2:2，不再提供筛选 Sheet。
- 原因：ERP 的窗口宽度不能代表设备类型；Windows/Mac 半屏仍需完整导航、表格和报价操作。
- 证据：`components/foundation/responsive.ts`、`components/foundation/app-shell.tsx`、`app/globals.css`、`app/quote-center/responsive.css`、`features/quote-center/components/quote-list.tsx`、`tests/responsive-mobile-batch1.test.mjs`。

### D-026 quoteCode 保留但退出常规业务展示

- 日期：2026-08-24
- 决定：`Quote.quoteCode` 继续作为内部识别、搜索、日志、调试和导出 fallback 字段；详情标题、Sticky 摘要、搜索/最近访问和移动报价卡不主动展示。报价编号列表列保留为个人可配置字段，新用户默认隐藏。
- 证据：Quote Editor、Quote List、Quote Search Provider、quote settings 和 `tests/batch4-1.test.mjs`。

### D-027 基础设置与系统设置按资料性质分组

- 日期：2026-08-24
- 决定：基础设置只承载品牌、客户业务员、面料库和辅料库；系统设置承载报价设置、模板设置、用户权限和操作日志。模板/权限旧路由保留 bookmark 兼容，但导航归属为系统设置。
- 证据：`components/foundation/app-shell.tsx` 与系统设置路由。

### D-028 Sidebar 只有中间导航滚动且隐藏 scrollbar

- 日期：2026-08-24
- 决定：Desktop/Compact Sidebar 的 Brand/Organization 与 User Footer 固定，Navigation 独立滚动；Firefox `scrollbar-width:none` 与 WebKit scrollbar 隐藏仅影响视觉，不取消滚轮、触控板和 touch scroll。展开子菜单不得改变 Sidebar/Main 宽度。
- 证据：AppShell、`app/globals.css` 和 Batch 4.1 测试。

### D-029 全局 Audit Log 复用统一 OperationLog 数据源

- 日期：2026-08-24
- 决定：报价 Timeline 和系统全局 Dense Table 使用同一个 append-only OperationLog repository；全局读取只增加 `list()`，不提供 edit/delete。非报价系统动作允许 `quoteId=null`，由 module/entity 标识。
- 证据：`features/operation-logs/`、系统操作日志路由和权限 `audit_log.view`。

### D-030 全局搜索打开统一并由 query 驱动详情重载

- 日期：2026-08-24
- 决定：搜索结果、最近访问、鼠标点击和 Enter 统一经过 `openSearchResult`；打开前重新检查 Provider 权限。Quote Detail Loader 订阅 query `id` 并以 `Quote.id` 作为 Editor key，确保同路由导航和 Browser Back 都重载正确报价。
- 证据：Global Search Palette、Quote Detail Loader 和 Batch 4.1 测试。

### D-044 订单详情以款号为主、系统订单号只读

- 日期：2026-08-29
- 决定：单款 SalesOrder 详情以 `styleNo` 作为主标题，订单号由系统生成并只读弱化；客户 PO 归入单款执行资料。平均日产仅作为排单参考，不在普通订单详情中作为日常编辑字段展示。
- 原因：订单执行人员首先按款识别工作对象，同时避免系统身份字段被误改。

### D-045 订单详情离开必须保护未保存内容

- 日期：2026-08-29
- 决定：有未保存修改时，返回列表提供继续编辑、放弃并返回、保存并返回三种选择；保存并返回必须等待持久化成功后再导航。
- 原因：避免因路由切换丢失订单编辑内容，也避免保存失败后仍离开页面。

### D-046 排单中心采用生产组总览到单组队列的信息架构

- 日期：2026-08-29
- 决定：主入口先展示每个生产组一张聚合卡，再进入单组高密度队列；未排订单和异常保持独立视图。总览数量随生产组数量增长，不随款式数量成倍膨胀。
- 原因：生产管理首先按执行组查看负荷和队列，同时仍保留订单与异常入口。

### D-047 排单编辑不暴露内部工期口径

- 日期：2026-08-29
- 决定：UI 不显示“排期依据”或 `durationMode`。平均日产与所需工作日直接双向联动，以用户最后编辑的字段形成当前输入口径；正式计算仍由排单 Service 完成。
- 原因：减少内部模型术语对用户的干扰，同时保留两种常用录入方式。

### D-048 报价与订单列表复用统一 Table Preference

- 日期：2026-08-29
- 决定：列宽偏好通过 Foundation Repository 按 `userId + moduleKey + tableKey` 隔离保存；报价列表和订单列表复用 contract、各自拥有默认值和恢复默认能力。偏好不是业务数据，不写 OperationLog。
- 原因：统一个人视图能力，同时避免不同模块的列设置互相污染。

### D-049 结束排单将直接记录与队列建议明确分流

- 日期：2026-08-29
- 决定：首层结束弹窗同时提供“仅记录结束”和“结束并应用建议”；应用建议必须先展示后续排期变更预览，确认后才持久化。两条路径继续共享正式 ScheduleAssignment Service 与统一 OperationLog。
- 原因：常规结束操作不应被迫经过队列调整，同时任何后续排期移动都必须显式可见。

### D-050 面辅料跟进是低权威 Source

- 日期：2026-09-01
- 决定：《面辅料申购统计》只提供 Material Follow-up Source；销售合同与成衣分色分码继续分别作为订单字段和颜色数量的高权威来源。Style Progress 不反向覆盖正式订单。
- 原因：采购跟进表允许修正和缺行，不能替代合同与订单事实。

### D-051 当前预计到料日采用 Source / Effective / Actual 分层

- 日期：2026-09-01
- 状态：Superseded by D-065 / D-066。
- 原决定：`sourceMaterialDueDate` 保留来源，`expectedMaterialReadyDate` 是当前业务 Effective，累计入库达到需求推导 Actual 齐套日。首次导入与未人工修改的重导入跟随 Source；人工 Effective 不被重导入覆盖；恢复后使用当前 Source。Excel `厂供` 仅映射 `actualConsumption`。
- 原因：来源变化、人工判断和实际到料是不同时间事实，必须同时可追溯。

### D-052 款式进度只按销售合同号投影正式订单

- 日期：2026-09-01
- 决定：Style Progress 只用 `salesContractNo` 读取 SalesOrder；禁止款号、工厂款号、品牌或数量模糊匹配，禁止自动创建订单。无订单合同引导至艾诺科同步。
- 原因：复用正式订单去重与匹配边界，避免建立第二套 Matcher。

### D-053 逐物料物流复用现有排单和路线事实

- 日期：2026-09-01
- 状态：Superseded by D-065 / D-068。
- 原决定：逐物料建议扩展既有 `material-logistics-service.ts`，使用 Actual 齐套日，否则使用 Effective；使用最早相关正式 ScheduleAssignment，并在可行方式中选择最慢方式。缺排单或路线明确显示待配置，不猜运输方式。schemaVersion 11 将 Material ImportBatch、Raw、Demand、Events 与 Override 纳入既有 Backup / Restore。
- 原因：物流建议必须随排单与预计到料变化重算，同时保持唯一运输模型和恢复边界。

### D-054 未持久化的集货仓不得由 UI 或基础资料推断

- 日期：2026-09-01
- 状态：Active
- 决定：逐物料物流只把 `OrderExecutionTracking.supplyHubId` 视为订单的正式 SupplyHub。下拉首项、首个启用仓、唯一仓或唯一路线都不得自动成为业务事实；缺 Hub、Site、Route、TransportMode 时返回各自精确原因，只有 Hub 与 Site 均存在后才按稳定 ID 查路线。Style Progress 在具体 Batch 推荐或 Detail 中展示物流依据，主页面不重复整条依据卡；生产弹窗缺 Hub 时回显“未设置”。
- 原因：基础资料存在不等于订单已经选择；自动展示“宁波仓”会让用户误认为 D1935 已保存集货仓，并把前提缺失误报为路线缺失。

### D-055 Quote 搜索采用可组合的 AND 语法

- 日期：2026-09-04
- 状态：Active
- 决定：普通空格 token、`/字段 值` 结构化条件以及二者的组合均按 AND 计算；`/制作国家` 扫描 Quote 下全部 PriceVersion 的制作国家快照。
- 原因：报价人员需要在同一列表中把模糊身份信息与明确业务字段叠加筛选，不能因切换语法而丢失其他条件。

### D-056 颜色级取消是来源数量之上的追加调整

- 日期：2026-09-04
- 状态：Active
- 决定：部分取消不改写来源颜色行，以 append-only adjustment 计算有效数量；艾诺科重同步只更新来源数量，并保留全部人工取消记录。
- 原因：同步事实与人工业务决定必须分别追溯，重同步不得恢复已取消数量。

### D-057 默认加工币种只初始化新事实

- 日期：2026-09-04
- 状态：Active
- 决定：系统 `defaultProcessingCurrency` 当前默认 USD，只用于新建手工订单、新价格调整和新关账记录；既有订单价格、Quote 与 Closing 快照不重算。
- 原因：系统默认值是录入辅助，不是覆盖历史业务事实的全局口径。

### D-058 生产物料状态只消费 Style Progress Projection

- 日期：2026-09-04
- 状态：Active
- 决定：生产排单不再维护重复的手工物料日期；物料状态、异常与物流入口读取 Style Progress Projection。生产执行 UI 的承诺日期统一称为“拟定交期”。
- 原因：消除同一物料日期的双写与漂移，并让术语与当前业务语义一致。

### D-059 actualConsumption 读取 Excel 的精确数值列

- 日期：2026-09-04
- 状态：Active
- 决定：`actualConsumption` 读取表头“厂供”的实际用量数值，不再把“提供方式 = 厂供”转换为计划用量。旧错误快照仅在当前 ImportBatch Raw Snapshot 能确定对应数值时迁移，否则为 `null`。
- 原因：这是对已确认 Excel 列语义的实现纠正，不是新增的 AI 假设；供货方式与实际用量属于不同事实。

### D-060 关账采用月份总览到月份详情的工作流

- 日期：2026-09-04
- 状态：Active
- 决定：`/closing-center` 提供月份倒序、按年分组和状态筛选；`/closing-center/detail?month=YYYY-MM` 由路由月份决定归属、KPI、订单行和动作。`confirmed` 与 `locked` 保持独立，锁定后普通编辑被拒绝，高权限重开必须填写原因。
- 原因：月份状态需要先总览再进入单月工作面，同时确认与锁定承担不同控制强度，不能合并。

### D-061 厂供退出 Operational Material Control

- 日期：2026-09-05
- 状态：Partially Superseded；6087051正式订单查询的排除规则由D184替代，旧Browser/Excel范围保留。
- 决定：`提供方式=厂供` 保留 Raw Snapshot 与 Source Trace，但不进入采购跟进、未采购/待入库、齐套率、风险、物流推荐或 Expected Arrival Batch。普通 UI 只在存在厂供时显示“厂供信息”，不得把缺 PurchaseEvent 的厂供显示成未采购。
- 原因：厂供是来源信息，不是织序采购执行对象；把它纳入运营指标会制造虚假缺口。

### D-062 materialCode 降级为 Source Identity

- 日期：2026-09-05
- 状态：Active
- 决定：艾诺科 `materialCode` 只用于来源追溯，普通款式进度按 `salesContractNo` 内的 Canonical Material Group 展示真实物料。来源编码、规格和颜色继续保留在下层 Demand/Trace，不跨合同聚合。
- 原因：一个真实物料可能对应多个来源编码，Excel 行或编码不能直接充当用户物料身份。

### D-063 面料以名称、门幅、克重和唯一采购价归一

- 日期：2026-09-05
- 状态：Superseded by D-069。
- 决定：同一销售合同内，面料以标准化名称 + 门幅 + 克重 + 正常化后的唯一采购单价判定 Canonical identity。价格缺失或存在冲突时保持独立并显式标记，不取 first / last，也不计算平均采购价。
- 替代原因：当前业务明确要求同名面料在顶层合并，门幅、克重和采购价降级为组内 Variant 事实。

### D-064 辅料按标准化名称归一

- 日期：2026-09-05
- 状态：Superseded by D-069。
- 决定：同一销售合同内，辅料按标准化名称直接聚合；来源编码、规格和颜色不参与顶层身份，但必须保留在下层需求明细。
- 替代原因：D-069 以一条统一规则同时覆盖面料和辅料，并明确合同与物料类型隔离。

### D-065 Effective 是 Expected Arrival at SupplyHub

- 日期：2026-09-05
- 状态：Active
- 决定：Source 是艾诺科来源交期；Effective 正式定义为货物预计到达已持久化 SupplyHub 的日期，并由 Expected Arrival Batch 表达；Actual 只能由 InboundEvent 等实际事件产生。缺 SupplyHub 必须显示“集货仓未设置”，不得推断默认仓。
- 原因：跟进、运输推荐与预计到厂必须共享一个明确地点语义，同时保持来源、人工计划和实际事件分离。

### D-066 一个真实物料支持多批 Expected Arrival Allocation

- 日期：2026-09-05
- 状态：Active
- 决定：一个 Canonical Material 可保存多个 Expected Arrival Batch；Allocation 稳定引用 `materialDemandId`，允许一项 Demand 拆入多批和部分未安排，但全部批次累计不得超过需求数量，系统不得自动补齐。manual Batch 在重导入时保留，只有“恢复使用来源计划”才重新跟随 Source。
- 原因：真实到料经常分批且同一颜色跨批次，单日期模型无法表达执行事实。

### D-067 人工到料批次不绑定来源事件

- 日期：2026-09-05
- 状态：Active
- 决定：人工计划 Expected Arrival Batch 不强制绑定 PurchaseEvent、InboundEvent、ShipmentEvent 或 OutboundEvent，也不得按日期、数量、颜色或顺序自动猜测关联。计划与四类事件可以并排比较，但保持独立事实身份。
- 原因：缺少稳定外键时自动配对会制造无法审计的虚假关系。

### D-068 每批复用唯一物流服务并独立计算 buffer

- 日期：2026-09-05
- 状态：Active
- 决定：每个 Expected Arrival Batch 独立调用 `material-logistics-service.ts`，在可按时到厂的方式中选择最慢者；“距上线”是计划开工减预计到集货仓的自然日差，运输 buffer 是最晚到厂减预计到厂。`bufferDays > 7` 为 green，`0..7` 为 yellow，`< 0` 为 red / 晚 X 天。
- 原因：同一物料不同批次可能需要不同运输方式；距上线不是物流安全判断，不能混为一个数值或状态。

### D-069 Canonical Material 统一按合同、类型和标准化名称归一

- 日期：2026-09-08
- 状态：Active；替代 D-063 / D-064。
- 决定：Canonical identity 固定为 `salesContractNo + materialType + normalizedMaterialName`。同一合同、同一类型、同名的面料或辅料必须汇总为一个 Material Group；`materialCode`、颜色、规格、门幅、克重、采购价、供应商和采购单号只作为组内 Variant / Demand / Event 事实保留。不同合同或不同物料类型绝不交叉合并。
- 迁移：Style Progress IndexedDB v3→v4 确定性重映射旧 `canonicalMaterialKey`；保留所有 Expected Arrival Batch、Allocation、manual/source 语义和审计元数据，碰到无法证明安全归属的跨名称批次则拒绝猜测迁移。迁移幂等且不改变稳定 namespace。
- 汇总：需求、采购、入库、出运和出库只从组内 child Demand / 对应 Event 各累加一次；Group Ready 要求全部有效 child Demand 齐套。来源没有可靠单位字段时不猜测单位，也不跨虚构口径相加。
- 原因：普通工作台需要按业务人员识别的物料名称形成唯一顶层对象，同时完整保留执行层差异和来源追溯。

### D-070 艾诺科使用个人账号与 OS Credential Store

- 日期：2026-09-08
- 状态：Active
- 决定：正式关系为 `Zhixu User → 0..1 Personal Ainuoke Account`，不建立公司共享账号。Password 只存 Windows OS Secure Credential Store；Ainuoke token/session 只在 Local Bridge 内存中按 mock `User.id` 隔离。Bridge 只绑定 loopback，并使用精确 Origin allowlist、HttpOnly bridge session 与 CSRF nonce保护请求上下文。
- 限制：当前 Zhixu User 是 browser-local mock identity，前端 userId 不能视为生产可信身份；本实现只能称为本地 Windows 原型。艾诺科登录仍为 HTTP，bridge 到上游链路没有 TLS。
- 原因：保留艾诺科本人的权限和待办身份，同时阻止 credential/token 进入浏览器长期数据、业务模型、备份、日志或 Git。

### D-071 Direct API 只作为固定 Catalog 的 Source Adapter

- 日期：2026-09-08
- 状态：Active
- 决定：Direct API 只允许 `6086103`、`6086997`、`6087050`，Browser 传 catalog key 而不是 reportId。Bridge 负责 login/auth/paging/timeout/retry/sanitize/read DTO；来源快照保留 report、fetch timestamp、paging、total、source row identity、query context、schema 与 deterministic hash。
- 边界：6086103/6086997 后续进入既有 `AinuokeContractMirror` 和 matcher/service；6087050 后续进入既有 Material Normalize/Dedup/Validate/Preview/commitImport。本阶段不 commit，不提供 write endpoint，不创建第二套 Matcher、Dedup、Canonical resolver、Logistics 或 OperationLog。
- 原因：API 与 Excel 只是不同 Source Adapter；领域规则和持久化边界必须保持唯一。

### D-072 废弃旧历史排单与生产预警的未解决 Review backlog

- 日期：2026-09-09
- 状态：Active
- 决定：旧历史排单计划产生的 unresolved `schedule_match` 与旧生产预警/关账迁移产生的 unresolved `closing_match` 不再作为必须人工处理的迁移债务，允许用户通过 `/ainuoke-sync` 显式确认后精确清理。清理不是 load migration 或 validator 行为，且执行前必须完成 DEV Backup。
- 保留：`order_match`、`data_anomaly`、已经 resolved 的 `schedule_match` / `closing_match`，以及合同镜像、ImportRun、SalesOrder、排单、关账、生产基础资料和 Style Progress 全部保持不变。清理复用 `ainuoke.resolve_conflict` 与唯一 OperationLog，只记录删除数量元数据。
- 后续：真实排单与生产相关业务数据会以新的正式方式进入织序；该方式当前仍为 TBD，本决定不定义或猜测未来录入路径。
- 代码证据：`features/ainuoke-sync/service/ainuoke-historical-review-cleanup.ts` 与 `tests/ainuoke-historical-review-cleanup.test.mjs`。

### D-073 当前物料同步以 Direct API Snapshot 为准并共用唯一 Domain pipeline

- 日期：2026-09-09
- 状态：Active；Source 与 pipeline 决策保留，阶段性“只 Preview”写入边界由 D-074 接续。
- 决定：6087050 当前同步以 Ainuoke Direct API 当次返回为 authoritative Source Snapshot；历史 Excel 是导出时间点的 historical source。两者不要求 row-count、snapshot-hash、source-row-identity 或跨时间点数据 parity，不得为匹配旧 Excel 人为过滤当前 API 数据，也不得把某次 261/262 行固化为业务常量。
- 一致性边界：Excel/API 相同业务字段必须保持同一语义，并在各自 transport adapter 后进入唯一 Material Normalize / Dedup / Validate / Preview。API 字段只有在真实 metadata/rows 能证明语义时才映射，否则保持 `null`/empty。Canonical Material、厂供排除、Source/Effective/Actual、事件构建与物流规则不得在 API adapter 中复制或改变。
- 写入边界：Gate 3 只运行内存 Preview；不提供或调用 `commitImport`，不写 Style Progress Repository、ExpectedArrivalBatch、SalesOrder、Scheduling 或 Closing。真实 Material commit 必须由后续独立 Gate 再次明确授权。
- 代码证据：`features/style-progress/source/ainuoke-material-api-adapter.ts`、`features/style-progress/parser/material-normalization-pipeline.ts`、`features/style-progress/service/ainuoke-material-api-preview.ts` 与 `tests/ainuoke-material-api-preview.test.mjs`。

### D-074 6087050 只通过既有 commitImport 提交当前完整 Snapshot

- 日期：2026-09-09
- 状态：Active；2026-09-10 真实 DEV D1935 acceptance 已完成。
- 决定：6087050 API Material commit 的唯一路径为 Preview → 薄 `commitAinuokeMaterialApiPreview` orchestration → existing `styleProgressRepository.commitImport`。orchestration 只负责 `style_progress.import`、完整性/stale-preview 校验和既有语义 OperationLog，不复制 Normalize、Dedup、Validate、Canonical resolver、Event construction 或 Expected Arrival 规则。
- Identity / resync：ImportBatch identity 使用 reportId、normalized InsideOrderNo 与 canonical source row content，不使用 fetchedAt。同 Snapshot 重复提交新增为 0且不追加重复业务日志；新完整 Snapshot 按 affected contract scope 替换全部 prior-source current Demand/Event facts，而不只替换旧 API facts，历史 Excel/API Raw/ImportBatch Trace 保留。
- 业务保留：manual Effective 与人工 ExpectedArrivalBatch 不被重同步覆盖。Excel/API Demand ID 不稳定时只按确定性业务身份做唯一 remap，零或多候选 fail closed；source-following 批次刷新；Actual 只来自实际 Event；厂供保留 Raw/Trace 但退出采购、齐套、风险、物流与 Expected Arrival 运营指标。提交不修改 SalesOrder、Scheduling 或 Closing。
- 验收边界：UI 必须 Preview-first 并二次确认，提交绑定用户所见的 immutable Preview。2026-09-10 用户完成 DEV Backup 后本人确认 D1935 commit；AFTER 为 262 Source rows、255 Demands、12 Canonical（面料 2、辅料 10）与 183/153/150/150 四类 Events。旧 Excel operational facts 已退出，历史 Trace、manual Effective 和刷新持久化均通过验收。
- 代码证据：`features/style-progress/service/ainuoke-material-api-commit.ts`、`features/style-progress/repository/style-progress-repository.ts`、`features/ainuoke-sync/components/ainuoke-sync-page.tsx` 与 `tests/ainuoke-material-api-commit.test.mjs`。

### D-075 艾诺科统一同步只编排既有 Contract 与 Material 领域提交

- 日期：2026-09-10
- 状态：Active。
- 决定：API 日常入口以 `InsideOrderNo → 一次刷新 → 统一 Preview → 必要时一次确认` 聚合固定 6086103、6086997、6087050；统一层只接收受限 `insideOrderNo`，继续使用 Bridge Catalog，不接受 raw reportId、sqlCdtn 或 conditionList。
- 领域边界：读取分别复用 `buildAinuokeContractApiPreview` 与 `buildAinuokeMaterialApiPreview`；确认分别调用 `commitAinuokeContractApiPreview` 与 `commitAinuokeMaterialApiPreview`。Matcher、Order mutation、Material Normalize/Dedup/Canonical、`commitImport`、Expected Arrival 与 OperationLog 均保持既有唯一实现。
- No-change / 权限：合同与物料都无变化时不要求确认，也不产生 ImportRun、Repository write 或 OperationLog。合同写仍要求 `ainuoke.sync`，物料写仍要求 `style_progress.import`；统一 Preview 只要求 `ainuoke.view`，不新增超级权限。
- Failure safety：当前 browser-local Repository 无法提供跨领域 ACID。确认前必须完成两侧 validation、immutable Preview 与本地 baseline stale guard；提交顺序为 Contract → Material。合同成功而物料失败时明确返回 partial failure，不伪造 rollback；用户重新刷新后依靠两侧既有幂等只提交仍有变化的领域。
- 真实验收：2026-09-10 alternate/isolated Browser Profile 首次 D1935 统一 Preview 显示 contract auto-create 1 与 material changed；用户本人确认后两侧均 success，随后同一 D1935 只读刷新两侧均 no-change。该 Profile 的 `0/0/168 → 1/1/169` 不能标作 Gate 3C 原真实 DEV dataset。回到 Gate 3C 同一 Chrome Profile 后，D1935 原有 12 Canonical（2 fabric + 10 trim），SalesOrders/Mirror/ImportRuns 为 464/487/4；一次只读统一刷新显示 Contract changed、Material no-change，确认按钮出现但未点击，未执行 commit。
- 代码证据：`features/ainuoke-sync/service/ainuoke-unified-sync.ts`、`features/ainuoke-sync/components/ainuoke-sync-page.tsx` 与 `tests/ainuoke-unified-sync.test.mjs`。

### D-076 正式 SalesOrder 采用 Ainuoke clean bootstrap，Browser Order/Scheduling 测试数据不迁移

- 日期：2026-09-10
- 状态：Active；只确认长期数据边界与 bootstrap 方向，不授权 Phase 2B、真实 bootstrap 或任何删除。
- 决定：未来正式 SalesOrder 从 empty PostgreSQL 经固定 Ainuoke discovery 和 6086103/6086997/6087050 detail reads 建立新的正式 PostgreSQL identity；当前 Browser Order Center / Scheduling 是功能测试数据，不是 migration/bootstrap authority，也不要求继承其 SalesOrder ID。新正式 identity 一旦建立必须保持稳定，以承载未来 Zhixu-owned state、Quote/reorder provenance、Scheduling、Closing 与 OperationLog references。
- 保护边界：Quote Center 的 Quote/Revision/PriceVersion/provenance/附件是真实业务数据并必须保护；Style Progress/Material 不属于 Order/Scheduling retirement 范围；Closing retirement status 仍为 Needs Decision。
- Discovery scope：当前只证明 6086103 空条件列表可完整遍历 `current_account_visible`，不能声称 company-wide。完整 Snapshot 内所有 visible contracts 都参与 future clean bootstrap；`生效`、`草拟` 或其他 raw Status 不作为 inclusion/exclusion filter，仅作为 source fact 保留供显示、审计、排查和未来可能的业务规则。当前观察到 505（生效 143、草拟 362）只属于本次 Snapshot，未来以当次完整 Snapshot 为准。账号 visibility scope 仍需确认；source disappearance 不得单独触发 hard delete。
- Retirement：旧 Browser Order/Scheduling 可以在未来退役，但只能通过独立 Test Business Data Retirement Gate；必须先完整 backup、dependency audit、精确 delete/protect scope，并取得用户 explicit destructive confirmation。此决定本身不授权清理。
- 证据：`docs/features/AINUOKE_ORDER_DISCOVERY.md`、`docs/features/SALES_ORDER_PERSISTENCE.md`、`features/ainuoke-api/source/ainuoke-order-discovery-adapter.ts` 与 Discovery/Bridge tests。

- 证据：`features/ainuoke-sync/source/ainuoke-garment-color-size-adapter.ts`、`features/ainuoke-sync/service/ainuoke-garment-color-size-validation.ts` 与 `docs/features/AINUOKE_GARMENT_COLOR_SIZE_SOURCE.md`。

## Superseded

### D-039 新订单中心使用 SalesOrder + OrderItem 多款聚合

- 日期：2026-08-27
- 状态：Superseded by D-040。
- 旧决定：SalesOrder 承载订单头，OrderItem 承载款式执行事实与 Quote 来源；一张订单允许多款，翻单保存 `sourceOrderItemId`，未来 ProductionPlan/ClosingAllocation 以 OrderItem 为 owner。
- 替代原因：最新业务规则明确一张 SalesOrder 只允许一个款式。v6 已将 OrderItem 限定为 migration-only `LegacyOrderItem`，所有新 Runtime 关系直接归属 SalesOrder。
- 历史证据：第三批 v5 模型与 `tests/order-center.test.mjs` 的旧版本；当前迁移器仍能读取该结构。

### D-034 制作国家预设形成 Revision 报价参数与费用快照

- 日期：2026-08-26
- 状态：Superseded by D-035。
- 原决定：制作国家、预设 ID、加工币种和加成率保存在 QuoteRevision，并把预设运费同步到全部 PriceVersion。
- 替代原因：同一 Revision 的并列 PriceVersion 需要独立制作国家、币种、加成率和运费，Revision 级口径会互相覆盖。

### D-S05 报价明细以 1200/700 纯 viewport 选择 Full/Compact

- 原状态：D-025 使用 `>=1200px` Full、`700–1199px` Desktop Compact，并以 Container Query 作为回退。
- 替代：D-031 让 Card 实际内容宽度决定 Wide，并只用 `700–1099px` 保护半屏完整编辑。
- 处理：保留 D-025 的 Compact `3 + 6`、`3 + 4`、`2 + 4` 分组、共享 ViewModel/row ID/回调/公式及 True Mobile 边界；替换会在缩放后桌面制造横向滚动的固定 viewport/表宽规则。

### D-S04 成本 renderer 只由 Card 容器宽度决定

- 原状态：D-024 使用 `>=1150px` 宽表、`700–1149px` 紧凑卡、`<700px` 窄卡的纯 Container Query。
- 替代：D-025 为报价明细增加 1200/700 视口边界，Container Query 降为嵌入式回退。
- 处理：保留 renderer 共享状态、焦点交接和无横向滚动约束，替换会让半屏过早进入窄布局的选择规则。

### D-S03 仅用四级 width 断点决定 Mobile

- 原状态：D-022 使用 `<768px => Mobile`，并让 Quote Center Mobile 筛选进入 Bottom Sheet。
- 替代：D-023 使用 viewport + hover/pointer 共同决定全局模式，筛选始终直接显示为 6:2:2。
- 处理：保留四级布局名称和手机轻编辑能力，但纯 width 的全局设备判断与筛选 Sheet 已废止。

### D-S01 “项目尚无 Foundation”审计结论

- 原状态：`docs/ui-audit.md` 在 2026-08-17 记录了当时缺少 Foundation 的现状。
- 替代：当前已存在 `components/foundation/` 并被 Quote Center/基础设置使用。
- 处理：保留原文作为历史审计，不再用于判断当前实现。

### D-S02 Quote Center 迁移计划作为现状依据

- 原状态：`docs/quote-ui-migration-plan.md` 描述计划中的结构和步骤。
- 替代：当前代码、测试以及 `docs/features/QUOTE_CENTER.md` 是现状依据。
- 处理：迁移计划继续作为设计背景，未实现条目不能视为当前承诺。

## Deprecated

### D-D01 `currentRevisionId` 作为当前版本指针

- 状态：只为旧存储数据兼容保留。
- 新代码：写入和读取应优先使用 `defaultRevisionId`。

### D-D02 历史浏览器存储版本

- 状态：基础设置 repository 可读取旧版本 key 并迁移，但新数据写入当前 key。
- 约束：不要以旧 key 的结构扩展新功能；保留兼容读取直到有明确数据迁移/清理决定。

### D230-B Next 物料历史与团队跟进备注

2026-12-25 · Active · [批准的 v2 加独立备注权](tasks/active/issue230-material-changes.md)。沿用单一直采发布链，来源按正式订单、来源合同、原始明细与单位比较，人工决定独立留痕。只读历史和个人已读需订单、款式进度、历史三权。内部备注另需 style_progress.note.append，默认管理员、物控经理、跟单经理。绑定来源明细集合，禁止进入供应商清单。证据见 server/local-edition/change-replay.ts、server/cargo/change-facts.ts、database/migrations/0075_material_changes.sql 和 server/auth/team-roles.ts。未授权生产升级。
