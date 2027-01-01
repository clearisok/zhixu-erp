## 2026-12-30 · [方案工作台 v3.10](../tasks/active/issue275/quote-tasks-v310.md)

跟进中可按待报价、待客户确认、待采用新版、成本待复核、负差额或汇率待核筛选。计数覆盖所有符合当前搜索、类型及状态的报价，同一款可以出现在多个筛选项中。点击后列表只提示所选事项。打开详情再返回会保留筛选和页码。归档、批量选择和明细表保留原操作。

报价资料完整性按方案判断。部分确认时会提示未确认的方案。只有订单用到的每个颜色都能匹配已确认的新版价格，才提示采用新版。未复核和待补成本均可从「成本待复核」找到。查看待办不会改动报价、确认结果或订单。

## 2026-12-30 · 报价编辑 v3.9

[草稿恢复与附件重试](../tasks/active/issue275/quote-recovery-v39.md)保留当前页的修改。收到冲突或保存结果不明时，点「恢复草稿」核对最新资料。仅一方修改的字段直接带入，双方改成不同值时逐项选择。恢复后仍有修改须手动保存。身份、权限、锁定或修订不允许继续时保留原页，停止写入。正常保存期间继续输入仍会自动续存。

品牌汇率变化时可查看受影响的方案和新旧汇率，采用后手动保存。空辅料用量会阻止切换并提示补齐，明确填零有效。等待保存或上传时，点击当前方案或「取消切换」可撤销排队的切换。

附件显示逐文件结果。可单独重试或重选，支持一起重试多个明确失败项。遇到结果不明时停止批次，点「核对附件与草稿」查看服务器文件，再手动继续未发送项。离开或刷新页面不会保留待传文件。

## 2026-12-29 · 经销报价 v3.8

[确认前核对](../tasks/active/issue275/quote-accuracy-v38.md)在工作台、版本页及明细显示本次锁版影响。可跳到具体方案和缺失字段处理。缺少当前方案必填资料或成本无法计算时不可例外。首次锁版涉及未复核或其他方案缺项时，授权人员才可勾选例外并填写原因。服务端在写入事务中重查，确认、成本留档和例外记录共同成功或回滚。仅确认选中方案，旧报价、历史订单和其余方案的确认状态保持不变。

## 2026-12-29 · 经销报价 v3.7

[报价精度与取价](../tasks/active/issue275/quote-accuracy-v38.md)沿用面料单耗规则，普通成衣报价按十进制汇总和加成后截到一位，汇率调整价保留分位。工作台及明细表按当前修订和方案取最新价格档，对比与导出尊重所选价格。历史发布价和客户确认价保持原记录。

## 2026-12-29 · 经销报价 v3.6

[工作台及版本页](../tasks/active/issue275/quote-prices-v36.md)按方案并列成本价、报价、确认价、单件差额。填写报价沿用成本页布局，报价加成率在「报价设置」内维护。上传附件或普通保存过程中允许继续填写和切换基础资料、成本和报价。从 v3.6.1 起，点击「保存草稿」后，等待期间的新修改在本次保存成功后合并自动续存。没有新输入即停止。续存沿用最新版和同步范围检查，遇到冲突或失败时保留本地内容并停止。单独上传期间的表单输入仍需点击「保存草稿」。重复写入、变更版本、离开报价及冲突核对沿用保护。右上角「删除报价」仅对有删除权限的用户开放，确认前明确整份报价的影响，服务端重新核对所有版本及订单引用。

## 2026-12-29 · Next 经销报价 v3.5

「报价版本与价格」的关联订单在该单使用的方案均已确认后提供[采用新版价格](../tasks/active/issue275/adopt-revision.md)。确认前逐色对比新旧成交价、单件和金额变化，并显示整单合计。订单专属议价由跟单员按颜色逐项选择。取消或仅确认报价，都不会改动订单。

## 2026-12-29 · Next 经销报价 v3.4

在「报价版本与价格」可[逐方案确认价格](../tasks/active/issue275/per-plan-confirm.md)。仅当前修订有权限的待确认方案提供入口，确认后该行隐藏按钮，其他待确认方案仍可单独留档。既有订单成交价保持不变。

[新建报价版本](../tasks/active/issue275/revision-confirmation.md)后，新版各方案均待客户确认。基础资料按所看版本显示确认状态。编辑成功后刷新或返回「版本与价格」优先定位新版，原确认价及成交依据保留在旧版。

[同一合同按颜色匹配价格方案](../tasks/active/issue275/color-plans.md)。一个合同可以匹配多个价格版本。更新弹窗按合同列出每种颜色、件数及所用方案，整单勾选只决定是否跟进。订单实际采用时逐色核对、预览，同一报价修订内可以逐行改选。原计价及已确认金额不随跟进变化。

[更新报价版本](../tasks/active/issue275/revision-orders.md)时按来源和权限核对符合条件的已采用或暂存订单，默认全选。创建时复核候选变更，在同一事务以 0083 追加选中记录，显式空选与无记录分开。历史修订沿用原继承规则，后续跟进以每次选择为准。工作台和版本页保留成交与跟进两项。成本页合并金额和构成。

## 2026-12-29 · #275 经销报价 v3.3

[布局与验证](../tasks/active/issue275/entry-header.md)。三个页面在明细页头随时可切换，和保存操作分开。切换保留草稿，成本未复核时允许预览报价。修改报价和确认价格仍须满足原有前置条件。已确认修订的明细继续只读。

## 2026-12-28 · Next 经销报价 v3.2

[三步录入](../tasks/active/issue275/entry-flow.md)。启用台账且具备相应编辑权限时，新建或复制的方案从基础资料开始，成本齐备并保存后再填报价。已保存草稿按资料和成本复核状态继续。基础资料仍按修订共享，价格方案分别维护数量和明细。修订创建日期按北京时间显示，缺少有效创建日期显示横线。

## 2026-12-28 · Next 经销报价 v3.1

[范围与验证](../tasks/active/issue275/confirmation-lock.md)。任一方案确认即锁定整个修订，包括未确认方案的明细和成本，其他方案可以继续确认。更新报价版本后再改款。已确认方案的汇率和议价通过调价留档。版本等宽切换，关联订单和调价历史分开查看。

## 2026-12-28 · Next 经销报价 v3

[用户决定与验证](../tasks/active/issue275/implementation-v3.md) · [估算](ESTIMATE_COST.md) · [调价](QUOTE_FX_LEDGER.md)。在启用价格台账的 Next 经销报价中，工作台以默认修订为主，按客户确认状态分区。左侧展示款式图、价格区间和确认状态。工作台查看最新档，不选择成衣交期。点「版本与价格」看方案变化和关联订单，点「报价明细」回到报价编制。已确认后保留报价依据，价格主列改为客户确认。当前估算、确认时估算、报价明细加成前成本各有来源。内部汇总按同方案先算差额再取范围，客户文件排除内部信息。

### 以下 v2 工作台描述已由 v3 替代，保留简称与历史兼容规则

## 2026-12-28 · Next 经销报价速览与业务简称

[方案 v2 与实测](../tasks/active/issue275/implementation.md) · [D275](../DECISION_LOG.md)。工作台右侧显示当前估算总成本。未生成和有来源但缺金额分别处理，估算需成本与估算权限。选择价格只联动该档的报价、客户确认和成本构成。单方案有一到三次调价时直接与原价对照，更多调价或多方案先显示最新档。多修订可切换至全部，超过四组可筛方案。重名时补原编号或组内位置。只在单独查看默认修订时维护目标价。

新建经销报价自动标记「初报」「基础价」。新建修订或新建、复制价格方案在原弹窗确认简称，合适的短名称可以直接沿用。调价按批次填写短原因。前后端按去首尾空格和 NFC 规范化后的可见字符计数，超长提示改正，不截断全名。旧数据无需补填。原整单保存通过已保存版本保留现有简称。工作台不编辑简称，客户报价文件不输出内部简称。

右下「打开报价」定位价格，左侧箭头直达对应款。当前会话只在返回记录中保留筛选、身份和位置。切款、切账号或权限变化时重新读取，不复用上一款的金额。加工报价仍显示工价。

