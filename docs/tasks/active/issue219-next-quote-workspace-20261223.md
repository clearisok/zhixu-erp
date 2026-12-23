# Next 报价中心与页头 · #219

2026-12-23 北京时间，Codex 转录用户决定。[方案 v1](https://github.com/clearisok/zhixu-erp/issues/219) 与 [16:02 批准](https://github.com/clearisok/zhixu-erp/issues/219#issuecomment-7984788255) 原话「批准 v1，归档只影响我本人，物料来源在标题右边」。V3 页头采用 A 版。所有 Next 页级切换在标题之后，页级操作右对齐，局部操作保留上下文。报价中心依次为标题、方案工作台与明细表切换，右侧为设置、更多、款式报价对比、新建报价。默认视图由本人设置。已确认行显示确认金额，速览增加单件成本。物料页隐藏起始日文字，不更改过滤。

合并与上线不在范围。新分支 feat/219-next-quote-workspace 从已 fetch 的 origin/main ed3537f2bb9d7d8384eb9672634cf8ebf2e0132c 开始，核对 [#216](https://github.com/clearisok/zhixu-erp/pull/216) 的 13 次提交、46 个文件、祖先关系及精确远端，快进承接已在线的 Next 改动及记录。第一阶段起点 41d3e85b0758a6b27c2ff344150a708743b63d6a，工作树干净。原工作目录中已有的 docs/AINUOKE_DATA_REQUESTS.md 保留，SHA-256 为 78d79f1bf20355cee87f9a1be065ce4157a0d8183c88f738696030c12ac079fc。

## U1 单位核实

[补充方案](https://github.com/clearisok/zhixu-erp/issues/214#issuecomment-7984711974) 的[用户决定](https://github.com/clearisok/zhixu-erp/issues/214#issuecomment-7984788776)为「批准 U1，先试查，有可靠依据再开发回退」。仅用 Next 的独立只读客户端，以 15:58:18 存档核实原 25 份身份一致，排除一份空报表。先试 1 份，26 个需求 ID 都对应，4 条无采购的需求也缺单位。再核 24 份，完整分页和归属检查，补查及主表合计 44 个请求。没有修改调度、站点、历史、来源或 Cargo-GPS。

- 6087050 共 1113 行，按合同、工厂款号、需求明细 ID、类型、编码、品名、颜色、规格、供料及数量核实。686 条中 549 条内容吻合且有一致单位，117 条内容吻合但无单位，20 条内容不同。缺采购单位的 119 条中，117 条也缺需求单位、2 条内容不同。可补 0 条，未启用额外常驻采集、回退或跨环节计算。
- 入库单位待核的 66 条辅料中，63 条能核实与采购相同的需求单位，但它不能证明独立入库的计量单位。复核 6086354 与 6087051，16 条双方规格空白，9 条规格和颜色都空白，19 条规格空白且颜色不同，12 条规格及颜色不一致，7 条颜色空白且规格不一致，3 条颜色不同。继续遵守 D190、D217，不把缺失或冲突视为匹配。

## 开发验证

1. 第一阶段 [1013769b](https://github.com/clearisok/zhixu-erp/commit/1013769b001aadd2ef0525eaf80b79654099ff57) 远端一致。增加个人归档事件、Next 范围统计、按权限取价与成本。双账号验证归档、恢复、幂等、冲突、权限和共享报价不变。
2. 第二阶段从上述完整提交开始，工作树干净。共用页头由页面持有回调，切换页面卸载旧操作。跟单台、订单流程、报价、订单、物料和出运来源、生产排单、订单工作台和设置页复用。页级切换在标题后方，操作靠右。明细字段、执行阶段、下单批次等局部控制留在原区块。小屏分行，对比移至更多。报价归档按账号与报价记录，设置按账号与浏览器记录。返回时只采用白名单里的当前工作台或明细、归档范围。
3. 在隔离 PostgreSQL 与合成数据上完成 49 项报价专项。包含 26 份跨页、订单与附件和确认记录前后比对、多方案、多币及缺汇率。浏览器开发构建通过报价、物料、导航检查。手机顶栏根据用户批准对照改为标题及操作同排、视图下一行，验证相对位置、可见性及高度，桌面原单行上限不变。类型、lint、常规构建、Server 编译、基线源码守卫和 191 项基线测试通过。常规测试初次发现 Server 入口组件名偏离既有断言，已在源码保留入口名并通过原断言，未改该测试。
4. [#214 试查结论](https://github.com/clearisok/zhixu-erp/issues/214#issuecomment-7985180357)已回链。不改变 U1 边界。开发期间没有升级线上数据库、切换服务、发布或改动 Cargo-GPS。后续升级步骤见 [Quote Center](../../features/QUOTE_CENTER.md#next-个人归档--219)。

## 候选验收 · 2026-12-23

第三阶段从 [d38b9fb9d86fb19c0a6dc09d7b01f2e34fa08703](https://github.com/clearisok/zhixu-erp/commit/d38b9fb9d86fb19c0a6dc09d7b01f2e34fa08703) 开始。分支 feat/219-next-quote-workspace 工作树干净，远端核实一致。仅整理审核材料。与 #216 的[单独功能差异](https://github.com/clearisok/zhixu-erp/compare/41d3e85b0758a6b27c2ff344150a708743b63d6a...d38b9fb9d86fb19c0a6dc09d7b01f2e34fa08703)可独立审阅。

- macOS，Node 24.24.0、临时 PostgreSQL 16.15、无头 Chrome 159.0.8154.113。npm run typecheck、npm run lint、npm run build 通过。npm test 修正入口名后 1098 项全过。npm run check:release-baseline -- --base-sha ed3537f2bb9d7d8384eb9672634cf8ebf2e0132c 以及 npm run test:release-baseline 通过，后者 191 项。D218 以 1013769b 的 Git blob 前向补充，未覆盖历史证据。
- 报价专项选用 node --import tsx --test --test-concurrency=1 运行 next-quote-filing、list-preferences、quote-business-list、quote-confirmation、quote-list-image、quote-cost-security、quote-workspace 和 quote-api，49 项通过。曾因断言读取测试库错误表、键盘测试未先聚焦而失败，已核对确认快照和焦点后重测。
- 干净提交执行 sh ops/junto-next/build.sh，检查 Next 发行标记与 Server 编译。设置 WEAVEOPS_TEST_JUNTO=1 和 WEAVEOPS_DRILL_EVIDENCE=1 后运行 `node --import tsx --test --test-concurrency=1 tests/next-*.test.mjs server/integration/{next-quote-filing,next-quote-workspace-ui,next-material-trial-ui,next-module-navigation-ui,next-cross-scope-ui,next-source-boundaries-ui,next-help-ui,next-finance-scope-ui,next-mobile-reconciliation-ui,next-order-toolbar-ui,next-contract-scope-ui,next-fulfillment,next-prelaunch,next-fulfillment-ui,gps-ui,gps}.integration.test.mjs server/integration/gps-model.test.mjs`。共 68 项通过，无失败或跳过。各套件有重叠。含两个账号权限、切换视图、键盘修改设置、归档与恢复、详情返回、移动更多菜单、来源切换、旧链接和合成库备份恢复。检查日志仅在本机临时测试目录，分别为 qStage2、qRegularBuild、qfull2、qguard2、qApis2 和 qJoint 的 .log 文件。
- 实际 Next 页面，使用独立演练账号与合成数据。桌面和手机截图均源于 d38b9fb9 的浏览器结果，未发布用户业务截图。[报价中心](evidence/issue219-next-20261223/quote-1440.png) · [设置](evidence/issue219-next-20261223/settings-1440.png) · [窄屏报价](evidence/issue219-next-20261223/quote-390.png) · [物料追踪](evidence/issue219-next-20261223/material-live-1440.png) · [窄屏物料](evidence/issue219-next-20261223/material-live-390.png)。候选未上线，真实站点没有本次改版。尚未人工业务签收，未修改 Project 字段或自动化。
