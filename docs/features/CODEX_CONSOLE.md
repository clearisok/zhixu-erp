# Codex 开发控制台

[直接打开表格](https://github.com/users/clearisok/projects/1/views/7) · [实施范围和验收](https://github.com/clearisok/zhixu-erp/issues/263) · [需求流程](../product-management/WORKFLOW.md) · [D263](../DECISION_LOG.md)

## 新模块开工

[用户要求](https://github.com/clearisok/zhixu-erp/issues/263#issuecomment-8113715791) · [开工脚本](../../scripts/codex-console/module.mjs) · [隔离测试](../../scripts/__tests__/codex-console-module.test.mjs)

本流程由接收批准的 Codex 执行。用户只需提出需求并明确决定是否批准方案。创建对话、提交想法、阅读方案或刷新控制台均不触发开工。对话启动时应用已有的工作目录不充当新模块的开发现场。继续既有开发使用原工作树。

1. 对独立模块先核实 `clearisok/zhixu-erp` 的独立开放 Issue 和原 Project #1 中的对应行。查重后如有需要先创建独立 Issue 并纳入原 Project。不得在其他任务的工作树提前上报 start 或 develop，也不能把旧任务重新命名后作为新模块启动。已有明确批准时直接使用，不另索要提醒。准备一条对应 Issue 评论，由 Codex 标明准确时间、来源、版本、方案链接、范围和真实用户原话。公开内容要脱敏，不能上传密钥或业务数据。
2. 仅有本轮有效的明确批准时，按下列格式记录。首行替换成实际编号和方案版本，版本使用 v1、v2.1 等。不要把示例或未获批文字当成回执。核对评论链接、归属和后续决定。在此仓库由 clearisok 账号转录，取最近 50 条评论中该账号最新、未编辑的决定。其他账号的建议、自动化和状态不授予权限。若决定已撤销或范围改变必须停下。格式只用于追溯，Codex 仍须核实实际批准。
3. 开工前阅读现有规则。用当前对话环境从本仓库调用下方入口。新建成功后，后续命令和编辑均要使用输出的 `path`。记录 `branch`、`base`、`head` 和 `dirty`，重新读取目标树的 AGENTS、索引与状态。首次创建要求基线与 HEAD 一致且目录干净。执行验证再开始编码。若主线目录尚无新入口，本机使用下方已安装副本。
4. 指令在开工时核实 Issue 和原项目行，读取远端主线的提交对象，不移动其他分支或改写 FETCH_HEAD。核对 GitHub、Git 远端及本机对象，创建前再次核实决定。打开后自动保存 start 和 develop。后续事件沿用原流程，不能用定时器伪造开发心跳。

批准回执格式供 Codex 填写，方括号全部替换，首两行独占一行。

```text
批准新模块开发 #[编号] [版本]
Codex 转录用户决定
> [用户批准该版本和范围的原话]
范围 [方案链接、模块、允许事项与限制]
来源 [聊天来源、决定时间与时区]
```

```sh
console_script="$HOME/Library/Application Support/WeaveOps/CodexConsole/scripts/codex-console.mjs"
node "$console_script" module open --issue "$issue" --plan "$plan" --proof "$proof" --title "$title" --work "$work" --confirmed
# 在返回的 path 内执行。CLI 不会改变调用方的工作目录。
node "$console_script" module verify --issue "$issue"
git status --short --branch
```

- `proof` 是对应 Issue 下的评论链接。标题和工作摘要只传脱敏短标签。每个模块只允许一条 `feat/module-编号` 分支和一个 `~/Documents/Weaveops-Module-编号` 目录。活动任务不自动迁移。新模块和已有 PR 的后续修复分开处理。
- 已绑定的相同请求只报告现状，`created:false` 不重新上报开发或授权。必须核实仍在同一任务、同一对话、批准仍有效，确认改动来源后继续。检查实际分支、Git 工作树元数据与基线祖先关系。换对话或工作树需先核实明确交接，不自动接管。
- `modules/` 在本机私有服务目录内保存绑定、回执链接和对话摘要标识，不提交仓库。在批准回读后再次检查本机事件，并独占创建目录，即使已有空目录也不接管。权限、主线变化、目录或分支占用时保留原数据，查明原因后核实重试。存在锁、预留记录或部分创建时先核实在途进程、Git 工作树列表、引用、路径、批准和事件。不得自动删除锁、重建分支或回滚。创建已成功但事件缺失时，先在目标树验证，再只补实际缺少的事件。
- 这是 Codex 对话中的强制开工流程，定时程序不扫描批准或自行启动模块。不安装全局 Git 钩子。脚本不阻止仓库外部程序直接执行 Git 操作。

## 自动接入

在这台 Mac 上，已有和新开的仓库对话共用同一个后台。约每 60 秒检查一次，不要求其他工作树拉取新代码，也不向其他会话发指令。已核实的执行事件仍立即触发核对。首次启用自动发现后加入原 Project 的本仓库 Issue 会进入控制台，缺证的列显示「未知」。此前没有开发关联的旧卡片继续保留原状。

- 表内只有一条私有草稿「Codex · 待关联对话」。尚无 Issue 或无法确认本轮任务时先在这里找。独立 Codex 工作树可以显示分支、提交和可用的预览。共用目录不把同一个分支或端口分配给所有对话。归属明确后，索引中相应条目自动退出，Issue 原行接收进展。不会为每个对话建草稿或业务 Issue。
- 明确事件携带本机对话代号。若没有事件，只有对话独占的 Codex 工作树、相同分支、本轮开始至结束期间提交的实际 HEAD，且提交明确引用 Issue 或同分支同一 HEAD 的 PR 有原生关联或明确引用，才能建立对应。本轮外的提交不用于自动认领，保留已确认的历史关联。一个对话可关联多个 Issue。恢复旧对话后没有本轮证据时仍单列待核。
- 对话有近期活动时可显示最后操作时间。只有进行中的轮次有十分钟内的记录才计入。结束、不确定、休眠记录或过期不续报。开发状态、做什么、为什么阻塞仍按 Codex 的明确事件记录。用户验收和部署各要独立证据。
- [读取范围](../../scripts/codex-console/discovery.mjs)为本机 Codex 用户对话元数据。只读打开当前版本的 `state_5.sqlite` 和 `thread_history_1.sqlite`，限定在实际工作树内，排除归档、附属记录与后台子任务。只取身份、名称、工作目录、分支、轮次状态、类型和时间，不取用户提问、消息正文、工具参数、日志或模型输出。GitHub 仅接收已核实的短标签、普通工程词构成的安全短名称或稳定代号。仅本机清单可以在代号旁补充通过安全校验的陌生名称。
- 在本机服务目录保留 `discovery.json`、`links.json` 与其他历史和事件文件。前者固定私有 Project、草稿与表内项的三个 ID、启用时间及人工核对的旧关联。后者保存已核实的关联，身份仅保留本机摘要。查看 `对话接入清单.md` 及 `status.json` 中的 `discovery`。过长的索引在表中优先展示最近活动，完整清单留在本机。
- 数据库繁忙或版本不兼容时报告 `metadata-unavailable`，其他 GitHub 与本机核对继续。索引身份不匹配时报告 `not-bound`，不新建或改写草稿。恢复时核对账号、脚本、旧配置与原草稿，勿根据同名项重新绑定。定时程序没有创建、合并、审批和部署操作。无需更改 Codex 全局配置或 Git hooks。

## 读表

同一仓库的同一 Issue 只用原来一行。点 Title 打开 Issue。原生 Linked pull requests 保留 GitHub 自身的关联，另看「关联 PR」里的可点击链接。每个 PR 在合并、CI、冲突三列有独立编号，其他任务的 CI 不会代表本任务。Updated 倒序显示。进度更新采用上海时间，仅在任务字段变化时更新。筛选 `has:worktree` 显示同步覆盖的行，未能确认工作树时该列为「未知」。

| 关心的事实 | 证据及限制 |
| --- | --- |
| 对话、当前工作、开发状态和阻塞 | 已发现的对话与 Codex 主动上报的短标签按 Issue 汇总，开发事件按分支区分。同分支重复登记不新增项目项。历史名称仅录入已比对交付链接和实际工作目录的记录。10 分钟无活动或原工作树消失，活跃状态过期。离线时以表内有效期为准。 |
| 分支、Worktree、Git SHA | 实际 Git 工作树、明确的提交标题 Refs、核过的历史 SHA 或同库 PR 来源。已关闭的 PR 仅凭同名分支不能匹配。显示本机 HEAD 及不同的 PR HEAD。临时目录用短标识。 |
| 本机预览 | 当前 Mac 的 Node 进程从对应工作树根目录监听 127.0.0.1，且 HTTP 页面通过织序标题检查。仅本机可用。停止、换进程、无法验证时回到未知。 |
| PR、CI、冲突 | 分页读取 GitHub。原生关联或明确写在正文的 `Refs #编号`、`关联需求 #编号` 可多对多。无检查结果、HEAD 不一致、冲突尚在计算时保持未知。已关闭 PR 的冲突不适用。 |
| 用户验收 | 仅凭用户明确决定和对应证据。原 Status、审批、自动测试、PR 合并及部署均不能替代。旧验收保留日期和已知版本。 |
| Next 部署 | 本任务的发布事件及经核实的运行提交。开始一小时后仍无结果，显示结果未知。历史已部署仅证明该版本曾部署。 |
| Next 运行版本 | 独立读取[全站构建](https://next.weaveops.top/build-info.json)并校验 Junto 标识与运行模式。站点只给出八位提交，不推算完整 SHA，也不能证明某个任务已经上线。 |

## 任务事件

本机从对应任务分支的工作树运行已安装副本。先核查 Issue、授权和发布范围，按实际发生顺序选用一条。例中的变量代表本次已经核实的信息，不能将示例作为事件批量执行。

```sh
console_script="$HOME/Library/Application Support/WeaveOps/CodexConsole/scripts/codex-console.mjs"
node "$console_script" event start --issue "$issue" --title "$conversation"
node "$console_script" event develop --issue "$issue" --work "$work"
node "$console_script" event heartbeat --issue "$issue" --work "$work"
node "$console_script" event preview --issue "$issue" --url "$preview"
node "$console_script" event block --issue "$issue" --reason "$blocker"
node "$console_script" event pause --issue "$issue"
node "$console_script" event complete --issue "$issue"
node "$console_script" event pr --issue "$issue" --pr "$pr"
node "$console_script" event review --issue "$issue"
node "$console_script" event accept --issue "$issue" --version "$sha" --proof "$comment" --confirmed
node "$console_script" event merged --issue "$issue" --pr "$pr"
node "$console_script" event deploy-start --issue "$issue" --version "$sha" --proof "$comment"
node "$console_script" event deploy-success --issue "$issue" --version "$sha" --proof "$comment"
node "$console_script" event deploy-failed --issue "$issue" --version "$sha" --proof "$comment"
```

- 仅用已核实的项目 Issue。一个 PR 对多个 Issue 时逐项上报。不同工作树使用独立分支。仅在实际开发中约每 5 分钟续期，停止或阻塞立即记录。验收等待和开发完成各自上报。开始新一轮开发重新用 `develop`。
- 只写已脱敏的简短对话名和工作摘要。禁传环境变量内容、原始日志、业务数据、账号、密钥、聊天正文及绝对路径。预览仅接受无参数、无片段的本机 HTTP 地址。命令不读取聊天存储或 GitHub 凭据正文。
- 验收和部署分别使用本仓库对应 Issue 下的真实评论链接。核对作者、时间、版本和证据，在评论中独占一行写 `用户验收通过 <完整SHA>`、`Next 部署开始 <完整SHA>`、`Next 部署成功 <完整SHA>` 或 `Next 部署失败 <完整SHA>`。每次只写已发生的事件。验收还须按流程注明「Codex 转录用户决定」，用 Markdown 引用保留用户原话和来源。仅用户已明确签收相应版本才用 `--confirmed`。部署仅由另获授权的执行者记录，成功还核对运行版本。迟于一天的历史回执单独人工核对。
- 事件先原子存入本机，再尝试立即同步。并发时共用同一写入锁。收到 `queued` 只代表本机登记，核对 `verified`、`unmatched` 和原表。未合入规则的旧工作树也可用同一绝对路径。旧会话也能被发现。后台不能凭目录或进程推断正在开发。

## 运行、故障与恢复

[入口](../../scripts/codex-console.mjs) · [核对与写入](../../scripts/codex-console/sync.mjs) · [GitHub](../../scripts/codex-console/github.mjs) · [本机](../../scripts/codex-console/local.mjs) · [测试](../../scripts/__tests__/codex-console.test.mjs)

Mac 用户级 LaunchAgent `com.weaveops.codex-console` 登录时启动，观察事件目录，约每 60 秒重新核对。固定安装副本不依赖某一工作树保留。独立任务分支可共用，无需更改其他工作树或 Git hooks。睡眠、注销及网络故障期间不能保证刷新。没有新事实时不发写请求。每次写入只限原表中已核实的目标行和专用列，后续重新读取。GitHub 权限、项目可见性、字段或视图身份异常时停止写入。

本机目录 `~/Library/Application Support/WeaveOps/CodexConsole` 仅当前用户可访问。保留 `binding.json`、`history.json` 和 `events/`，前者绑定实际 Git 公共目录、Project、view 和字段 ID，后两者保存经人工核实的旧证据及追加事件。只读 `status.json` 查看最近实写轮次，`report.json` 查看最近核对计划与未匹配项。两者都不入库。缺失历史先恢复原绑定和记录，不在第二台机器初始化空状态覆盖控制台。重新认证由用户本人完成。

```sh
node scripts/codex-console.mjs sync
launchctl print "gui/$(id -u)/com.weaveops.codex-console" | grep -E 'runs =|last exit code|run interval'
node --test scripts/__tests__/codex-console*.test.mjs
```

`sync` 默认只读 GitHub，显式追加 `--apply` 才写回。更新安装版时先核实无在途同步，使用 Node 24，在审核过的仓库根目录执行 `node scripts/codex-console/install.mjs stop`，再执行 `node scripts/codex-console/install.mjs install`。需要回退时只停止该服务并暂停事件上报，保留远端字段和原卡片。依赖本地 `bin/gh`、用户本人授权的项目权限及系统 Git 和 lsof。不得用明文凭据、替换 Git 配置或自动提权解决故障。

### 同步提示事件缺失

同步会在 `status.json` 的 `events` 字段保留上次成功同步的事件数。第一轮成功而追加同步失败时，保留第一轮的计数。后续报错、重试等待和只读核对都不会降低它。旧版错误记录可能没有计数，无法从该记录推断丢失了多少事件。

遇到 `console:missing-events` 时，同步和追加事件都会停止。保留状态文件和现有事件，从本机可靠副本补回缺失的原记录，先用只读同步核对，再确认后台回读。不要删除状态、改小计数或用新事件凑数。计数只能发现总数减少，无法证明同等数量的文件内容一致。遇到 `console:invalid-event-count` 时先核对原状态文件。

## 首次核对

2026-12-27 上海时间，原 Project 有 51 个 Issue 项、6 个视图、GraphQL 的 19 个字段与 7 个工作流。浏览器另显示 Type 列、未启用的模板及关闭的 Issue 状态同步。仅启用 `is:issue is:open label:product` 自动加入和新 Issue 设 Idea。03 当前筛选为 `status:Ready,"In Progress"`。新增 #263 经原规则进入。原视图、字段选项、自动化和旧业务字段值前后比对一致。

初次仓库清点为 56 个 Issue、206 个 PR、261 个远端分支。新增 16 个专用列，首轮 45 行回读通过，未明确对应的 #179–182、#185–187 留在原处。#241 与 #237–239、#230 与多个 PR 已核对。GitHub Deployments 当时为空，历史发布根据已确认的 Issue 或 PR 回执核对实际构建，未将合并提交直接计为发布。独立任务 [#259 发布](https://github.com/clearisok/zhixu-erp/issues/258#issuecomment-8098480724) 时观察到全站从 99426233 变为 d5d7e099。本任务没有部署权限。