## 2026-12-27 · Next 报价明细价格方案

[获批的 v1.2 与保存样例](../tasks/active/issue266-next.md)只改变 Next Server 明细。基本信息和成本之间选择方案，单方案仍沿用原入口。需要时展开对比，按权限展示成本、售价和客户确认。方案选择只切换查看对象，未改默认修订、订单或调价记录。

原保存仍提交整张草稿。当前方案的关联成本修改默认不向其他方案复制，用户按字段勾选目标，覆盖不同原值前明确显示原值。相同修订中需有唯一来源行和目标行、相同关联组、原行 ID 和一致单位。跳过独立目标、已确认目标、目标已手填的同一字段、全局费用和单位变更，既有独立标记保留。其他费用按目标用量重算。取消保留输入。保存并切换等待 Server 成功，失败时按原并发保护核对。下文历史卡片及推荐范围说明继续适用于原模式。

## 2026-12-27 · Next 报价增量 · #257

[编号与限制](../tasks/active/issue257-main.md)。同一编辑会话合并相同图片的并发读取，保存时保留原图。模板选择框适配窄屏，校验期间锁定。速览区分加成前单件成本、含加成估算及来源和各方案目标。明细保留确认价、确认工价的方案顺序、币种、空位和 0。只填其中一项时独立显示有依据的金额，关联不明不代填。

对比先沿用主线价格台账选择版本与价格，再按材料来源和规格对齐。无库来源限同一报价修订的稳定行组，重复或缺少依据则分行。前端提示所需权限，服务端独立鉴权。未改汇率事件生效、计价或订单采用规则。

## 2026-12-26 · Next 报价、价格与订单

[同版多价与交期规则](QUOTE_FX_LEDGER.md)自 #204 起替代下方 12 月 20 日 Next 原调价生成默认修订的路径。工作台保留行内速览，打开经销款先看各修订和方案的独立价格，点行反查当前采用订单，再按需打开原报价单。原币工价、面料、辅料、其他费用在汇率前，生效日与凭据在价格依据中查看。加工与金额受限入口保留。报价中心 → 汇率事件 → 新增汇率调整或追加范围。草稿不产生默认值或成交。

## 2026-12-26 Next 报价操作 · #249 v1 第一批

[本批验收](../tasks/active/issue254-weaveops-ok.md)。报价工作台分开提供预览和直达。返回位置按当前会话保留最近十次，地址只附临时标识，未持久化查询和报价。保存中或待核对时仍锁定输入和提交，保留面辅料选择与粘贴区域的布局。历史、冻结和只读角色仍按权限展开可见项目。写入冲突保留草稿并提示显式核对。

有成本查看权的经销 USD 方案在原始工价与折合工价间显示只读 USD/CNY 汇率。加工报价和 CNY 不增加换算栏。汇率仍从当前方案读取，折合金额沿用既有指标。款式图和附件图片支持适屏、原尺寸、加减、平移和双指缩放，切图复位，下载保留原件。

2026-12-21 · [第三阶段验收](../tasks/active/phase3-quote-20261221.md)恢复桌面默认分组列宽。报价列表保留估算与目标的权限投影。当前汇率预览会包含同一报价下复用方案 ID 的跨版本订单，实际调价前须核对覆盖范围。

2026-12-20 · [报价复核与产品建议](../tasks/active/quote-review-20261220.md)已补充款式对比明细、列表与摘要排版、汇率事件历史及品牌选款流程。仅本地验收，不新增迁移。

## 2026-12-20 Junto 报价工作台本地候选

报价中心提供独立 V1 复制、多款横向对比、估算成本与分方案目标价历史，确认金额按方案顺序用 / 分隔。明细顶部直接确认，成衣价在工价前，可改日期、粘贴凭证及款式图。两处保存入口无修改时均显示“已最新”。更多菜单可编辑当前方案参数，全部历史均无确认且无订单引用时可软删除。历史版本可重设为默认。

历史路径（Next 已由 D204-V5 替代）在预览并确认差额后生成新默认版本，同一事务更新已关联订单和品牌后续报价汇率。见[方案与验证边界](../tasks/active/quote-workspace-20261219.md)。以下为历史记录。

## 2026-11-19 紧凑Server列表（Staging待人工验收）

删除列表重复英文/大标题/数量/说明，原更多和新建报价操作迁AppShell顶栏，页面owner portal保留原回调、权限和弹窗，不缓存陈旧动作。计算成衣价格garmentPrice与真实PV/CCT确认confirmedGarment分列，确认列第一行金额、第二行灰色原业务状态；未确认金额为横杠，未知关联继续未知，不以计算价填确认价。多真实确认金额保留范围、币种及详情，CNY同币范围只压缩重复符号，原业务数值/完整tooltip不变。

复用readBusinessSources/businessValues及原confirmationStatus，无价格算法/确认判定/API/历史修改。旧组合列UI偏好只前向幂等升级，保持原namespace、手动宽度/隐藏/独立视图与权限，不读写Browser业务库或Seed。代码：production-quote-list-page.tsx、server-list-cell.tsx、list-preferences.ts、list-presentation.ts。四桌面/缩放、三态/多价/权限及真实Staging验证见[任务](../tasks/active/compact-business-pages-2026-11-19.md)。源码90de5b0a已部署Staging，实际7报价没有部分确认样本，完整三态使用隔离PG合成，不写入真实数据；PR未合并、等待人工验收。

## 当前阅读入口（2026-11-04复核）

当前源码已有Server报价读写、版本/确认、报价来源选择、按订单议价、加工批次和角色/用户管理。报价确认权威见`server/confirmed-commercial-terms/confirmation-source.ts`；订单实际采用价见`server/sales-orders/commercial-version-service.ts`，不能将订单议价写回报价CCT。角色管理接口见`server/auth/managed-role-routes.ts`。下文按日期保留工程过程，其中“Server角色管理尚未实现”“本地候选/未交付”等是当时状态，不作为当前功能缺口。当前远端、CI与体验站版本以[CURRENT_STATE](../CURRENT_STATE.md)为准；本段不追加部署或验收声明。

## 历史：2026-10-15 本地Server保存与退出保护修复

产品源码65566527b15c1ffd78715389d7c34db0e867b300，fix/quote-logout-save-retry，尚未远端交付或部署。Quote保存已确认后logout失败，再次“保存并退出”仅重试退出；如用户继续编辑，新dirty仍必须保存。Server保存待核对或成本同步未决时，“放弃并退出/返回”不能绕过核对；沿用既有显式Server重读，不自动重试写入、保存Browser或改变金额/CCT。现有布局/DOM/CSS保持，V1影响记录及13浏览器/112前端证据见[独立任务](../tasks/active/quote-logout-save-retry.md)和[冻结结果](../tasks/active/evidence/quote-logout-save-retry-2026-10-15.md)。本段更新行为，不把既有构建/人工/部署状态提前。

# Quote Center

## 2026-10-24 G5可信订单创建参考（当前本地前移候选）

首次维护来源可进入既有new页，只读显示当前可信合同上下文；明确点击后复用D102 writer/编号/
receipt创建经销草稿。普通列表默认创建不变。只预填保存款号、数量、交期，不按名称猜品牌或人员ID。
创建参考独立、不可变，不自动采用价格或写订单；同一报价仍可服务其他订单。刷新与返回只核对原请求，
旧session回复不影响新身份。已采用/完成/取消/加工订单不能由此换绑。
0033仅在一次性隔离库验证，不升级旧目标；当前验收与明确限制见
[G5当前任务](../tasks/active/order-context-quote-current-2026-10-24.md)，不借下文旧历史结果宣称通过。

> 2026-10-11 D-103：确认销售价/工价由独立 commercial.sale/labor.view/edit 保护，成本权限不授予商业权限。CCT读为allowed/restricted、PATCH按实际字段授权并保留遗漏值；历史确认、列表/汇总、客户导出和日志同样受保护。受限普通保存恢复数据库CAS基线隐藏字段，不清空历史。详见[权限](PERMISSIONS.md)与[本轮实际HTTP证据](../tasks/active/commercial-amount-read-security.md)。正式Server角色管理UI/API尚未实现。

