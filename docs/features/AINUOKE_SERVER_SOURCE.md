2026-12-06 D203候选：当前开展[Issue193可靠性修复](../tasks/active/ainuoke-reliability-20261206.md)。500目标与50历史版本使用同一配置，旧断点不混用。此处仅工程阶段，完整性双读、隔离/诊断和实时支持验证尚在实施；下文旧日期额度/部署事实保留。无部署、Worker恢复或真实业务写入。

## 当前工程：全量合同目录与按交期同步（D179，2026-11-02）

2026-11-10 晚间本地候选（尚未合并或部署）：完整双遍目录若仅增加新合同，原合同精确id/BillNo/InsideOrderNo、其他固定/未知字段和查询范围全部保留，可产生`catalog_additions_observed`，沿用原队列1/5分钟、总3次的有限重采。旧合同允许的七类业务字段变化仍按原例外核实。当前不一致批次始终不发布；删除、身份冲突、未知字段/范围变化及不完整传输不进入此例外。目录第三次失败仍持久暂停；合同任务第三次失败保留终态和恢复入口，不再自动重试，不全源停止。诊断仅保留前后行数、新增/删除/身份变化数量、字段名和范围变化标记，在原失败任务/目录回执中留存，不含原始业务值或秘密。代码：catalog-consistency.ts、catalog.ts、sync-diagnostics.ts、sync-worker.ts、catalog-capture.ts。10:16历史失败未保存差异，不能据此重建当时的具体原因；本次恢复以21:48新完整目录与既存不可变证据的安全对照为依据，通过原preview/hash恢复入口，见[晚间任务](../tasks/active/ainuoke-directory-recovery-sort-2026-11-10.md)。

2026-11-05用户确认不需要来源图片：固定采集路径在目录6086103的SDK分页响应进入证据构建前剔除ImageFile，仅此字段；不访问图片URL，其他未知字段保留。新证据不受补图片影响，旧证据不重写。目录扩至1400/28页每遍，目录独立两遍56请求；组合详情总80请求/4000行、明细20页/1000行、时限180秒不变。调度超过1400明确拒绝，不静默截断。此次是真实失败驱动的本地修复，真实连续/部署须另验，不能把已验证147张首轮当成243张两周期通过。

2026-11-05 D181用户批准：`catalog_business_content_changed`仅在双遍完整目录的身份/范围/分页及所有未知字段完全一致、差异仅为七个业务字段时产生；当前不稳定数据仍不发布。队列沿用1/5分钟、总3次，合同第三次失败也持久暂停；目录用原catalog_failure_count暂停，手动不能重置次数。行/页内容哈希可随业务字段变化，但稳定合同身份仍为精确id/BillNo/InsideOrderNo。诊断不一致或未知字段变化不进入此例外。实现与固定真实复验分别验收，当前未部署。

2026-11-05诊断修复：完整请求成功后仍可能在目录/领域校验被拒绝。`CatalogDiagnosticValidationError`只保留已白名单检查的报表ID、页码、耗时与封闭结果；目录采集及合同worker将其存入原不可变attempt。错误码和持久暂停不变，不信任被拒绝payload的metrics，不保存原始响应/凭据，不把HTTP完成当业务成功。本地隔离回归覆盖两条路径，历史已丢诊断不回填。真实连续验收目前因目录不一致停止，未部署此修复。

2026-11-04复审修正（落实D180，未部署）：目录或合同整次capture遇到不能证明为暂时性故障的失败，持久化暂停原因；证书、权限、分页/范围及未知错误不能靠下一次tick或新手动请求绕过。已有CLI虽会停止该进程，但此前数据库控制仍可能显示启用；本次补齐服务层持久边界。原精确预览/原因恢复协议保持，暂停不覆盖旧成功指针、不取消其他合同的已成功发布。合同内可分离的业务校验仍逐合同处理。目录接纳与回执编号使用完整UUID格式验证，错误输入在SQL前返回400；登录拒绝提示不再推断为密码错误。证据见[项目复审](../tasks/active/project-audit-2026-11-04.md)。

2026-11-04 D180续作（本地候选，未替换宁波）：0055不可变目录行内容共享/逐次采集元数据、新观察v2与旧v1双读；0056持久安全请求诊断及父/根尝试链。单次capture仍零网络重试，队列仅对已知暂时性故障新增独立尝试，默认首次+2次，退避1/5分钟；重试逐单执行，成功不重置。定期目录同样有限恢复，第三次失败暂停。手动当前合同可提前唤醒已有重试但不重置次数，未知结果不重发。页面展示首轮已有资料、待处理/重试/失败、最近成功与中文原因。详细约束、真实测试预算和结果见[执行记录](../tasks/active/ainuoke-sync-resilience-2026-11-04.md)。

“全量”仅指当前账号可见且通过完整两遍分页验证的合同，不是所有公司合同。`catalog.ts`保存来源目录，`catalog-detail.ts`提供按读取时点展示的颜色尺码/物料四流；不返回报价成交价、来源原始结构或凭据。搜索空格为且、分页最多100。目录查阅或刷新不创建第二套业务订单；显式接纳复用`addOrders`及同事务回执。当前跟进/历史查阅只控制正式列表，不以日期判定完成。

