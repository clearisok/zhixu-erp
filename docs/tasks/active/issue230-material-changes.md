# #230 B · 物料变更与跟进

2026-12-25 · [v2](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8054198923) · [用户批准与独立权限](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8056413486)

> 按你的v2方案实施B阶段，物控经理和跟单经理都可以写备注，单独开放备注权限，保持现有页面的简洁风格。

基线为已拉取的 origin/main 03c8d6c7837263493ac75c5a12eb166724d8cc61。独立分支 feat/230-material-changes 起始干净。原工作树 feat/quote-workspace-requests 的 docs/AINUOKE_DATA_REQUESTS.md 未纳入。

## B1 · 连续发布与最小凭证

单采集进程在重试循环外登记轮次。写入内容校验后移动原指针。旧读取者仍能读同一压缩文件。应用从已验证的最新发布沿前序引用回溯，按原目录校验时间复核合同，绝不把历史目录重发到 ERP。应用异步回放，事务内一并追加事件和推进压缩基准。离线积压期间仍可使用 A。进程退出、中间损坏、非连续或相隔超过 60 分钟，下一可验证版本只建基准。没有按文件时间或个人筛选推断缺行。五种来源明细分别去重。单位或数量不可比不计算，V5 决定独立记账。

隔离 PG 的迁移激活 8 项、直采目录 1 项、存储/跟踪/直采与回放 25 项通过。覆盖 0074 升级、事务失败后重试、离线三版、断档、指针重放、冲突及换归属。未接真实来源或业务库。应用回退时优先使用 WEAVEOPS_DISABLE_MATERIAL_CHANGES=1，保留 0075 与发布文件，避免旧版迁移校验不兼容。发布前需另行授权并验证配对备份、磁盘余量、受限 ACL、恢复及真实角色。

## B2 · 账号、范围、凭证与内部记录

B1 已核实远端 915f77727962f68ea6437a811f62fed9c362d1d5。B2 复用账号、同源、正式订单归属和个人组校验。服务端校验精确事件集合和本页签名，重启后旧页须刷新。翻页版本变化返回 409，绝不对不可见或新到的记录代签。列表按上海日归并，凭证从原事件读取。备注按当前来源与申购明细集合绑定，丢失明细的历史记录可通过凭证查看。命令按账号与请求号去重。

55 项合成用例通过，包括经理独立追加、编辑权不隐含备注权、双会话回执、撤权、跨日、跨页、同页后来消息、失效组、V5 和 A 回归。15,000 个合成分组仅验证归并逻辑，不代表真实实例响应时间。见 server/integration/material-changes.integration.test.mjs。

## B3 · 跟进抽屉

B2 已核实远端 ec585abb8c59fa608ba0774f28dec7937756cdbe。A 仍按供应商打开，历史权可见「变更」与对应物料的内部备注。仅有历史权的人员可阅读。今日变化包含已读，逐行或确认本页才标记。返回保留原位置和焦点。引用原事件的时间、单号及数量。开发候选通过类型检查，浏览器及完整验证待下一个检查点。

### B3 复查

GitHub 已核实 a5011de3e3a92b49a2eda5029becd6c698c857e8。隔离浏览器复核发现窄屏会继承旧布局对 time 的隐藏规则，在变更明细局部恢复并增加可见性断言。首轮界面验证按实际合同选择备注行，同一账号第二个设备先核实仅剩一条未读，再打开今日变化。旧页面与团队授权专项 23 项，订单归属与 RBAC 专项 38 项通过。0074 合成旧库升级后仅指定三种角色获新权限。增加 quote_trial 限制写入验证，禁止修改原历史。生产切换需应用和物料进程使用同一新候选，停用开关同步到二者。

## 工程验收 · 2026-12-25

源提交 dd3ee4d5a06dade4e41df17dd20b4ca5086a56cd 已核实远端。Node 24、隔离 PostgreSQL 16、本机 Chrome 独立临时配置。订单、人员、直采轮次均为合成数据。

