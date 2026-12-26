# #230 C1 v1 · 开工与物料跟进

2026-12-26 上海时间 · [方案和演示](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8083163136) · [Codex 转录用户决定](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8083331127)，来源为本次 WeaveOps 对话。

> 按你的v1方案实施C1阶段，保持现有页面的简洁风格。

## 范围

从 origin/main 090dcc294763939730a026ea44bfb4a47fb133ec 创建干净独立分支 feat/230-c1-start-follow。#244 合入后，逐路径检查本阶段文件无交集，直接快进到 88c4dec6efb6e1f364c8f106a5f4f80c87c01bf2。保留原工作树及未跟踪的 AINUOKE_DATA_REQUESTS.md。只接入现有跟进抽屉、物料事件和批次只读详情，沿用原表列和整批登记。见 [D230-C1](../../DECISION_LOG.md)、[使用路径](../../features/NEXT_DESK.md)。

## 工程检查点

基于现有来源、采购、到厂和排单读取，新增分组、按分配核对关联、同日累计及只读正式排单。模型与隔离 PostgreSQL 的 HTTP 测试已覆盖按色查询、跨组范围、状态及版本更改、分页和单行预览。界面验证、发布守卫及远端证据按实际结果补记。无真实采集或业务写入。

## 第一轮复核

9aebc1dbc278f5b91ef2be2e34f0318d40371e75 已由仓库交付脚本核对远端精确 HEAD。Next 生产模式前后端构建、类型、ESLint 和隔离 C1 HTTP 4 项与桌面、触屏浏览器 1 项通过。原变更回归使用第三个按钮定位，新增分组后误入按开工，改为在原抽屉按名称定位，保留未读及权限断言。第二轮补测同一物料和排单往返时的逐次请求、焦点和版本核验。过期快照进入到厂明细暂停判断，合并行内动作，去掉重复颜色与覆盖日期。

## 第二轮复核

[2d950212a7b2231af7ba1062f71204b8c4e0cb84](https://github.com/clearisok/zhixu-erp/commit/2d950212a7b2231af7ba1062f71204b8c4e0cb84) [已核对远端](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8083557224)。同料到厂明细、正式排单、返回明细依次产生 1、2、3 次累计 C1 查询，均核对同一需求键并恢复焦点。C1 HTTP 和浏览器共 5 项、8 组相关集成 15 项通过，含 B 变更、备注、已读及 A、订单组、字段组、批次、物料追踪。全仓 1108 项、5 组模型 39 项、类型、lint、默认和 Next 构建通过。补充从 #244 关联物料进入和过期到厂明细的场景，使用原弹窗和按钮，隐藏下层核对表和摘要，返回恢复。

以合成数据运行纯模型，720 份合同，每份 25 条同品名物料，每条两份分配，合计 18000 条物料、36000 份分配。使用同一预投影输入，预热一次后各取 5 次中位数，按物料 177 ms（1 组），按开工 211 ms（720 组，首页返回 15 组）。计时不含数据库、V5 投影、网络和渲染，分组基数不同，仅作为本机规模检查。列表复用批量排单索引，单独打开排单才查询订单详情。

## 交付验证 · 2026-12-26 上海时间

最终代码 [cfa83ea24ce48543735491f5e7cd96cf3843f386](https://github.com/clearisok/zhixu-erp/commit/cfa83ea24ce48543735491f5e7cd96cf3843f386) 已核对远端。弹窗内继续复用织序按钮、同一层的滚动区域和返回焦点，收起上层表格及摘要。业务路径为 /materials → 跟进 → 按开工，或 /transit → 票号或关联物料 → 关联物料与开工。正式进入跟进仍默认为按供应商。

| 验证范围 | 结果 |
| --- | --- |
| 本机 macOS arm64，Node 24.24.0，npm 11.6.2 | npm run typecheck、npm run lint、npm run build、sh ops/junto-next/build.sh 均通过。系统内置 Node 受原生模块签名限制，使用本机已有同版本独立 Node。构建仍有大分块提示。 |
| npm test、node --import tsx --test server/integration/{follow-up,follow-page,direct-freight,next-tracking-index,start-follow}.test.mjs | 2d950212 上分别 1108、39 项通过。此后仅调整只读详情样式、弹窗滚动定位、集成用例和记录。 |
| 使用隔离 PostgreSQL、Chrome、合成采集数据，node --import tsx --test --test-concurrency=1 server/integration/next-start-follow.integration.test.mjs | cfa83ea2 上 5 项通过。覆盖跨合同同票、空组及单合同、同日分批、补登记和改期、权限撤销、分页、过期、按行预览及复制。浏览器使用 1440 键盘和 390、320 像素触控模拟，验证焦点、Esc、切换账号、从两个出运入口反查及过期到厂明细。 |
| 上述隔离执行器运行 server/integration/{next-follow-up,next-material-changes,next-group-scope,direct-freight-ui,next-tracking,next-field-groups,next-personal-groups,next-material-trial-ui}.integration.test.mjs | 2d950212 上 15 项通过。在 cfa83ea2 追加复测 direct-freight-ui、next-follow-up、next-material-changes 共 5 项通过。 |
| 发布基线 | 以 88c4dec6efb6e1f364c8f106a5f4f80c87c01bf2 为基线。npm run check:release-baseline -- --base-sha 88c4dec6efb6e1f364c8f106a5f4f80c87c01bf2 通过，核对 13 页、68 项能力。npm run test:release-baseline 192 项通过。[V2 清单](../../release/ui-changes/issue230-c1-start-follow.json) 精确列明 10 个 UI 文件。D230-C1 追加证据绑定 9aebc1db，未改历史证据或截图。 |

隔离浏览器截图 25 张和 SHA256SUMS 随对话提供，目录为 issue230-c1/工程验收/cfa83ea2。可通过 WEAVEOPS_DRILL_EVIDENCE=1 重建。临时日志在本机 /private/tmp/woc1.w0jv8w1O，主要文件为 test4、model、reg2、type5、lint5、next3、build3、c1final、reg3、rb3、guard3。分支、最终文档提交、PR 与验收状态回链 [#230](https://github.com/clearisok/zhixu-erp/issues/230)。未在真实账号、设备、业务数据或线上环境验收。

## 回退

无新增数据库结构或持久化。撤回 C1 前后端配对版本，保留订单组、确认、到厂、历史及备注。保留 #244 的四列核对和现有权限。未授权合并、部署或人工业务验收。