## Quote内部成本读取修复（2026-10-11，独立安全工程）

Server Quote响应先执行既有 quote.cost.view字段白名单：无权仍可查看基础资料/版本/数量，明确costVisibility restricted；完整成本行/参数/确认金额及Estimate不进入DTO，Estimate另需estimate.view。受限metadata-only保存恢复DB保护切片，旧历史/CAS/审计不变，禁止以缺失DTO清空；基础资料消费者不挂完整成本Editor/计算器。原有权Editor、物料采购来源共享金额与报价创建编号不变。两个CCT GET已接D-103独立投影，授权前的SECURITY PENDING是历史。用户最终决定已实施：详情/PV卡片/历史/确认弹窗/构成/sticky的测算销售价及最终报价须可信sale.view；列表garmentPrice仍须cost.view+sale.view。成本与原计算保持，不声称阻止授权输入自行推算；派生estimateDifference汇总在Server额外校验sale.view。本轮PG261/261、Chromium14/14见[安全报告](../tasks/active/commercial-amount-read-security.md)及[权限](PERMISSIONS.md)。未部署或修改真实角色。

> 2026-10-11：用户已明确确认 PR #91 人工验收 PASS 并授权合并。18444 的第二轮部署验收与 2026-10-10 历史 PENDING 记录保留；本次只批准 GitHub 合并，不是新的 Preview/生产部署授权。按报价日期生效的汇率政策及受控批量更新尚未实施，属于后续独立功能。

## 普通电脑立即创建（D-102，PR #91 验收修正）

普通交互使用 POST /api/v1/quotes/creation-defaults，仅提交 clientRequestId；G5明确订单入口另附服务端已预读的orderContext身份/指纹，不接受客户端合同字段。可信 Server 读取设置、审核预设、持久 receipt、原编号/Writer/事务/审计，创建类型及初始 PV 一次完成。列表点击后直达现有详情；空草稿保留。/new 是显式按钮或只读 receipt 恢复页，挂载/刷新不写入。未知结果保留原 token、只核对、不自动 POST。

全局设置新增可空 defaultQuoteType/defaultManufacturingCountry（0011），复用 defaultManufacturingPresetId；旧客户端省略新增字段不清空已配置值。未配置类型有经销技术回退来源标记，其余业务值不猜。新草稿复制有效匹配方案形成独立 PV 快照；第二轮用户明确取消未来 Server 自动套用系统工序/其他费用，旧字段与已保存费用/历史完整保留。品牌/业务员自身默认费用及单据级编辑不变。类型仅在既有头部展示，制作方案通过正式 PV 报价设置查看；generic PUT 类型变更拒绝，也不能追加不同于已保存当前类型的客户端 Revision 绕过保护（409 quote_type_workflow_required，草稿及已确认数据/审计保持）。完整已有类型切换未实施。

