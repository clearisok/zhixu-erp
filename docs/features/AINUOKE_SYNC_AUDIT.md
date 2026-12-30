# 艾诺科同步审计台账（D194）

## 2026-12-29 · Next #298 同步记录 v1

[本机验收与授权范围](../tasks/active/issue298-sync-audit.md) · [交互实现](../../features/ainuoke-sync-audit/page.tsx)

编辑筛选后需查询才能导出。「更新记录」沿用已应用条件。「仅失败」合并当前输入并查询，「清除」恢复默认条件和第一页。按批次分页，确认后导出全部命中批次，包含同批其他合同。待应用、查询中、查询失败、无权限或空结果时禁用导出。区分 10000 批与 50000 条表记录的超限提示。支持回车查询、输入法选词保护和详情关闭后返回原行。原采集、权限及工作簿内容不变。

2026-12-30 · 筛选沿用服务端限制。去掉首尾空白后，批次 ID 最多 40 个字符，数据表、合同号或工厂款号各最多 80 个字符。条件超长、含控制字符或日期倒置时，指出需更正的字段，保留已应用结果及页码，禁止导出。查询和快捷筛选均在请求前检查，不截断输入。

Safari 无障碍复核后，结果数和页内范围由常驻状态区提供。多页结果可从视图开关按 Tab 到「跳到分页」，回车聚焦可用的翻页按钮。逐行操作先说明报表或批次顺序、状态等信息，完整批次 ID 仍可在表格及详情中读取。导出确认按钮的无障碍名称包括条件、批次数、全部分页及同批合同提示。旁白自动播报可能被焦点变化打断，可返回「查询」或已选的「仅失败」复核数量。

