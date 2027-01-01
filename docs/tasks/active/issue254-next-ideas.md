# Next 优化 v1 · 想法逐项核对

> 2026-12-27 补记。本文保留 v1 当时的结果和日期。[#257 的最新范围](issue257-main.md)仅含 7 项增量。已发布或仅复核项的实拍保留在[原始提交](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/issue254-next-ideas.md)，汇率现行流程见 [#204](../../features/QUOTE_FX_LEDGER.md)。

2026-12-26 上海时间 · [需求、方案和授权 #254](https://github.com/clearisok/zhixu-erp/issues/254) · [第一批 #249](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/issue249-next-workspace.md)

**Codex 转录用户决定**　同一会话在批准方案 v1、查看第一批实拍后，于 11:49 要求「直接尽可能的把飞书表格中 的全部做完，且飞书表格你可以更新，如果你觉得字段不够可以加字段，，也可以加说明，独立完成，暂不部署，明确告知我你改了哪一部分对应哪一条，有哪些优化」。

范围为飞书想法表「是否完成 ≠ 完成」当前视图 34 条。Weaveops 为 W01–28，Cargo-GPS 为 C1–3，New Idea 为 N1–3。按对话 v1 的逐条对照、字段位置及只读方案落实。W19–22、W28 复用第一批。原表不替用户确认验收。未授权替换正式计价规则、跨单使用多余仓、提交实绩或关账、修改他人权限、来源采集、合并和部署。以下只使用隔离样例，无真实业务数据。

按 v1 视图的组内顺序编号。下表按飞书条目计数，C2 与 W25 共用同一处实现。各行均待人工业务验收。

| 处理范围 | 条数 | 对应编号 |
|---|---:|---|
| 第一批已包含 | 5 | [W19 直达](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue249-next-v1-a/W19-board.png)、[W20 保存原位](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue249-next-v1-a/w20-saving.png)、[W21 工价汇率](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue249-next-v1-a/w21-labor.png)、[W22 图片缩放](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue249-next-v1-a/W22-detail.png)、[W28 表格滚动](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue249-next-v1-a/w28-materials-125-1366.png) |
| 本轮优化 | 12 | W02、W08、W13、W14、W16、W18、W23–W27、C2 |
| 已有行为复核 | 14 | W01、W03–W07、W09–W12、W15、W17、C1、C3 |
| 新增只读 | 2 | N1 核对价格、N2 月度加工记录 |
| 独立核验 | 1 | N3 沿用 #245，不纳入当前分支 |

分支 `feat/next-ideas-v1`。起点 `4faf5c674ec4769d243c69416df7aea34e21be9c`，工作树干净。已核实远端第一批分支同一提交、实际 main `88c4dec6efb6e1f364c8f106a5f4f80c87c01bf2` 为直接父提交，差异仅 [#250](https://github.com/clearisok/zhixu-erp/pull/250) 的 52 个文件。保留第一批独立评审和既有单据、用户修改、部署记录及限制。

## A · 物料和仓库

- W23 点击物料详情底部「筛选合计」，对照 [48 行筛选结果](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w23-sums.png)和[窄屏](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w23-mobile.png)。每页 25 行，下一页仍合计 48 行。按款可点「本款小计」。先验权、订单范围和筛选，再合计。待核按列计数，单位缺失或混用的行单列，清单未就绪不显示合计。数值是本次筛选的列加总，不证明不同规格可以互用。需求和采购的欠余分别累计。
- W24 [入库页](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w24-wide.png)第一行需求 80、采购 85、净入库 83，需求入库差 3，采购入库差 −2。点击差额查[按单明细](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w24-po.png)。同一采购单先归集独立采购明细，按入库关联扣退回。同物料多单欠余不互抵。无采购单、归属不清和单位不明分开。旧 balance 键与原 21 个字段仍可读写。新增 purchaseBalance 和 physicalInbound，全部 23 列。按数值排序，待核与多单欠余并存的行不指定单一差额。
- W25、C2 同例多余仓 1，实物入库 84。明细可直接看含余相对需求和采购的差，另有[排序实拍](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w25-stock.png)。多余仓未知时不能用 0 替代。正式差额、齐套、可发和催料仍按各自规则。
- C1 沿用 D226-V5。[默认需求](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/c1-tracking.png)对照厂供大身 80、自购 100、厂供滚条 10。唯一明确的厂供大身取代自购，仅条料时保留可核实的自购。[大身修订到 125](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/c1-revision.png)时要求复核。厂供辅料按海外处理。
- C3 核对[出库](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/c3-outbound.png)和[出运](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/c3-shipment.png)。普通出库 60 米，多余仓 1 米，含余为 61 米，SHIP-137 仍是 60 米。到厂另查自身单据。
- 复核路径为 Next → 物料追踪 → 物料详情 → 入库 / 字段配置。接口沿用 tracking-v4、0074 及个人版本保护。未来发布须先上识别新键的服务器，再上客户端。回退前保留新版字段读写兼容，禁止旧版丢失新键后保存。无迁移。
- 以 macOS 本机 Chrome、临时 PostgreSQL 验证。初跑 42/42。扩充后 56 项中 55 项通过，跨设备断言把新增的本款小计按钮也当成合同号。限定合同按钮且追加订单组去重、临时组外及跨设备小计断言后单项 1/1 通过。复测集合见下方。类型、相关 lint、Next 及 Server 编译通过。手机为触屏模拟。

A 从 4faf5c67 到 `4228bf8f56e7bbd7a4aa898d2e524c640999b81b`。本阶段新增决定 D254-A。提交前守卫按上一版决定报 EVIDENCE_WORKTREE_DRIFT，按新提交追加独立文档证据，不改历史。

A 文档证据补齐后守卫通过，远端已核实 `0627782919892e28971c9d5a9ab78f300f49b4d6`。[进度](https://github.com/clearisok/zhixu-erp/issues/254#issuecomment-8084063205)。

## B · 标志、侧栏、退出

同分支从上方 A 远端提交干净起步。Next 使用 [SVG](../../../public/branding/weaveops-next.svg) 作为 W18 [登录页](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w18-login.png)、侧栏与标签页共同来源。Chrome 检查了标签声明、实际地址一致性及图片解码，未模拟用户旧浏览器缓存。原站图标和安装包不变。

- W27 比较[展开](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w26-expanded.png)与[收起](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w27-collapsed.png)。Next 去掉旧版收起时出现的占位，模块纵向坐标相同，紧凑屏也按中心对齐。保留普通版组织区。
- W26 点击账号再选退出。[收起菜单](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w26-collapsed.png)留够文字宽度，[移动导航](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w26-drawer.png)内嵌。键盘可展开、回退、取消。退出接口受阻后[原地提示并聚焦重试](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w26-retry.png)，重试后回登录页。编辑时仍先[处理未保存报价](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w26-dirty.png)，选择继续编辑后验证原输入和选中行。
- 本地 Chrome + 隔离 PostgreSQL。首测发现抽屉上 Esc 一次会关两层，改为内层先接收，二次关闭抽屉。补测失败焦点后 3/3 通过，含 Next 模块切换及草稿回归，Next 构建通过。无真实退出、合并或部署。

B 远端已核实 `d1b3eb00634d3fd13b7f84f974268c2c7a9c785c`。[进度](https://github.com/clearisok/zhixu-erp/issues/254#issuecomment-8084147582)。

## C · 逐项核对报价

从上述 B 干净起步，分支不变。下表明确区分本次变动和既有行为。覆盖 [Next 实拍脚本](../../../server/integration/next-quote-ideas-ui.integration.test.mjs)、[商业工作流](../../../server/integration/quote-workspace.integration.test.ts)、[同料与换料](../../../features/quote-center/server/__tests__/quote-master-settings-candidate.test.ts) 及 [顺序与错位](../../../tests/quote-comparison-materials.test.mjs)。仅合成账号、图片与订单。普通 Server 回归和 Next 实拍分开执行。

| 行 | 处理 | 核对结果 |
|---|---|---|
| W01 | 已有公式，补界面回归 | [成本版本](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w01-markup.png)工价为 30 元，加成 5%，估算总额 31.50，工作台加成前仍为 30。 |
| W02 | 优化读取和状态 | [页头保存中](evidence/issue254/w02-pending.png)保留原图，同一修订控制器同一附件共用并发读取，不保留已完成请求。连续派发两次粘贴只上传一次、设置主图一次、慢下载一次。[换图](evidence/issue254/w02-replaced.png)后刷新，[原附件仍可看](evidence/issue254/w02-attachments.png)。该轮本机约 1.31 秒，含主动暂缓 638 毫秒及下载延迟 650 毫秒，不代表公网。 |
| W03 | 已有 D206，纠正过时恢复说明 | [选择品牌](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w03-fx.png)后仅勾选加厚款，[预览](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w03-preview.png)只有该方案，未点生效。版本复用方案 ID 时只影响当前成交来源修订与选中方案。单选 B 后 A 保持原色价。预览后新增订单、议价、重复提交均会阻断。未实施 #204 的交期分档。 |
| W04 | 已有，补带图复制 | [实际复制](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w04-copy.png) DR-992 为 DR-993，另测[原报价](evidence/issue254/w02-attachments.png)两套方案、两张图，复制后独立 V1 两套方案，无确认、图、文件、估算及关联订单。 |
| W05 | 已有，补交互回归 | [第二条辅料漏填](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w05-missing.png)切走再保存，自动选回并聚焦用量，版本未进位。手填 0 可保存并回读。工作流核对默认 1.25 与单位。 |
| W06 | 复核首批 | [已最新](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w06-current.png)禁用，编辑切回保存，成功后恢复。延时、拒绝及原位选中见 W20。 |
| W07 | 已有，补浏览器凭证 | [成衣在前、工价在后](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w07-proof.png)，日期 12 月 7 日，另存系统时间及经办人。[再次打开](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w07-history.png)从当前修订及价格方案读回。 |
| W08 | 修复选择文件被压窄 | [桌面模板](evidence/issue254/w08-template.png)和[移动端](evidence/issue254/w08-template-mobile.png)均能看到选择文件。需导出资格和 settings.template.edit。模板校验中锁定上传，保留替换全局默认的确认。服务测试覆盖编辑、无效上传及旧模板字节。 |
| W09 | 已有，补软删回归 | 演练副本取消[二次确认](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w09-delete.png)后版本不变。[原款已有确认](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w09-protected.png)入口禁用。另测删除无历史的新副本只写删除标记，原款附件保留。已确认、被引用、无权的情况继续受限。归档只影响个人跟进。 |
| W10 | 已有，复核来源判断 | 名称、成分、净门幅、克重、供应商、采购单位任一变化或来源失效均不再命中原料。[更换斜纹布后存入面料库](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w10-fabric.png)，新建一条水洗斜纹布，核对新旧 ID 及旧料全部字段，报价草稿未被自动提交，同源改价沿用 ID。 |
| W11 | 已有，补当前方案隔离 | [报价设置](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w11-pricing.png)改国家、汇率、加成、运费和币种，写回后同款另一方案和 V1 原样保留。已确认币种保护及全局预设另有回归。 |
| W12 | 已有，复核成本和版本 | [窄屏成本](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w12-mobile.png)与[导出](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w17-options.png)核对。每个报价修订一份文件、每套价格方案一个工作表。内部估算单独维护。 |
| W13 | 补速览 | [速览](evidence/issue254/w13-estimate.png)分开加成前单件成本、含加成估算及来源、分方案目标价。[明细表](evidence/issue254/w13-detail.png)、[窄屏](evidence/issue254/w13-mobile.png)及三种授权分别验证。估算按款显示，不复制成每个方案的独立成本。 |
| W14 | 补齐明细表 | [工作台和速览](evidence/issue254/w14-slots.png)保留原顺序。[明细表](evidence/issue254/w13-detail.png)确认价和确认工价也按方案分位，保留同价、0、空位和各自币种。关联不明时不编造价格。只调整 Next 展示。 |
| W15 | 已有，复核恢复 | [选择历史 V1](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w15-switch.png)并设为默认，回读 V2 确认未变。工作流另测从 V3 设 V1 为默认，版本链和历史保留，已议价订单总额仍为 279500 分。 |
| W16 | 修复按位置并排 | [两款四个方案](evidence/issue254/w16-compare.png)中不同面料分行，缝线同库同规格并排。无库来源只按同一修订内行组对齐，重复候选、规格变化或旧响应缺组号时分列为独立行。编号仅在本次对比有效，不向客户端增加供应商或库 ID。无查看权限时说明缺少哪类权限。 |
| W17 | 已有，补勾选复核 | [可选单价](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/w17-options.png)每次打开均默认关闭，工作流解析工作簿、公式、批注与内嵌内容，检查主动勾选后的分项和客户资料隔离。 |

本机验证通过 Next 8 项浏览器、报价 API 及工作流 123 项、附件和材料专项 38 项、普通 Server 89 项、TypeScript、相关 lint、前后端编译。89 项跑于本阶段中途，保留普通站 PNG。初版测试在启动后才挂接上传观察、直接更改已有估算结构、未将延迟加载缩略图滚进视口，现改为启动前挂接、创建独立报价、滚动回读并按附件区分请求。实拍另发现选择文件控件宽度及压缩表头问题，修复后再截。未用真实客户文件测试，未向客户发送资料。未来先更新读端再更新 UI。旧响应缺对比依据时保守拆行。

### D · N1 月度价格确认

C 已送达 [486be115cdddcd66d9e7ca939700ea8595c18383](https://github.com/clearisok/zhixu-erp/issues/254#issuecomment-8084335977)。D 从该提交干净起步，同一分支。

| 对应 | 结果 | 实际入口与边界 |
|---|---|---|
| N1 | 新增只读核对 | 关账中心 → 选择月份 → [核对价格](evidence/issue254/n1-pending.png)。默认待核，另有本月全部和原单链接。[手机](evidence/issue254/n1-phone.png)按订单行分列 CNY 销售与 USD 加工。仅缺税率时可核对已采用的单价，不补金额。列明缺成交依据、非 USD 工价、缺期间税率和版本变化。[锁定后议价](evidence/issue254/n1-frozen.png)仍显示冻结 V1 的 ¥113，提示当前为 V2。未变更行留在本月全部。 |

原年度 GET 同一事务按月份、筛选及权限读取，仅展示可见项，25 行分页前计算待核范围。无确认或改价写命令。未改锁月规则、正式账本、数据库和普通站入口。隔离 PostgreSQL、Chrome、关账投影与模型共 145 项通过，含 28 行跨页、单项金额权限、无权限和锁定后变更。初次实拍发现旧表格最小宽度造成滚动，已修正局部样式并验证桌面与 390px。另修正一处演练脚本漏取等待函数。类型、Server 与 Next 构建通过。

### E · N2 每月车间加工记录

D 功能 949e0535061b24b6bebf7312d13ed1f14298e5e5 和文档绑定 [ff2f0bbec95a69685358793cbd1e13975c9f4ccc](https://github.com/clearisok/zhixu-erp/issues/254#issuecomment-8084484389) 已送达。E 从后者干净起步，沿用同一分支。执行中远端 main 从 88c4dec6 前进到 fb20208310f30bbaad8f5cc87bfbbb313a5b869c。E 保留原阶段基线，最终评审对齐新主线。

| 对应 | 结果 | 实际入口与边界 |
|---|---|---|
| N2 | 新增只读记录和有条件试算 | [生产排单](evidence/issue254/n2-entry.png) → [月度加工记录](evidence/issue254/n2-workshop.png)。按月、车间及原生产组筛选，搜订单、款号、颜色或排单。可点原单或[展开历次登记](evidence/issue254/n2-history.png)。[手机入口](evidence/issue254/n2-entry-phone.png)及[详情](evidence/issue254/n2-phone.png)同样可用。 |

同月有可靠起止的登记 12 → 24 → 更正至 22，本月试算 22 件。跨月累计 35 缺上月底登记，保留待核。已取消的原产出继续显示，无报工计划和外发不混入。只有累计登记历史，没有逐日实报。跨月差额不能认定为月度实绩。未新增写回、计薪、产值或财务认定。见[规则及限制](../../features/SERVER_PRODUCTION_EXECUTION.md)。

隔离 PostgreSQL、生产和交付投影、浏览器等 205 项通过，含同日多次登记、显式 0、闰月、跨月更正、改名、取消、撤权、21 行跨页、月份与生产组切换、390px 屏和 N1 复测。类型及构建通过。第一版使用 0n 与前端编译目标不兼容，改为 BigInt(0) 后复测。

### F · 主线同步与 N3 成本系统

E 的代码 2d0b19742aeda00764547b12d88920b4e2706f21 和文档绑定 [2282e3337dad35568405e4126e40f9d76811cbab](https://github.com/clearisok/zhixu-erp/issues/254#issuecomment-8084646996) 已核实精确远端。2026-12-26 从最新主线 fb20208310f30bbaad8f5cc87bfbbb313a5b869c 建立干净的 `feat/next-ideas-v1-review`，在该分支接续 E，保留 #250 和 #248 两边历史。整合点 e0fbdcbcb42205a60886ad0dfffbc8620586c3b7。逐文件比对非文档路径，本次 69 条与 E 一致，主线独有 23 条与 #248 一致。仅合并共享索引、接力、状态、决策和发布清单。[主线原状态](../completed/2026-12-26-before-254-review/main-CURRENT_STATE.md)和[本次阶段接力](../completed/2026-12-26-before-254-review/ideas-AI_HANDOFF.md)保留。相对新主线发布检查覆盖 34 个 UI 路径、13 页和 68 项能力。

| 对应 | 结果 | 实际入口与边界 |
|---|---|---|
| N3 | 已有独立成本系统，复核 [#217](https://github.com/clearisok/zhixu-erp/issues/217) 和 [#245](https://github.com/clearisok/zhixu-erp/pull/245) | 仅系统管理员范围。成本核算 → 搜业务款或工厂款 → 核对[单件](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/n3-unit.png)、[总额](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/n3-total.png)、[工厂明细](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/n3-detail.png)和[手机](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/evidence/issue254/n3-phone.png)。由独立代码 89b75ad1ef82bda8414ad49bdbd7e3e2be63df41 生成，不纳入本分支，不扩大权限。 |

在上述独立提交的临时目录，用合成款 D、汇率 7 复核可比范围。采购按 30 件共 305.469146 元，单件 10.1823。出库按实出 29 件共 266.369146 元，单件 9.1851。总额差 −39.10。采购全组 40 件与可比 30 件分开，无实出或未生效时不补出库成本，客供单列。合成数据构建及 43 项 Node、12 项 Python 检查通过，含导出回读、管理员权限、账号隔离和撤权。临时副本给原浏览器演练增加取图及总额断言并重跑成功，未修改 #245 工作树，未连接业务数据或线上应用。

### G · 整体验收

从 [F 的远端检查点](https://github.com/clearisok/zhixu-erp/issues/254#issuecomment-8084721988) `066e214d54fe2134dfa0e37bda836dece9616717` 干净起步，分支 `feat/next-ideas-v1-review`，主线 `fb20208310f30bbaad8f5cc87bfbbb313a5b869c`。补充 W03、W04、W09、W10、W15、C1 和 C3 共 11 张原图。截图为本机隔离演练，含合成账号、款式、单据和价格。390 像素为触屏模拟。

- 报价端到端 6 项通过。除上述新增交互外，W14 直接在明细表目标行核对两项确认价。物料与货运 56 项、报价接口和工作流 123 项、普通 Server 浏览器 89 项通过。测试集合有重叠，不合计。
- 主线整合后首次全量检查有 3 项源码断言依赖用户菜单参数顺序。恢复属性顺序，未变更菜单行为，专项 12 项和 npm test 1,113 项全部通过。
- 首次跨版本回归使用了临时构建编号，且 PostgreSQL 工具未放入测试进程的 PATH。改为分别构建本地版与网页版，限定测试进程使用现有 PostgreSQL 客户端。仅回读隔离样例和临时恢复库。网页版个人连接在自动连接完成前读取时可能返回「正在处理连接请求，请稍后刷新」。测试识别该提示后点击原有「刷新状态」，要求最终已连接且无重复登录，单独连续通过 3 次。未改登录、权限、采集及自动连接实现。
- 复测结果为 Next 网页版全部 54 项通过，本地版单独验证合同跳转和手册 2 项通过。类型检查、lint、Server 编译、默认前端和两种 Next 构建均通过。发布基线测试 192 项通过，源码守卫基于上述 main 检查 34 个界面文件、13 个页面和 68 项能力。构建仅用于本机验证。
- 飞书写入通道不可用。原表、图片和完成标记均未改。另交付 34 行验收表与四列补充字段，编号按读取时的组内次序，与原始飞书记录 ID 分开。未合入主线，未写入真实业务数据、部署或代替用户验收。
