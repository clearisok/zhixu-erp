# WeaveOps Next · 飞书 W18–W28

2026-12-26 · [#249 第一批](https://github.com/clearisok/zhixu-erp/issues/249) · [#254 v1](https://github.com/clearisok/zhixu-erp/issues/254) · [本轮决定](https://github.com/clearisok/zhixu-erp/issues/254#issuecomment-8090325918)

## 确认范围

**Codex 转录用户决定**　2026-12-26 17:58 上海时间，本次 Weaveops 会话。用户先将范围收窄到主体 Weaveops、状态为制作中或未完成的行，随后说明

> 我写评语ok的全部确认，给出基于现在main基线的demo，创建PR，暂不部署，我确认后部署

用户批准的 [v1 第一批](https://github.com/clearisok/zhixu-erp/issues/249#issuecomment-8083346320)及 [v1 其余开发](https://github.com/clearisok/zhixu-erp/issues/254)已有逐项实拍。此次从飞书原表读到符合上述范围的 11 行，编号 W18–W28，原状态均为“未完成”，评语逐项为 ok。读取时保留用户的原始状态和评语。确认适用于这 11 项原效果，当前主线整合演示待复核。本次不合并、不部署、不接入真实采集。

沿用 [#250](https://github.com/clearisok/zhixu-erp/pull/250) 的 W19–W22、W28 和 [#257](https://github.com/clearisok/zhixu-erp/pull/257) 中 W18、W23–W27 的实现。它们已包含在本分支的文件差异中，评审时不应把另两份 PR 一起合入。排除 W01–W17、其他分组的独立功能、月度价格及加工记录、独立成本工具。W25 的含余明细与此前仓库对账使用同一实现，只展示其核对值。

## 复核路径

所有动作使用隔离 PostgreSQL 合成样例。浏览器通过原应用、会话和权限访问。可重复修改样例，不读取 DEV 浏览器业务数据。

| 编号 | 操作 | 可见结果 | 实拍 |
|---|---|---|---|
| W18 | 查看登录页、浏览器标签、左侧栏 | Next 共享同一标志，普通版入口保留 | [登录页](evidence/issue254-weaveops-ok/w18-login.png) · [侧栏](evidence/issue254-weaveops-ok/w26-expanded.png) |
| W19 | 报价中心点行正文，再点 DR-992 行末箭头，返回 | 正文切换速览，箭头打开所点款式，返回保留筛选、页码和选款 | [列表速览](evidence/issue254-weaveops-ok/W19-board.png) · [打开详情](evidence/issue254-weaveops-ok/W19-detail.png) |
| W20 | SK-222 选第二行里布，改工价说明并保存 | 保存中保留选中行和位置，重复提交受限，冲突保留草稿 | [保存中](evidence/issue254-weaveops-ok/w20-saving.png) · [保存后](evidence/issue254-weaveops-ok/w20-saved.png) |
| W21 | 查看 SK-222 的经销工价 | 只读 USD/CNY 汇率 6.70 与折合工价 ¥17.41 并列，沿用原公式 | [桌面](evidence/issue254-weaveops-ok/w21-labor.png) · [手机](evidence/issue254-weaveops-ok/w21-labor-mobile.png) |
| W22 | 打开 DR-992 款式图，缩放、平移、切图 | 缩放只影响图片，切图复位，关窗后焦点回到入口 | [适屏](evidence/issue254-weaveops-ok/W22-fit.png) · [放大](evidence/issue254-weaveops-ok/W22-detail.png) · [手机](evidence/issue254-weaveops-ok/W22-mobile.png) |
| W23 | 物料详情打开筛选合计，再查看本款小计 | 4 款共 48 行，单款 12 行，平铺每页 25 行。不同单位与待核行分开 | [筛选合计](evidence/issue254-weaveops-ok/w23-sums.png) · [本款小计](evidence/issue254-weaveops-ok/w23-one-style.png) · [手机](evidence/issue254-weaveops-ok/w23-mobile.png) |
| W24 | 物料详情选入库，打开采购入库差 | 需求 80、采购 85、净入库 83，需求差 +3、采购差 −2。采购单欠余不互抵 | [入库列表](evidence/issue254-weaveops-ok/w25-physical.png) · [采购单明细](evidence/issue254-weaveops-ok/w24-po.png) |
| W25 | 在同一行查看实物入库及其明细 | 净入库 83 与多余仓 1 对应实物 84。需求和采购的正式差额不变 | [含余实物](evidence/issue254-weaveops-ok/w25-physical.png) · [核对明细](evidence/issue254-weaveops-ok/w25-inbound.png) |
| W26 | 点账号尝试退出，再从有未保存报价的页面退出 | 可键盘操作，提醒未保存修改，失败可重试 | [账号菜单](evidence/issue254-weaveops-ok/w26-collapsed.png) · [退出提醒](evidence/issue254-weaveops-ok/w26-dirty.png) · [手机](evidence/issue254-weaveops-ok/w26-drawer.png) |
| W27 | 展开、收起侧栏，切换紧凑宽度 | 组织占位隐藏，品牌、菜单图标与账号保持对齐 | [收起](evidence/issue254-weaveops-ok/w27-collapsed.png) · [展开](evidence/issue254-weaveops-ok/w26-expanded.png) |
| W28 | 物料选择全部 23 列，出运翻页。在 Chrome 125% 下滚到最右和末行 | 表头和分页仍可见。宽度不足时切换卡片。归并成功提示和出运表格同时可见 | [出运批次](evidence/issue254-weaveops-ok/w28-transit-125-1440.png) · [物料宽表](evidence/issue254-weaveops-ok/w28-materials-125-1440-collapsed.png) · [归并后](evidence/issue254-weaveops-ok/w28-merge-receipt.png) |

## 来源与接入

- 起点为干净的 `feat/next-ideas-v1-review`、`52c624310d929b01ed120235c3ab97852abb2b1f`。核实远端 main 后，从 `4a250688645052f2eef119acda226c53dcc667db` 创建干净分支 `feat/next-weaveops-w18-w28`。
- 核对祖先与完整差异。v1 原起点 `88c4dec6efb6e1f364c8f106a5f4f80c87c01bf2`，按顺序取 4faf5c67、4228bf8f、06277829、d1b3eb00 范围内的 40 个实现及测试文件。未接入后续报价和月度分支。出运页在当前主线归并提示下加入分页定位和独立表格区域，保留 #255 的归并、到厂、排序及 #256 的单合同隔离。补充[归并后窗口回归](../../../server/integration/direct-freight-ui.integration.test.mjs)。
- 这 11 项不新增数据库迁移，沿用主线已有约束和权限。保存含新键的个人字段组后须继续使用可识别 23 列的版本。回退前先核对字段组兼容性，保留个人组版本、附件与全部历史。不得用旧版覆盖新组。独立服务和部署前核查沿用[主线记录](../completed/2026-12-26-before-254-weaveops-ok/CURRENT_STATE.md)。

## 工程检查

在 macOS 上使用 Node 24、独立 Chrome 用户目录和临时 PostgreSQL 16。普通构建运行 Next 页面用例时有三处等待超时，后续明确切换 Next 构建后全组通过。Next 仅指定 Server、session、writable、snapshot 与本机演示标识，未设置公网地址。没有降低站点元数据的 HTTPS 校验。手机效果使用触控模拟，未做实体手机、Windows 或线上真实业务验收。

- 接入提交 `18c011551d947584993b5f2e8552e18a8fe177cf` 已完成只推一次和远端 SHA 核验。新文档证据继承主线的 D236-D、D252 记录，不覆盖历史截图。
- 复测阶段从该提交的干净工作树开始。首次 Next 专项 77 项通过。提交后第二次在报价设置切换默认视图的键盘测试遇到一次超时。共享弹窗在下一帧完成初始聚焦，测试现等待关闭按钮获焦，校验原工作台选中后再发送按键和释放事件。保留切换及持久化断言，连续 3 次通过。普通版导航的三处源码断言要求 placement 在前，已核实复用 #257 对应文件中两处属性顺序，相关 12 项通过，未改权限行为。


## 当前主线演示

从第二个干净提交 `a1740ccb9766aed86c0f026455d2ac38f596afb6` 生成 Next 包和本表的 24 张独立 PNG。实拍取自 Chrome 159.0.8154.113、Node 24.24.0 和 PostgreSQL 16.15。W23 本款小计、W24/W25 实物入库列表及 W25 明细从同一版本的演示入口另作复核。W28 归并提示使用主线的合成发票场景。不同条目可共用同一画面。保留历史截图，未把飞书原图、工作簿、运行目录或访问凭据放入仓库。

本机演示由临时进程仅绑定回环地址，5 个款号、4 份合同、每份 12 个物料颜色，独立会话和临时 PostgreSQL。点条目可看实拍，通过按钮进入应用的原始页面。演示入口与样例身份不进入产品构建。上传的评审图片可独立查看。本机运行时的端口和样例有效期不作为发布配置。

| 检查 | 本机结果 |
|---|---|
| TypeScript、ESLint、普通版前端、Server 和 Next 前端构建 | 均通过 |
| npm test | 1,112 / 1,112，通过 |
| Next 专项 | 77 / 77，通过。包含图片手势、会话隔离、归并到厂、物料投影及跟进排序 |
| 实机浏览器 | 逐项切换 11 项及 26 个画面引用，验证 5 个业务入口。复核报价返回、工价、缩放、本款小计与按单数量、退出保护及第二页 |
| 视口 | Chrome 原生 125% 下测试 1366×768、1440×900 窗口。另测 390px 触屏模拟。演示入口检查 320 至 1440px |
| 发布基线 | 以本文所列 main 完整 SHA 核对 23 个界面路径，守卫自测 192 / 192。套件有重叠 |

### 复核命令

按仓库既有本地测试要求指定 Chrome 与隔离 PostgreSQL 16 可执行文件，临时目录不得复用 DEV 或业务数据库。先执行普通版检查，再切换 Next 构建运行专项。

```sh
npm run typecheck
npm run lint
npm run server:build
npm run build
npm test
npm run check:release-baseline -- --base-sha 4a250688645052f2eef119acda226c53dcc667db
npm run test:release-baseline

# 仅用于隔离的 Next 构建和浏览器测试
WEAVEOPS_NEXT=1 NEXT_PUBLIC_ZHIXU_ORDER_READ=snapshot \
NEXT_PUBLIC_ZHIXU_MASTER_SETTINGS_AUTHORITY=server \
NEXT_PUBLIC_ZHIXU_QUOTE_AUTHORITY=server NEXT_PUBLIC_ZHIXU_QUOTE_WRITER_MODE=writable \
NEXT_PUBLIC_ZHIXU_IDENTITY_MODE=session NEXT_PUBLIC_SITE_ENV=staging npm run build
WEAVEOPS_TEST_JUNTO=1 WEAVEOPS_DRILL_EVIDENCE=1 \
node --import tsx --test --test-concurrency=1 tests/attachment-preview.test.mjs \
  server/integration/{next-quantities,direct-freight,follow-up,follow-page,next-tracking-index}.test.mjs \
  server/integration/{next-identity-ui,next-quote-row-ui,next-quote-edit-ui,next-quote-preview-ui,next-ledger-viewport-ui,material-field-groups,next-personal-groups,next-tracking,next-field-groups,next-follow-up,direct-freight-ui,next-material-trial-ui,next-quote-workspace-ui,next-quote-filing,next-ledger-loading-ui}.integration.test.mjs
```

实际提交与 PR 回链 [#249](https://github.com/clearisok/zhixu-erp/issues/249) 和 [#254](https://github.com/clearisok/zhixu-erp/issues/254)。用户复核整合演示并单独授权前不合并、不部署。
