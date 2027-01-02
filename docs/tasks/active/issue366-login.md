# Next 登录前的信息保护 · Refs #366

## 方案 v1 与授权

[独立需求](https://github.com/clearisok/zhixu-erp/issues/366) · [用户决定](https://github.com/clearisok/zhixu-erp/issues/366#issuecomment-8309013923) · [既有首次访问和手册修复](issue342-login.md)

Codex 转录用户决定，2027-01-02 22:26（Asia/Shanghai，转录时间），来源为本次会话中用户对四项修复建议的回复。

> 可以，单独建一个 Issue，按你建议的顺序把这些问题都修复一下，不要影响登录后的正常使用，先提交 PR，不要合入 main 和部署。

本次从干净的 main `3f1560333baf1f02ce0082479e5cb1f2c28ef813` 开始，分支 `fix/366-next-public-entry`。仅限 Junto Next。开发及隔离验证不代表业务签收、合并或部署。

## 界面对照与边界

| 场景 | 原行为 | 本次隔离验证 |
| --- | --- | --- |
| 首次访问与分享 | 页面本身已无手册，标题和分享信息仍描述业务 | 根网址一次跳转，登录标题与预览仅为 WeaveOps。[桌面](evidence/issue366-login/entry-1440.png)和[手机](evidence/issue366-login/entry-390.png)保留品牌、表单和五天登录选项 |
| 业务链接、旧页面与工具入口 | 登录地址携带原参数，部分页面显示未启用说明 | 先显示独立登录页，当前历史条目保留站内目标。刷新、重新连接并登录后恢复路径、查询和片段。退出后地址仍为干净的登录路径 |
| 登录资源 | 与业务页面共用脚本及静态资源 | 登录只加载独立脚本、样式和品牌资源。业务资源按有效会话读取。未确认身份期间只显示[核对状态](evidence/issue366-login/checking.png) |
| 报价模板 | 工作簿携带多余文件属性 | 内置文件移除原作者、编辑者、绝对路径和自定义属性。保留工作表、业务抬头、公式及格式。服务端设置与单张、批量导出沿用原授权 |

## 实现与验证

- [登录构建](../../../build/next-login.ts)复用[原表单](../../../features/server-auth/components/login-form.tsx)和[会话请求](../../../features/server-auth/auth-http.ts)。[站点](../../../server/app.ts)按会话处理根网址，受保护页面返回独立登录文档。不会在未登录的 HTML 里拼接原业务链接。
- [静态文件](../../../server/static-files.ts)按解析后的文件区分登录资源与业务资源。静态读取不更新会话、不加载权限目录。登录后 API 仍逐项核对主体和权限。运行容器的现有就绪检查保持不变。
- [清理逻辑](../../../server/quotes/builtin-template.ts)只用于两份内置文件与 Next 服务端内置回退。原始工作簿、用户上传文件、数据库和其他版本的默认模板不改动。
- 使用 Node 24、临时 PostgreSQL 16 和独立 Chrome 配置，数据为合成样例。[真实浏览器用例](../../../server/integration/next-login-entry.integration.test.mjs)按 Next 构建核对全部 344 个客户端文件、四个工具入口、会话撤销、失败重试、直接登录、回跳、退出和已登录后的手册、模板下载。模板下载比对清理后的工作簿，并逐项核对工作表和样式文件。
- [单张](../../../server/integration/quote-export.integration.test.ts)和[批量报价](../../../server/integration/quote-batch-export.integration.test.ts)在 Next 配置下通过 18 项，包括权限、已存快照、工作表数据、附件与审计。认证和报价前端通过 179 项。站点、工具授权和模板工作区通过 5 项。
- 默认 Browser、普通 Server、本机 Next 和 Junto Next 分开构建。普通 Server 按 CI 使用 snapshot 订单读取，通过登录和导航 36 项。本机 Next 通过手册、身份和交接 3 项。未连接外部业务系统。
- 第一轮复测发现退出后重试可能停在原路由，改为先换到登录地址再重新载入。原身份回归和从未启用页退出均已通过。另将会话请求源码检查扩展到共享请求层和独立入口。全量源码测试 1,174 项通过。
- 复测命令为 `npm run typecheck`、`npm run server:build`、`npm run lint`、`npm test`、`npm run test:server-auth-frontend`、`npm run build` 和仓库两项发布基线检查。Junto 构建按 [build.sh](../../../ops/junto-next/build.sh) 的参数执行。设置 `WEAVEOPS_TEST_JUNTO=1` 后使用 `node --import tsx --test --test-concurrency=1` 运行上述集成用例。

## 限制与回退

历史下载、用户已保存的链接和旧缓存无法从网站撤回。原始业务网址的首个请求仍包含访问者自行打开的参数。回跳只保留在当前历史条目，复制登录地址不会带走它。无迁移或部署配置变更。如需回退，恢复上一套匹配的客户端和服务端发布文件，重新核对会话、手册和模板，旧版登录前的可见范围也会随之恢复。

## 2027-01-02 · PR #369 同步 #364 后的主线

[Codex 转录用户决定](https://github.com/clearisok/zhixu-erp/issues/366#issuecomment-8309961956)。用户批准“同步到修复分支，解决冲突并复测”，不合入 main 或部署。

- [同步前的 PR](https://github.com/clearisok/zhixu-erp/commit/d7fabc57d749dbf7a9e1e673eb88ff3a2595dc2c) 在初始基线通过三组 GitHub 检查。核实分支及工作树干净后，在原分支同步 [main](https://github.com/clearisok/zhixu-erp/commit/86c6cabd96f541181f629bca32f3e89117808948)。旧检查不替代合并后的验证。
- 冲突仅涉及接力、当前状态、项目索引、决策日志、Next 功能文档和发布清单。[两侧状态和接力原文](../completed/2027-01-02-366-after-364/)保留。D362 的物料追踪与 D366 的登录前保护同时适用。发布清单保留两侧记录，使用实际合并提交关联两个前序决策版本。
- 保留主线的物料平铺、连续浏览、订单组、字段设置、导出及规格换算。登录、会话、模板和工具的代码沿用修复分支。复测仅使用隔离数据。

同步提交 `2b62966e37942ceaeffe1fe8ac3b9889404708c4` 以 `d7fabc57d749dbf7a9e1e673eb88ff3a2595dc2c` 和 `86c6cabd96f541181f629bca32f3e89117808948` 为父提交。按 Git 对象核对，主线新增或变更的 15 个非文档文件与主线一致，修复分支的 29 个非文档文件与原修复提交一致。两侧发布证据完整，新决策记录按同步提交关联 D366 和 D362。

重新执行 Next 构建、类型检查和 Lint。Next 登录、手册、身份、交接与导航 6 项通过。认证及报价前端 179 项、单张及批量报价导出和关联权限等 23 项通过。物料 [滚动和视口](../../../server/integration/next-ledger-viewport-ui.integration.test.mjs)、[字段配置](../../../server/integration/next-field-groups.integration.test.mjs)、[订单组](../../../server/integration/next-personal-groups.integration.test.mjs)、[需求换算](../../../server/integration/next-tracking.integration.test.mjs)共 12 项通过，另有追踪索引和物料变化 8 项通过。普通 Server 的 36 项登录导航和本机 Next 的 3 项界面检查通过，默认构建通过。全量、发布检查与 GitHub 状态见 [#366](https://github.com/clearisok/zhixu-erp/issues/366)。

## 2027-01-02 · 同步 #365 后的主线

[同步授权](https://github.com/clearisok/zhixu-erp/issues/366#issuecomment-8309961956)延续。前一轮 [#369 提交](https://github.com/clearisok/zhixu-erp/commit/91d7aec18973629e43565efa9264b56c9cbc6375) 的三组 GitHub 检查全部通过。期间主线合入付款资料核对，干净的原分支继续同步 [main](https://github.com/clearisok/zhixu-erp/commit/949da6ee67368e2b51edbc1329ba3114cf0bcced)。仍只提交 PR，不合入 main 或部署。

- 6 处冲突均在接力、当前状态、索引、决策、Next 功能文档和发布清单。[原文归档](../completed/2027-01-02-366-after-365/)保留两侧记录。D366 与 D359 同时适用。
- 工具路由和登录组件自动合并，保留付款资料、收票对账的权限和站内返回路径。将新增工具页面、脚本和样式纳入 [Next 登录回归](../../../server/integration/next-login-entry.integration.test.mjs)。只使用本地隔离样例，不接触真实单据。

同步提交 `f03fb492c6e2a73c655173e17ebaaaded13fc068` 的父提交为 `91d7aec18973629e43565efa9264b56c9cbc6375` 和 `949da6ee67368e2b51edbc1329ba3114cf0bcced`。按 Git 对象比对，两侧分别涉及 29 和 35 个非文档文件。两处重叠为表单组件和工具路由，逐项核实付款、收票、权限和独立登录改动。另补充登录入口测试，其余文件与各自原提交一致。发布清单关联两个父版本的决策证据，原版本与截图保持不变。

- 类型检查、Lint、默认构建、普通 Server、本机 Next 及 Junto Next 客户端和服务端构建通过。全量 1,174 项和发布基线 192 项通过，清单按本次主线完整 SHA 核对。
- Junto Next 的 6 项检查通过，逐项验证 347 个客户端文件，包含 52 份入口 HTML。认证和报价前端 179 项、导出与权限等 23 项、物料等 12 项、普通 Server 36 项及本机 Next 3 项通过。各套件有重叠。
- 付款单元测试 3 项、[付款接口](../../../server/integration/payment-materials.integration.test.mjs)与[浏览器](../../../server/integration/payment-materials-ui.integration.test.mjs)共 5 项通过，覆盖双 PDF 下载、换账号与撤权。另用独立 Chrome、临时 PostgreSQL 和离线工具样例，分别从付款资料及收票对账入口进入，确认地址收为登录页、刷新后提交表单并返回各自目标。未使用真实业务数据，未部署。

## 2027-01-03 · 同步 #372 后的主线

按[同一授权](https://github.com/clearisok/zhixu-erp/issues/366#issuecomment-8309961956)将 [main](https://github.com/clearisok/zhixu-erp/commit/d957991a4d8c2199ec66bde798d61ec537def6cf) 同步至干净的原修复分支 `d19e510c16ebfae209cc3164f22033e7a952508e`。5 处冲突仅涉及接力、当前状态、索引、决策日志与发布清单。[归档](../completed/2027-01-03-366-after-372/)保留两侧原文。D366 和 D371 均保留。演练脚本与对应 CI 沿用主线，不执行正式演练、清理、部署或主线合并。

同步提交 `e77c4334ad5c984acc0fc613c33f4a44f2aa2897` 保留两个父提交。逐项比较 Git 对象，主线 11 个非文档文件和本分支 29 个非文档文件分别与原提交相同。前一轮 [#369 提交](https://github.com/clearisok/zhixu-erp/commit/d19e510c16ebfae209cc3164f22033e7a952508e) 的三项 CI 全部通过。

本轮重跑类型、Lint、默认及服务端构建、全量 1,174 项、发布基线检查及 192 项配套测试，全部通过。复测上轮各端浏览器、认证、报价导出、物料及付款用例，含两个工具入口登录回跳和双 PDF 检查，均通过。新增主线演练测试本机 18 项通过，依赖 Linux procfs 的 1 项由 CI 验证。全部为隔离样例。