第二轮设置 UI 为制作方案管理 → 新建报价默认值两区，默认及 PV 选择均使用明确 ID 的横向卡片（键盘/触摸），全局标准与当前 PV 快照分开；失败/409保留输入、权限不变。详情移除 Server 资料诊断大区及重复绿色信息条，保存状态留在已有头部；资料失败在基础信息局部显示并可显式重试，绝不回退 Browser。列表首次/显式恢复默认按容器分配真实像素宽度，个人 v1 偏好原样保留；第一次手动宽度调整固定全部列，邻列不受挤压，不改变 Foundation 默认布局或导出字段契约。100px、受保护缩略图、真实分页保留。[本轮证据](../tasks/active/quote-two-step-creation.md#second-user-acceptance-revision-2026-10-10)。上轮b7c2080/8538a923与0011的18444部署验收仍为历史有效证据；本轮无 Preview 更新授权，工程修正不代表部署或用户通过。[上轮部署验收](../tasks/active/quote-two-step-creation.md#remaining-read-only-deployment-acceptance-pass-2026-10-10)。

## Historical — Desktop two-step Server creation（D-101，D-102替代普通电脑交互）

普通新建与 Intake 转换使用同一两步创建流程：类型/国家/可用预设 → 参数确认/资料完善 → 可信原子创建。无预设允许待完善正式草稿；未完成、返回、取消不生成正式 Quote。制作预设新增配置独立页面，settings.global.edit 仍有效。旧 POST /api/v1/quotes {} 保持不变；新 UI 不通过 POST 后 PUT 拼接创建，不增加第二套 writer。

加工突出工价/工序，默认隐藏已有面辅料编辑但保留全部事实及现有公式。确认前明确修改当前可写 Revision；任一 PV 或 exact linked current 已确认则新 Revision 切换，旧历史/共享 CCT/SalesOrder provenance 不变；generic PUT 须防绕过。经销恢复前明确确认，恢复原材料明细不自动应用预设。含材料成衣价不可冒称纯工价；客户 Excel 范围不变。

普通电脑端正式 `/quote-center/new` 的显式Server分支已替代type-first POST{}后PUT：主动两步输入，参数预检，不消耗编号，最后一次creation-workflows事务创建完整初始类型/资料/PV快照，进入原详情。两阶段验证active同品牌业务员、可信预设国家/状态/版本；无预设允许未配置草稿，技术CNY不表示用户已确认币种。加工Server详情默认隐藏面辅料，可显式打开内部材料；不删除事实、不跳过原业务节点校验、不改公式，含材料成衣金额不冒称纯工价。普通Browser及隔离legacy server-new入口保持。

新API/DTO/参数来源、幂等回执、字段权限、0010及本轮测试见 [实现证据](../tasks/active/quote-two-step-creation.md)。已有报价类型切换（包括确认前明确切换、确认后新Revision）、Intake/手机/转换仍 **NOT IMPLEMENTED**，上段是保留的业务目标，不是已开放按钮/API。领域见 [QUOTE_INTAKE](QUOTE_INTAKE.md)，原 [契约](../tasks/active/quote-intake-v1-implementation-contract.md)剩余方案继续保留。新UI未知结果只GET原token回执；URL保留凭据以便刷新后核对，不写Browser业务存储、不自动重POST。默认单Codex，独立Preview/人工验收及批准后合并。2026-10-10用户已单独授权18444新增0010及app/gateway更新，现已完成运行/数据只读验收，**PREVIEW UPDATE PASS / USER ACCEPTANCE PENDING**；这不授权18443或其他环境升级。


## Historical — Original UI / Server convergence (2026-10-09 engineering evidence)

Below describes the original PR #86 implementation, not today's creation chain. D-099 visual/security boundaries remain Active; ordinary Server new uses the D-102 immediate atomic draft command above. Prior two-step screenshots/counts and type-first POST/PUT are historical, not new deployment/acceptance claims.

D-099: PR #64 `7658663038b1da504c95086711f627b6dce5c7a0` is the visual/information-architecture baseline; current Server is the data, security and business baseline. Server persistence is not permission to redesign the product. The [audit, capability/permission matrix and current test evidence](../tasks/active/quote-original-ui-convergence.md) and [synthetic screenshots](../tasks/assets/quote-original-convergence/README.md) record the engineering result, not human approval or deployment.

- New users get nine data cells plus fixed action: style image/explicit empty state, style identity, brand/person, type/status, quantity, costs, selling/confirmation, revision/PV count, date. Fifteen independent formal BusinessColumn fields remain configurable and exportable. Each group renders only authorized, visible children; tooltips/mobile records follow the same rule. No guessed country or PV-name is added to the summary.
- Existing v1 preferences without presentation metadata retain the independent field layout, visibility, order and widths. The key is unchanged; loading never rewrites it. Explicit group/field view switches and “恢复默认布局” are user actions. Export selection remains independent of visual grouping and temporary choices never overwrite list preferences.
- Shared original PageHeader/More/search/filter/card language is restored, while bounded global search, real totals/paging, cross-page ZIP/internal summary and trusted permissions remain. Normal 1280 desktop grouped defaults fit; wider personal selections scroll inside the table with fixed right actions, never the whole document. True touch devices use authorized record cards, not a hidden table without actions.
- New uses CREATE QUOTE and the shared base-information card. The necessary Server difference is a type-first preparation step: opening/canceling does not create; explicit creation retains POST{}, ID/version and processing PUT, then enters the complete shared Editor. The old Browser unsaved full draft is not recreated through mock persistence. Failure/unknown result retains ID and never repeats POST.
- Editor runtime is unchanged by this convergence: PR83 compact costs, sticky summary, Portal, width floors and failure feedback are retained. Current/history, PV/Revision, Estimate, confirmation, attachments, saved-source exports, logs, CAS and precision remain covered by actual trusted Chromium regression. No new business actions are enabled.
- Known visual differences: list country/PV-name metadata remains deferred; trusted identity replaces old local-user identity; type-first creation replaces Browser pre-create aggregate editing; safe totals/paging remain. Whole copy/delete, Revision delete and Order creation remain unsupported. Human review must include list/preferences, both new types, detail/costs, 900 fine-pointer and touch layouts. This engineering never inspected/updated the real trial runtime.

### D-099 list acceptance follow-up (Codex A, engineering only)

- 2026-10-10 style-identity width correction: “款号 / 款式名称” accepts integer80–720px in either presentation, default156px unchanged. Modal/display/drag/keyboard share `presentedMinWidth`; long title wraps, style number/name ellipsize inside the actual pixel width. Server width inputs retain invalid raw text, show a field error and block save/Enter instead of silently storing a clamped value. Old preference key/data remain untouched on load; Browser modal/business number controls and other DataTables are unchanged. [100px DOM/reload/relogin and validation evidence](../tasks/active/d099-list-acceptance.md#style-identity-100px-follow-up-2026-10-10).
- 2026-10-10 alignment correction: Server quantity and grouped cost-summary headers/body lines are explicitly left-aligned at the same12px inset. Only those headers hide the decorative drag hint; whole-header reorder and resize remain. Independent money fields/other DataTables keep their numeric alignment; widths/preferences/calculation/API are unchanged. Actual Chromium computed-style/text-range assertions at1920/1440/1280/900 are in the existing focused harness; no Excel column-filter feature is included before PR89 human approval/merge.
- Numeric settings in original view address actual presented groups; additive stable `groupWidths` does not overwrite independent `columnWidths`. Independent view retains per-field settings. Old v1 key/raw content is unchanged on load; visibility/order/width survive reload/relogin, explicit restore only. Units are px, floor56–180 by displayed content, max720; the modal shows each current group's minimum. Only authorized, visible children participate; export fields remain independent.
- Server list now explicitly opts into `DataTable layout="fixed"`: summed exact pixel width rather than100% surplus distribution; table-local overflow and sticky action remain. Primary-desktop Browser CSS no longer forces Server widths to auto. Browser and other tables retain existing default layout.
- Requested `styleImage` summary column exposes only a legal default-Revision image reference, or null. The protected scoped `/thumbnail` read now generates a real JPEG rendition in Server memory, using the existing session/quote.view/available relation boundary and verified original bytes. List receives at most256px/96KiB, not the original; EXIF orientation/contain aspect preserved. Visible-consumer deduplication, cancellation, URL revocation and no offscreen LRU remain; max3 reads,35s,25 bounded derivatives reserve at most2.34MiB encoded/1,638,400 pixels. Cancelled work retains reservations until settled. Common4032×3024 photos exceeding2MiB no longer hit the former original-download placeholder. Upload/detail originals, SHA, revisions/preferences remain unchanged. Extreme inputs safely fail; no Browser/IndexedDB/public COS fallback or stored derivative objects. [Current thumbnail contract and evidence](../tasks/active/d099-list-acceptance.md#protected-server-thumbnail-follow-up-2026-10-10); earlier P2 thresholds are historical.
- 2026-12-22 本机整合版核验。受权缩略图在核对附件归属、原件字节和摘要后，由隔离解码进程检查 PNG 的 IDAT。明确的数据块校验失败返回 422 attachment_png_checksum_invalid，列表显示「校验失败」，无需重试或自动读取原图。合法的单像素图仍可生成缩略图。存储故障、未知解码失败继续按原有安全失败策略处理，不改变附件、报价或访问权限。
- Actual repair evidence: focused Chromium16/16, complete UI62/62, API31/31, auth/frontend71/71, presentation/SSR7/7, npm679/679 and builds/quality PASS. Four desktop widths measured selected column+40px/all others0px; synthetic image bytes/hash and unavailable/hidden/restricted handling pass. [Contract, commands, limitations and Codex D handoff](../tasks/active/d099-list-acceptance.md). Preview deployment is separate; **USER ACCEPTANCE PENDING**.

## Historical PR83 usability work (2026-10-09; deployment status below is the original observation)

- 当时正式 Server 列表合并搜索/筛选/批量/内部汇总/列设置；只有选择模式显示本页全选与跨页计数。当时默认 9 个独立字段已被上方 D-099 组合展示取代；已有账号偏好不清空，Browser 的恢复契约不变。
- 此列表显式使用 `DataTable layout="readable"`：像素列宽下限、局部横向滚动、可读完整编号/两行款名/右对齐数值及 sticky 操作。其他表格默认 fit-first 未改变。
- 新建类型选择采用小面板与创建/取消；打开不创建，POST `{}`、必要类型 PUT、ID 保留及不重复创建保护不变。
- Server 详情正常说明收进资料/诊断入口；版本号保留，资料未配置引导可查看。真实写入失败、权限/精度、冻结、校验未隐藏。常用成本直接显示，空行密度收紧；1100–1439px 桌面复用现有展开式紧凑成本字段，避免右侧操作裁切，不折叠或改变计算。
- AppShell 外退出控件不再产生额外纵向滚动。资料载入后绑定 workspace 的 sticky observer，展开侧栏与 sticky 左边界一致；锚点保留 sticky 空间，Portal、dirty guard、保存/CAS 仍沿用原实现。Server 转订单入口继续禁用。
- 加工/经销在隔离正式 UI 创建、保存、刷新及列表筛选读回均通过；未复现“选择加工却保存为经销”。用户原截图是否同一次创建未证实，不归因为用户操作。
- 真实试用环境未更新；已登录不等于完整人工业务卡 PASS。功能范围不增加，历史导入 NOT REQUIRED。

## Current Server business list and internal summary (2026-10-09; engineering only)

Explicit Server mode requests typed, selected business columns from a bounded page of saved default Revisions. Quantity sums all PVs (all null stays null); costs use the existing calculator/range, mixed CNY/USD labor remains qualified, final garment display uses the shared formatter. Missing style images remain a clear placeholder: no old URL or IndexedDB read. Quote aggregate status/filter is distinct from current customer confirmation, never rewritten by this read projection.

Confirmation is checked per PV: exact linked uses CCT current/version, linked empty never falls back, proven unlinked uses its saved confirmation, incomplete provenance is unknown. JSON includes minimal per-PV source qualifiers; internal XLSX confirmation cells carry the same source in notes. No historical snapshot mutation or first-PV aggregate shortcut.

Personal list columns/order/width use a new local UI-only key scoped by trusted session userId and re-filtered by current permissions, not `loadQuoteSettings`, legacy preferences or master defaults. This is not cross-device synchronization. The formal summary dialog uses current visible columns by default and keeps temporary export choices separate. It exports one row per Quote or PV; Estimate is opt-in and protected. Contracts and technical limits are in `QUOTE_BATCH_EXPORT.md`; field permissions are in `PERMISSIONS.md`.

2026-10-09 overnight engineering: explicit Server mode supports trusted current
unlinked PV confirmation, including zero, processing/distribution, saved-source
values/time and same-transaction version/audit. Generic PUT preserves unchanged
confirmations but cannot forge them. Linked shared current now uses saved-PV
currency/eligibility with Quote CAS and independent terms CAS under transaction locks; no fallback or real activation.

Also connected: saved current/explicit history customer XLSX (one/all PVs, built-in template), bounded cross-page customer ZIP with truthful partial/warning manifest, and read-only Quote/global Server logs with audit/Estimate permissions. These reuse the existing Editor/export core/log components; they do not enable internal summary, whole-Quote copy/delete, Revision deletion or Quote-to-Order. Counts/checkpoints and remote delivery status are centralized in AI_HANDOFF.

## CURRENT — Fresh Start formal Server basic loop (D-097, 2026-10-08)

正式 `/quote-center` / `new` / `detail` 通过显式 `NEXT_PUBLIC_ZHIXU_QUOTE_AUTHORITY` 原地分流。默认 browser 保留原 mock/localStorage 行为；server 必须 masters=server、writer=writable，编译/运行身份一致。Server 分支复用 QuoteEditor 的基础信息、当前价格版本材料/工价/其他成本、报价设置、保存与附件 panel，而不是简化 workspace。

页面实例 persistence 控制 expectedVersion/baseline 与 aggregate/附件排他锁；成功才推进版本，409 草稿保留、精度无法无损 round-trip 拒绝；Server list 最小 saved summary + 有界全库搜索/filter/真实 total，不读 Browser。Root trusted identity + 业务 bootstrap/unsupported-route 隔离，不添加 Browser logs；empty masters/defaults 明示未配置，Quick Create 走 Server。

Server new 现使用本页顶部记载的两步原子创建；旧 POST{} 中性经销草稿API保持兼容，正式新UI不再以POST后PUT初始化加工类型。历史type-first阶段测试证据留在归档，不作为当前创建链。详情不新增任意类型修改入口，历史Revision、计算和权限规则不变。

Server Revision / PriceVersion workflows 已接线：PV 以所选已保存方案复制并建立新 PV/成本行 ID，可编辑名称/数量/说明、删除非最后 PV、独立成本/设置与切换；Revision 从当前或明确所选历史快照创建新默认版本，沿用 Vn/分支命名和完整性验证，可信创建身份/时间，保留 scoped child IDs，清除新快照确认并冻结旧版本。历史只读/返回当前不写业务数据；附件关系由原 repository 事务继承，不复制 binary。

Typed `POST /api/v1/quotes/:id/version-workflows` 的小命令严格 allowlist + expectedVersion；沿用动作权限与可信审计，拒绝跨 owner/历史修改/最后 PV 删除/stale 或伪造 actor/time/label。Server 仅复用纯克隆/命名/存在性规则，不将 Decimal string 转 number 或重算历史。页面共用 aggregate/附件/版本写锁；dirty 须保存或取消，关联成本差异走原明确同步选择后再继续。前一步保存成功/后续命令未确认分别呈现；冲突/网络未知不重复创建、不落 Browser。Portal 弹窗表单提交不再冒泡触发外层 aggregate save。

PV 普通编辑与 Browser updateRevision 共用状态推导：有确认或原状态 confirmed/partially_confirmed 时按摘要更新，否则保留原 draft/quoting；新 Revision 创建仍进入 quoting。成本同步“同步并保存”/“仅保存当前版本”在 Server 模式统一处理失败：请求完成前不自动关闭弹窗，失败关闭 overlay 展示错误/显式核对，保留已应用范围与独立标记的 dirty 草稿、不继续后续版本命令、不自动重试；成功使用 Server 响应的版本/baseline 收口。同步规则与 persistence blocked 保护不变。

Server Estimate 日常闭环已接正式版本管理/成本面板：从所选已保存 Revision/PV 主动生成、固定结构编辑保存、重新生成完整归档、历史搜索/只读查看/克隆恢复、stale/ignore。Quote 级当前估算在查看历史 Revision 时可按自身权限编辑；历史 Estimate 不可写，来源 PV 删除后仍可独立查看/恢复。Server 克隆不重算，不反写来源/确认/状态/default/附件。来源、编辑字段、精确 decimal-string/null/zero 与命令边界见 `ESTIMATE_COST.md`。

Estimate 与 Quote/附件/版本共用 lock/version/baseline；估算-only 保存一个专用命令，混合草稿先保存 Quote 再保存 Estimate，前一步已提交、后一步未确认须分别显示。dirty 要求保存后继续或取消，成本同步选择完成后再主动继续；失败保留草稿/来源/历史选择、立即提供核对、blocked 不重试、不回退 Browser。

Quote / Estimate 权限耦合已在本 PR 内修复，而非新增角色政策。`quote.view` 可读报价及已授权历史，不因他人生成 Estimate 而整体403。可信身份无 `estimate.view` 时，GET、创建、普通保存与 Revision/PV 响应集中投影为 `estimateVisibility: restricted`，完全省略 active/history 字段，不返回存在性、历史条数或汇总；有权限则保留完整 Estimate。Editor 使用独立视图类型保留“未授权返回”状态，不伪造成 null/[]，不加载估算面板/计算/缓存；成本入口显示无查看权限。

普通 PUT 只提交 Quote 内容；Server 在 expectedVersion 校验后合并当前已保存 Estimate，仍对完整领域实体执行原 normalize/validate、细粒度权限、历史不可变与 repository CAS/事务检查。缺失字段不是清空命令；无 Estimate 读权限者注入任何 Estimate 字段（包括 null/[]）返回409 `estimate_command_required`。有读权限者的旧完整请求仅兼容原样切片，任何变化仍拒绝；Estimate 修改只走专用命令，需要 `quote.edit` + `estimate.view` + `estimate.edit`。读权限不授予写权限，默认角色/权限目录不变。

整单复制/删除、Revision 删除、转订单仍未接线，Server 模式禁用；内部汇总现已接线。Browser 模式原功能保留。HISTORICAL 初始工程 checkpoint 的 actual Chromium30/30 包含 Estimate 与此前版本/成本同步/附件/下载字节SHA回归，suite 数字及验证来源统一见 `AI_HANDOFF.md`。本轮列表/汇总的新结果见 AI_HANDOFF，不沿用旧数字。不是真实部署或全报价 production-ready，默认 Browser/旧 runtime 不变，历史导入 NOT REQUIRED。详细矩阵见 `FRESH_START_FOUNDATION.md`；下方早期 Q2 描述为历史上下文或默认 Browser 分支。

> 2026-10-05：`/quote-center` Quote aggregate 仍由 Browser mock Repository/localStorage 持有；Q3 master/default dependencies 在真实 3001 的 `masterSettingsAuthority=server` 下来自 PostgreSQL，Q3 编辑已重开。PR #64 Local Single-User UI 修复已部署：`/` 自动进入 `/quote-center`、统一侧栏恢复；用户真实浏览器确认原 Quote 数据保留。此收口没有迁移、重置、重新 seed 或改变 Quote storage namespace；Quote historical migration/Server ownership 另立 Gate。

## Q2B2B isolated Server new Quote (not Browser cutover)

- `/quote-center/server-new` uses `AppShell identityMode="server"`, trusted Server Session and scoped `quote.create`. It does not authorize through Browser PermissionProvider. The preview navigation entry is visible only with trusted `quote.create` and only navigates to the preparation page.
- Opening the route performs zero POST and `LocalDataBootstrap` skips that exact path. Only the explicit “创建 Server 报价草稿” action calls `POST /api/v1/quotes` with `{}`; pending disables double submit. Success redirects to `/quote-center/server-edit?id=<Server UUID>`. 401 invalidates Server session, 403 is explicit, and an ambiguous network outcome disables repeat creation until the Server list is checked; there is no hidden retry or Browser fallback.
- Browser cannot enter Quote ID, business number, date or suffix. The Server creates UUID identities, `QT-YYYY-MMDD-NNN` with Asia/Shanghai date, neutral draft fields and trusted `createdBy`. The page reads no `mockQuoteRepository`, Browser masters/settings, Browser OperationLog, IndexedDB attachments or OrderRepository.
- This route does not create attachment metadata, ConfirmedCommercialTerms or SalesOrder data. Production `/quote-center`, `/quote-center/detail` and `/quote-center/new` remain Browser/local. Q3/Q4/Q5 and production single-login/writer cutover remain incomplete.

## Q2B2A isolated Server writer (not Browser cutover)

- `/quote-center/server-edit?id=<quoteId>` is a clearly labeled test workspace for an EXISTING Server Quote. It loads and saves only through a dedicated typed adapter over Q2A `GET`/`PUT`; it does not reuse the Browser `QuoteEditor` or its repository/audit/attachment/master/Order side effects.
- The workspace uses trusted Server Session identity and a scoped Server permission authority. `quote.view` controls load, `quote.edit` controls aggregate save, and Server-side Q2A checks retain the finer cost/settings/workflow permissions. Browser test users and Browser PermissionProvider cannot grant Server edit.
- Server decimal strings enter the Browser numeric model only after exact canonical round-trip proof. Unsafe precision fails the whole edit projection closed. Successful PUT adopts the returned aggregate/version; a stale `expectedVersion` leaves dirty state visible and offers only an explicitly confirmed reload, never auto-overwrite/retry.
- Q2B2A edits a deliberately narrow existing default Revision surface. Attachments, Browser master resolution/quick create, delete, export, Quote-to-Order, new Quote, destructive advanced workflows and confirmation mutation are unavailable. Existing attachment references, historical snapshots and C4.2 current terms are preserved.
- Dirty navigation and `beforeunload` remain guarded; save-and-leave performs Server PUT only. The exact route skips `LocalDataBootstrap`. Production `/quote-center`, `/quote-center/detail` and `/quote-center/new` remain Browser/local; Q2B2B adds only the isolated Server new workspace described above.

## Q2B1 Server shadow read (not Browser cutover)

- `/quote-center/server-preview` is an isolated PostgreSQL metadata list; `/quote-center/server-detail?id=<quoteId>` presents the full Server Quote aggregate read-only. They use only the Q2A typed `quoteServerRepository` and never fall back to `mockQuoteRepository`.
- These routes use trusted Server Session + `quote.view` as their sole visible identity/authorization. Browser test-account switching, Browser settings/global-search controls and mock roles are hidden in Server shell mode; 401 invalidates the Server session and 403/404/network failures remain explicit.
- The detail preserves decimal strings, null-versus-zero, stored confirmation/Estimate snapshots and historical Revision read-only state. It does not mount `QuoteEditor`, resolve attachment references through IndexedDB, recalculate snapshots, or expose create/save/delete controls.
- `LocalDataBootstrap` skips those two exact routes. The production Browser routes below remain unchanged; Q2B1 is not writer cutover or global single-login production cutover. Q2B2A later adds only the isolated existing-Quote writer described above.

## Q2A Server API foundation

- Q2A adds typed Server list/detail/full-replacement-save contracts backed by the existing Q1 aggregate repository. Q2B2B replaces caller-supplied runtime aggregate creation with Server-owned `{}` → neutral draft creation while preserving Q1's internal exact aggregate path for future migration. The API preserves stable Quote/Revision/PriceVersion/cost/Estimate IDs, decimal strings, null versus zero, immutable history and optimistic aggregate version.
- The same-origin `quote-server-client`/repository uses `credentials: include`, `cache: no-store`, mutation boundary headers；D-097 显式 Server 分支已复用它，默认 Browser 分支不调用它。
- 当前旧部署与默认 browser 构建仍为 mock/localStorage；显式 server 构建正式 routes 走上述基本闭环。页面 load 不执行 Server create/migration；真实 cutover/完整 workflows 未发生。

## C4.2 linked current confirmation boundary

- Default Browser linkage still requires `NEXT_PUBLIC_ZHIXU_CONFIRMED_TERMS_QUOTE_LINKAGE=true`; explicit Quote authority=server resolves linkage independently of that legacy flag. Disabled Browser linkage retains local confirmation and must not maintain formal linked current. Merge activates neither runtime nor migration.
- Once explicitly activated, the current default Quote Revision/PriceVersion resolves formal linkage through the trusted Server by exact `quoteId + revisionId + priceVersionId` only. No quote code/style/customer/brand/date/price or Browser SalesOrder ID inference is allowed. Anonymous session, Server unavailability and incomplete lookup are `unknown`, not inferred-unlinked, and cannot write local confirmation.
- Explicit Quote Server mode always resolves exact trusted linkage: proven-unlinked uses its Server snapshot confirmation command; linked uses shared CCT with saved-source qualification and two versions. Default Browser remains local with linkage disabled; if enabled there, proven-unlinked remains local, but legacy linked mutation without a verifiable saved Server Quote is read-only. No fabricated source/weaker PATCH or linked `mockQuoteRepository.save` fallback.
- Linked mutation pins Quote/Revision/PV, saved currency, terms expectedVersion (first 0) and positive expectedQuoteVersion. 409/network preserves input/target and blocks mutation; explicit read only shows evidence, never replaces input/CAS or resubmits. Dirty work first saves/cancels with original permissions/cost-sync/Estimate sequencing. Currency drift explicitly shows previous/shared and saved-PV currencies for human review, not conversion. Linked notes are not saved.
- Active card/cockpit/reference distinguish shared current, unlinked snapshot, immutable history and unknown. Linked without current is unconfirmed; unknown never uses embedded confirmation as current. Processing requires labor, distribution requires both amounts. Terms-only changes leave aggregateStatus, Quote/Order versions, Estimate, calculations/confirmation snapshots and history unchanged; terms DTO is not QuoteRecord. Late/wrong-provenance lookup cannot replace another selected PV.
- Historical Quote Revision/PriceVersion pages continue to display their embedded immutable confirmation snapshots. New revisions and copied PriceVersions are not assumed linked and do not inherit a Server relationship. Confirmation note and every other PriceVersion field remain local/snapshot semantics; fabric/trim costs, markup, exchange rate, manufacturing country and assumptions are not live-linked.
- C4.2 contains no migration of real Browser confirmations and no real Browser write acceptance. Real PostgreSQL activation is separately gated.

## Purpose

Quote Center 是面向成衣报价工作的新版前端模块，提供完整报价快照、并列价格版本、细分成本、客户确认和报价列表管理。它目前与根路径 ERP 的旧报价模型隔离。

## Current behavior

- `/quote-center` 显示报价列表，支持搜索、筛选、个人可见列设置和临时批量导出选择模式。
- `/quote-center/new` 在内存创建草稿；用户未保存直接离开时不产生记录。
- 新建报价可在品牌/客户业务员搜索无匹配时就地创建主数据并立即选用；客户业务员只能在已选品牌下创建。快建主数据不会触发报价保存，默认资料自动应用与已有数据三向切换保护继续有效。
- `/quote-center/detail?id=...` 编辑当前默认 Revision，查看历史 Revision。
- 报价内可以创建/复制 PriceVersion、编辑面辅料/工价/其他费用、管理附件、客户确认、创建新 Revision、维护独立估算成本、删除和保存草稿。
- 可以把当前或历史 Revision 导出为正式 Excel；一个 PriceVersion 对应一个 Sheet，当前编辑存在未保存修改时会明确选择导出已保存版本或保存并导出。
- 报价明细业务 Card 的固定顺序为：面料成本、辅料成本、工价、其他费用、附件；附件始终是最后一个业务 Card，历史 Revision 同位置只读展示。
- 当前默认 Revision 可编辑，历史 Revision 只读。
- 页面有离开前 dirty guard；整页普通 Enter 不触发保存。
- 顶部常驻操作顺序为：返回列表、报价版本、创建价格版本、客户确认、导出报价、保存草稿。操作记录和删除报价保留既有权限与行为，但位于“更多”次级入口；报价设置位于 Revision 区域而非顶部主操作组。
- 面料成本、辅料成本、工价和成衣销售单价四项摘要已并入常规标题区，并在滚动后进入同一 Sticky Header；USD 工价显示原币金额与统一计算的 RMB 折合值，CNY 工价直接显示人民币金额，不再在基础信息后重复占用独立大卡片区。
- 顶部操作区下方提供页内快速导航。滚动后报价摘要、操作按钮和快速导航由同一 sentinel/state 进入同一个 sticky container，不存在导航先吸顶的中间状态。
- 当前默认 Revision 的可编辑能力由权限键控制；查看员仍可打开报价和导出，但基础信息、成本、附件与保存操作保持只读/disabled。
- 报价详情提供只读“操作记录”时间线；日志在保存成功后由前后快照差异追加生成，详细边界见 `OPERATION_LOGS.md`。
- 已保存报价可由 AppShell 全局搜索按报价号、款号、款式名称、品牌和客户业务员检索；结果只投影非成本信息，详细架构见 `GLOBAL_SEARCH.md`。
- 列表普通搜索按空格 token 做 AND；`/字段 值` 结构化搜索也做 AND，并可与普通 token 组合。`/制作国家` 扫描全部 PriceVersion 快照。
- 列表在 1229 CSS viewport 保持无 document-level 横向溢出，并直接显示款式缩略图；“更多”使用 Portal，不受表格或父容器裁切。
- 其他费用进入顶部成本摘要；点击最终报价打开 Cost Breakdown Drawer，计算继续读取当前 PriceVersion 的正式 calculator 结果。
- Attachment 区域获得焦点后可直接 Ctrl/Cmd+V 粘贴图片，不再要求先打开上传弹窗。
- 品牌与客户业务员使用嵌套选择器；系统 fallback 必须显示实际继承值，不能只显示“回退品牌值”占位。

当前“创建价格版本”以活动 PriceVersion 为来源复制成本数据，并为成本行生成新 ID；UI 使用“创建价格版本”文案。

## Business rules

- 面料 kg 与 meter 单耗在 `quote-calculations.ts` 的计算边界统一按第五位四舍五入为四位正式业务值；面料成本直接乘该四位值，UI 与 Excel 不维护另一套精度。

- Revision 是完整报价快照；PriceVersion 是同一 Revision 中的并列价格口径。
- `defaultRevisionId` 指向默认 Revision；`currentRevisionId` 仅兼容旧数据。
- 新 Revision 深复制来源、清除客户确认、记录父版本/分支关系，并使历史版本只读。
- 单个 PriceVersion 持有数量、成本和确认；总数量为各 PriceVersion 数量之和。
- 最后一条 PriceVersion 不允许删除。
- 新复制的 PriceVersion 及其成本行必须使用新 ID，确认信息清空。
- 客户确认属于 PriceVersion，汇总状态为报价中、部分确认或已确认。
- 空值不等于 0。未录入成本显示空态，只有明确输入 0 才显示零金额。
- Quote Center 使用 `markupRate` 乘法加成，不使用根路径 ERP 的毛利率除法公式。
- 面向用户的最终成衣销售单价保留一位小数并直接截断，不使用四舍五入；内部计算继续保留原始精度。
- 制作预设应用到当前选中的 PriceVersion 快照，带出制作国家、加工币种、汇率、加成率和预设运费行；同一 Revision 的 PriceVersion 可使用不同预设，系统预设后续变化不回写已有快照。
- 新 Quote 的系统默认制作预设只能是 active preset；inactive reference 按无默认处理。停用当前 default 会清空设置关系，重新启用不会自动恢复，但这些状态变化从不修改任何已保存的 PriceVersion 制作参数快照。
- 报价详情的报价设置只选择当前 PriceVersion 制作预设并显示只读摘要；预设内容只在系统设置维护。
- USD 工价人民币折合由 `convertedLaborRmb` 统一计算为 `原始 USD 工价 × 当前汇率 × 1.13`；`markupRate` 继续独立参与报价成本/售价加成，CNY 工价不走 USD 折算。
- 详细公式见 `docs/BUSINESS_RULES.md` 和 `model/quote-calculations.ts`。

## Data model

权威前端模型在 `features/quote-center/model/quote-view-model.ts`：

- `Quote`：稳定 ID、报价编码、删除预留、默认 Revision ID、聚合状态、Revision 数组、当前估算成本和估算历史。
- `QuoteRevision`：身份/分支元数据、基础信息、PriceVersion 数组、图片/文件附件 ID、款式图 ID 和确认摘要。
- `PriceVersion`：名称、数量、说明、独立 `pricingParameters` 制作预设快照、面料、辅料、工价、其他费用和客户确认。
- `FabricCostLine` / `TrimCostLine` / `LaborCost` / `OtherCostLine`：报价当时使用的成本快照。
- `PriceVersionConfirmation`：报价值和客户确认值的快照。

`PriceVersion.pricingParameters` 同时保存制作预设引用 ID 与应用时的完整快照；正式计算、页面汇总、报价中心列表、客户确认报价值和 Excel 导出均只读取目标 PriceVersion，不实时读取系统预设。报价中心工价列按各 PriceVersion 原始币种分别格式化，混合币种不合并为错误统一区间。

附件 metadata 与 Blob 使用独立 AttachmentRepository/IndexedDB，具体见 `features/ATTACHMENTS.md`。

## API and persistence

- Repository interface：`features/quote-center/repository/quote-repository.ts`。
- 当前实现：`mock-quote-repository.ts`，以内存缓存 + 稳定 localStorage `zhixu.erp.local.quotes` 保存；旧 sessionStorage `zhixu.quote-center.slice-1.2` 只作为一次性兼容迁移来源。
- 附件二进制：IndexedDB `zhixu-quote-attachments`，Quote repository 只保存 ID 引用。
- 全局费用和列表偏好使用 `zhixu.erp.local.*` 稳定 localStorage envelope，定义在 `model/quote-settings.ts`。
- Q1 已提供独立 `server/quotes/` 和 `0005_quote_foundation.sql`；Q2A 已在其上增加 trusted typed HTTP API、aggregate writer、optimistic conflict 与 atomic OperationLog，并只通过 disposable PostgreSQL 验证。Browser writer cutover 仍未执行。完整 schema/边界见 `QUOTE_PRODUCTION.md` 的 Q1/Q2A 节。
- 不调用根路径 ERP 的旧 `/api/quotes`。
- Repository delete interface 预留 `hard` / `soft` 模式；当前 mock UI 实际执行硬删除。
- 操作日志使用独立 localStorage repository `zhixu.erp.local.operation-logs`，旧 key 只作为迁移来源，不改变 Quote repository 和 Revision 数据结构。

## Frontend behavior

主要入口：

- `app/quote-center/page.tsx`
- `app/quote-center/new/page.tsx`
- `app/quote-center/detail/page.tsx`
- `app/quote-center/server-preview/page.tsx`（Q2B1 Server-only shadow read）
- `app/quote-center/server-detail/page.tsx`（Q2B1 Server-only aggregate detail）
- `features/quote-center/components/quote-list.tsx`
- `features/quote-center/components/quote-editor.tsx`
- 权限接入：`features/permissions/` 与 Foundation `Button.permission`
- 操作日志：`features/operation-logs/`；详细规则见 `OPERATION_LOGS.md`

主要 UI 子模块：

- 基础信息：`quote-base-info.tsx`
- 面辅料宽表：`cost-table.tsx`
- 价格版本：`price-version-selector.tsx`
- 页内快速导航：`quote-quick-navigation.tsx`，由 `quote-editor.tsx` 组装可见项和 section anchor
- Revision 管理：`revision-history.tsx`、`revision-manager-modal.tsx`
- 报价/全局设置：`quote-pricing-settings.tsx`、`quote-settings-modals.tsx`
- 制作国家预设：`global-quote-settings-page.tsx`、`quote-pricing-settings.tsx`、`model/quote-settings.ts`
- 校验/汇总：`validation-summary.tsx`、`quote-metrics.tsx`
- 附件：`attachment-panel.tsx`、`model/quote-attachments.ts` 和附件 repository
- Excel 导出：`quote-export-modal.tsx`、`features/quote-center/export/`；详细规则见 `QUOTE_EXCEL_EXPORT.md`
- 批量导出：`batch-export-modal.tsx`、`export/quote-batch-exporter.ts`；详细规则见 `QUOTE_BATCH_EXPORT.md`
- 估算成本：`estimate-cost-panel.tsx`、`model/estimate-cost.ts`；详细规则见 `ESTIMATE_COST.md`

面料/辅料从基础库选择时，只把当时数据复制到报价行；后续编辑报价不回写基础库。

品牌或客户业务员快建后，Quote Editor 直接刷新内存主数据并选中新 ID，不依赖页面刷新。默认辅料进入报价时重新生成 row ID、用量保持 `null`；历史 Revision 和 Trim Library 均不被报价行后续编辑污染。

响应式当前行为：

- `>=1440px` 保持完整桌面侧栏和列表 Table；小于 1440px 的细指针/可 hover 桌面窗口使用 compact sidebar，即使 viewport 缩到 650px 也保留完整业务能力。报价列表仍保持 Table，成本区则按各自 Card 容器宽度选择 renderer。
- 报价明细成本区以 Card 实际内容宽度选择 renderer：`>=1040px` 使用单行 Wide，低于该值使用 Compact/Narrow；同时 `700–1099px` viewport 保证半屏使用完整两行 Compact，不因 Sidebar/padding 误入单列。Wide 面料、辅料和其他费用使用固定表格布局与业务权重百分比，吃满 Card 且正常桌面不产生横向滚动；Compact 分组、ViewModel、回调、计算、row ID、dirty 和焦点规则不变。
- 全部 Compact/Tablet 的普通操作 Header 和已验收 Sticky Header 均为四列等宽 Grid；只有 `>=1440px` Large Desktop 自然横排。响应式只改变尺寸和排列，Sticky sentinel/observer/出现时机不变。
- Quote Detail 内容区不再显示“返回报价中心”；明确父目标由 AppShell 顶栏返回入口承载并继续经过 unsaved guard。操作记录和删除报价通过轻量单行“··· 更多”访问。
- Quote Detail 顶部只有一条 Quote Cockpit Bar：Revision / PriceVersion / 制作国家 / 数量、面辅料、工价及人民币折合、其他费用、成衣销售价格、客户确认与差异、加成和报价设置在同一业务 strip 中表达；独立 `QuoteMetrics` 与黄色 Price Context Bar 不再并行重复最终售价。1229 CSS viewport 下无需页面或 Cockpit 横向滚动，窄宽度通过语义合并而非极小字体处理。
- `768–1023px` 的触摸设备使用 Tablet；连接细指针并可 hover 时优先按 Compact Desktop 处理。
- 只有 `<768px`、`pointer: coarse`、`hover: none` 的 True Mobile 把报价列表改为 Card List；报价详情是“查看全部 + 轻编辑”，基础信息、备注、工价、客户确认、附件继续复用桌面状态与保存流程。
- Quote Center 的搜索、报价类型、报价状态在所有设备直接显示为同一行 `6fr / 2fr / 2fr`，不使用筛选按钮、Drawer 或 Bottom Sheet；结果数量轻量显示在列表上方右侧。
- Mobile 详情隐藏 Sticky Header，款式图显示 contain 缩略图；Bottom Navigation 只允许 True Mobile 出现。
- 手机面料/辅料为现有成本行的摘要投影，数值继续调用既有计算函数，不建立第二套数据或公式；结构增删留在桌面端。
- Mobile PriceVersion 使用横向紧凑卡；保存和客户确认保留在顶部，返回由 AppShell Detail 导航承载，报价版本、创建价格版本、导出和删除进入“更多”。

## Important constraints

- 不得把 Library 或 Basic Settings 整体塞入 Revision。
- 不得把 mock repository 描述为生产数据源。
- 不得静默连接或适配旧 `/api/quotes`；后端迁移必须单独设计映射和数据迁移。
- 不得将根 ERP 的 `margin` 公式用于 `markupRate`。
- 不得重新引入输入一个字符丢焦点、Dropdown 被 overflow 裁剪或普通 Enter 保存整页等已解决问题。
- 历史 Revision 的数据必须保持快照语义。
- 旧 Revision 级制作参数只允许在 repository v2 → v3 迁移中读取并复制到各 PriceVersion；新保存数据不得继续依赖该层级。
- 正式 Excel 导出必须使用仓库模板、现有计算口径和精确选中的 Revision 快照。

## Tests

相关测试分布在 `tests/quote-*.test.mjs`、`tests/quick-master-data.test.mjs`、`tests/fabric-calculations.test.mjs`、`tests/cost-table-ui-part2.test.mjs`、`tests/cost-responsive-batch1-2.test.mjs`、`tests/global-costs-v2.test.mjs` 和 `tests/quote-revision-management.test.mjs`。页内导航由 `tests/quote-quick-navigation.test.mjs` 覆盖，正式 Excel 导出由 `tests/quote-excel-export.test.mjs` 覆盖。

测试包含大量源码契约检查；修改结构时也应做浏览器实际交互验证，不能仅依赖字符串断言。

## Known gaps

- Production Quote Center 尚未切到真实后端或多用户写入；legacy routes 仍只有 localStorage mock RBAC。Q2A Server API 与 Q2B1/Q2B2A isolated routes 已有 trusted Server enforcement，但不是 production cutover。
- 已提供从明确 Quote Revision + PriceVersion 生成新订单中心 SalesOrder 的浏览器流程；尚无真实后端订单 API 或与根路径旧订单的数据整合。
- 附件当前仅为单设备 IndexedDB 原型，没有真实上传 API、对象存储和跨设备共享。
- 列表无分页/服务端筛选。
- 当前测试账号可在 AppShell 切换，但不是已认证的真实会话；个人偏好尚未按该账号全面迁移。
- 2026-09-01 Full UI / Workflow Correction 的 Quote 与 Foundation 修改已由 Gate A commit `367983925f8e9236a701a71781054f6baaf65e78` 独立固化。

## 2026-09-04 Second Acceptance

- 报价列表把旧 `style` 拆为稳定 `styleImage` 与 `styleIdentity`，旧偏好自动映射为两列；用户可分别调整顺序与宽度。
- 最大字段场景使用业务组合列与 secondary line 展示报价编号、款式、品牌/业务员、类型/状态、数量、成本、成衣价/确认、报价历史/价格方案、日期和操作，Primary Desktop 不再强制隐藏用户选择的 revision 列。
- “更多”保持单行紧凑按钮；详情 Sticky 在滚入成本区后继续显示款式身份、Revision、PriceVersion、制作国家、报价类型、数量、成衣价、工价、确认与 dirty/save 状态。
- 2026-09-08 Correction 将两层价格摘要收敛为唯一 Quote Cockpit Bar；Sticky 继续共用原 sentinel/state，只保留滚动时的高价值上下文，不重新渲染第二套大型 Cockpit。

## Next 个人归档 · #219

[批准及验证](../tasks/active/issue219-next-quote-workspace-20261223.md)。仅 Next 的 /api/v1/quotes 显式 filing=active 或 archived 时，以会话账号的最新归档事件限定列表和计数。工作台可附 board=1 独立读取有权的计算与确认字段、按方案的加成前单件成本。无权不返回，缺必要输入和加工报价不提供成衣成本。不影响其他查询或报价版本。

单条 POST /api/v1/quotes/{id}/personal-archive 核对登录账号、quote.view、报价版本及个人归档版本。仅在 Next 单独初始化的 wo_quote_archive_events 追加事件，不更改业务状态。恢复也追加事件。已有实例升级需另获许可，先做配对备份，由库所有者在事务中执行 [Next 初始化 SQL 末段](../../scripts/next-local/cargo.sql) 的新增建表语句及 [权限](../../scripts/local-edition/access.sql) 中该表的 SELECT、INSERT 授权。旧应用可忽略此表，保留所有数据。

工作台右侧和明细表逐行均可归档、恢复。顶部范围下拉或「更多」切换跟进中与已归档。列表保留状态、搜索和类型，切换范围清空选择并回第一页，末页移空时自动退页。详情返回沿用当前视图和范围。工作台用默认修订下各方案的有效确认额。部分确认按方案保留空位并标示确认结果。加工仅显示工价及币种，未知关联不代入报价，缺成本权限不返回成本。明细表的报价及确认分列不变。

[齿轮设置](../../features/quote-center/components/quote-page-settings.tsx)通过现有 Server 用户列表偏好保存可选 defaultView，旧偏好未设置时为方案工作台。按登录用户和浏览器隔离，普通切换不改默认值。仅本页使用 view=board 或 detail 及 filing=archived 恢复访问位置。明细列配置与默认视图共用现有存储，Browser Repository 和业务数据不迁移。