本机 v1 的窄屏验收还需覆盖两种列表。表格独立横向滚动，「查看批次」保持在右侧。切换视图后从新表的首列和首行开始，保留筛选和分页。手机详情用满可用宽度，逐合同表单独滚动。编号输入保留原有大小写，屏幕键盘使用搜索键。见[多尺寸复测](../tasks/active/issue298-sync-audit.md#多尺寸复测)。

## 2026-12-25 · Next #236 v3

[D236](../DECISION_LOG.md)仅对 Next 物料实时读取调整工厂款号漂移的处置。变动中的双读仍不采用。仅已核验的业务变动和短时故障允许限次重读后转入下一周期。脱敏的 material retry、material deferred 和 material sync paused 分别表示短时重试、保留上次结果并等下一周期、等待人工处理。成功时间只随实际发布推进，不以延迟记录代替成功。旧版采集和数据库审计语义不变。详见[同步规则](AINUOKE_SYNC_RELIABILITY.md)。

## 2026-12-22 · Junto Next 已上线 C 批

[上线核验](../tasks/active/phase13-junto-next-release-20261222.md)时 Next 仅运行应用与数据库，审计只读。历史副本保留的控制标记不代表当前采集进程，5 个旧排队任务未消费。

## 2026-12-22 · [第十一阶段 C 批](../tasks/active/phase11-search-help-sync-20261222.md) · 未部署

- GET /api/v1/ainuoke-sync-audit 保留 ainuoke.view 与 audit_log.view 双权限。启用独立副本时按 order.view 附带可选 edition.weaveopsAt，再有 style_progress.read 才附带 gpsAt。没有证据的时间显示不可获取。最近成功提交沿用成功表记录的最大 write_completed_at，与筛选结果和快照时间独立。导出格式不变。
- 有明确 enabled 和暂停依据才展示相应控制配置。无控制记录显示「当前状态无法确认」。控制记录可来自历史副本，不能证明当前有 Worker 运行。零批时显示「当前条件下无记录」和总数，隐藏无效页码。读取失败清掉旧结果、详情和时间，仅重读审计记录。更新、翻页及筛选不调度任务。
- 隔离用例见 server/integration/next-audit-status-ui.integration.test.mjs 和 ainuoke-sync-audit.integration.test.ts。未更改任何运行环境的同步配置。

## 2026-11-24 Issue174 v2工程候选（D201，未部署）

用户批准第一/二阶段工程及隔离选择性迁移演练；[v2](Issue174-精简整改决策方案-v2.md)优先于旧全历史转换/长期兼容路线。0061原则仅增加共享正文与每日汇总两表，目录复用0055。业务hash使用带类型/UTF-8排序的版本规范，完整values/业务日期/数量单位/重复行保留；采集manifest保留原页顺序、分页、时间、指纹和行映射，读回仍验证原hash。新鲜度使用实际验证确认的页，旧历史页时间不改。

统一publisher在已经通过原账号/双遍/完整性/权限/上下文验证后比较本合同状态，未变化不新增物料run/snapshot，head确认与任务回执仍持久化；A→B→A保留三个事件、共享两份正文。当前颜色按身份差异写、审计行hash未变化不UPDATE。观察v3引用同scope的颜色/物料正文，结构化FK由SQL触发器核验，不允许跨账号/来源/合同/种类。

当前server:build、目录followup集成16/16及新增hash/存储集成3/3已通过；保留/汇总/权限、全部入口与选择性迁移实际业务/附件等价等仍在实施，**不是完整验收PASS**。不改变采集频率，不解除既有诊断暂停，不启用真实清理；实际Staging切换、删除、Worker恢复及旧库备份退役仍须另批。[实施恢复点](../tasks/active/issue174-storage-implementation.md)记录隔离资源和交付限制。

2026-11-19最终授权后安全收口：发布前诊断写入异常明确catalog_diagnostic_write_failed/failed，diagnosticsPersisted=false，保留原成功且阻止后续采集；不把尚未开始的业务提交认作unknown，业务提交后的未知保护不变。复杂Price对象/数组/其他异常类型只保存类型、长度或hash，不存复杂原文；正常数字/字符串/null原值保留。重采计划只继承同sourceKey/account fingerprint、原capture与audit batch任务成员且存在6086103报表的失败证据；周期目录按账号过滤。当前批次的targeted页与全新before逐字节绑定。默认五合同共享目录拒绝后，不发布任一合同；其余四单仍需自己的全新完整稳定证据，异常单有限失败不误伤后续独立可信采集。用户现已批准PR158合并及仅Staging部署/0059/受控恢复/两轮自然验收，以下未授权说明为原历史时点，不能视为当前阻塞；所有安全前置仍适用。

## 2026-11-19 Price与可变字段诊断（D197，工程候选）

6086103的id/BillNo绑定由目录映射与数据库双向唯一检查决定，InsideOrderNo原守卫继续保留；Price不属于该身份。已有七个可变业务字段加Price允许存在性/值/类型差异进入有限重采，未知字段/结构、认证、范围和完整分页仍严格拒绝。原hsid大小写变体只保留原字段集合不变的有限重读例外。比较不舍入价格，也不把来源Price写进织序商业版本。

首次目录不一致不发布，记录逐字段原状态；现有1/5分钟、总计3次采集的持久重试会先读取受影响页，再取得全新完整before/details/after。定向页不能替换旧页，也不授权发布。预算仍为每次目录56/合同80请求、4000行、180秒，定向读也计入。完全相同的原始类型和值才能通过，数值相同但格式不同也须证明稳定。三次业务漂移返回mutable_field_unstable，保全旧成功；单合同耗尽不全局暂停，其他合同只有自己的新完整目录/明细证明通过才可继续。周期目录三次耗尽仍走原catalog_retries_exhausted、等待一个目录周期后仅允许新完整读取；不将退避解除当成发布成功。

0059新增ainuoke_catalog_diagnostics：batch_id、source_key、report_id、kind、page、row_id、sales_contract_no、field、retry_count、final_decision及JSON evidence。difference证据含before/after_exists/type/value/hash、after_page、classification、values_redacted、两遍fetched_at、request_started_at/finished_at及逐次请求状态；不可获取时间为null。recapture_page保留受影响页的合同/id、原Price等安全投影、全行和响应hash；decision记录关联原任务/批次及完整稳定content_hash。只追加，UPDATE/DELETE拒绝；旧失败/成功记录不修改。姓名/未知字段原值不保存；真实来源价格/合同沿现有受控运维权限，无新增匿名/普通角色API。诊断保存失败不覆盖主错误，并停止该自动重采；0059缺失在Source IO前失败关闭。

序列化边界：JSON数字1与1.0在Node中相同，Python原先却生成不同SourceRow指纹。新6103行指纹仅对已确认可变字段内、有限且安全的整数float采用同一数值指纹；原values、原分页snapshotHash和旧保存证据完全不改。字符串"1"、布尔值、未知字段、id/BillNo/InsideOrderNo、非整数或超安全精度数值不进行此转换。真正的值、存在性、JSON类型或字符串格式差异仍保留并重采；不以浮点舍入恢复已丢失的JSON数字词法精度。

历史batch cc1cacad-0de3-46f6-807a-3778b9d586dc只留Price聚合字段，无法恢复具体旧值或类型；当前没有旧暂停自动解除通道。本轮仅实现/隔离测试/PR。实际部署及受控来源恢复设计见[任务](../tasks/active/catalog-mutable-recapture-2026-11-19.md)。

## 2026-11-18 后台恢复候选（D195，未部署）

监管器已接入每tick真实恢复证据，备份普通失败可在清理、发布身份、DB/migration/admin/任务/lease检查全部通过后恢复worker并等待新心跳。原FAILED回执、原fault及未知任务保留，不通过修改heartbeat或成功时间恢复。只读`--sync-health`复用原target/RBAC和完整迁移验证；不访问艾诺科、不写任务、不清暂停。旧Staging缺失的历史证明不补造，超时/信号/不确定容器后代仍阻断。无新schema/迁移，无UI变化；工程测试和未来一次性核验步骤见[监管契约](../ops/ainuoke-catalog-sync-supervisor.md)，不代表真实自然调度已验收。

仅本机工程候选；部署和源站启用是独立步骤。用户明确批准在现有系统设置新增长期台账，未授权本轮部署staging或生产。不新增业务采集报表、不改业务匹配/数量/单位规则。

## 页面与访问

`/system-settings/ainuoke-sync-records`，系统设置菜单“艾诺科同步记录”。数据表记录与同步批次两种视图；日期（北京时间自然日）、报表名/ID、批次状态、同步类型、批次ID、合同/现有目录工厂款号查询，按原始任务时点倒序及批次分页，批次详情包含逐合同、请求回执、分页/游标/发布关联与频率。查看本表历史沿用同一筛选。

GET `/api/v1/ainuoke-sync-audit`、`/export`使用正常服务端会话和fresh RBAC：同时需`ainuoke.view`及`audit_log.view`。没有写/删除审计API。Excel用已有ExcelJS，三个工作表保留逐表、逐合同和批次时间/口径；最多10000批次、50000表记录，超过拒绝并提示缩小范围，不静默截断。普通物料只读角色不自动取得审计权限。

## 已接入源清单

以真实报表ID为权威；下列名称是已有适配器用途名称，不冒称取得了源站SQL物理表名。源站物理表名不可获取。分色分码的尺码依据在现有颜色镜像/元数据，未虚构size_mirrors。

| 报表ID | 已有来源/用途 | 可能的正式目标（实际发布记录另存精确目标） |
|---|---|---|
|6086103|销售合同|ainuoke_catalog_entries、ainuoke_sales_order_contract_mirrors、sales_orders、sales_order_source_links；或来源run/共享证据|
|6086997|旧销售合同颜色尺码|ainuoke_sales_order_color_mirrors|
|6087105|成衣分色分码|ainuoke_sales_order_color_mirrors；目录未建单时为ainuoke_contract_observations|
|6087050|旧面辅料申购统计|ainuoke_material_source_snapshots、ainuoke_material_order_heads|
|6087051|面辅料申购统计-IT|ainuoke_material_source_snapshots、ainuoke_material_order_heads；目录观察为ainuoke_contract_observations|
|6086405|面料采购单位核对|ainuoke_material_source_snapshots中的来源证据|
|6086408|辅料采购单位核对|同上|
|6086875|面料入库单位核对|同上|
|6086354|辅料入库单位核对|同上|
|6086941|货款申请|ainuoke_payment_snapshots、ainuoke_payment_heads|
|6086979|成衣出货登记|ainuoke_garment_shipment_snapshots、ainuoke_garment_shipment_heads、ainuoke_garment_shipment_color_matches|

6087051是联合报表，包含需求/采购/入库/出库/物料出运节点，不能伪造为五个独立源报表。6080183是systemId，不是报表。没有已接入的独立“海外应收/外协加工”接口证据，不为清单新增接口。运行中首次遇到其他已验证reportId会自动留台账并显示未登记ID/实际目标，不静默忽略；新采集协议仍须走原适配和校验。

## 持久表（0058，仅新增）

- `ainuoke_sync_audit_batches`：唯一UUID、源key、类型、原任务起止、频率/当时策略、合同/任务/capture显式关联、请求与重试计数、状态/错误码、来源live/historical/historical_record。历史参考时间、依据和台账入库时间独立；没有原任务开始时间保留null。
- `ainuoke_sync_audit_tables`：每批次/报表汇总和逐合同子记录，源名、目标表、读取/提交时点、源时间可用性、获取/逻辑变更/重复/失败计数、页/游标/完整性、真实发布关联和事务ID。顶层统计不叠加子记录。
- `ainuoke_sync_audit_record_state`：最新稳定来源身份→内容hash，用于下一次逻辑变化比较；不复制完整业务原文，不用于订单/物料匹配。
- `ainuoke_sync_audit_events`：原控制/任务事务产生暂停、恢复、停用、启用、失败、重试，以及认证和中断事件；不可更新/删除。批次和逐表记录禁止删除；普通用户无修改入口。

索引覆盖时间、状态、类型、合同/capture关联、报表历史与批次明细。原业务表/数量/指针结构不改变；迁移不启用来源、不清暂停、不重放任务。

## 时间和计数语义

1. 源端创建/更新时间只在实际字段有证据时保存；例如6086979 `createTime`保留原始值/时区未推断的证据。未取得确定更新时间时显示不可获取。
2. 新collector在真正请求开始/结束时发送白名单UTC元数据；获取行数取实际`dataList.rows`行数，包括双遍读取。复用的历史页不伪装新网络获取。旧独立collector在调用前记录collector_invocation开始时点，明确区分请求级计时；只有历史页完成时间时，开始时间保持不可获取，依据page_completion_only。
3. `write_completed_at`是业务COMMIT已确认之后由PostgreSQL记录的提交确认时刻，不是HTTP200、读取结束或WAL精确提交时间。若COMMIT成功但回执/审计确认丢失，保留write_pending/partial，时刻不可获取，不冒充失败业务覆盖旧指针。
4. 新增/更新/未变化按各报表稳定明细身份及内容hash比较；6087051使用已有自身id加实际关联交易节点ID，不能按GoodsID去重。双遍重复、联合展开的来源行数与逻辑记录数分别保存，不保证两者相加相等；此统计不是采购金额、交易数量或不可变快照物理INSERT数量。身份不足或冲突时变更数量保持未知。首次绑定/接纳使用已提交的选定订单/颜色镜像记录数（selected_order_mirrors），不能把读取的整份目录行数误报为已创建订单数。
5. 完整业务事务提交后才标表成功；回滚不推进hash基线。表失败/未发布使批次失败或部分成功；HTTP200且isOk=false明确失败。写入失败记录不能覆盖上次成功数据/时间。
6. 今日概览来自真实审计/队列表。待补齐任务数已知不等于待补齐业务记录数；后者未完整获得时显示“未取得完整数量”。历史台账补录不算今日新同步。

## 路径覆盖与恢复

现有目录capture、自动/手动worker、首次绑定/新增接纳、合同颜色刷新、物料发布、历史物料补发、旧source capture、货款collection/operator/publication及成衣collection/publication统一关联当前审计上下文。AsyncLocalStorage仅关联，不保存历史；所有数据写PG。复用的Python owner每次捕获显式绑定当前批次，避免跨批回执错归属。公众参数在审计首次await前同步固定，不改变原CAS/输入固定语义。

重试沿用原订单队列，独立尝试及失败历史不覆盖；源站认证仍跨单跨周期复用，未新建登录体系。服务持有原worker锁恢复中断任务时，核对尚在运行的审计批次；已确认成功行保留，提交不确定保留证据和未知时间，未完成读取进入有限恢复。重启不会删除台账。

根因证据：11/11 15:52:23.933–15:52:34.391北京旧capture，621合同身份与范围均不变，hsid变化，26目录请求=13页各两遍、总54请求全部complete。旧复合`catalog_changed_or_over_limit`把该变化升级为无期限全局暂停。新码区分超限、身份/范围、同字段非身份内容漂移；同身份内容仅允许完整重新读取，不接受变化中的结果。1/5分钟总3次短退避后等一个原目录周期再评估；管理员enabled=false永不自动解除。只有明确hsid-only旧回执+全页完整证据才能进入该恢复路径。认证、权限、证书、身份/范围、未知响应及人工handoff仍停止。单合同/单表业务失败保留其失败记录，其他独立合同仍可执行。

旧台账维护：现有CLI增加`--sync-audit-backfill=<source key>`，仍使用原私密config和expected-target核验；默认预览，`--apply`每次最多100批（默认25），返回`next`用于`--after-at/--after-id`继续。仅按显式capture/request/publication键读取既有回执，不按相近时间猜测。不发源请求，不写业务表/任务/控制/指针。旧提交时点和未记录的变更计数为null；明确标历史记录，重复执行幂等。需要原来源查看、审计查看与权限管理授权。当前工程未对真实库执行该补录。

## 验证与发布边界

自动测试使用自有临时PostgreSQL和合成SDK传输，包含真实HTTP/session/RBAC、事务提交/回滚、重试、重启、Excel解析与Chromium。原始历史成功/失败例子是只读现有宁波记录，不是新源站采集；没有新增艾诺科登录/报表请求。详细最终结果见任务记录。没有实机演示、staging部署、生产操作或真实来源恢复宣称。

## 2026-11-13发布前复审补充

用户已另行授权本候选PR合并、0058和staging发布及两个真实目录周期验收，实际结果仍以本次交付记录为准，不能用原本机测试冒充上线。

公司IT由用户确认hsid是结算单ID。“非合同身份内容”只区别于BillNo/id，不表示其没有业务意义。稳定重采后原值经不可变目录证据、新run及entries.observed_run_id保留和更新，旧run不覆盖，审计记更新；不推断结算状态/金额或更改订单归属。新增真实PG发布回归覆盖hsid、hsId、HSID，11/11遗失的旧值/新值仍无法还原。

个别合同在业务校验阶段被拒绝、尚未创建获取子记录时，也须生成该合同的预期报表失败子记录，数量未取得保持null；共享批次不能只汇总成功合同而误报整体成功。已确认成功的子记录不因后续错误被覆盖。

既有回执复用且本次没有取数、发布或提交时，保留显式replayed状态（“回执复用，未取数”），而不是新的成功或失败同步。原始读取和写入时间保持null、本次获取及请求为0；没有把未知业务记录补0。该类回执不推进最近源站同步尝试/成功时间、不增加今日同步批次数/成功失败表数；可以单独筛选、导出及追溯。只有完全未触碰的计划行才可进入此分支，已读取/失败/提交待确认记录不能借replayed掩盖。0058尚未在真实库应用，新增该状态仍属于本次待发布0058，不改旧已部署迁移。


## 订单删除来源生命周期（0060，本地候选，Issue159）

2026-11-20用户明确实施范围见tasks/active/ainuoke-source-deleted-2026-11-20.md及D198。正常新鲜认证catalog-discovery完整双遍稳定证据才可对曾成功出现且唯一BillNo关联本地订单的合同确认source_deleted；页/身份/账号/范围异常、一遍缺失、物料缺失、从未出现、复用断点或历史发布都不确认。不可变事件保留上次出现run和确认run，状态/时间/版本同事务更新；重新出现经新的完整目录追加source_restored，恢复visible/present调度资格，不重复建单。0060不推断旧invisible状态，不触碰历史业务/快照/队列数据。删除合同不再入自动队列，旧queued在claim前以明确已知失败终止，unknown仍人工核对。

订单中心异常复用原标签尺寸，新order_source_deleted显示红色「订单删除」，不改列宽；不再显示该删除来源的普通过期提示，其他独立异常保留，普通过期橙色/单位为空紫色不变。只读API暴露可信生命周期状态/确认时间/版本，原业务draft等状态不变。候选不等于真实部署，真实两单本轮仍只读取证。
