# PostgreSQL migrations

## 0087 · Freight events

Append-only manual port calls and factory quantities for Next direct freight. No backfill or change to prior whole receipts. Apply the grants in `scripts/local-edition/access.sql` before enabling the new readers. Retain events and compatible readers on rollback. This migration does not grant release approval.

## 0086 · Shipment decisions

Adds an append-only decision log and a read-only projection of receipt line IDs. No seed or backfill. Apply the corresponding grants from `scripts/local-edition/access.sql` after migration. Released 0085 belongs to the production board. A preview database with 0085_shipment_decisions.sql must stop on ledger mismatch. Keep its history intact.

## 0085 · Next production board

Adds a shared scheduling workspace, an append-only action journal and the board command. No seed or backfill. Apply the two new runtime grants from `scripts/local-edition/access.sql` after the migration during authorized provisioning. The existing 0084 toolbox grants are unchanged.

## 0084 · Next toolbox user grants

New per-user upload and reconciliation-draft choices. Migration marks the previously active accounts eligible for legacy lookup without granting either action. New accounts start with no grants. Explicit choices replace legacy lookup atomically with team administration. The two operations still require their own service gates. Apply runtime privileges from `scripts/local-edition/access.sql` during authorized provisioning. Startup remains verify-only.

0034 adds empty production calendars, date exceptions, sites, groups and outsource
factories plus immutable actor/request outcomes. Stable resource identity,
forward versions and disable-instead-of-delete guards do not import Browser
defaults, create schedules, grant permissions or touch commercial data. Relations
are explicit calendar -> site -> group. The command service validates current
availability and authorization transactionally; SQL foreign keys retain history.
Only disposable synthetic databases have been authorized for this stage. Normal
startup is still verify-only; existing targets have not been upgraded.

0033 adds an immutable, nonmonetary Quote creation reference to a proven order
context. It is separate from Quote revision data and commercial adoption, shares
the existing actor/request receipt identity, and performs no backfill, grants,
SO creation or price adoption. Only disposable databases are authorized here;
normal startup remains verify-only and real activation is separately gated.

0025 adds independent, per-SO opt-in payment-request observation targets,
immutable snapshots and monotonic/CAS heads. It inserts no target, snapshot,
account or grant. Existing material Source enablement does not enable financial
data. Publication and DB-only reads recheck the trusted binding, effective
attribution, target version/account and current DB permissions. No HTTP writer
or target activation endpoint is provided. Observations are not actual bank
payments; normalization inventories hash their original references without
moving them. Startup stays verify-only. Real migration, targets, collection,
publication and deployment require concrete authorization; see the
[isolated storage task](../../docs/tasks/active/ainuoke-payment-snapshot-storage.md).

Versioned, forward-only server migrations live here and use the filename form
`NNNN_description.sql`. The Node migration runner records SHA-256 checksums in
`schema_migrations`, serializes runners with a PostgreSQL advisory lock, and
applies each file in its own transaction.

Do not edit an applied migration. Add a new forward-fix migration instead.

`0003_sales_order_number_sequence.sql` is the forward-only SalesOrder number allocator. It owns new `SO-00000001`-style values, rejects caller-supplied numbers, keeps them immutable, and intentionally does not recycle sequence gaps after rollback.

`0004_confirmed_commercial_terms.sql` defines the shared current customer-confirmed price and confirmed-labor-price domain. It supports one exact Quote/Revision/PriceVersion context shared by multiple formal SalesOrders and a separate SalesOrder-owned context when no Quote provenance exists. It performs no data backfill.

`0005_quote_foundation.sql` and `0006_quote_number_sequence.sql` own the Quote aggregate persistence graph and Server-only runtime numbering boundary. `0007_quote_master_settings.sql` adds the isolated Quote master/settings authority without importing Browser data; its authoritative DefaultTrimConfig intentionally has no quantity/usage column.

Normal Node startup is verify-only and fails closed on pending migrations. Every real-target activation requires a separately authorized `npm run db:migrate`; existence of a migration file or merged implementation never authorizes activation.

`0009_sales_order_delivery_plans.sql` adds independent collection CAS/irreversible ownership and stable rows/void history, with no backfill. New Ainuoke creation derives a default only with a source date; subsequent date/null recovery preserves its ID only while untouched. Source quantity never reallocates plans. Existing mirrors lacking collection evidence remain uninitialized. This migration was exercised only on disposable PostgreSQL; real activation is not authorized.


`0020_order_attribution_write_guards.sql` adds ordinary-DML effective-owner fences,
immutable Source run/snapshot evidence, exact current snapshot publication, and
post-binding contract/processing identity validation. A transactional epoch row
also rejects a stale REPEATABLE READ writer after attribution changes. Historical
null scope/generation rows are preserved without backfill. This has only synthetic
disposable-PG validation, not real-target activation or old-binary compatibility.

`0021_order_command_control.sql` adds an operator-owned, versioned pause for new
Server SO, commercial adoption and attribution commands, with immutable transition
history. Ordinary-DML guards hold a shared control-row lock through COMMIT; a pause
waits for in-flight commands. No HTTP mutator or real activation is authorized.
Existing reads, preparations and bound Source refresh remain separate capabilities.

`0023_order_preparation_adoption.sql` adds immutable proposed Quote identities and
preparation adoption receipts plus an optional current preparation reference.
It does not create/backfill orders, profiles, quantities, prices or accounts.
Ordinary insert/reference fences, effective-owner and pause gates integrate with
normalization; old proof hashes are not rewritten. Synthetic PG validation only;
real activation and old binary compatibility remain separately gated.

0028_order_color_commercial_versions.sql：D145商业版本颜色明细扩展，保留0015/0016/0027；旧记录不回填。只在一次性合成数据库演练，真实迁移须另行授权。

