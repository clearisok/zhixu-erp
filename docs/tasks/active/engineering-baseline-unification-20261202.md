# 统一工程基线：main + 实际 Staging（2026-12-02）

## 授权与范围

Codex 转录用户本会话决定（2026-12-02）：“先将远端 main 与实际 Staging 的完整代码历史统一，形成一个正式的工程基线 M，然后再开发 v2.1 A 阶段。”本次明确授权新独立worktree、普通merge、处理五冲突、隔离测试、推送独立分支及创建main PR；“最终停在：统一工程基线 PR 已创建，等待用户评审和批准合并。”不是用户在GitHub发布的评论。

禁止：A功能/0068、真实数据库/ledger、部署、恢复Worker/解除selected_source_invalid、修改清理开关、Production、合并PR、关闭或修改172/173/176/184、删除或移动旧worktree。原66 worktree的HEAD/status及dirty文件SHA256私下留档；只有本次新增worktree可写。新分支chore/engineering-baseline-unification，起始HEAD/main 118b7fa99763ca9af4ae0817bda2c094a3176f09，起点clean。

## 基线与祖先

- main：118b7fa99763ca9af4ae0817bda2c094a3176f09；GitHub只读核实。
- Staging：459005ad4a7a1be2297fbf2b9fddfaea3443de34；公开build-info/buildId staging-order-workbench-459005ad，构建时间2026-11-28T05:46:18.510Z。
- merge-base：396b03c443f2170255ea4927e05d5889bdcb4b96；main独有4、Staging独有64。
- 当前本地可验证两个完整commit对象；起始fetch未取得可验证完成回执，不能声称已成功fetch；后续远端交付单独记录，不把connector读取当Git写通道成功。
- 原main独有：7aaa99530287db46b141c6fa648439c4d7528d10、39995a40a288b19cff11f2ee4b825375934ba4cd、2df5f3ef598ea2bb8d0aa83c4a5b3f5ffb240eb0、118b7fa99763ca9af4ae0817bda2c094a3176f09，均完整保留。

PR178的18提交及396b合并为双方共同祖先。PR172 a0a9c78c、PR173 da1c2653、PR176 220ec86c均是Staging祖先但仍Open/Draft；本PR将其代码纳入main正式审查，不能以已经在Staging运行代替审查。536eeaf0比220多4个文档提交；35fbcc76比459只有部署后证据，bd8e99ef是PR184部署暂停门禁文档，原分支不修改，这些分支尖端不是本次merge源。

## 五个冲突处理

| 路径 | 处理 |
|---|---|
| docs/AI_HANDOFF.md | 两侧原件逐字归档；恢复点以本次真实SHA、授权及限制重整 |
| docs/CURRENT_STATE.md | 记录双侧保留范围、未合并/未部署与独立运行阻塞，不把旧测试当本候选通过 |
| docs/PROJECT_INDEX.md | 合并订单、附件、存储、备份及相关历史入口，保留原日期 |
| docs/release/baseline.json | 708条main证据＋Staging独有14条，共722条，所有同ID对象一致；全部保留。精确base更新为118b；新增前向集成见证，不改旧hash/ID/守卫/能力状态 |
| features/quote-center/components/quote-editor.tsx | 唯一两行冲突逐行融合：保留main attachmentMutationNeedsReconciliation(error)回调及其错误信息；保留Staging移除报价历史技术说明的UI精简 |

实际普通merge只产生上述5冲突，无额外冲突。未改任何其它产品代码来解决冲突。新UI影响记录覆盖相对实际main的全部合并路径，声明保留已有获批行为，不是新布局授权。

## Migration兼容原则

0061由851750e4引入，0062–0067由26d82759引入。本候选逐文件与实际459及PR176核对文件名、Git blob及原始SQL SHA256。migration-runner保持main/459同一blob；旧版本、文件名及checksum校验完整，不改线上ledger。新库完整migration、既有0060升级到0067和重复执行/不匹配拒绝需要在一次性合成数据库验证。0068未创建。

