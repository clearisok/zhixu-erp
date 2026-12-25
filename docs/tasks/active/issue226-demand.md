# Next 物料追踪 V5 · Refs #226

## 授权与基线

2026-12-24 20:39 上海时间。[Codex 转录用户决定](https://github.com/clearisok/zhixu-erp/issues/226#issuecomment-8033475409)，来自本次会话，实单标识已脱敏。

> 按你这套方案实施，［指定完整款号］两个颜色都按采购数量作为最终需求，其他的由系统预判，人工确认后长期保留，但是，如果出现了新的需求，则允许用户更新最新的需求数量

用户批准以一列需求、依据选择、版本更新、同料联动、待确认筛选和物料设置替换 [V4](issue226-next.md) 相应交互。此处记录开发阶段授权。后续合并和上线另有[发布授权](#v5-部署核对)。[前次规则试算](https://github.com/clearisok/zhixu-erp/issues/226#issuecomment-8029575768)和[跨色复核](https://github.com/clearisok/zhixu-erp/issues/226#issuecomment-8033019136)保留原始统计范围。

任务分支 feat/226-effective-demand 从已核实的 origin/main 143e1c96a5da268cd12363daf880fdd8382be89e 创建，起始工作树干净。原工作区已有未跟踪的 docs/AINUOKE_DATA_REQUESTS.md，未带入任务树。

## 使用与验收

- [物料列表与事件](../../features/NEXT_DESK.md)保留原核对，来源继续使用已获授权的直采快照。所有变更只写织序。历史采购确认以完整来源物料摘要和当时依据摘要作为第零版，只有指定两种颜色匹配。可撤销和更新，新增记录不额外追认。原始业务快照、截图和账号信息不入库。
- 点击需求可看申购日期、明细号、部位、备注和单位。确认时由服务器按所选记录重算。单选可按一次申购处理，合计勾选项可包含真实追加，按采购数量仅适用于有同单位采购明细的行。跨色预选必须是同合同、完整款、物料、部位、单位、规格、日期时间、备注和适用范围均吻合的唯一厂供记录。其他面料只能逐项勾选。
- 已确认值跨用户、刷新和普通入出库长期保留。新增、撤销、调整申购或所选采购依据变化时保留原值，列入待确认，不输出确定差额。再次选择后保存新版本，撤销只追加版本。并发或任意关联行过期均整批回滚。
- 权限为订单查看和款式进度读取，确认另需 style_progress.edit，团队换算需同时有 style_progress.edit 与 style_progress.settings.edit。查看历史需 style_progress.view_history。未扩大任何账号的角色授权。筛选与隐藏海外采购在当前视图生效。
- 隔离回放 2026-12-24 16:32:44 上海时间快照，714 份合同、19,275 条申购全部保留。17,916 行中，17,133 行自动预判、2 行历史确认、287 行海外采购默认隐藏。396 行需核对依据，95 行单位不统一，3 行缺少单位。新筛选全量检查疑似重复或修订，范围与旧版 584 行差额为空不同。对两色分别模拟新申购，确认前保留历史数量，确认后使用新记录。该模拟只在内存执行。

## 上线前与回退

评审时的发布方案如下。获部署授权后先取得一致性备份并在隔离副本演练。核对当前迁移账本到 0070 后，以所有者通过现有迁移执行器只前进到 0071，核实重跑零新增。运行实例不得执行 ops/junto-next/initialize.mjs 的新副本初始化。给 quote_trial 两张新表 material_demand_decisions、material_demand_unit_rules 的 SELECT 和 INSERT，保持无 UPDATE、DELETE。核验既有会话、角色、订单归属行锁和有效归属函数权限，使用实际运行角色走通只读、确认、撤销及再次读取。任何一步异常都不切换。

仅切换 Next 应用，不改艾诺科、采集、个人账号服务、原站或 Cargo-GPS。应用回退包须保留 0071、归属引用注册和不可变历史表的核对适配，保留所有新记录。禁止删除表、倒退迁移或覆盖生产业务库。上线结果见下文，人工验收单独记录。

## 隔离工程验证

类型检查、ESLint、服务端编译、默认及 Next 配置构建通过。使用独立 PostgreSQL 16 和 Chrome 的专项组 116 项通过，涵盖已有 0070 非空库升级、不可变历史、最小权限、归属核对、并发、批量回滚、新版本提示、人工更新、单位配置及撤销。浏览器在 1440 和 390 像素检查页面，合成数据检验同批不同色各取本色数量、不同料号不自动勾选、点击采购确认及撤销、新需求更新和历史展示。没有连接生产数据库进行写入。另在一次性本机数据库构造限定的订单归属并回放真实物料快照，使用浏览器核对指定两色需求、差额和明细页，实单截图仅在私有环境保存。

工程版本 bfe98bf2cc3017a22263eb1eaf7dbe50bd9baf9d 已精确核实远端。npm test 1,098 项及 test:release-baseline 191 项通过，后者与全量测试有重叠。以已核实的 main 为基线，发布检查覆盖 5 个 UI 文件，追加 D226-V5 文档证据，保留旧记录。工程验证不替代用户验收。

## V5 部署核对

2026-12-24 上海时间。按[用户发布授权](https://github.com/clearisok/zhixu-erp/issues/226#issuecomment-8033945699)合并 [PR #228](https://github.com/clearisok/zhixu-erp/pull/228)。main 24e2190c860a8686ef065b9d6a421c5fc7166a7d 与部署的应用内容树一致。以下为[当晚发布实测](https://github.com/clearisok/zhixu-erp/issues/226#issuecomment-8034460791)的记录，后续操作前应重新核实现场。

| 服务 | Compose 文件 | 版本变量 | 发布时版本 |
| --- | --- | --- | --- |
| 网页应用 | [compose.yml](../../../ops/junto-next/compose.yml) | `WEAVEOPS_REVISION` | `96565b5be4701260015f91cfa2cea586d3a44c53` |
| 物料采集 | [compose.material.yml](../../../ops/junto-next/compose.material.yml) | `NEXT_MATERIAL_REVISION` | `bb442f276a1613a2d3cd8be112a2e1cdd47c2321` |
| 个人连接 | [compose.personal.yml](../../../ops/junto-next/compose.personal.yml) | `NEXT_PERSONAL_REVISION` | `22a283be004bbc4a73ec775e6070f791c936b810` |

21:08 完成一致性备份。断网恢复、0070 到 0071 升级、重跑零新增、实际运行角色验证及带 V5 记录的兼容回退演练通过。线上前向应用 [0071](../../../database/migrations/0071_material_demand_decisions.sql)，两张新历史表仅授予运行角色查询、插入权限。21:27:23 至 21:27:28 仅切换 Next 网页。物料采集、个人连接和数据库容器启动标识未变。健康检查、公网登录页、前端产物、匿名访问边界及指定两色只读复核通过。未借用员工会话，人工业务验收待确认。

当晚的回退方案仅切换经演练的兼容应用包，保留 0071 账本、[归属预览](../../../server/sales-orders/normalization-preview.ts)、[归属完整核对](../../../server/sales-orders/normalization-full-evidence.ts)所需适配和全部新增记录。原始 V4 包不能直接用于已升级的库。保留[个人连接的密钥、密文和通道](issue221-personal-ainuoke-20261223.md#后续发布与维护)。

上述应用包和回退条件限于 12 月 24 日的 V5 发布。12 月 25 日的[#241 发布记录](https://github.com/clearisok/zhixu-erp/pull/241#issuecomment-8055624099)已涉及 0073 和 0074。后续操作先核对[当前状态](../../CURRENT_STATE.md)及现场迁移记录，不能直接沿用 V5 的回退包。