`sync-schedule.ts`按北京时间日历月分四档：今天/未来/过去≤3月30分钟，>3–6月每日02:00，>6–12月周一03:00，>12月每月1日04:00。缺失/无效交期30分钟且待核对。日期变化或合同交期更新后自动重新计算；错过时点补一次，不补跑每个历史周期。新合同先读取一次详情。目录默认30分钟更新一次。时间可经运维CAS配置，缺交期不得改为仅手动。

`sync-queue.ts`/`sync-worker.ts`使用逐合同持久队列、单worker租约、手动优先、在途请求合并与权限复核。手动立即入队唤醒，独立一单，不受自动档位限制；已有上游请求不强行中断，因此不承诺点击瞬间完成。已接纳SO复用合同/颜色刷新及物料发布事务；未接纳合同仅存来源观察。公共分页/身份边界仍整组失败关闭，单合同日期/颜色/物料业务校验错误则独立失败，其他有效合同使用同一次采集发布，不重采。失败不覆盖旧成功和快照。沿用原配置可信时效（上限24小时），不因低频同步而延长；过期事实可在历史/目录只读查阅，不能伪装当前齐套或零采购。

新增0053/0054为前向结构：旧run按每SO初始化指针，默认不配置/启用新worker。API不能传凭据、启用调度或任意报表；只在session模式提供目录、接纳、跟进、单单刷新和actor回执。浏览器仅持久保存actor隔离的原请求，重载先查回执；结果未知不盲重发。目录请求在HTTP前记录额度，最终回执不可覆盖。恢复命令持同worker租约、精确预览hash与原因，不发上游请求、不自动启用。

两个新固定协议：`catalog-discovery`两遍目录，最多1400合同/56报表；`catalog-contracts`每组1–25合同，合计最多1登录/80报表/81HTTP/4000来源行/32MiB/180秒、单响应4MiB、无重试。每组前后目录校验仍完整；合同详情只读6087105/6087050，不扩到6086941/6086979。容量超限或身份漂移保留旧成功、明确失败，不静默截断。30分钟是目标间隔，真实全目录覆盖能力必须通过首次观测和积压评估，不能由合成测试证明。

2026-11-04本地后继：仅上述两个catalog模式单请求等待上限改为45秒，仍受剩余180秒总限截断；旧selected/bound-materials保持15秒，零重试及范围不变。私密操作者可启用最多81条安全请求事件（固定报表ID/页码/耗时/封闭错误类别/HTTP状态），正常应用协议不新增字段，不记录凭据、条件或响应原文。Windows/Linux各170项Python及原Node协议13项通过。真实独立库247高频单轮10分18.801秒全过；两次608全量测试分别遇到6086103第13页15.022秒超时、6087105首页45.015秒超时，均停止，未达到全量覆盖验收。不得称延时修正已解决来源问题；旧首批22.677秒故障具体请求不可追溯。重复完整目录证据约95.4MB/高频轮，长期存储需先评估。完整范围、失败证据及限制见[诊断与容量报告](../tasks/active/ainuoke-request-diagnostics-capacity-2026-11-04.md)。未部署候选或启用新调度。

当前仅本地工程；宁波仍是原3合同物料worker及原长期数据。上线须先备份恢复验收、停旧worker、验证新镜像和前向升级，再启用精确账户范围；新旧worker不得并跑。流程、停止/备份协作与回滚限制见[任务和运行清单](../tasks/active/ainuoke-full-catalog-followup-2026-11-02.md)。下文按原日期保留历史范围，不代表当前已部署能力。

## 历史后继：既有合同有界物料刷新（2026-10-31）

PR138已合并为main e3ccec0f910d5924dca8dc513201d28b7fb2ecd8；宁波继续运行相同产品树17c20e11。下方2026-10-30空态修复已随此前main进入体验站，原日期“候选/未合并”仅表示原记录时点。最终人工验收入口已由用户确认为staging.weaveops.top，旧50426及其他资产保留。

本地后继新增`--execute-bounded=<source key> --contracts=<完整已绑定BillNo集合> --expected-target=<指纹> --config=<私密文件>`，只刷新已有启用profile及首绑审计对应的物料。`bound-materials`使用独立`ainuoke-bound-materials-once.v1`协议，允许显式1–25合同，但整次仍最多1登录、80报表/81HTTP、4000来源行、4MiB/响应、32MiB累计和180秒；超额失败，不按合同数扩额。旧`selected-*`两合同v1不变。工程上限不是本次真实采集许可。

来源锁内拒绝创建profile；首个网络请求前核对批准集合、全部绑定目标/版本、来源账号、启用状态和首绑审计。继续复用原captureSource的权限复核、完整Discovery及物料校验、CAS与原子快照发布；失败不覆盖已接受指针。不新增HTTP写入口、迁移、定时任务或自动重试，不更新合同镜像/颜色、不写生产、报价、货款、出货或关账。合同/颜色变化另走既有bound-order-refresh的预览/回执；不能用材料刷新冒充合同刷新。

