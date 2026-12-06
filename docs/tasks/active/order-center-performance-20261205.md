# 订单中心性能：真实诊断与方案 v1

更新：2026-12-06（Asia/Shanghai）。[Issue192](https://github.com/clearisok/zhixu-erp/issues/192)；[脱敏原始计时、索引与执行计划](order-center-performance-20261205.evidence.json)、[重复参数去重证据与正式服务状态](order-center-performance-20261206-repeat-proof.json)。当前为 Research / 方案待批准，不是优化完成或部署申请。

## 范围与版本控制 baseline

用户在2026-12-05要求先诊断真实生产，再用证据提出最小优化，2026-12-06要求继续。Junto正式入口 `https://100.125.216.46:18444`，实际业务构建仍为 **190e452deae52f264474308458f83a41d5fe2d6e**，buildId `staging-main-190e452d`。不是迁移运维分支的HEAD。

本任务开始 detached HEAD **ab855176ee8721ed7e3e049a69850866b9be9269**、index/worktree clean；成功fetch后从同一main建立 `chore/order-center-performance-diagnosis`。12月6日 `git ls-remote origin refs/heads/main`再次核实同一完整SHA。Phase D1仅新增诊断工具/证据/方案与共享摘要，不修改应用、SQL、schema、业务规则或正式部署。原三个摘要逐字保留于[原件](../completed/2026-12-06-before-order-performance)。

不启动Worker，不请求艾诺科，不改cleanup，不写业务数据，不执行migration/ANALYZE/建索引/数据库配置，不升级业务镜像，不改另有Production、DNS/Cloudflare，不修改M5采样/服务或重置观察窗口。#189 / Draft PR191 的运维工作保持分离。用户自行正常登录产生的会话行为与本任务数据库探针只读性质分别说明。

## 先给结论：API后处理是主要瓶颈

已确认：`GET /api/v1/sales-orders` 在取得基础列表后，**等待整页物料异常提醒完成才发送JSON**，因此基础列表即使约0.12秒读出，浏览器仍等待约5.6秒首字节。不是数据库返回0条：实际总数643、第一页50条。

| 观测 | 真实结果 | 范围与限制 |
| --- | --- | --- |
| 浏览器已有Resource Timing中的订单请求 | 5644.6ms；requestStart到首字节5595.3ms；正文42.1ms；49580bytes | 一条既有已登录页面记录，12月6日读取；不是三场景各5次样本 |
| 独立正式源码只读复现，未采样CPU | 基础列表161.25ms；提醒5488.65ms；其中批量准备3716.22ms | 独立Node进程、相同正式容器/数据库/默认筛选，不是HTTP会话或正式进程内埋点 |
| 第二次复现，CPU采样仅作用于独立探针 | 基础列表129.95ms；提醒5605.00ms；其中批量准备3796.90ms；JSON序列化0.235ms | 存在采样开销，不把它作为无开销API基准 |
| 提醒批量准备 | 506次数据库调用；驱动await合计828.69ms；准备段其余约2968.22ms | await含传输/解码，不等同PostgreSQL纯执行时间；其余含JS和其他非驱动工作 |
| 目录/物料重复读取 | 目录101次；目录chunk101次/1313行；物料正文100次 | 第一页50单；不是643单逐单HTTP请求 |
| CPU采样热点 | 目录adapter、canonical/hash、pg解码、structuredClone及GC | 仅独立探针；完整聚合在证据JSON，无业务正文/账号/凭据 |

代码链路：`features/order-center/components/server-order-center-page.tsx` → `server-order-center-query.ts` → `server-sales-order-read-repository.ts` → `sales-order-server-client.ts` → `server/app.ts` 的列表GET → `server/sales-orders/repository.ts:listSalesOrders` → `order-alerts.ts:attachOrderAlerts` → `server/ainuoke-source/reader.ts:prepareMaterialPortsInTransaction` / `catalog-evidence.ts:hydrateSourceDirectory` → `features/ainuoke-material-progress/source-adapter.ts:createMaterialSourceLoader`。

`prepareBatch`已经是整页批量入口、后续最多4个读取协程，不能将问题误述为50次独立HTTP或完全缺少批处理。但是headers是独立对象，即使引用相同capture，按对象Set去重仍重复还原目录；每个record的verified directory再次还原。随后每单loader再次适配该单引用的完整目录。共同的证据读取、解码、canonical/hash、目录适配和克隆叠加，形成秒级开销。提醒生成不是单纯JSON序列化，也不是React等待返回后渲染5秒。

为避免把相似查询误当同一证据，第三次有界只读探针在内存中对参数做SHA256、只输出distinct数量：101次capture读取涉及80组不同参数，101次chunk读取仅8组不同参数，100次物料正文读取为50组不同参数；profile读取101次实际只有1组参数。提醒仍5601.70ms、prepare3780.57ms，完整响应SHA与前一次完全相同。**不能把101次目录读取解释为同一capture**；v1必须逐capture保留元信息/账号/hash/分页和时效校验，优先复用同一快照内已验证的共享chunk/正文。page元信息、时间或manifest不同，只共享满足完整键约束的正文，不能直接复用整份capture的结论。

## SQL、索引与连接

先EXPLAIN、查看现有索引及表规模，再评估执行：643主订单/643合同mirror/1773颜色、COUNT及列表估算cost约316/449、无锁等待，接受一次有界ANALYZE。所有探针连接使用 `default_transaction_read_only=on`、语句8秒、锁500毫秒、事务闲置10秒；物料诊断总进程30秒上限。未关闭TLS验证或更改全局数据库设置。

12月5日同默认筛选：`followupMode=active,limit=50,offset=0,sortBy=contractDate,sortDirection=desc`。

| 序号 | COUNT驱动往返 ms | 列表驱动往返 ms | repository合计 ms | 映射/构造等非驱动 ms | 序列化 ms |
| --- | --- | --- | --- | --- | --- |
| 1 | 54.280 | 61.402 | 117.016 | 0.682 | 0.191 |
| 2 | 53.971 | 61.223 | 116.030 | 0.322 | 0.229 |
| 3 | 54.119 | 61.290 | 116.282 | 0.365 | 0.246 |
| 4 | 53.906 | 61.013 | 115.700 | 0.294 | 0.203 |
| 5 | 54.169 | 60.030 | 114.980 | 0.271 | 0.173 |

这些是**基础repository**的5次串行读取，不是5次完整API或5次页面首次进入。包含capability查询的细项在证据JSON，数据库数据及正式进程均未改。

EXPLAIN ANALYZE纯执行：COUNT74.417ms、列表78.489ms，planning各6.005/4.997ms；计划带ANALYZE自身开销，不能与普通驱动往返拼成同一条请求。

- effective identity / source-owner LATERAL在COUNT与列表各执行643轮，内部candidate也重复处理643行，是约几十毫秒的次要开销。COUNT在默认无search时仍带完整来源/加工关联，具有简化空间；本轮不擅改effective identity或历史筛选语义。
- 空归属heads/members实际0行，估算1020/850行，主关联估算2行、实际643。统计偏差已确认，但不据此擅跑ANALYZE；也不能推断它是5秒主因。
- 颜色计数三个相关子查询各只对50个返回项执行，使用现有color/order索引；单轮约0.003–0.007ms。本样本没有缺索引导致颜色全表大量扫描的证据。
- followup过滤使用 `ainuoke_order_followups_pkey`；当前为空。本样本不支持先加followupMode索引。
- 12月5日及12月6日采样均为1个空闲 `zhixu-server` 连接、锁等待0、无应用长事务。配置max=10，PG max_connections=100。诊断新连接17.68/18.67ms，仅为探针自身连接时间，**没有直接测得生产应用内部pool acquire**，不能称任何时刻都不等待。
- `pg_stat_statements`未安装，不能给出历史全量慢SQL排行；未因此安装扩展或开启日志。12月6日再次确认643单/1773颜色、锁等待0。

## 前端、会话与加载状态

`ServerSessionProvider`位于应用边界，恢复顺序为 `/auth/me` 后 `/auth/permissions`，完成后才允许列表。已有记录在一次登录后分别213.2/82.5ms，**不是刷新恢复的5次统计**。无需用这些数据猜测Session是此次主因。

普通完成读取的navigation cache TTL为0，只去重进行中请求；预取供一次消费且完成后5秒有效。`startServerNavigationReads`每次导航先clear，再预取默认列表。页面自身`loading/items/page`按挂载重建，因此返回列表会重新等API；不是已实现的长期SWR缓存。

页面已用epoch与scopeKey处理过时响应，scope包含query/userId/permissions，401清理并invalidate，403清空。没有Browser订单fallback。尚未取得三场景连续网络样本，不能断言存在重复HTTP、无限重载或请求竞态。

初始 `emptyPage.total=0`；Toolbar.resultSummary与pagination直接使用page，未受loading/loadedScope保护，所以骨架屏期间显示“0条”“0/0”。一般失败已有DataTable错误和重试，Session错误也有ErrorState；但订单client及auth client没有请求总时限，fetch或body不结束时catch/finally无法及时进入，存在无限等待风险。**风险来自源码，尚未实测到一个永不结束的生产请求。**

浏览器：Chrome附着因Codex客户端network policy失败；IAB正常TLS到正式入口。隔夜后旧会话过期，切页实际返回401并回登录，已请用户自行登录；没有索取/读取/输出密码或Cookie。曾仅在该IAB页面装临时计时包装和Observer；现已恢复fetch、断开Observer并关闭Network/Performance采集，保留登录页供后续继续，没有修改服务/业务数据。CDP不支持new-document注入方法，因此不能把未采集的首帧/React分段填成数字。

## 性能验收账本：尚未完成

| 指标 | 优化前 | 优化后 |
| --- | --- | --- |
| Session恢复 | 三场景各5次未采齐；上述登录后记录不代替 | 未实施/未测 |
| API响应 | 既有浏览器记录5644.6ms（n=1） | 未实施/未测 |
| SQL查询 | 基础COUNT+列表约115ms；5次repository114.98–117.02ms | 未实施/未测 |
| 前端渲染 | 未取得独立React commit/paint分段 | 未实施/未测 |
| 页面可交互时间 | 首次进入/切回/刷新各5次待登录后采集 | 未实施/未测 |

目标仍为基本框架/命中数据尽量1秒内、正常查询P95争取1秒内、有界骨架屏。不能用n=1 API或n=5 repository宣称生产P95/页面目标达成。纯JSON解析与前端adapter的精确独立计时也未取得；后端0.2–0.7ms映射数字不能填到前端列。

## 优化方案 v1（待用户批准本地实施）

### 推荐范围与数据流

1. **先消除一次请求内部的重复处理**。保留 `prepareBatch` / RR snapshot / 现有repository边界。在单次prepare作用域按source、account fingerprint、完整capture/content/manifest证据去重共享目录与物料正文的读取、还原和校验；缓存只存在这一请求/事务，不创建全局Map。旧header仍逐个核对声明hash与归属，不按款号/BillNo猜关联；拒绝结果不转为可信结果。将现有完整目录adapter的成功结果在该请求中复用，仍走原adapter和原单订单resolver，不创造第二套Matcher。
2. 每单仍检查可信user/当前权限、原UUID/version/source link/effective identity、account、完整分页/内容hash、合同绑定及动态时效；不跳过stale/failed/删除状态，也不省略导致提醒变化的物料投影。请求结束即失效；订单/权限/来源变化不会沿用上一个请求的内容，不存在跨用户或退出后的缓存复用。对外DTO、alert内容和顺序保持一致。
3. 前端仅补生命周期：列表15秒总超时（覆盖body/解析）、AbortController和重试；超时后明确错误、停止骨架屏。query/user/permissions/unmount变化使旧结果失效；401/403清理保持。加载摘要/分页显示“加载中”，失败显示“加载失败”，只有真实成功total=0才显示0条。沿用Toolbar/DataTable/ErrorState，不改布局、列宽或新增卡片。
4. 会话超时与并行化先独立评估；若Session分段证明需要，再在同方案范围明确请求时限，不改变认证顺序/登录规则。没有证据支持先改Session/RBAC流程。

预计主要影响 `server/ainuoke-source/reader.ts`、`catalog-evidence.ts`及共享正文reader的请求内封装、`features/ainuoke-material-progress/source-adapter.ts`、相应专项测试；前端为 `sales-order-server-client.ts`、repository/query必要的signal透传及 `server-order-center-page.tsx`。具体实现若扩大权限/业务/API规则需重新评审；UI按精确路径V1影响记录交付，若实际进入V2/V3另等批准。

### A–G取舍

| 选项 | v1决定 / 原因 |
| --- | --- |
| A 用户隔离短时内存缓存 | 暂不新增跨请求订单缓存；优先采用更窄的请求内去重，避免写入/权限失效面扩大 |
| B 已有数据优先/后台刷新 | 暂缓；先测去重后的API。若需要，再版本化定义TTL、mutation失效、登出/权限与用户隔离，不能仅把现有TTL改大 |
| C SQL优化 | 已证实COUNT与LATERAL可减少工作，但本次最小首批不改，避免同时改身份投影影响归因 |
| D 索引 | 现有索引命中；无新增迁移建议，更无执行授权 |
| E 减少重复请求 | 先采完整网络样本；本次去除重复目录处理不冒称修复了额外HTTP |
| F 连接池 | 保持10及原连接设置；目前没有池耗尽证据 |
| G 渲染 | 先补真实计时与加载状态，不重写页面/表格；API等待占主导 |

### 测试、对照与风险

- 使用同一冻结时钟、权限、RR数据切片对照优化前后完整DTO/hash与alerts；覆盖first/middle/last页、search/lifecycle/creationSource/sort/followup/history、空/缺失/删除/stale/failed/身份变更/有效归属/共享正文损坏等。请求内复用不允许把一次合同证据用于另一合同，任何hash或account不匹配仍失败。
- 证明相同capture只做一次完整还原/目录适配；不同capture/账号/source/manifest不合并；跨请求重读、事务失败清理、对象防修改。故障不得缓存为成功；不使用只比较订单条数的等价性测试。
- 前端超时、body悬挂、失败/重试、A→B→A竞态、退出/权限降级/换用户、真实空结果；无Browser读路径。必要时用隔离合成环境测试登录/权限变化，**不在真实库改账号/权限**。
- 本地Typecheck/Lint/相关测试/build及release baseline；前端按本PR路径影响记录。优化对照需在批准的隔离候选环境/相同数据筛选进行，首次/切回/刷新各至少5次。生产保持原镜像，不能将隔离候选数字冒充正式优化后。
- 资源风险：探针/比较仍会消耗CPU，串行、有界、请求间留空并观察正常服务；若需复制真实备份、启动新环境/升级镜像/增加索引/配置修改，先提交目标、数据保护和风险并等待对应批准。不借此恢复Worker或延长M5维护窗口。
- 回滚为回退未来候选代码/重建旧候选，无数据库或持久化缓存回退。当前正式190e无需操作。完成候选测试与对照后才提出具体生产部署申请，不能先升级正式镜像制造“优化后”数字。

### 批准项

请求批准 **方案v1的本地源码/专项测试/隔离合成验收及独立PR准备**；不含合并、正式/其他Production部署、迁移、索引、数据库配置、真实备份复制、新运行环境、Worker、艾诺科、cleanup或M5维护。批准前只交付本诊断Phase，不修改上述应用实现。

## 交付与恢复

诊断脚本 `scripts/performance/diagnose-order-center.mjs`由本机stdin流入已核实正式app容器的独立Node进程，不落盘生产。只import明确read函数，不import/start `server/index`，没有监听端口或上游HTTP；输出仅计时/SQL指纹/行数/哈希/聚合，不含订单正文/用户名/凭据。使用既有sudo做只读容器检查，未配置新sudo权限。脚本自有连接限制不等于修改应用pool。

已通过：脚本语法与正式只读实跑；证据JSON不变量、历史三个摘要原件、相对链接/围栏、manifest仅更新baselineSha/verifiedAt的深比较、git diff --check；`npm run check:release-baseline -- --base-sha ab855176ee8721ed7e3e049a69850866b9be9269` Windows与本地隔离Linux均PASS（13页面、68能力、0 UI输入变化、errors空），Linux精确检查诊断提交d9d949ff。`npm ci --ignore-scripts --offline --no-audit --no-fund`成功，锁文件未改。无应用/TS/React变化，不以无关Typecheck/Lint/root/build代替本阶段检查。全部平台与结果见[检查账本](order-center-performance-20261206-validation.json)。

`npm run test:release-baseline`在本机已有Node24.22.3 Linux镜像、完全断网/无端口的独立临时测试容器中对同一d9d949ff提交 **191/191 PASS，0失败/跳过/取消，192911.120367ms**。只读挂载源码Git objects与现有依赖，工作目录/临时文件独立；没有启动应用/数据库/Worker或连接Junto。首个Linux编排命令因PowerShell末尾CR导致npm脚本名错误、专项未启动，原失败保留，修正输入封装后只运行缺失的完整专项。

Windows专项约1790423ms仍未自然完成；同提交Linux全套通过后，核对PID/父PID/命令/启动时刻，仅停止本任务重复测试worker。Windows报告20个responsive通过、release测试文件因进程终止计1失败，**不标Windows全套PASS，也不冒称某个断言已证实失败**；不跨任务清理临时目录。没有修改测试、超时、断言或截图哈希来消除失败。

正式五服务复核healthy、RestartCount均0、启动时间及镜像ID见重复证据；本任务没有重启/升级或修改M5。未完成的浏览器样本与优化后结果保持未验证。先前Project GraphQL更新连接超时，复读仍Idea；Issue正文/评论明确用户已授权Research，状态不是授权。本任务不重复失败GraphQL更新、不改视图/字段/自动化。Git只读远端核实成功与其他通道健康分别记录；checkpoint送达必须以精确SHA验证为准。

Phase D1诊断检查点：**d9d949ff0b70dab69ed82d8c9c0a116d03e67526**。11个精确允许文件独立stage/commit，无继承dirty；`scripts/git-delivery.ps1`先Dry Run得到READY_DRY_RUN，再正常Execute仅push1次、独立核实GitHub远端完整SHA完全一致，状态DELIVERED_VERIFIED。此Git通道NORMAL不代表先前GraphQL状态更新恢复。诊断工程门禁已通过（保留Windows未完成限制），后续仅文档/检查账本收口，未实施应用优化。最终提交及精确远端/独立PR回链Issue192，不合并/部署。
