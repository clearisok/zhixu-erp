# Junto Next 独立站点

2026-12-22 北京时间 08:41 · [#201 本轮授权](https://github.com/clearisok/zhixu-erp/issues/201#issuecomment-7932445306) · [本机版](local-edition-20261222.md)。

Codex 转录用户决定，用户原话「部署到junto 域名next.weaveops.top」。在前一版本上独立部署 Junto Next v1，保留原站、Mac 和 Cargo-GPS，继续禁止恢复自动同步、合并和代签。取数只读，维护操作仅限全新的目标。两站各有业务写入和用户权限状态。原站后续变动包括改密与停权均不会自动传播，管理人员须分别维护。

## 构建与上线边界

新工作树 chore/junto-next 从本次 fetch 核实的 main ab855176ee8721ed7e3e049a69850866b9be9269 创建，快进到前序已核实的 b5b7df7351a538ecf37fc401d5fa79fb643a0dd7，开始干净。原始报价工作树未跟踪文档继续独立。此前的 Mac 运行目录和交付提交不修改。

1. 仅在 Junto 取原站一致性归档，排除会话。同机保留账号、原密码校验值和原角色，口令与业务文件不离开主机。附件与数据库引用逐项核摘要。原站与 Cargo-GPS 分别使用自己的只读事务，GPS 限同源、同合同核对范围。复制时点不替代核验时点。
2. 首次部署使用新建目录和 PG16 空集群，数据页校验开启。PG 无网络，通过 Unix socket 和 peer 身份映射连接。比较全部历史表、序列、附件与约束后，仅以专用容器在新副本执行 [一次性初始化](../../../ops/junto-next/initialize.mjs)，核对集群 ID 和待应用清单。禁止在重启或已有数据库上执行初始化。
3. 从干净工作树执行 [构建脚本](../../../ops/junto-next/build.sh)。[Compose](../../../ops/junto-next/compose.yml) 使用已核实的主机镜像作为 Node 与原生依赖环境。新版本构建独立只读挂载在 /next，依赖通过该目录下 node_modules 指向容器 /app/node_modules。应用为非特权进程，仅写自己的附件和数据库。未启用采集或来源写回。
4. 绑定 127.0.0.1:18782，仅供同机隧道回源。外部访问固定 https://next.weaveops.top，根路径转工作台。严格检查域名、HTTPS 转发协议和写入来源。会话名称与校验均隔离。历史 Mac 版接入和浏览器模式保持原样。
5. V1 环境标识修正。原代码在所有 Next 构建固定显示 LOCAL、本机版、本机排单与仅本机登记。仅 Junto 版对应显示 NEXT、Junto 副本、本站排单与仅本站登记。保持布局、交互、权限和来源时间口径。校验见[站点约束](../../../server/local-edition/junto.test.ts)、[会话隔离](../../../server/integration/local-session.integration.test.mjs)与双宽度 Chrome 演练。

## 恢复边界

首次公开前对新站独立备份并验证。需要暂停时只停止专用应用，保留库、附件、原站和源快照。以后如有业务写入，须先做新的配对备份，切勿用初始化时的副本覆盖。恢复只在独立空目录进行。域名、站点运行、GitHub 交付、业务签收和自动同步分别核实。

## 2026-12-22 源站验收

- 本地检查点和远端应用源码均为 6f2a2b856ab3d2fa4c20c0dfdae2a6dd084244b2。初版打包预检发现分页策略 JSON 缺失，未用其启动。正式包包含客户端资源、编译后的 Node 运行模块与分页策略、迁移目录、台账与授权 SQL、报价导出模板、初始化与健康检查。730 个文件在主机逐项校验。包 SHA-256 为 b873a4b70dc54975a2f1e8b98dbae69d29a5b837c4916530c9ebad57f66106ff。镜像固定在 Compose 中，新构建以独立只读目录挂载。
- 北京时间 08:45:53 及 08:46:49 分别取得 WeaveOps 与 Cargo-GPS 副本。新建 PostgreSQL 独立集群，还原前核对账本与配对材料。升级 0068、0069、0070，重跑零项。原始列、原序列、附件、外键、索引与无会话状态复核通过。交付数据卷停机完成页校验和配对备份，清单复核后恢复到另一个空目录。演练专用容器无网络，测试账号仅存在于演练副本，验证登录、注销、安全 Cookie、跨来源拒绝、同步请求拒绝、全部订单页、报价、授权下载的全部原件和匹配的 GPS 物料与排单。演练容器已停止。
- Junto 实际应用和数据库均为 healthy，未在交付库或原站进行登录试写。原站和 Cargo-GPS 继续健康。入口检查固定域名、转发协议、根路径跳转、构建版本、6 个页面及 46 个资源、未授权 API 拒绝与数据库健康。现场完整汇总和备份仅在 Junto 私有目录。
- 类型、lint、Next 客户端、服务端构建通过。单测 1092/1092、发布回归 191/191、隔离会话与站点等专项 19/19、Chrome 两组桌面和手机宽度演练通过。对上述 main 的源码门禁通过。部署不等于业务签收，未启动自动同步。
- 09:15 检查 next.weaveops.top 尚无 DNS 记录。Cloudflare 现有隧道服务运行，管理界面需登录。新增站点时保留其余已有路由和访问规则。单独验证外部证书、重定向、入口构建、未登录边界及原站。未完成前保持公网待验证。
- Git 正常推送被拒绝，独立读未确认远端目标。未重推、未更换认证、未建 PR 或合并。源站实际包送达与 GitHub 分支交付分开核验。

## 2026-12-22 公网接入

- 本轮起点为干净的 chore/junto-next，HEAD 60e2a56f6abdea646da35d80e896cb74d46ee45b。北京时间 09:38，Codex 转录用户对本次会话中现有 Junto 隧道、新站主机名、同机回源及自动 DNS 方案的决定「确认，立即发布并验证 HTTPS」。Cloudflare 新增一条应用路由与代理 CNAME，原站路由保留。未开放额外主机端口。
- 入口 6f2a2b85 从外网验证 HTTP 转 HTTPS，根路径 302 到工作台，Chrome 未登录跳转登录页。域名证书有效，6 页均可加载，46 个资源摘要匹配，未登录与跨来源请求按预期拒绝。Junto 本机初次解析尚未更新，随后解析成功并取得 HTTPS 302。
- V1 登录说明纠错。首次公网打开看到本机试用账号和启动窗口提示，已在隔离 Chrome 复现。仅构建 weaveops-next-junto-v5 显示 Next 工作台与本站账号提示，图文链接标注为本机版操作示例。沿用现有控件、布局、会话和认证逻辑，不改本机版、原站、权限及数据。验证见[登录回归](../../../server/integration/next-fulfillment-ui.integration.test.mjs)。

### 登录修正与公网复核

- 北京时间 09:43 更新新站应用至 9878ac13f21b6dba1d15adae23ffb76afd1d23ec，包 SHA-256 为 0b89cdb543757637ea6c914d079e7f0d6d2550a14aa8cbcf4553746c084baf1f。已核对 730 个文件，所有非客户端文件与首次构建一致。先在无网络、无数据库挂载的独立容器核对构建，再单独更新应用。数据库容器 ID 及启动时间不变。没有重新取数、迁移、恢复或启动同步。上一版 6f2a2b85 及其配置保留在 Junto，仅在确有需要时对应用单独回退。
- 新版本类型检查、lint、专用客户端与服务端构建、单测 1092/1092、发布回归 191/191、指定 main 的发布门禁及隔离 Chrome 两组演练通过。登录页回归在旧包复现错误，修正后 1440 和 390 两档均通过。线上 Chrome 从根路径进入工作台，识别 NEXT 9878ac13，匿名转到 [登录页](https://next.weaveops.top/login)，已显示「请使用 Junto 版 WeaveOps 账号登录」。
- 公网检查通过证书链与域名验证。HTTP 登录路径 308 至 HTTPS，HTTPS 根路径 302 至工作台，登录页 200。核对 6 页、46 项静态资源 SHA-256、健康接口、未登录的会话与业务接口 401、异站 Origin 403、会话 Cookie 限制和缓存头。原站 HTTPS 200，原应用、数据库及 Cargo-GPS 仍 healthy。未在交付站用真实账号试写，保留演练与业务签收边界。
- 本机与 Junto 分别通过公网域名完成检查。代码 Git 交付沿用前次拒绝状态，未重推、未建 PR、未合并。

## 2026-12-22 GitHub 交付恢复

本轮从干净的 chore/junto-next 开始，HEAD 为 0ed1824afb31350871c33886ba8033b10d415a04。原先推送被拒绝的记录保留。北京时间 10:26，用户批准的临时 GitHub CLI 登录完成后，已将原始历史送达仓库。

- HTTPS 只读访问正常，原写入预检缺少可用凭据。GitHub 确认目标账号有写权限，登录后写入预检通过。只在临时配置中使用该身份，不修改共享认证或仓库配置。
- 交付工具确认远端完整提交，GitHub 对比核实其相对 main ab855176ee8721ed7e3e049a69850866b9be9269 领先 56 个提交、落后 0 个。线上应用提交 9878ac13f21b6dba1d15adae23ffb76afd1d23ec 的 Git 树与本地一致。没有改写提交、强推或替换其他分支。
- 交付复查通过发布基线、191 项发布回归、19 项评审基线解析测试。Git 交付测试通过 75 项，macOS 跳过一项 PowerShell 入口测试。当前交付仅涉及 Git、GitHub 和文档。没有触发部署、数据库变更或同步。PR 和后续 CI 结果回链 [#201](https://github.com/clearisok/zhixu-erp/issues/201)。

## PR #202 隔离回归

[草稿 PR #202](https://github.com/clearisok/zhixu-erp/pull/202) 的初始提交 e226b7fdea5a0b63ce97d124f34ba3051dc25fd8 独立核实送达，开工工作树干净。[首轮团队权限检查](https://github.com/clearisok/zhixu-erp/actions/runs/50954435111) 在报价列表的历史断言中失败，隔离 PostgreSQL 与真实浏览器可复现。此次仅更正测试及说明，未改应用、权限、工作流、超时、发布基线或站点配置。

- [列表测试](../../../server/integration/compact-business-pages.integration.test.mjs) 采用与[第三阶段第 17 项](phase3-quote-20261221.md)及现有列表 API 相同的方案顺序。用先高后低的确认价区分顺序与最低最高价，逐行核对三种状态、独立的计算价和详情链接。
- [新建加工报价](../../../server/integration/processing-quote-push-ui.integration.test.mjs)和[导航](../../../server/integration/server-navigation-continuity.integration.test.mjs)检查详情路径、持久 ID、草稿和已最新状态。通过实际菜单进入报价设置，保留单次提交、加工工价和跨用户边界检查。
- 本机扩展验证发现[合同目录](../../../server/integration/ainuoke-catalog-ui.integration.test.mjs)和[来源删除样例](../../../server/integration/source-deleted-demo-fixture.ts)仍依赖早期单批采集或旧格式。沿用现有合成传输、分批完成检查和双读校验。只检查隔离库中的试验任务，不连接真实来源或恢复自动同步。
- 最终隔离串行复核使用同一应用构建及一次性 PostgreSQL 16，五组浏览器场景及三组接口和数据用例共 73/73 通过，另测附件上传与异常恢复 3/3 通过。类型、lint、服务端编译及显式 Server 客户端构建通过。最新提交的 GitHub 检查以 [PR 检查页](https://github.com/clearisok/zhixu-erp/pull/202/checks) 为准。

### 艾诺科采集回归

以已核实的 20b7e00af92bd8d844f3b0a0124f81d91a142478 和干净工作树开始。[首轮来源检查](https://github.com/clearisok/zhixu-erp/actions/runs/50954435119) 在目录测试中失败。按 [#193 的采集边界](../../features/AINUOKE_SYNC_RELIABILITY.md) 和现行代码复核。仅调整合成场景和交接记录，保留采集器、数据库约束和工作流。

- [目录发现](../../../server/integration/ainuoke-order-discovery.integration.test.ts) 和预检使用现行分页规则。1,001 行目录在第二页后中断时，保留上次成功水位和失败证据。新采集必须从第一页重读两轮，历史 50 行分页不能作为当前采集证据。
- [重试](../../../server/integration/ainuoke-sync-resilience.integration.test.ts) 和传输测试先完成合成合同的初始批次，逐批核对共享证据。重试耗尽后，普通请求不能绕过隔离，复核后重放也要保留原失败回执。
- [停机范围](../../../server/integration/ainuoke-sync-stop.integration.test.ts) 通过合成 SDK 传输区分证书、鉴权故障与报表错误。前者阻止后续调度，后者保留成功数据并隔离受影响的合同。进程内调度测试仅使用一次性 PostgreSQL、合成身份和假传输，不访问实际来源。

在本机一次性 PostgreSQL 16 和合成数据上，目录回归 107 项、审计及传输 24 项、调度与交接等 8 项、就绪检查 10 项均通过。全量预检测试 24 项通过，跳过 1 项 Windows 专用包装脚本。Python 桥接使用 3.12 复查 229 项通过。本机未配 Docker，选择性恢复和 Compose 配置两项以 GitHub Linux 检查为准。上述结果不代表真实来源采集、部署或业务签收。

### 调价撤权回归

dba30bf96fae586bb0684d47db3cad73319c2b51 已精确送达，开始复核时工作树干净。独立检出运行 1,092 项单测、服务端编译与显式 Server 客户端构建通过。串行执行来源工作流的导航及浏览器检查，前 19 组共 229 项通过。[月结页面测试](../../../server/integration/closing-adjustment-ui.integration.test.mjs) 在模拟成交价回执丢失后偶发找不到原请求号。待核对界面本来就隐藏价格输入框，原断言可能在服务端检查重试权限前恢复授权。

改为在合成浏览器中核对首次提交返回 200、撤权后重试返回 403、权限刷新关闭窗口、原请求保留并可重新核对。检查恢复前后订单商业版本只增加一次，核对回执不会再次提交调价。使用相同构建和独立临时库连续四轮各通过 18 项。只改测试等待条件和交接记录，不改变权限、运行代码或超时设置。