本次工程、测试与实际执行范围见[有界刷新任务](../tasks/active/ainuoke-bounded-refresh-2026-10-31.md)。新真实读取仍须冻结具体清单后授权；不得重复旧宁波初始化脚本或延长旧TTL。

## 历史候选：可信订单尚未采物料的空态（2026-10-30）

main562fbf07的宁波固定初始化证明新增合同虽存在，但未落入当前物料run时会得到404/order_not_available。本地候选在原persisted reader区分订单身份与物料快照：正式绑定、profile启用且尚未首采，或完整Discovery仍精确包含该合同但本run无物料，复用既有200/not_connected。rows/groups为空不等于零数量或齐套；不生成来源代际，不能为到货写入提供ready事实。不做新采集、自动刷新或Browser回退。

RBAC仍由数据库重验；未绑定/不存在、未启用profile及完整Discovery已移除的普通合同维持不可见，非空指针却缺run及损坏Discovery失败关闭。复用既有Discovery adapter的完整分页、唯一合同和规范化；不以款号匹配。原有效归属兼容分支、已有快照link/context/content hash及时效路径保留，不扩大到历史归一规则。见[本片范围与测试](../tasks/completed/2026-10-30-bound-order-material-empty-state.md)。此为工程候选，未合并或更新宁波；[宁波已部署事实](../tasks/completed/2026-10-30-ningbo-fixed-source-initialization.md)按原main和时点阅读。

## 历史执行与工程记录

2026-10-16执行后更新：用户另批新两合同隔离空库方案及一次首绑补读，已通过原D143/D142落地2 SO、2物料/2财务快照，7合成角色读回39项物料与21行申请。仅新本机只读演示、无调度，原10分钟时效不变；物料历史过期后可读，财务历史ERP入口仍缺。见[执行报告](../tasks/completed/2026-10-16-selected-demo-execution.md)及[冻结证据](../tasks/completed/evidence/2026-10-16-selected-demo-execution.json)。main064e3afaf7d08b3cb62907d4402f97d9c292f1e5、PR116草稿未合并；不是生产/全量Source激活。下文旧日期/SHA与“未授权/0操作”保留历史含义。

2026-10-16 D143新增内部两合同一次采集预算：selected-bindings/selected-materials复用原可信Discovery与映射；1登录80报表81HTTP180秒、0网络重试/认证续期，逐行合同身份/完整分页/时效重新校验。13项Node/实际Python/一次性PG及全Python131通过，转义秘密值保护经双红测复现后修复，最终源码71b；root898/基线94通过；没有新CLI/HTTP/scheduler或真实写入授权。详情见[活动任务](../tasks/active/ainuoke-selected-source-once.md)。PR115精确db4236cf三CI全绿/复审、仍草稿未合并。旧真实两合同许可已用完，不重复采集。

2026-10-16新增真实证据：用户另批的一次固定两合同6086941核验已通过，S1/S2=12/9行、完整两遍一致、实际1登录+4报表，指定合同过滤及观察完整性已实证。只读工具48b、受保护报告与边界见[新冻结报告](../tasks/active/evidence/ainuoke-payment-request-probe/real-two-contracts-2026-10-16.md)；旧首页/人工确认不覆盖，整体映射仍未验收、无银行实付推断、无DB/Source启用。本次许可已用完，不重读或扩大。PR113f9三CI通过；新证据前向绑定后核实最新提交，不自动合并部署。

2026-10-16 D141工程阶段原记录：内部一次性协调服务复用两个合同固定worker和D139快照事务，先精确plan/全部验证再逐SO发布；部分成功/COMMIT未知分别报告，不自动重采。新22/22、相关172/172、类型/Server编译/完整源码lint、root898/898、基线94/94、精确main守卫（42能力）及干净默认Browser构建通过。当时没有新增HTTP、CLI、调度或目标启用；真实过滤/范围授权尚待。UI/0025不改，D140原41能力/截图按其旧日期SHA阅读。恢复[受控采集任务](../tasks/active/ainuoke-payment-controlled-collector.md)与[货款申请模块](AINUOKE_PAYMENT_REQUESTS.md)；main064e3afaf7d08b3cb62907d4402f97d9c292f1e5，源码/证据/授权变化时更新。下文各旧阶段结果按原时点阅读，新的真实过滤结论仅以上述新增报告为准。

## 6086941隔离存储与读取（D139，工程候选）

`ainuoke_payment_source_targets`逐SO显式登记、默认disabled，要求对应既有Source profile账号与单独查询核验摘要；旧物料Source启用不会开放货款申请。不提供HTTP启用/写入/读取凭据的入口；D141仅补内部受控采集协调，实际操作CLI/调度未接。`ZHIXU_AINUOKE_PAYMENT_READ=snapshot`与session模式、合法既有Source key同时指定才组装读取器，缺省关闭；仍须数据库目标已获独立启用。