## 测试与交付

尚在执行；实际结果前向追加。测试只能使用合成来源、一次性本地PostgreSQL/内存对象及独立浏览器；不得请求真实艾诺科或访问用户浏览器存储。缺工具、未进入断言、跳过或失败必须单独标识。旧CI不冒充本次结果。

### 发布守卫的真实阻塞与最小兼容修复

首次精确118b守卫失败，不记PASS：旧Issue174两个新文档路径先经过5180818a（main396b+旧候选）的真实导入，再经过本次19101822（main118b+Staging459）。原守卫只证明一层导入，其内部imports=false使第二次真实集成无法继续验证旧线性checkpoint。另有七份历史UI影响记录仍锚定旧main，以及新影响记录误用了不存在的settings页面ID。

不能通过删记录、改旧hash/边、跳过精确main或放宽守卫解决。新增有界的嵌套见证验证：每层只能使用该精确source的Git清单中已冻结的见证；验证本层真实双父merge、精确旧main、共同base、独立source、原leaf和所有父清单、原checkpoint/blob。共享原256 merge/8 parent/64MiB预算，额外限制256层并按base/head/ID缓存及防循环。新增真实Git两次导入正例与缺父/缺leaf/缺中间见证/改根hash/改base/缺blob/伪父/超限负例，原断言全部保留。此修改只修复本任务所遇到的工程历史验证，不开发A或更改业务行为。

七份UI记录原件逐字保留于本任务归档；现役记录仅前向更新为精确118b和本PR实际变化路径，原级别/批准引用保留。新记录删除错误的页面ID，未删除任何守卫。CI原完整步骤保持，补入已有shared-content/storage-v2/storage-selection测试，避免统一后的存储依赖漏跑。

初次新增fixture在切换其自有临时分支后缺少状态文档，报ENOENT；已明确创建其自有合成摘要，未修改生产代码或删断言。Windows整套root运行未结束时不记通过；另用本机已有Linux测试镜像、完全相同lockfile、只读Git对象及自有clone执行工程门禁，测试日志分别保留。

## 后续路线

本候选经评审批准并普通merge进main后才形成M；A从精确M新建独立分支，A PR指向main。A的开发、数据库迁移、Staging验证部署及最终合并各遵循其授权。当前Staging源暂停根因未在本次核实；不得借基线整合恢复。

## Staging独有完整提交清单

