# Codex 永久工作规则

本文件适用于整个仓库。目标是让任何新的 Codex 会话都能仅依靠仓库恢复项目认知，而不依赖聊天记录。

## 每次任务的必读顺序

1. 读取本文件。
2. 读取 `docs/PROJECT_INDEX.md` 和 `docs/CURRENT_STATE.md`。
3. 检查当前分支、`git status` 和相关文件的未提交差异；不要覆盖或回退用户已有改动。
4. 按 `PROJECT_INDEX` 读取任务相关的 feature 文档、`docs/BUSINESS_RULES.md` 和有关的 `docs/DECISION_LOG.md` 条目。
5. 修改前检查实际代码、数据库脚本、API 和测试。不得只根据文档或 conversation history 推测实现。

## 新模块开工必须隔离（2026-12-27）

- 仅限新模块。先查重，创建或复用该需求的独立 Issue，纳入原 Project #1，核对方案版本、范围和用户原始决定。不得在原目录提前上报该模块的 start 或 develop。想法、调研、方案讨论、项目状态、对话活动或其他模块的批准均不得触发创建。本规则不授权开发任何未来模块。已有任务、已开工分支及其工作树原地保留，不补建、不迁移、不接管。
- 一旦用户明确批准对应模块、版本及范围，接收决定的 Codex 必须主动执行以下流程，不等用户提醒或重复授权。按[开工说明](docs/features/CODEX_CONSOLE.md#新模块开工)转录真实批准并回读。一个模块一个 Issue、一棵独立工作树和一条独立分支。多个获批模块逐个执行。
- 在本 Mac 使用已安装的 `node "$HOME/Library/Application Support/WeaveOps/CodexConsole/scripts/codex-console.mjs" module open --issue "$issue" --plan "$plan" --proof "$proof" --title "$title" --work "$work" --confirmed`。仅在核实用户决定后传入确认标志。该入口从真实远端 main 创建 `feat/module-<Issue编号>` 和 `~/Documents/Weaveops-Module-<Issue编号>`，自动上报 start 和 develop。禁止用普通开发事件、手动切换原分支或当前默认工作目录绕过开工检查。
- 后续命令显式指定返回的工作树，编辑使用该树内的路径。在首次编辑、恢复任务及提交交付前，从目标树执行同一入口的 `module verify --issue "$issue"` 并核对实际目录、分支、HEAD、初始基线和未提交差异。不得在调用目录、主线或其他任务树实施。身份、批准、基线、路径、占用、并发或核验异常时保护现场，停止该模块的写入，绝不强制切换、清理或改名重建。单纯的控制台回写故障按下方待同步规则处理。
- 仅对当前已获批任务重试，核实原绑定继续，不重复创建或复用其他对话的开发现场。批准开发不包含合并、部署或用户验收。

## 事实来源优先级

发生冲突时，按以下顺序核实：

1. 当前工作树中的可执行代码、数据库约束/初始化脚本和实际测试。
2. 与当前代码同步的 feature 文档、`CURRENT_STATE` 和明确标为 Active 的决策。
3. README 和其他说明文档。
4. 历史审计、迁移计划和聊天记录。

聊天上下文不是项目事实的永久存储。上下文被压缩、切换 conversation 或出现不确定信息时，必须回到仓库查证。

## 修改规则

- 先理解现有实现，再设计或修改；不要绕过已有组件、repository 或业务边界另起一套实现。
- 不擅自改变 `docs/BUSINESS_RULES.md`、feature 文档或 Active 决策中已经确认的业务规则。若需求与其冲突，先指出冲突并取得用户确认。
- 严格区分根路径 ERP 与 Quote Center。两者当前具有不同的数据模型、计算口径和持久化方式，不得因为名称相同而混用接口或公式。
- 不得删除、覆盖或破坏现有业务数据。执行恢复、清库、删除 volume、批量迁移或其他不可逆操作前，必须明确目标、备份和用户授权。
- Quote Center DEV 浏览器数据是长期验收数据。修改任何 browser Repository、Seed、Storage key、schema 或 IndexedDB 前必须先读 `docs/features/DATA_LIFECYCLE.md`；只允许向前、幂等、非破坏迁移，禁止以换 key、静默 Seed 或测试全局 clear 处理旧数据。
- 保留 dirty worktree 中与当前任务无关的改动；禁止用破坏性 Git 命令清理工作区。
- 业务行为变化时，同步更新对应的 `docs/features/*.md` 和必要的测试。
- 新的重要架构或业务决定写入 `docs/DECISION_LOG.md`，标明日期、状态和代码证据。旧决定不直接删除，应改为 Superseded 或 Deprecated 并说明替代项。
- 大型任务完成后更新 `docs/CURRENT_STATE.md`。它只描述当前状态、风险和下一步，不堆积开发流水账。
- 每个 Delivery Phase 必须独立完成版本控制收口：开始前记录 Branch、HEAD 与工作树 baseline，结束后只 stage 本 Phase 增量并创建独立 commit，最终报告 commit hash。若增量与继承 dirty hunks 无法安全隔离，必须停止提交并先完成明确的 baseline reconciliation，禁止猜测拆分历史。
- 新增模块时，只有当模块复杂到需要独立恢复上下文时才新增 feature 文档；不要创建空壳文档。

## UI 设计与组件规范

### 克制设计，禁止过度设计

- 采用现代、简洁、专业、克制的企业软件设计风格，优先通过布局、视觉层级、间距和清晰的主操作传达功能。
- 避免不必要的次要标签、说明文字、辅助文案和描述性文字。默认不添加 Slogan、教学段落、副标题，或在每个区块下固定放置“帮助说明”。
- 不为填补空白而增加卡片、图标、统计数据、动画或功能；用户未要求的功能不得擅自扩展。
- 去掉说明文字后，首次使用者仍应能理解下一步点哪里、点击后会发生什么。操作名称应清晰表达动作及对象。
- 重写已有界面时，先去掉冗余标签和说明；若清晰度下降，再优化布局与按钮文案，不以追加大段说明代替结构调整。

### 必要信息与可访问性

- **必要信息保留**：字段标签、单位、错误原因、提交状态、权限限制和危险操作后果，不能为了清爽而隐藏。保留必要的表单标签和可访问名称，界面清爽不能牺牲可访问性。
- **Tooltip 只放补充信息**：确实需要额外解释时，优先使用 info 图标与 tooltip，而不是始终显示的次要文字；必须支持键盘和触屏，完成任务必需的信息不能只靠悬停查看。
- 删除、支付、提交永久性变更等危险或不可逆操作，必须保留清晰的后果提示，不能将其隐藏在 tooltip 中。

### 组件优先，禁止重复创造

- 新建页面前，先检查已有 Design System、业务组件和页面模板，优先复用现有组件，不得为单个页面重新编写同类组件。
- 统一按钮、表单、选择器、表格、状态标签、弹窗和抽屉的样式及交互行为。
- 不允许在页面中随意添加与现有设计系统不一致的颜色、字号、间距和圆角。
- 现有组件无法满足需求时，先分析扩展现有组件还是创建新组件更合理，不得盲目复制实现。
- **不自动重做旧界面**：新规则约束后续改动，不自动撤销已批准设计；现有 UI 修改继续遵守发布基线。本规范本身不授权批量清理、重设计或扩大 UI 改动范围。

## 数据库与 API 规则

- 当前没有 Alembic 或 Python 后端。不要把 `database/*.sql`、空的 Drizzle/D1 scaffold 或聊天中的未来方案描述成已经存在的 migration/backend。
- 修改 PostgreSQL schema、`api_dispatch`、初始化管理员或备份恢复流程前，先阅读 `docs/features/LEGACY_ERP.md`、相关 SQL 和脚本。
- Quote Center 默认 Browser 使用 mock repository、稳定 localStorage namespace 与 IndexedDB；显式 Server authority 使用 Node `/api/v1/quotes`、可信 session/RBAC 和 PostgreSQL，绝不回退旧 Browser 数据。根路径 legacy `/api/quotes` 不是新 Quote 接口。旧真实部署与最新工程能力分开记录，不擅改默认值或清理旧数据。
- 按可使用的发布范围组织任务；工程验收、候选构建、真实部署和用户人工业务验收分别记录。延期功能不自动成为首次试用前置。CURRENT_STATE 约一页，AI_HANDOFF 只保留当前恢复点；历史证据归档到 docs/tasks/completed 并维护链接，不删除日期、hash、结果和限制。

## 验证与交付

- PR 交付前运行 `npm run check:release-baseline -- --base-sha <本次核实的main完整SHA>` 与 `npm run test:release-baseline`。清单/当前状态使用同一基线，历史部署与截图保留各自日期/source SHA。
- UI 文件变化须按 `docs/features/RELEASE_BASELINE_GUARD.md` 提交本PR的精确路径影响记录；V2/V3先有明确用户批准。不得自动更新截图哈希消除失败；检查通过不代表人工认可或部署授权。
- 此范围包含布局/列宽/交互 TS 辅助文件、静态资源和 UI 构建配置。v2 历史证据绑定 Git blob，旧 ID/截图不可覆盖；文档按新版本前向替代。能力状态变化须提供新的分维度冻结证据，不能只改状态标签。
- 基线/权限/来源/运行环境事实发生变化时，由一个整合者对齐共享状态摘要；旧日期/hash/结果/限制归档保留。完整浏览器像素/数据库/发布验收不能由此最小源码门禁替代。

根据改动范围执行最小充分检查。涉及 TypeScript/React 的通常检查为：

```powershell
npm run typecheck
npm run lint
npm test
npm run build
```

数据库或容器相关改动还应执行对应的 SQL、API、Docker 或备份恢复验证；若环境限制导致无法执行，必须如实记录，不能写成“已通过”。

完成任务前检查：

- 实现与现有业务规则一致。
- 没有误改无关文件或用户数据。
- 相关测试和质量检查已执行并记录结果。
- feature 文档、CURRENT_STATE、DECISION_LOG 按规则同步。
- 最终汇报区分“已确认事实”“推断”“未验证/已知问题”。

## GitHub 交付协议

### Codex 开发控制台（2026-12-27）

- 现有和新开的本仓库对话由本机后台统一发现，不需要用户逐个提醒。每轮由 Codex 主动核实当前任务、Issue、工作树和授权，再按下方事件流程上报。不要等待用户要求登记。没有可信 Issue 时由后台汇总到「Codex · 待关联对话」，不为填表创建需求或向其他会话发指令。发现用户级对话活动不能代替开发事件。换任务时不沿用旧轮次归属。
- 处理本仓库多任务时同时读 [控制台操作](docs/features/CODEX_CONSOLE.md)。所有任务共用原 Project #1 的 [06 · Codex 开发控制台](https://github.com/users/clearisok/projects/1/views/7)。用已有 Issue 作为任务身份。一个 PR 涉及多个 Issue 时逐项写 `Refs #编号` 并分别上报，禁止以分支名、相似标题、上次对话或本机端口猜测关系。暂无明确 Issue 时单列待核，不建重复卡。
- 在本 Mac 的任务工作树执行 `node "$HOME/Library/Application Support/WeaveOps/CodexConsole/scripts/codex-console.mjs" event <动作> --issue <编号> ...`。核实 Issue 与分支后立即 `start --title`，获准开始开发时 `develop --work`，持续开发时每约 5 分钟或工作变化时 `heartbeat --work`，停工、阻塞或完成时立即 `pause`、`block --reason` 或 `complete`。仅真实活动续期，禁止定时伪造心跳。10 分钟后活动过期。
- 启动预览后立即 `preview --url`。进入验收、创建 PR 或已核实合并时分别 `review`、`pr --pr`、`merged --pr`。用户验收通过、获独立授权的 Next 部署开始、成功或失败时，先把真实证据回链对应 Issue，再按文档分别上报 `accept`、`deploy-start`、`deploy-success`、`deploy-failed`。四个维度互相独立，不得为填表进行任何批准、合并或部署。
- 对话名称、工作与阻塞只写可公开的短标签。禁止写凭据、环境、聊天原文、业务数据、私有路径或带参数的 URL。后台约 60 秒核对，限专用字段。没有安装、离线、权限异常或回读不符时记录待同步，继续已授权的独立工作，不批量修改其他工作树、业务状态或自动化。

### 产品需求与 AI 协作（2026-11-17）

- 产品需求统一使用 `clearisok/zhixu-erp` 的独立 Issue，纳入既有 [WeaveOps 产品需求与开发管理 Project #1](https://github.com/users/clearisok/projects/1)。处理需求前读取 `docs/product-management/WORKFLOW.md`、`IDEA_GUIDE.md`、`ACCEPTANCE.md`、`CODEX_GUIDE.md` 及对应 Issue 的最新方案与用户决定。
- 保留用户已配置的 Status、Work Type/Area/Priority/Effort/Start Date/Target Date、六个视图及自动化，不重复创建或擅改。先读实际字段/选项/权限，不猜 ID 或自行提升 GitHub 权限。
- Idea 只记录；Research 只读调研；Design 提交版本化完整方案并等待用户；只有用户明确批准对应版本与范围才能进入 Ready。Project 状态、标签、AI 推荐、CI 通过均不是授权，Codex 不得自行批准。
- In Progress 仅实施获批范围；Review 提供测试、PR 和适用的真实浏览器验收材料并等待用户；Staging 须另有用户部署授权；用户确认最终标准达成后才能 Done 并关闭 Issue。Parked/Won't Do 保留用户决定、原因和历史。纯文档任务可记录部署不适用，不虚构实机业务验收。
- 调研、方案版本、用户决定、进展、提交、测试、PR、部署及验收均回链对应 Issue。聊天授权可明确标为“Codex 转录用户决定”，保留原话、时间、版本及可用来源，不能冒充用户评论。复杂任务可拆 Sub-issues，不能扩大授权。
- 最终验收前仅用 `Refs #编号` 等非关闭关联，禁止使用自动关闭 Issue 的 PR 关联及 Closes/Fixes/Resolves 等关闭关键词。不得因 PR 合并自动完成需求。
- 不自动拆分、关闭或改写旧 Issue/PR，不新增自动开发、自动合并或自动部署。本节不放宽下文 Git 交付协议、数据保全、真实采集及发布边界；已有明确授权不重复索取，超范围变化按具体影响重新确认。

本仓库远端：

- Repository: `clearisok/zhixu-erp`
- Remote: `origin`
- Default branch: `main`

除非用户明确要求，否则：

1. 不直接在 `main` 上实施大型业务任务。
2. 每个任务从最新 `origin/main` 建立独立任务分支。用户授权连续多阶段整合时，可在同一任务分支按阶段提交，记录每阶段起止 SHA 与工作树状态。承接未合入的前序分支须核对完整提交、main 祖先关系与增量范围：
   - `feat/<task-slug>`
   - `fix/<task-slug>`
   - `chore/<task-slug>`
3. 不得因为当前分支或工作树与预期不同而 reset / clean；先分析差异。
4. 每完成一个重要、可以独立验证的 Gate：
   - 更新必要的测试；
   - 更新 `docs/AI_HANDOFF.md`；
   - 创建 checkpoint commit；
   - 网络通道正常时安全 push 当前任务分支一次，并核实精确远端 HEAD；NETWORK_DEGRADED 时只保存本地 checkpoint，不在后续 Gate 重复撞同一通道。
5. 多 Gate / 长时间任务不得把全部进度只留在未提交 working tree 中。每个重要 Gate 必须有可靠本地 commit 与短接力；独立记录 LOCAL ENGINEERING / REMOTE DELIVERY，不冒称 GitHub 已送达。已知继承 dirty 仅在内容/完整哈希已核实并保护时可继续；不能将其纳入本阶段提交，未知 dirty 仍 STOP。
6. 最终 Gate PASS 后：
   - 更新 CURRENT_STATE；
   - 更新相关 feature docs；
   - 更新必要的 DECISION_LOG；
   - 更新 AI_HANDOFF；
   - 完成最终 commit；
   - 正常通道安全 push 一次；NETWORK_DEGRADED 则提供一次性人工交付命令；
   - 精确远端代码已核实后才创建或更新 Pull Request 到 `main`。未交付的新代码不得写成 REMOTE DELIVERY PASS。
7. 不自动 merge `main`。
8. 不 push：
   - secrets
   - `.env`
   - 真实业务原始 Excel（除非明确批准）
   - backup
   - 临时 audit
   - node_modules
   - tsconfig.tsbuildinfo
   - DEV 私有缓存
9. 最终报告必须给出：
   - branch
   - commit hash
   - PR number / URL（若创建）
   - tests
   - remaining dirty

### GitHub 网络故障恢复（2026-10-09 用户授权，立即适用）

1. 正常每个可靠 checkpoint push 一次，最终核对远端 SHA 并创建/更新唯一 PR。纯网络错误不无限重试、不在每个小步骤再次撞远端。
2. Connection reset / connect / TLS timeout / Schannel transport EOF / missing close_notify 等不确定传输失败：本轮进入 **NETWORK_DEGRADED**，保存本地 commit 与接力，不在后续 Gate 反复 push 同一失败通道；即使精确远端核实已送达，也不据此宣称通道长期恢复。允许同一已验证基线、不依赖远端的安全本地阶段继续。工程通过与远端交付分别报告；真正依赖远端的 PR/合并/部署动作等待交付核实。**不因此授权真实部署或数据库操作。**
3. 结果不确定时允许一次只读核实；远端为 exact full target SHA 时确认已送达，不盲推；不能核实时记 REMOTE PENDING，不假报成功。PR 创建 EOF/timeout 先查 head 已有 PR，不换标题重复创建。
4. 起始 fetch 失败仅在用户/可信来源核对的完整 baseline commit 在本地、对象/工作树可验证时继续，注明本次未刷新远端；缺对象仍 BLOCKED，不能退用旧分支猜基线。
5. authentication/permission denied、rejected/non-fast-forward、分歧、冲突、证书信任/身份异常、未知 dirty 停止相关执行并保护现场。不 force/reset/clean/自动 rebase，不关闭证书验证。不因网络故障覆盖业务工作树，不使用 GitHub 文件 API 伪造原始 commit 的交付。
6. 不输出 token/Authorization/Cookie/代理密码/credential helper 内容，不读取 gh auth token / git credential fill，不上传 raw trace；网络原因区分 confirmed/suspected/unresolved。共享 common-dir/全局代理/SSH/TLS 配置不得擅改；仅有界进程级对照，持久修改需证据与另行确认。
7. 统一使用 `scripts/git-delivery.mjs` 的校验和送达判定。macOS/Linux 直接用 Node 22.13+ 和 Git，指定 `--worktree`、`--branch`、`--expected-head` 完整 SHA。Windows 保留 PowerShell 7.2+ 包装器 `scripts/git-delivery.ps1`。默认 Dry Run，实际推送显式指定 `--execute` 或 `-Execute`。校验仓库、分支、dirty 和远端祖先关系。已送达不重推，正常 push 至多一次，无论退出码如何都独立核实远端。优先使用已有 gh 核实，缺 gh 时用独立的 Git 只读查询。无法核实则保留本地检查点。只有 DELIVERED_VERIFIED 算送达。故障时提供工具生成的一条对应平台恢复命令，不自动执行恢复命令、更换认证、安装依赖或修改共享环境。只读对照用 `--diagnose` 或原 PowerShell 诊断包装器。缺当前平台所需运行时停止相关交付步骤。
8. 本协议适用于所有Codex执行者（默认一个主Codex，可选分工），不得各自发明恢复方式。工具使用/限制及历史诊断见 `docs/tasks/active/git-delivery-resilience.md`；分类及临时Git/裸仓库回归见 `scripts/__tests__/git-delivery-state.test.mjs` 和 `scripts/__tests__/git-delivery.test.mjs`。普通用户PowerShell对照未完成时，执行环境差异与根因仍明确标为未验证。