| 范围 | 结果 |
| --- | --- |
| 类型、lint、默认构建、Next 会话构建及服务端构建 | 通过。首次类型检查与构建同时读取 dist 时文件被重建，改为串行复核通过。 |
| npm test | 1,108 项通过 |
| 发布基线 | 核实 main 03c8d6c7837263493ac75c5a12eb166724d8cc61，5 个 UI 文件、13 个页面和 68 项能力。首次索引仍引用旧基线，前向更新后检查及 192 项回归通过。保留旧决策证据与截图。 |
| 专项 | 18 个测试文件共 144 项通过。新增 [回放](../../../server/integration/material-changes-replay.integration.test.mjs)、[读写、角色与 ACL](../../../server/integration/material-changes.integration.test.mjs)。包含升级、目录、V5、跟进、个人偏好、订单归属、团队角色和现有存储。 |
| Next 页面 | [物料变更](../../../server/integration/next-material-changes.integration.test.mjs)、[A 跟进](../../../server/integration/next-follow-up.integration.test.mjs)、[订单组](../../../server/integration/next-personal-groups.integration.test.mjs)、[字段组](../../../server/integration/next-field-groups.integration.test.mjs) 共 6 项通过。 |
| 运行边界 | 检查 Compose YAML 与双服务停用开关。当前机器没有 Docker，未运行容器编排。未演练真实数据量、硬件断电、物理手机、真实岗位或真实部署。 |

在干净工作树运行 sh ops/junto-next/build.sh，按既有测试环境配置隔离 PG、Chrome 及 WEAVEOPS_DRILL_EVIDENCE=1。用 node --import tsx --test server/integration/next-material-changes.integration.test.mjs 可复核 1440、390 和 320 像素键盘与触屏交互。

1. 进入物料详情的跟进，默认按供应商，切换变更与今日变化。确认同一入库明细 100 → 80 → 100 米，净变 0 仍提示回退后恢复。另一个合同缺行，未记成零。
2. 展开并查看 09:05 的凭证，核对当时的 80 米。返回原按钮，核对 10:28 的恢复记录。手机也显示两个时间。
3. 写备注，同合同 A 行与另一经理可读，供应商预览无备注。只有历史与需求编辑权的用户可读，不能追加。
4. 仅异常下确认本页 3 条，另一次登录只剩 1 条未读，今日仍有已读项。中断显示最后记录。首轮只建基准，关闭功能后原跟进仍可用。

上线前另行授权。确认快照和发布文件配对、磁盘预算、应用及物料进程的实际 revision、运行角色权限。0075 不回填历史，不把旧版可执行文件当作兼容新迁移的回退包。真实岗位与业务结论由用户验收，保留 #230。

### PR #246 · 后续权限目录回归

首轮 [来源集成检查](https://github.com/clearisok/zhixu-erp/actions/runs/51731117617/job/159920144992) 揭示本地开发身份测试仍要求 67 个权限。0075 后目录为 68。空库迁移结束、启动同步前，由 0024 与 0075 预登记的技术键恰好是 style_progress.settings.edit 和 style_progress.note.append。现精确核对这两个键与全部其他表的原有白名单。没有增加业务种子或改动权限实现。

本地单机开发身份仍能枚举完整技术目录。新增测试同时启用物料路由，验证无 Server 会话时变更、已读、备注查询和写入在接触来源前均拒绝，未产生备注。两个测试文件在隔离 PG 共 11 项通过。以 [PR #246](https://github.com/clearisok/zhixu-erp/pull/246) 最新提交的 CI 状态为准。

### PR #246 · 同步 #229 后的主线

2026-12-25 14:33（上海时间）· [Codex 转录用户决定](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8058546966)，来自本次 WeaveOps 对话。

> 授权同步主线，解决三份文档冲突，保留双方记录，复核发布基线后更新PR #246。

从干净的 feat/230-material-changes `2d720c85a2bf6731df22ae14eb6ec1d98582771a` 同步已核实的 origin/main `f7fc9b39469cbceeae0977275200f2346f07fc95`。[双方原始记录](../completed/2026-12-25-before-246-sync.md)保留 #229 的发布和验收事实、#230 的独立权限与工程验证。项目索引沿用完整主线并保留 B 入口。原始 D230-B 决策与截图保持不变，发布清单在双亲提交上追加同一文档的证据。新结果见 [PR #246](https://github.com/clearisok/zhixu-erp/pull/246)。此次不含业务代码、合入主线或部署。

[同步提交 99f90120](https://github.com/clearisok/zhixu-erp/commit/99f90120c24eb60e6697363705678b9784c1abcb) 的两个父提交分别是 2d720c85 与 f7fc9b39。已核对主线正文、索引、归档链接及原有 768 条证据。D230-B 原文和哈希未变，新增证据指向该同步提交。相较 2d720c85，差异全部位于 docs 下。

基于 f7fc9b39469cbceeae0977275200f2346f07fc95 的发布检查通过，覆盖 13 个页面、68 项能力和 5 个界面文件。发布基线回归 192 项和 npm test 1,108 项全部通过。原基线上的 CI 结果单独保留，新提交由 GitHub 重新验证。