下表由精确 main..Staging 的真实Git历史生成；包含5个合并提交，其父分支贡献不重复计算。
| 完整SHA | 原提交说明 |
|---|---|
| ba269e340be0529a565024fe9a001dac1ff6eb7a | fix: implement approved UI standards batch A |
| 5707cd333fbae563b5f3f8f98af94b395ed399bf | test: verify batch A keyboard touch and planning controls |
| 19e090bd13efa0fe552587acd3dc5eee2426bd3f | docs: record UI batch A validation and staging blocker |
| d424d227802692670c4c86bb7cec43f78d84aaf2 | test(ui): compose approved batches locally for compatibility checks (#165) |
| 7710684d1d98ea90281790ada12f0d803a3265e5 | test(ui): align combined permission copy assertion (#165) |
| 96df530d68ecb101bb42167ce1caa5911b86f10e | docs(ui): record combined compatibility checks and navigation test alignment (#165) |
| 13fd757ea95e7cc82571978ab488ba9e274a356b | fix(ui): retain approved combined displays with async discard navigation safety (#165) |
| b1ca2c7df8a9535dae621fab0ad66714a20edfe4 | test(ui): reset combined navigation viewport before settings confirmation (#165) |
| 6577578776674218d99fcab4097f6149aaeaa172 | docs(ui): freeze latest combined verification candidate and known limits (#165) |
| 4ca6409808e717aa7b987f7a28fd8d8d7f634a46 | fix(ui): retain unknown-error feedback in the local combined candidate (#165) |
| 9802e738889e5a86727fa998874a34224fba2fe7 | test(ui): retain final combined browser evidence and payment label (#165) |
| 7bf364658cffcba9ddd2886dbd83a51445ba4a44 | chore(ui): prepare all 38 approved changes for staging acceptance (#165) |
| 982295fee22e238505b5bc6e28f42bb470ea7c68 | docs(ops): record isolated staging backup recovery checkpoint (#165) |
| 89f72452fa4d68494404ce321b438ba31f3a2d5e | test(ui): verify final combination and make resource click atomic (#165) |
| 2ce1154e8d64370f513f566f9e15235f56dc7509 | fix(ops): support pinned zstd archive and verify all backup data (#165) |
| a0a9c78c6cccbadf5e635dbb60169f7f87944644 | docs(ui): bind final acceptance routes and complete regression evidence (#165) |
| 31e2946d2572baa9082729a1d8cf1dec6e6da3ab | docs(ops): checkpoint verified full backup and nine recovery gates (#165) |
| 21f8cf09c85457e1772c000f246ded770363d029 | docs(ops): checkpoint protected staging cutover and new source backup (#165) |
| da1c2653ae6c53a1527bcee60dbdec734cc36553 | docs: record Issue165 combined Staging delivery and verification limits |
| a1e87ad43e344a49539c596ebe4741c75586c050 | docs: design Issue174 sync storage and retention governance v1 |
| 1d3e02a2f91aec8e016866447a00211463bbd501 | docs: anchor Issue174 design evidence to verified main |
| 09ba6c4b47fdda7368d7c7f523bc6f9d3c07b566 | docs: clarify Issue174 migration compatibility in design v1.1 |
| 97074255880e8e422793e2ea4bdbc10667b79126 | docs: preserve forward evidence for Issue174 design v1.1 |
| 84f422dea12bdd3016d39beed16e8a063b85b2c3 | docs: propose selective migration and simplified Issue174 design v2 |
| dee3d6800d718d67ac91494ec56c76b89ef11caf | docs: freeze forward evidence for Issue174 simplified decision v2 |
| 851750e496a269726580d4c4f41012e027d1faaa | feat: checkpoint Issue174 scoped shared bodies and change-only material publication |
| 26d82759c909112c1af1ca660a8fa7543d171388 | feat: add bounded storage lifecycle and isolated selective migration gates |
| 9a1f7506ffb6114dc15c117713b2bd36385c83a9 | test: verify compact restore and reconcile change-only source semantics |
| 9003d844e0bd44372e7bc3cb259d77afb99321a7 | perf: reuse verified evidence and enforce isolated runtime privileges |
| f43942db55968a3a7b0c55c75d418f55192b5488 | perf: consolidate verified directory persistence and canonical reads |
| 88ddff311123955e1bef7cf1ca3bc85e215e98e7 | fix: classify trusted periodic directory success logs for retention |
| 8dfe2fcf051ca0d22ef33204564ea189c9c8df45 | perf: avoid redundant hide writes for present catalog entries |
| 747fda5620eb805a64a1cdb7f2f6be6be96718d1 | docs: record Issue174 selective migration and measured local acceptance |
| 0c5065d98cd107e3625263b98fb56b736f41c0d3 | chore: preserve exact PR172 in Issue174 staging candidate |
| 6d7dbc9c089f9dfa6c0ac72aa3edbd37aa13da85 | chore: preserve exact PR173 backup fixes in Issue174 candidate |
| 04e74cfbbaf54fa29b0843bfd8525f007fc44312 | docs: freeze Issue174 combined candidate and staging cutover approval checklist |
| cfe09fddaa25bad80f36ad9cf544cdc8f38a2b96 | fix(ainuoke): retain complete absent-directory context without duplicate material versions |
| 3ef5d004e76cd850b453439c376b8246f8e976b8 | test: preserve every legacy closing field across nullable source evidence upgrade |
| 343f6ef360145e466d4c51fe520bf2cfecfec88d | docs: record exact delivered candidate and unresolved GitHub PR CI indexing |
| 600c4d0289c0530e4129a4c9ea04c2e64db8cc2d | test: align existing source upgrade and confirmation fixtures with shared storage |
| fd84815dee273c0c65b4565961c8d4ffe3bfb764 | test: assert one accepted source version per contract |
| 7863d0aa3e53ccdca52f80a0c9a01f195d984816 | docs: record Issue174 phase3 execution preflight and maintenance blocker |
| 519df143340aa10f4f5a4983de8765dac5dcd983 | docs: checkpoint Issue174 Staging maintenance entry gates |
| 8b326c871cd1396998579db5525b57dfb52ae52a | docs(issue174): checkpoint verified fresh paired backup and held restore |
| 1033308e55fed50efa67a111c97337d73ef98b69 | docs(issue174): checkpoint verified original restore before selection |
| 84c1e08df8760e6c1bb6ce997951b6b1faecdc3d | docs(issue174): checkpoint verified selective migration and compact archive |
| 2ee960e37c62f222faf12c86e9410d300436ef57 | docs(issue174): record cancelled maintenance and verified original Staging recovery |
| a1b36ce85e64ac1bc40d166344f456f1e755c4b5 | docs(issue174): attest cancellation guard and verified remote delivery |
| 6edfe429aa585c82e653b37f504f6bb321771c63 | docs(issue174): verify isolated candidate before new cutover window |
| c5cbe40a40c9c0ae505cbededf825c9ee14780ee | docs(issue174): checkpoint fresh timed staging maintenance entry |
| 05bd0194656cd092279c1d6d8a190d7cdef4281c | docs(issue174): verify latest paired backup in second window |
| fe921971a9ee796054746634953ef9e2e541c134 | docs(issue174): verify fresh original restore and tighten final UI gates |
| 1cccaeb31f7c79b96125030c9f5326426563a75f | docs(issue174): verify fresh selective migration before formal restore |
| 85446d7f58b3bb874a84d871dd4a63392426e486 | docs(issue174): attest staging cutover acceptance and retained safety holds |
| e6f0066d8b462597faf2dce532f110e8b4f5834d | docs(issue174): record verified final acceptance delivery |
| 220ec86cb6cfa695c83ea474247bb01150075131 | fix: bind persistent capture callbacks to current audit context |
| db785a7ceac5d78d574284adbd911d532345d436 | chore(staging): prepare PR178 alongside existing Staging features |
| da91897620f3c57aa1385bda0c22924b00d19dd3 | fix(staging): retain material feedback and retry in source disclosure |
| f7b1201d530d3e9cdf7a01932ec023e8218e482d | fix(staging): retain no-fallback diagnostic with material feedback |
| ace6e8c7398a22aacb9354d6677307289dcd9b0d | chore(staging): include PR178 catalogue regression coverage |
| 17aa5f9de35d27a628fdbef7f41844f7e15b7b49 | docs(staging): record validated candidate and pending Git recovery |
| 5180818a76b2764b69802ed54e54739af4c6a614 | chore(staging): integrate actual PR178 main merge with preserved deployed source |
| 9632d911451a695ddac98762707078085ea103b4 | docs(staging): bind preserved document lineage to actual main integration |
| 459005ad4a7a1be2297fbf2b9fddfaea3443de34 | docs(staging): close actual main engineering gates before release |

## 原始 SQL checksum（与459和PR176逐字节一致）

| Migration | SHA256（Git原始SQL字节） |
|---|---|
| 0061_ainuoke_storage_v2.sql | fbc223e7139eb3099bc91af3f1d021f1a953728fcc8e5c293e6623b71fd10089 |
| 0062_ainuoke_storage_maintenance.sql | e07f9e8506557210b59e0a8a9a80263c4275b2d74820a1be465d04e08af19f42 |
| 0063_ainuoke_history_epoch.sql | 7b4f093d18fda700143abe83d90512457d6433a03e3af25eedbcc0559434435f |
| 0064_ainuoke_shared_row_identity.sql | a45224bf3968062d71725e781266cc6049d2ec7b1609cbda693246e676a55ac3 |
| 0065_ainuoke_directory_commit_evidence.sql | 80e86e18a44bbb51acc252606163679dfd2f0100bbe388cad4a76927d3e0597a |
| 0066_ainuoke_business_source_evidence.sql | 92ad16f4befe4cfcb908b911b3cf78f8cb232605cd3a4d62de4f01d87eeb6c82 |
| 0067_ainuoke_source_event_kind.sql | 22c34624a46723d0f5d2ba03ced77a32f10964807dbfe3e609581753a39bd570 |

阶段结果：npm ci使用原lockfile成功；Typecheck、完整Lint、server:build、Server显式前端build通过。存储/同步/附件API与客户端组合91/91、四套订单/物料实际Chrome43/43、1440/390实际附件专项3/3；Supervisor19/19，备份Windows10通过/1跳过（实际为POSIX进程组测试，前checkpoint误写zstd原因，此处更正；Linux已补齐11/11）。新增双重导入fixture9/9在Linux通过。首次修复后的实际118b精确守卫40个UI路径PASS；完整新守卫/根套件仍在执行，最终提交后再核对冻结文档。原产品构建source为191018227253b059dc7ef802dbca5a2cea86b51e，其后仅工程守卫/测试/文档/CI，最终还需比对产品blob。

## 最终本地工程结果（2026-12-02）

| 检查 | 实际结果与范围 |
|---|---|
| Git祖先/保全 | main118b、Staging459、PR178 c04、PR176 220、PR172 a0a、PR173 da1均为候选祖先；原66 worktree的HEAD/branch/status与3个dirty文件hash无变化 |
| PR178保留 | 核心工作台/样式/摘要/来源组件与双方一致；Staging独有物料反馈/重读/不回退保留；实际Chrome断言见下 |
| PR184保留 | 三个附件client/controller/persistence blob与main精确相同；唯一编辑器冲突保留attachmentMutationNeedsReconciliation(error)，报价历史说明按Staging精简 |
| SQL0061–0067 | 原始Git SQL、index和实际工作文件SHA256一致；migration-runner/migrate不改，未建0068、未访问实库ledger |
| npm依赖 | npm ci --ignore-scripts --no-audit --no-fund成功，package/package-lock未修改；Linux镜像依赖lockfile另逐字比对相同 |
| npm run typecheck / npm run lint | 通过；守卫变更后再次完整Lint通过 |
| npm run server:build / npm run build | 通过；显式Server/session/writable/snapshot构建source19101822；后续产品目录blob逐项无差异，最终SHA构建结果以交付回执为准 |
| npm test | Linux实际1044/1044，零skip/cancel；守卫/测试代码与34f5c349一致，最终仅文档冻结不改变产品行为 |
| npm run test:release-baseline | 最终冻结清单下Linux191/191，零skip/cancel；包含新增9项与原有全部断言 |
| check:release-baseline -- --base-sha 118b7fa99763ca9af4ae0817bda2c094a3176f09 | 最终冻结清单PASS，40个UI路径，13页面，68能力；原能力/部署状态未升格 |
| 存储/Worker/来源/附件API及客户端组合 | 91/91；真实一次性PG16，涵盖storage-v2/storage-selection、resilience/stop/health/handoff/automatic-runner、source-deleted-upgrade、closing-commands、quote-attachments及客户端/collector/diagnostics |
| 订单/物料真实Chrome | 43/43；order-workbench、order-saved-sources、material-history、compact-business-pages四套实际构建/HTTP/角色/宽度/重读断言 |
| 报价附件真实Chrome | 3/3；1440/390的279KB PRJ、明确拒绝、部分批次、未知写入、提交后读取失败、保留草稿、下载字节与hash及保存；自有PG/内存对象/profile均清理 |
| Supervisor Python | 19/19 |
| 备份Python | Linux11/11；Windows10通过1项POSIX进程组skip，不冒称Windows全通过；此前checkpoint误写zstd原因已在后续更正 |
| 默认/zstd实际合成归档恢复 | PASS；3表1111行，全部恢复快照相等；损坏截断被拒绝。不是147表真实Staging备份验收 |

以上套件存在重叠，不能相加宣称独立测试总数。所有断言使用合成来源和自有隔离环境，无真实艾诺科请求/DB/业务写入。原66工作树不安装依赖、不编辑或清理。最后静态审查确认：server生产代码与Staging459一致，main附件客户端保留；191到最终候选产品目录无变更；main/459全部历史证据对象原样保留。

### 失败、环境差异与未验证事项

- 初次真实发布守卫失败、fixture ENOENT均保留原日志，随后修复并实际执行9项新断言、191项完整回归，不删失败或断言。
- 第一次Linux驱动把未变更的旧UI记录从Windows复制为不同换行，使隔离clone错误地判定额外路径变化；该次check=1不记通过。最终驱动从34f5c349精确checkout，只覆盖待绑定manifest，check=0/release=0。无源仓库Git或换行配置改动。
- Windows原root长时间未结束，且工作输入随后前向变化，已按唯一私密日志命令识别其自有进程树停止；不记Windows PASS。Linux完整root1044实际完成，保留两边原日志。
- 未执行完整Hosted source/team-access/baseline流水线；PR创建后才会启动，其最终状态以真实GitHub为准。本地绿不替代main审查。
- 本轮未复核真实数据库ledger/当前备份/Worker运行；只读公开构建仍459。另一个已提交任务bd8e99ef的selected_source_invalid暂停记录继续有效为已知限制，不在本轮恢复。
- 至本地收口尚未执行最终推送，最终远端完整SHA、PR链接和CI状态由实际交付结果确认；同分支只建唯一PR，传输不确定只核实、不反复push。
- 原摘要归档保留旧文件末尾空行；git diff --check相对main会报告三处已继承/逐字归档的EOF空行，本轮不改写原件来消除此提示。新工程脚本/测试无空白错误。

等待用户审查普通合并，不创建A代码/0068，不部署、不操作Worker/自动清理/Production。M须用户批准普通merge后才产生；未来A从该真实main M独立分支进入main PR并另行授权Staging验收。

## 最终交付阻塞（REMOTE PENDING）

产品候选852a2d5f038a0f12d917ed31528e1508208fd684已重新完成精确SHA前端build（build-info=session/server/writable/snapshot）与实际118b的发布守卫，工作区clean。之后通过scripts/git-delivery.ps1指定该完整SHA和独立分支并显式Execute，只实际push一次。回执为LOCAL_PASS_REMOTE_UNVERIFIED，pushes=1，pushCategory=uncertain_transport，push exit128，约2.579秒；preflight Git读也exit128，独立API读取成功。工具进入NETWORK_DEGRADED，根因仅确认Git通道传输失败，未证实TLS/代理/客户端具体原因。

随后独立GitHub connector对chore/engineering-baseline-unification读取返回422 No commit found；提交没有被证明送达，新分支/PR没有建立。不能以本地通过冒称PR已创建或Hosted CI已通过。查重同分支PR为空。完整脱敏PR正文已准备，64个Staging提交和全部验收结果齐备。

按AGENTS.md GitHub网络恢复规则停止自动重复push，不改认证、代理、TLS/共享配置，不用GitHub文件API伪造交付。这次仅文档checkpoint记录阻塞，产品目录/迁移/测试/守卫代码与852a2d5f相同。用户在正常PowerShell执行最终回复的一条安全恢复命令（精确最终HEAD）后，先核实远端完整SHA和已有PR再创建唯一Draft PR。实际main和Staging未修改，最终M尚未产生。