0035_production_schedule_plans.sql：D147新目标的计划层，不是完成量或关账。
直接引用有效SalesOrder及既有稳定颜色身份；独立订单/队列CAS、不可变资源事实、
逐次计划版本、actor/request回执及成功命令订单桥接。来源/颜色/交期子集服从物理
父订单冻结，来源持有单与当前有效单仍保留各自历史。没有新权限、默认资料、
价格、币种、实际执行、交期回写或旧数据导入；未知人工日期的工作日计数保持null。
应用正常启动仍只验证迁移；当前只授权一次性合成数据库，不能据文件存在激活旧库。

0036_production_execution_facts.sql：D151的独立实际执行头与逐次不可变版本。引用原物理SO、
Assignment及当时计划版本/资源归属；不改0035计划状态，不回填完成量、授予权限或计算金额。
已有执行后执行方、颜色及采用资源不可搬移，更正为零也不解锁；取消计划保留产出。
逐事件精确历史、明确更正原因和有效归属保护与原命令回执共用。仅一次性合成PG验收；
独立技术epoch只为既有计划初始化0，后续执行推进，阻止旧RR快照漏看首次执行；不补造产出。
正常启动仍verify-only，不因代码、CI或文件存在升级当前体验或真实库。

0037_production_logistics_resources.sql：Gate6D物流资料空表，集货仓、路线与子方式共用
原production-resources事务/审计/不可变回执，原四资源payload哈希不变。父版本与完整成员
校验支持原子新增/停用/重排，方式UUID不跨路线搬移/删除；同Hub/Site最多一条启用路线，
停用历史保留。没有默认仓、路线、方式、账号、权限、订单或执行记录；仅扩原命令kind约束。
0036非空合成副本升级已证明原public业务表（含排单/实际产出/权限/审计/回执）字节不变。
只授权自己的随机一次性PG验收，正常启动仍verify-only；不因此升级旧目标或开放持续来源。

0038_production_order_tracking.sql：D054/D147的物理SO明确SupplyHub与备注，独立head/逐事件history，
复用production_schedule_commands及成功SO桥接，不设默认、不回填、不搬原身份。SQL保护精确版本、
发生时仓快照、每个中间事件及只读生命周期；不推进SO/计划/队列/执行版本，不复制物料日期或金额。
0037非空升级及新API仅一次性合成PG验证，正常启动verify-only，现有目标不因该文件存在自动升级。

0039_material_arrival_plans.sql：D054/D065–069/D147的独立Server人工到仓批次与Allocation，长期需求UUID与各代来源证据分离；
按物理SO/Canonical组保存手工分批、当时Hub/跟进版本与精确需求容量，原OperationLog及actor/request回执同事务。
不以Source交期生成到仓日期，不补齐未安排数量、不绑定四流、不换单位或搬历史；没有seed/backfill。
0038非空Source/跟进/回执升级只在一次性合成PG验证，现有体验和正式数据库不因该文件存在执行迁移。

0040_garment_shipment_observations.sql：D152 Num/outdate 的内部成衣观察owner，默认空/独立关闭target、
不可变原输入/精确上下文/颜色依据及逐代head；颜色匹配使用订单复合FK，不移历史来源或执行记录。
不是出货事件账、真实Source激活、完成或关账。0039非空合成库升级逐行保护所有原public表；
只授权新建的一次性PG验收，不对现有目标执行schema更新或回填。
0041 adds an empty, immutable successful bound-contract refresh receipt keyed by
actor/request UUID. It stores original and effective SO references, exact command
and preview hashes and a bounded result, without raw Source data or prices. It does
not backfill, activate Source, create orders, grant permissions or migrate an
existing environment. The offline operator is verify-only for schema; source
promotion and trusted audit share one explicit transaction. Normalization includes
both SO references and complete row bytes. Real upgrades remain separately gated.

0042_delivery_plan_request_receipts.sql adds an empty immutable actor-scoped original
DeliveryPlan command/result ledger with original SO/audit foreign keys. Explicit
UUID and deterministic legacy identities share the current writer; no plan, owner,
permission or business backfill. Startup stays verify-only. Only owned synthetic
0041-to-current rehearsal is in scope; no existing target upgrade or deployment.

0043_garment_collection_commands.sql仅空actor/request技术采集账本，started确认后单次worker；未知结果不重采。
0044_garment_target_commands.sql仅空、不可变completed-only目标配置回执。配置无Source IO，target/原审计/回执同事务；
无target种子、默认时效或回填，不自动启用来源或升级现有库。0043非空副本升级仅使用本阶段自有一次性合成PG，
核对42份旧SQL全hash，原观察、目标、命令与全部旧public表原值保留；正常启动仍verify-only。

0057_ainuoke_catalog_scan_checkpoints.sql：新增空目录扫描时钟、水位与不可变分页引用，复用0055行块；不启动来源、不建单、不改旧时间或任务。来源合同缺少数量保留null、缺少非身份工厂款号可空，销售合同号/sourceId约束保留。实际staging升级仍经本轮明确授权、配对备份及兼容验收。

0059_ainuoke_catalog_diagnostics.sql仅新增空append-only来源差异证据表/索引，不回填或改动旧回执、暂停、任务或成功资料。应用采集前要求该表存在。回滚应用时保留该表和全部证据，不执行删除表/数据的down migration。真实升级和来源恢复须另经用户审查授权。

0059回滚限制：旧0058程序的verifyAppliedMigrations会拒绝缺少0059文件的已升级账本。真实部署前需经正式机制准备兼容0059的回滚候选并隔离验证；不能删除schema_migrations条目或诊断表来强启旧镜像。