服务端内部prepare固定合同、来源链接/原owner/有效SO、归属代际、目标版本、预期发布代际和采集前时间；publish重新查数据库权限和范围，采集在prepare之前、期间归属或启用版本改变、过期/缺页/混单/两遍变化均拒绝。精确重试返回原发布；不同内容并发只允许一个胜出；快照不可改删，指针不可跳代或回退观测时间。SQL和服务双重约束，读取还从原input重建并校验投影，不能用一个貌似正确的content_hash隐藏损坏数据。

`GET /api/v1/sales-orders/:uuid/payment-requests`只接受SO UUID，不接受合同号/账号/版本查询、未登录、本地免登录或写入请求。fresh DB权限沿已批准艾诺科全员可见的`order.view/ainuoke.view/style_progress.read`，不查询或返回织序CCT/内部报价成本。金额仍是来源原始观察，币种/分配单位未取得精确新capture证据时保持unknown。财务申请不等于银行实付。

接口仅返回已观测时点的逐行事实，不声称实时；最早页起十分钟到期隐藏明细。未启用/未采集、来源身份变化与加工类不适用分别返回空状态，历史别名不会静默跳转并展示另一张SO的财务数据。没有汇总、稳定财务事件去重、自动币种、换汇或正式齐套改动。

归一预览与完整证据纳入目标、快照（当前归属与原owner）和指针，保留全部原引用，只给计数/hash；不把它们当实际付款或冻结账目。未升级演练允许三表全不存在，部分schema拒绝。旧签名证据不会重写；新引用/内容会要求新的归一证据，外部生产/财务覆盖仍不能省略。

0025仅一次性合成库演练。真实来源过滤、目标SO清单、备份/回退和迁移/写入/激活仍须各自明确授权；默认读取开关关闭、关闭目标可停止新读取/发布，已存身份和观察历史保留，不承诺旧镜像直接兼容新schema。

# 艾诺科 Server Source：正式订单与持续物料展示

## 当前已有合同离线刷新（2026-10-24）

