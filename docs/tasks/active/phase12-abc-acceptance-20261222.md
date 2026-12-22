# 第十二阶段 · #203 方案 v1 A、B、C 批上线前整体验收

2026-12-22 · [方案与验收标准](https://github.com/clearisok/zhixu-erp/issues/203) · [Codex 转录用户决定](https://github.com/clearisok/zhixu-erp/issues/203#issuecomment-7942628501)

> 按照你的规划，继续第十二阶段，对 #203 方案 v1 的 A、B、C 三批优化进行上线前整体验收，保留所有现有数据和开发成果，暂不部署，也不恢复自动同步。

**范围。** chore/phase12-abc-prelaunch 从已核实的 main `d8e7cd9908b7deed60f0152953153654a8833f18` 建立，初始工作树干净。验收对象为 [#205](https://github.com/clearisok/zhixu-erp/pull/205)、[#206](https://github.com/clearisok/zhixu-erp/pull/206)、[#207](https://github.com/clearisok/zhixu-erp/pull/207) 合并后的同一个 Junto 构建。与运行版本分开。保留原工作树的 docs/AINUOKE_DATA_REQUESTS.md。仅修改测试、验收及交付记录。

## 结论

12 项在受控范围内均通过工程核对，未发现需要阻止本次代码评审的新问题。未验证在用站点、当期业务数据、实际岗位签收和实体读屏。以下只证明合并版在测试环境的表现。详见[历史签收清单](phase7-prelaunch-20261221.md#另列待签收项)和[原站边界](junto-next-20261222.md)。

| 编号 · 批次 | 项目 | 实测 | 口径与限制 |
| --- | --- | --- | --- |
| 01 · A | 合同切换与返回 | 从 670 选择 222，通过侧栏和履约路径进入采购，刷新后只见卡其布一行。取消筛选才回到三行。第 51 单分页受阻时仍保留指定合同，缺明细时不回退首单。 | 桌面与手机均验证切换、刷新和返回。 |
| 02 · A | 采购保存与重复提示 | 新增 120 米后由回执 ID 定位。模拟服务端已保存而响应丢失，同一请求重试仍为一笔。再次录入相同内容出现提示，明确分批后共 240 米。列表不全或无权限时不能给出查重结论。 | 提醒仅比较已读台账，不提供多设备并发去重。 |
| 03 · A | 本站与 GPS 物流风险 | NB-26080 显示洗唛与拉链各 50 未到。另设一张两合同共享的 GPS 发票，验证双来源同时逾期和仅 GPS 逾期。按合同核对同票明细，未关联和读取失败分别提示。 | 快照日与本站业务日分别取证。 |
| 04 · A | 排单日期和权限 | 本站演练订单于 12 月 24 日上线，缝线预计晚 3 天。GPS 按 6 月 5 日快照显示 6 月 10 日上线。无查看权限、读取失败和暂无窗口均保留独立提示。 | 日期来自本次合成数据，未改线上排单。 |
| 05 · B | 报价试算与毛利 | 基础价 30 元，按确认价 29 元和方案 100 件试算为 −104.20 元。模拟价 32 元后为 195.80 元，还原恢复原值。零价、无确认价、成本无权和历史版本分别检查。 | 未回写报价、采用记录或调价历史。 |
| 06 · B | 手机物料对账 | 320 与 390 宽度同时读到物料名称与风险，棉氨汗布尚差 200 米，缝线预计晚 3 天。键盘和模拟触摸展开，核对已发、到厂、未到 100、60、40 套，关闭后焦点回到原行。 | Chrome 无障碍树已检查。实体手机和实际读屏待确认。 |
| 07 · B | 单笔核算与年度关账 | 全部订单范围不预选首单。670 成交额 2,900 元，追加模拟成本 50 元后为 −154.20 元。切换 222 清空前单试算。外币、金额缺失和同方案跨修订时不沿用旧合计。 | 年度区保持全公司口径。 |
| 08 · B | 订单中心与缩放 | 验证七种窗口宽度、常规和等效缩放，另以 Chrome 原生 125% 页面缩放复核。结果数与可见控件交集为零。缩窄后焦点转到筛选，排序和搜索条件保留，末页显示第 51 条。 | 紧凑导航没有可切换的侧栏。 |
| 09 · C | 物流搜索与出运分配 | 按发票、合同和物料分别搜索，结果按合同显示。键盘回车定位 INV-2 对应的 8 米，查看批次后返回仍聚焦。撤权后重新核验时清除命中。 | 依赖下一次请求或重新获得焦点，无后台权限推送。 |
| 10 · C | 两种版本的帮助入口 | Junto 登录页和桌面、手机侧栏都指向网页版导读。页签只显示模块名称和产品名。独立构建本机 Next 复核原 46 节手册。 | 本机手册文件和历史截图保留。 |
| 11 · C | 同步记录与状态 | 0、1、25、26 条、筛选、翻页、权限撤回、503 与重新读取均通过。空列表无倒置区间。副本时间、GPS 时间和最后成功提交分列。无控制记录显示当前状态无法确认。 | 页面只请求审计 GET。启用、暂停、停用为隔离响应，未核验生产开关。 |
| 12 · A | 切单可靠性 | 1440、390 两种视口各快速往返 20 轮。等待条件同时核对表头与明细，验证加载中不显示旧行。故意错配前单响应时拒绝展示，重读后恢复正确数据。 | 错配画面为 0。配图展示正常结果，时序由自动断言核对。 |

## 跨模块连续操作

真实 Chrome 连续操作临时数据库的跟单演练订单。在测试库为合成财务角色补充物料查看权限，不授予采购写权限，其他岗位边界独立复测。

1. 从本站来源的 DEMO-670 单笔毛利 −104.20 元开始，追加模拟成本 50 元显示 −154.20 元。
2. 同一会话搜索 INV-2，命中 DEMO-222。刷新后仍定位卡其布的历史分配，保留「历史已记，日期未录」。
3. 关闭明细，经导航进入采购协同，只显示 222 的 1 行。进入经营核算提示尚未采用成交版本，不显示 670 金额。浏览器后退、再次进入，范围不变。
4. 明确切回 670 后显示 −104.20 元。把 670 的有效分配 ID 拼到 222 物料链接时拒绝定位，抽屉不显示错误合同的分配。

[跨批浏览器测试](../../../server/integration/next-cross-scope-ui.integration.test.mjs) 在 1440、390 宽度通过。前后对比报价、订单、台账、关账和同步相关的 64 张业务表行数及摘要一致，GPS 测试快照未改变。范围限测试夹具，不涉及线上库或用户真实记录。

## 关键反例与浏览器缩放

- [双来源及权限](../../../server/integration/next-source-boundaries-ui.integration.test.mjs) 在隔离快照将两合同的一票改为 INV-SHARED，保留独立行和另外一条待复核记录。670 同时有本站、GPS 逾期，222 仅 GPS 逾期。按提醒进入各自归属，670 展示拉链，222 展示卡其布。打开本站只看 NB-26080。未关联的 992 和阻断 GPS 请求分别提示未匹配与读取失败。重试后仍是 GPS 的 6 月 10 日排单。测试初稿误选只有报价的 PT-042，核对种子后改用实际有订单且未匹配的 DEMO-992，无需补造业务记录。
- 同一组检查阻断第 51 单所在页。在合同详情保留 GPS 两行，不能新增或显示查重结论。补读成功后买手恢复新增能力。跟单只读，缺少物料查看权限的财务岗位不能打开采购工作区，也不请求 GPS。前后手工台账相同。
- [原生缩放](../../../server/integration/next-native-zoom-ui.integration.test.mjs) 只在临时 Chrome 用户目录预置页面缩放。以窗口宽度、布局宽度、设备像素比 1.25 和视觉视口比例 1 共同验证。测量七种窗口宽度，响应式紧凑模式无展开开关。1440 下检查侧栏展开与收起。另保留[常规及等效缩放测量](../../../server/integration/next-order-toolbar-ui.integration.test.mjs)的排序、搜索、翻页与焦点断言。两类测量分开报告。

## 构建与回归

macOS · Node 24.24.0 · Chrome 159.0.8154.113 · PostgreSQL 16.2 客户端。沿用锁文件依赖。主分支干净工作树执行 `/bin/sh ops/junto-next/build.sh`，构建客户端、服务端并核对 buildId 和源 SHA，未执行发布命令。buildId 为 weaveops-next-junto-v5，gitCommit 为 d8e7cd99。存在超过 500 kB 的分块提示，ExcelJS 约 908 KiB。不是线上性能测量。测试提交 bb60f782 和 f05012b3 复用这一份未改动的构建，未重写历史截图。

| 范围 | 结果与证据 |
| --- | --- |
| 类型、lint、构建 | 通过。新增验收用例后再次 typecheck 和 lint 通过 |
| 默认测试 | 1097/1097 |
| Next 联合 | 58 项基线加 4 项新用例，共 62/62。含四岗位、收发、时点恢复、切单及 51 单的后页故障 |
| 业务专项 | 77/77，含共享批次对账、七角色、金额权限、成交来源、跨修订调价、冻结历史、年度关账、审计导出与失权 |
| Junto 与迁移证据 | 9/9，含域名、会话、版本和迁移凭据结构检查。仅隔离测试 |
| 本机版 | 同一 main 源码单独构建 weaveops-next-v5，入口与原 46 节手册 1/1 |
| 发布基线 | 以本次 main 完整 SHA 运行。13 页、68 项能力通过，UI 改动 0 个文件，发布回归 191/191。该验收分支不修改受保护的历史证据 |

各套件有交集，不相加。独立测试进程使用项目私有 PostgreSQL 的服务端与客户端、单独临时目录和临时 Chrome 用户目录。以下在已配置 CHROME_PATH、WEAVEOPS_TEST_PG_BIN、WEAVEOPS_TEST_PG_CLIENT_BIN 的隔离环境复核。使用支持花括号展开的 shell。实际验收先在指定 main 构建，再运行本分支新增的浏览器测试。不要在有改动的工作树切换版本。

```sh
npm run typecheck
npm run lint
npm test
npm run check:release-baseline -- --base-sha d8e7cd9908b7deed60f0152953153654a8833f18
npm run test:release-baseline
/bin/sh ops/junto-next/build.sh
WEAVEOPS_TEST_JUNTO=1 WEAVEOPS_DRILL_EVIDENCE=1 WEAVEOPS_DRILL_TIMING=1 node --import tsx --test --test-concurrency=1 tests/next-*.test.mjs server/integration/{next-cross-scope-ui,next-native-zoom-ui,next-source-boundaries-ui,next-help-ui,next-audit-status-ui,next-finance-scope-ui,next-mobile-reconciliation-ui,next-order-toolbar-ui,next-contract-scope-ui,next-fulfillment,next-prelaunch,next-fulfillment-ui,gps-ui,gps}.integration.test.mjs server/integration/gps-model.test.mjs
node --import tsx --test --test-concurrency=1 server/integration/{cargo-reconciliation,commercial-rbac,commercial-read-surfaces,order-commercial-adoption,order-commercial-roles,order-commercial-source,order-sale-adjustment,closing-annual-read,ainuoke-sync-audit}.integration.test.ts
node --import tsx --test server/local-edition/junto.test.ts server/db/migration-evidence.test.ts
```

### 实测记录

- 51 单的订单中心，常规与等效布局 21 组，原生缩放 8 组。窗口为 1024、1100、1180、1240、1280、1366、1440。可见控件与结果数重叠、工具栏水平溢出最大值分别均为 0。390 和 320 的首条物料按钮底边分别在 672 和 693 CSS 像素内，视口高 844。
- 每种路径各 5 次，用 [measureHandoff](../../../server/integration/next-fulfillment-timing.mjs) 计到所选合同及岗位内容可见。以下为本机中位数，单位毫秒。没有据此推断公网容量或响应承诺。

| 岗位 | 直达 | 返回 | 刷新 |
| --- | ---: | ---: | ---: |
| 跟单 | 61 | 20 | 16 |
| 采购 | 56 | 26 | 28 |
| 排单 | 54 | 18 | 17 |
| 财务 | 235 | 182 | 181 |

- [恢复用例](../../../server/integration/next-prelaunch.integration.test.mjs) 在临时库备份并恢复到独立空库。158 张表与 8 个序列一致，5 个附件、5 个引用、199360 字节核验通过，截断归档、非空目标、缺失及损坏附件均被拒绝。到厂 60 套的恢复点保持为 60，源库随后到厂合计 100 套。不涉及真实数据恢复。
- 本机交付目录 WeaveOps-Phase12-Acceptance-20261222 的报告内嵌 57 张精选图，13 个选项包含 12 项和 1 条跨批路径。1440、390 视口分别核对全图加载、放大及关闭。98 张原图已逐一核对，包含 94 张 Junto 和 4 张本机版。仅保留证据摘要入库，不提交运行缓存与私有数据。

| 本地证据 | SHA-256 |
| --- | --- |
| WeaveOps-Phase12.html | 69068463c84b218838df952b8e8856d956121db06aed9372c435f370886cf4bb |
| measurements.json | dd29b7e5cd9aed53e275f15819b6f3eb7850bb9db6f51071593c555da873f7a1 |
| screenshots.sha256 | d2ce24eb6ac24f9d67c40f28eeac074616493864afa396544242789ea5144731 |

## 兼容性与发布边界

- 相对上次部署记录 9878ac13f21b6dba1d15adae23ffb76afd1d23ec，比对 database、server/db、server/local-edition、授权代码、脚本、运维、工作流及依赖锁文件无差异。服务端运行代码仅 [GPS 投影](../../../server/cargo/gps-view.ts) 和 [审计 GET](../../../server/ainuoke-source/audit-routes.ts) 新增授权后的可选字段。无需本轮业务迁移、历史数据去重或回填。仍需在获批上线前核实目标实际版本和账本。
- 只在批准后执行应用切换。若发生错单、越权、金额错算或重复写入，应停止相关操作，先保留现场和新业务数据，按受控流程回退应用版本。不得覆盖当前库、清空任务、恢复旧副本或以回滚业务数据替代应用回退。
- 待签收包括跟单采购、仓库排单、报价财务、权限负责人和运维。当期脱敏样本、实名岗位权限、实体终端与读屏、目标数据库和附件最新配对备份、独立异机恢复需另行核验。保留原站与新站独立写入边界。未部署，未核验线上开关，未启动真实采集或恢复自动同步。签收与发布决定继续回链 [#203](https://github.com/clearisok/zhixu-erp/issues/203)。