0041复用正式Discovery/6087105映射与原合同/颜色/DeliveryPlan事务writer，明确预览/原请求提交/回执。只消费已采集证据，不读取来源凭据、不发Source请求，不改变既有物料采集/调度，也不新建订单。缺失/非法颜色保留旧来源；人工计划、商业/生产快照不回写，历史owner不搬移。live-preflight私密报告只新增bound-order-refresh类别，不引入后续garment采集范围。完整边界见[订单持久化](SALES_ORDER_PERSISTENCE.md#当前已绑定合同明确离线刷新2026-10-24d083d100d147)及[本轮任务](../tasks/active/server-bound-refresh-current-2026-10-24.md)。新QA见[本轮证明](../tasks/completed/2026-10-24-bound-refresh-current-engineering.md)，不据旧81a或源码接线宣称真实刷新/激活/部署。

## 当前恢复摘要（2026-10-15）

main064e3afaf7d08b3cb62907d4402f97d9c292f1e5。6086941首页100/17675与49字段、D136两行含义/个/CNY确认及精确只读观察模型已本地完成，原报告/数值/未知值/重复行不改。金额币种只限定cgGoodsAmount/PayAmount/GoodsAmount，不扩张到报关/开票/预付或收款。

[两合同分页工具](../tasks/active/ainuoke-payment-contract-probe.md)为D137合成工程：已有私有S1/S2精确hash及账号指纹；固定6086941/ExpContractNo/is查询候选，每合同≤2页×100行、完整两遍；最多8报表/9HTTP、4MiB/响应、16MiB累计报表、180秒。原首页动作仍2HTTP/1report；没有注册catalog/采集调度/HTTP业务API/DB或UI接线。

79相关Node/114Python与类型/Server编译/源码lint通过；d669e2e1/clean的898/94与精确main门禁通过（38能力）。私有样本只离线加载，0HTTP/0DB，尚未真实执行新模式，不能宣称查询过滤或完整合同数据已核实。新真实范围须单独明确批准；先前所有读取次数已用完。

B2@68ac、read-model@fbb6002f和Quote@d9bf等原成果保留；Git未交付的新代码不声明PR/Hosted CI/部署通过。无真实账号/DB/绑定/激活/宁波18443/18444操作，四单窗口12/12结束不重启，不自动合并。

[上一摘要原文](../tasks/completed/2026-10-15-before-payment-contract-probe.md)保留日期/hash/结果/限制。GitHub为实时工程事实源；来源/代码/授权/PR/验收变化时更新当前摘要。

核实2026-10-14；main `064e3afaf7d08b3cb62907d4402f97d9c292f1e5`（#104–107已合并）。GitHub及目标代码为工程事实源；随来源契约、权限、命令、预算、合并、真实激活/部署或验收变化更新。旧日期/hash/结果与未合并状态原文见[归档](../tasks/completed/2026-10-13-pre-live-demo-status-snapshot.md)。

## 当前隔离演示与质量治理（2026-10-14）

全量558成功证据保留；仅补19合同47请求定向诊断。6无效颜色为局部补充问题、6单位冲突暂停对应需求汇总；不删除主订单或全局阻断。数量候选测算与实际cgnum分开，TotalNum/齐套/去重不变。新owned持久本机fixture应用已验证23订单/17报价/六角色与原P6，完整[报告](../tasks/active/evidence/ainuoke-live-demo-readiness/isolated-demo-final-report-2026-10-14.md)。这不是558单raw重放、真实Source激活或宁波部署。

## 用户决定

D105：采购、入库、物料出运、出库按正式订单持续展示后再上线宁波，不做独立库存台账。D104：登录团队同见已授权来源含采购价，织序销售价/确认工价/内部成本按D103。D106/D107：现有P6与批准的/login保持，不扩张生产/关账路由。D109：仅原地址的HTTP风险永久接受，仍是明文。真实账号/DB/绑定执行/调度激活/部署仍要明确授权；新PR不自动合并。

## 当前实现

- 正式 UUID/order_no、Source Link、Contract Mirror、6087105 Color Mirror复用；不另建订单或库存模型。首次绑定完整6086103 → 所有可见BillNo的6087105 → 再次6086103；包含所有可见生命周期，不写死历史数量或过滤Status。
- 复用Final Bootstrap Preview。颜色missing/invalid是enrichment，保留主订单且不猜颜色；未知Num不转零，非法日历日期拒绝。6086997为历史源；6087050不建订单。
- 首绑只允许空订单账本或精确同一集合/镜像/来源profile/审计reviewHash重试。preview只读；bind重取来源、目标/preview指纹、事务内重新核验权限/时效，全批创建与审计原子提交；编号可留gap。没有新migration，0001–0012不改。
- 四流采集经完整Discovery用BillNo定位当前InsideOrderNo，再固定6087050，再Discovery；Material Pipeline /只读Projection唯一。整代快照/日志/current pointer原子发布；失败保留历史并抑制当前判定，陈旧不当零。
- 调度显式启动，仅刷新已绑定订单四流。每轮重验ledger，不自动应用迁移，不自动建单/更新旧订单主信息或颜色。默认建议间隔5分钟、退避30分钟，单次完成后等待、不并发追赶；无效凭据/账号或权限变化停止。退出须容许当前600秒采集完成。
- #106 / D111：`quantityUnit <- QtyUnit`逐需求来源单位，一致非空才展示；缺失未知、冲突阻止该需求投影数量与状态判定。不从规格推单位、不跨需求求数量、不改TotalNum/cgnum/理论用量/事件去重/正式齐套。目标356两来源行仍归并一采购事件。历史Excel单位映射仍未证实。
- #107 / D112：完整Discovery差异 → 显式选择1–25个新BillNo →只读预览 →fresh重取确认 →可信权限/首绑收据/sourceprofile/互斥锁 →事务内新增正式订单与审计。来源消失/身份变化/部分重试失败关闭，旧订单不删；精确重试核对已存Contract/Color Mirror。新增订单下一轮既有capture持久化已用合成Linux/PG验证。
- GET仅查持久快照，不读凭据/访问上游/写业务表；原页面30秒及回到窗口时刷新，隔离订单/当前用户/权限，取消旧请求。故障清判定，不回退Browser。API启动不启动采集；但启动会同步权限目录，不能称纯只读检查。

实际代码：`server/ainuoke-source/{collector,contract,binding,additions,service,reader,scheduler,cli}.ts`，正式订单mapper、Material Pipeline/Projection；测试`server/integration/ainuoke-*`。日期读取保留YYYY-MM-DD，不修改DB日期。

## 凭据与明确操作

持久操作CLI是Linux owner-only普通私密文件0600/0400，拒绝symlink、宽权限、非法UTF8/未知字段。必填sourceKey/baseUrl/username/password/operatorUsername，已批准HTTP额外transportPolicy=user-approved-http-d109。账号目标指纹涵盖实际DB名/用户/address/port、DSN、来源账号/操作人/SourceKey；密码轮换不改来源身份。操作人须已激活织序用户及既有view/sync/import/bind权限，不自动创建真实用户或授予权限。

用户名/密码经匿名stdin进短命Python worker，不进argv/env/DB/Git/日志；token只在内存。固定报表/精确query，不接受任意报表或SQL；禁重定向/ambient proxy、不关TLS。上游登录query含凭据，不得配置记录敏感query的代理。

以下只是已实现命令，不代表执行授权（`<key>`/指纹须由实际check/preview取得）：

```text
npm run source:ainuoke -- --check --config=/private/source.json
npm run source:ainuoke -- --preview-bind=<key> --expected-target=<fingerprint> --config=/private/source.json
npm run source:ainuoke -- --bind=<key> --expected-target=<fingerprint> --expected-preview=<reviewHash> --config=/private/source.json
npm run source:ainuoke -- --execute=<key> --expected-target=<fingerprint> --config=/private/source.json
npm run source:ainuoke -- --schedule=<key> --expected-target=<fingerprint> --config=/private/source.json
```

受控新增CLI的参数/指纹与停止条件以[工程任务](../tasks/active/ainuoke-controlled-new-contracts.md)及`cli.ts`为准。镜像入口`node dist/server/server/ainuoke-source/cli.js`。

## 无数据库全量预检（当前工程候选）

[本轮准备](../tasks/active/ainuoke-live-demo-readiness.md)增加`live-preflight.ts`，复用完整binding collector和material collector，分别使用生产600秒/100000行/32MiB及10分钟freshness；完整读取颜色与物料，不重复80抽样。两阶段完整Discovery及跨阶段raw content必须一致，不截断、不缩小首次绑定范围。缺颜色继续按enrichment报告，缺单位/未知数量/冲突继续如实呈现。

输出脱敏耗时/返回页数/行数/字节/单位及未知需求项；真实报告只入owner-only且Git忽略的本机目录。返回页数不是实际HTTP尝试计数。私密PowerShell默认隐藏输入，或指定受限CredentialFile免输入；用户后续已授权Codex调用同范围只读脚本，凭据只由进程读取，不进入模型上下文。此预检不接DB、不授权业务操作人、不绑定、不激活Source、不声明demoReady。纯`demo-plan.ts`只输出隔离资源计划，不能代替未来启动器的实际阻断检查。原三次失败及operatorAuthorization状态误拦截/错误分类修复保留在[修复证据](../tasks/active/evidence/ainuoke-live-demo-readiness/operator-wrapper-repair-2026-10-13.md)。

2026-10-13工具HEAD `4b4a09eac5ada875a452a743715f65e3e69719a1`的全量真实只读预检成功：558当前账号可见合同，颜色552可用/6无效；14,411需求单位12,655已知/1,750缺失/6冲突。全部物料阶段414,954ms、25,397,547序列化字节，在现有预算内；不等于持续运行保证。采购/入库/出运/出库未知需求分别1,756/2,400/3,099/2,507，unknown不改零。受保护报告hash已核对，[完整统计和限制](../tasks/active/evidence/ainuoke-live-demo-readiness/real-full-preflight-2026-10-13.md)。

## 页面与发布开关

默认`NEXT_PUBLIC_ZHIXU_ORDER_READ=disabled`。显式snapshot候选仅原/order-center列表、/order-center/server-detail?id=UUID、/order-center/style-progress/detail?orderId=UUID；原P6 executionOnly/Control Tower/四流采购价。缺orderId不fallback Browser。导航/样式/断点保持，款式总览/风险预警与生产/关账/旧新增编辑/import不开放。

同时Quote=server、masters=server、writer=writable、identity=session；build/runtime一致且reader=snapshot，另需SourceKey及1000–86400000ms MaxAge（建议30分钟）。Dockerfile默认disabled不改；构建不是部署，allowlist只是候选上界。

## 证据、验收与限制

- 历史真实login/三首页可读，558可见合同两遍一致、80物料抽样四流有代表；62合同未知未完整归因。目标三需求/四来源行QtyUnit及身份人工确认，不能升级为全量质量或全公司权限证明。[只读结果](../tasks/active/evidence/ainuoke-readonly-validation/real-validation-results.md)、[单位确认](../tasks/active/evidence/ainuoke-targeted-diagnostic/qtyunit-confirmed-2026-10-13.md)。
- 合成`test:ainuoke-continuous` /Source/六角色P6响应式/刷新故障恢复及LinuxCLI已验证；#107精确head三CI成功。现有`demo:ainuoke-continuous`两小时清理tmpfs合成账本，只用于一次性测试，不用于保留真实演示验收数据。
- 真实Source尚未激活；完整颜色/物料单次耗时和容量已由预检核实，真实持久化/连续刷新仍待测量。最大1000订单、每报表200页/50行、每worker100000行/32MiB/600秒。超过需另设计代际发布/限速，不提高限制或抽样假PASS。scheduler先完成capture再等间隔，默认300秒不是每5分钟保证发布；页面轮询不是来源刷新。
- 上游没有跨报告事务快照；Discovery一致不证明所有物料同一时刻。历史snapshot无自动清理，持续运行前测算磁盘增长；没有systemd/restart/外部告警或凭据轮换服务。
- 旧订单主信息/颜色自动刷新、完整分码UI仍未接；生产/关账Server/库存台账不追加为首轮前置。
- AI建议：新隔离本机账本明确授权后，完整首绑/首次持久化/2–3次刷新及3–5代表订单对照即可首轮真实演示；24小时/故障重启/受控新增/六角色与备份恢复用于宁波晋升Gate。真实账号和数据库执行须分开授权。
- 回退只停止采集/关闭reader/orderRead并保留绑定与来源历史；不删ledger/订单/快照，不自动down migration。恢复只能到独立明确授权目标。[宁波方案](../ops/ningbo-rollout-plan.md)。

2026-10-13 后续受保护报告显示目标四条来源行的 QtyUnit 候选均为“个”，三物料身份/采购归并与旧报告相同；业务语义尚未由 IT/用户确认，正式 Adapter/Projection 单位仍未映射。[脱敏证据](../tasks/active/evidence/ainuoke-targeted-diagnostic/qtyunit-followup-2026-10-13.md)。不得据此改变 TotalNum、cgnum 或齐套计算。


### 本地Gate4有效归属适配（2026-10-15，未远端交付）

0018候选schema和service/reader已接有效归属。原合同Source链接及原快照保留；新采集按当前有效SO保存，并绑定归属change及完整目标范围hash。内容相同不再足以重放；采集期间归属变化阻断整个发布。读取只接受当前归属generation，未发布的新目标显示未连接，旧epoch显示身份不匹配。共享归属锁在Source profile行锁前取得，避免与归一事务锁序相反。冻结prefix12无新侧表仍可工作，部分schema失败关闭。本地合成19项/已有来源与持续回归范围见order-effective-attribution任务；没有实际归一、Source真实范围或调度授权扩大。


2026-10-15 后续消费者已补Source接纳/重试：可信原sourceOwner校验与有效SO返回分开，不能用当前根ID替代不可变绑定校验。首次绑定只接受原scope+回执完全相同，以及已有明确归属组内的额外成员；无关SO仍阻断。受控新增与capture使用相同归属锁次序，5秒等待上限；旧owner来源镜像观察保留，历史别名交付计划不再追随来源日期。联合37项及持续43+skip1已合成验证；没有真实接纳或调度扩大。


### 2026-10-15 历史来源查询的后续本地事实

0022及独立material-history只读API记录新采集scope/link/order version，并按原捕获SO保存/查询历史；当前root不会吸收或合计旧SO快照。旧NULL保持未知，采集时Discovery决定历史款号/InsideOrderNo。历史数据不作当前或当年齐套判断，权限/fixed profile/哈希/分页/字节校验保持；当前reader也校验新上下文。绑定/mirror已知合同身份不可DELETE/改写，非身份观察和颜色切片仍可刷新。没有真实迁移、来源读取、绑定、激活或部署；浏览器历史UI及整个G4待后续。详细API/限制/证据见[历史来源模块](ORDER_SOURCE_HISTORY.md)。
2026-10-14: [异常原因与隔离演示接入路径](../tasks/active/source-anomaly-followup-2026-10-14.md)新增只读行级证据分析；不改变单位、正式齐套或真实首绑授权。

2026-10-14 / D-118：新增默认不配置的可信需求级人工确认只读端口，单位补充与原值分开、工厂责任只影响国贸跟进；身份/单位/采购范围改变失效，两次采购不去重、单位等价不证明生产可用性。未真实装载、绑定或激活。[工程与下一隔离演示Gate](../tasks/active/material-confirmations-2026-10-14.md)。


## D119：显式小范围首次绑定（本机候选）

使用既有Linux私密config和可信operator，在已核实的空隔离账本上执行：

```text
npm run source:ainuoke -- --check --config=<private-file>
npm run source:ainuoke -- --preview-bind-selected=<source-key> --contracts=<BillNo,...> --expected-target=<check-fingerprint> --config=<private-file>
npm run source:ainuoke -- --bind-selected=<source-key> --contracts=<same-BillNo,...> --expected-target=<check-fingerprint> --expected-preview=<review-hash> --config=<private-file>
```

预览只读、写入独立确认；完整Discovery与所选颜色来自既有固定worker，最多25单。原全量bind仍要求全量颜色。所选首绑hash不与新增合同/全量预览互通。重试逐字段核对已存镜像，不能借重试新增订单或修复被改动的账本。execute只刷新已绑定物料；schedule不随绑定自动运行。真实执行尚未授权/运行。[本轮证据、目标与回退](../tasks/active/ainuoke-selected-first-binding-2026-10-14.md)。

2026-10-14用户明确批准后，四单已在全新本机隔离目标首绑并执行2轮真实采集；现有页面读取真实快照，长期scheduler未开，原环境未变。工程/运行/人工验收分别记录，详见[实机证据](../tasks/active/ainuoke-isolated-live-results-2026-10-14.md)。

2026-10-14用户授权既有隔离四单10分钟/2小时的有限刷新；独立window入口最多12次、固定结束时间、失败停止，不更改正式默认scheduler。运行状态见[窗口证据](../tasks/active/ainuoke-bounded-window-2026-10-14.md)。
2026-10-14 PR108诊断入口必须提供`-PreflightFile`，真实核验原文件与请求身份后才允许收集。原报告不因历史hash有效而变为新鲜；不重复全量读取。[修复证据](../tasks/active/quality-preflight-lineage-fix-2026-10-14.md)。

金额币种边界复核：仅cgGoodsAmount/PayAmount/GoodsAmount采用本轮确认的采购合同币种，其余金额币种保持unknown；不提供通用行currency。详见../tasks/active/evidence/ainuoke-payment-request-probe/observations-amount-currency-2026-10-15.md。

当前source `df5bedaddd2f9e54f8c66f578e32f06859878104`实际19相关API文件184/185（1既有Windows平台跳过，未称PASS）、97根811、类型Node实际load/lint通过。前端/Python未变范围复用，不称新Vite/browser/Python执行；发布与最终精确main守卫由后置实际回执单列。


## D188本机自动执行

本机使用sync-runner.ts、持久createSessionCollector和原runSyncTick，每分钟重新评估到期，目录每30分钟。syncReferenceDate取有效交期和合同+3月较晚值；sync-dates.ts读取人工有效交期，sync-batch.ts在原硬限制内共享组目录。显式adoptNewOrders只在已授权本机runtime启用，publishCatalog复用正式订单服务；未取颜色明确not_fetched。resumeInterruptedReads仅恢复确认无旧IO进程的running只读任务，不清认证暂停。Windows后台及持久卷、真实验收见[任务](../tasks/active/local-ainuoke-automatic-2026-11-07.md)。工程实现不等于已启用，最终运行结果以任务记录为准。
# staging 运行兼容（2026-11-07）

跨环境切换使用pauseSyncForHandoff，先取得同一worker租约确保无在途采集/发布，再通过原CAS配置事务停用同步并记staging_handoff。来源profile及reader保持启用，原任务、回执、成功时间不改；旧本机启动器也会尊重该持久暂停而不重新开采。恢复须先确认远端停采，再走既有预览哈希/原因核对及显式配置，不以重启清暂停。公开配置接口不接收该内部操作参数。

正式 `--sync-run`（未限定source-ids）复用已验收的runAutomaticSync：动态R分档、30分钟完整目录接纳、有限传输恢复和单个长期认证owner；限定source-ids的恢复入口仍只处理原队列。CLI每tick核对私密配置的来源/账号/操作者身份，不因订单或周期重新登录。

普通Server可显式配置绝对路径ZHIXU_AINUOKE_UNIT_CONFIRMATIONS_FILE，热读owner-only私密证据文件并复用原MaterialConfirmation精确证据机制。它不提供认证，不安装local-demo-entry，不改变角色或单位换算规则；文件无效仅撤下补充事实并记录封闭告警，原始成功来源继续可读。部署时按销售合同解析本环境UUID，不复制本机订单ID。

跨环境接纳已完成来源使用material-archive的显式私密操作者路径：核验账号、目录/合同唯一身份、证据哈希、原始时点内分页完整性；复用原建单/来源更新/物料校验及事务发布服务，全部准备成功才切head。较新已发布来源不被旧档案覆盖，刷新任务不被档案处理标为成功；last_success_at仅保留原真实成功时点，审计明确historicalPublication及0源请求。原始档案保存在受保护运行目录，不接收公开HTTP输入，不复制源库UUID或整个数据库。原10分钟新发布资格保持，仅显式历史接纳按其原始完成时点验证。对应交付见tasks/active/material-staging-delivery-2026-11-07.md。


## 新销售合同发现与恢复（D191，2026-11-09）

正常sync-run已通过adoptNewOrders复用正式订单服务；目录时钟独立于订单刷新队列和手动优先级，每30分钟到期检查。没有经过验证的源站新增时间过滤或稳定增量游标，不猜测接口：6086103空条件完整双遍扫描（现有上限1400合同/每遍28页），每次全目录重叠，迟录、回填合同日期也不会被时间筛选漏掉。扫描不会重采所有订单明细；新建单立即加入原自动任务，其余仅按既有R到期调度。

0057仅新增空技术扫描状态/分页引用表，并允许来源主表未提供的数量保持null、工厂款号暂缺；不回填、改写旧业务行或创建种子。catalog_scan_state保存最后成功扫描、下次到期、原始来源时点/完整范围水位、当前请求及游标；catalog_scan_pages复用0055不可变行块，保留页、总数、固定查询和原时间。持久session_worker逐页输出受限证据，Node校验后保存，完整双遍及正式目录事务成功后才更新成功水位。重试仅复用同账号5分钟内失败的第一遍连续前缀，重读首页（变化则放弃前缀），整遍第二次读取始终重新发出；Node将复用页与数据库原证据逐页比较，并核对真实报表次数。10分钟新发布时效不变，不篡改旧页时间。

销售合同号/sourceId仍唯一并精确一致。其他字段缺失存为空/null并保留原证据和missingFields；不发明款号或数量。新合同正常首次颜色完整空、物料完整空可成功，不能用空结果清掉原有已接受的颜色。单个建档事务失败在savepoint隔离，留下同一原worker自动任务；worker可通过正式订单服务恢复建档和物料发布，不另写SQL指针。身份冲突仍停止，不把不完整来源当成功。

监管器仍持同一主机锁完成备份与验证。03:30备份cron碰锁退出时，每分钟正常tick在BACKUP_QUIET补跑；失败仍STOPPED_FAULT，不能用旧日备份跳过当日门禁。真实问题、两张自然发现样本和版本部署状态见[本轮任务](../tasks/active/ainuoke-order-discovery-2026-11-09.md)。
