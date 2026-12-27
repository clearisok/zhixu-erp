# 报价明细 · 价格方案与保存范围 v1

2026-12-27 · [需求 #266](https://github.com/clearisok/zhixu-erp/issues/266) · [调研记录](https://github.com/clearisok/zhixu-erp/issues/266#issuecomment-8113813723) · Design，待评审。只交付调研、线框和验收方案。以下金额均为合成示例。

**建议把「价格方案」放到基本信息下、成本明细上方。切换时先看清正在改哪一套，保存时再决定还要把哪几项复制给谁。** 日常只保留一个方案入口和一个主保存动作。默认保留其他方案原值，同价也须主动勾选。最后一条会改变现有默认行为，需用户批准。

## 现在按保存会发生什么

假设正在改彩条的一行面料，彩条和素色都有同一关联行，原单价都是 66 元/kg。彩条改到 72，点「保存草稿」后尚未写入。下表为保存成功后的值。

| 现有操作 | 彩条 | 素色 | 影响 |
| --- | ---: | ---: | --- |
| 智能推荐 → 同步并保存 | 72 | 72 | 默认选了全部关联方案 |
| 同步同值版本 | 72 | 72 | 对比的是修改前的 66 |
| 仅保存当前版本，或逐项选仅当前 | 72 | 66 | 将来源行的单价标为独立。报价里的其他手工改动仍一起保存 |
| 选择价格版本 | 72 | 勾选为 72，未选为 66 | 来源必选。未选且与新值不同的字段标为独立 |
| 取消或关闭 | 66 | 66 | 本次不提交。彩条输入框里的 72 留在页面草稿 |

若单耗为 0.3029 kg/件，这一行的成本将由 19.9914 变为 21.8088 元/件，增加 1.8174 元/件。**其他方案按自己的单耗重算**，不能把这个增量直接套过去。[面料计算](../../../features/quote-center/model/quote-calculations.ts#L46-L72)与客户确认、订单成交分别处理。

### 哪些字段会问，哪些直接保存

- 报价版本（Revision）是整张报价的修订，默认修订可编辑，历史只读。价格方案（PriceVersion，现界面也叫价格版本）是同修订内并列的一套数量、成本、制作参数和确认。成本版本是报价级估算。调价记录与订单采用价格另有来源。切换查看不会新建修订、设置默认、变更汇率或改订单。[规则](../../BUSINESS_RULES.md#revision-与-priceversion) · [同版多价](../../features/QUOTE_FX_LEDGER.md)
- [候选计算](../../../features/quote-center/model/price-version-cost-sync.ts#L139-L186)只从**保存时的活动方案**查变化。来源行须与上次保存的行 ID 和非空关联组 `lineGroupId` 一致，且上次保存时同修订、同类别至少两个方案有此组。按组找行，不按名字猜。单方案、历史只读、无基线、新增或删除行本身都不触发这套字段弹窗。另有校验、权限和独立命令。
- [字段清单](../../../features/quote-center/model/price-version-cost-sync.ts#L64-L95)包括面料的名称、成分、段长、净门幅、克重、损耗率、供应商、单价、采购单位，辅料的名称、规格、供应商、数量/用量、单位、损耗率、单价，以及其他费用的名称、规格、用量、单位、损耗率、单价。**工价、方案件数、制作参数、客户确认、基础信息均不在这份清单。** 其他费用重算金额。每个字段分别决定，空值和 0 不相等。
- 智能推荐对比各关联方案**上次保存的该字段**。以首项 66 改 72 为例，`66 / 66 / 70` 推荐同值，得到 `72 / 72 / 70`。若为 `66 / 69 / 70`，推荐仅当前，得到 `72 / 69 / 70`。强制全部会覆盖已有不同值。缺行不补，未关联方案不因名称相同参与。
- [应用与差异提醒](../../../features/quote-center/model/price-version-cost-sync.ts#L189-L276)中，全部、同值或自选会清掉命中字段的独立标记。同值未命中的对象保留原标记。仅当前和自选即便数字相同，标记结果也可能不同。排除已标独立的值后仍有两组以上不同值才提醒，非加工报价[导出提醒](../../../features/quote-center/components/quote-editor.tsx#L1451-L1452)允许继续。独立标记目前无法阻止下次被选中。

### 保存、切换与重开

| 操作 | Next 的 Server 路径 | 默认 Browser 路径 |
| --- | --- | --- |
| 切换 | 导航下拉和大卡片都走同一个版本操作。无修改直接切，有修改先询问，取消留在原地。直接保存成功会切过去。**触发同步弹窗时只记普通保存，保存后要再点目标** | 卡片直接换活动方案，未保存的改动仍在整张内存草稿内 |
| 保存草稿 | 先应用字段选择，再用整张报价和并发版本号提交。估算有独立命令。冲突或写入结果不明时保留已应用选择的草稿，阻止自动重试 | 通过本地仓库替换该报价并追加操作记录。直接切走再保存只检查新活动方案的同步候选 |
| 复制、改名、改数量、删除 | 版本专用命令成功即保存。草稿先存成功、后续命令失败时要区分两步 | 改草稿，仍需保存。提示「已创建」不代表已经持久化 |
| 客户确认 | 先保存再核实选中修订和方案。触发同步时先完成保存，再次打开确认。未关联用专用确认命令，已关联按共享条款版本核对 | 普通本地确认、创建报价修订可以直接保存整单，不经过普通同步弹窗。关联时另有共享条款检查 |
| 重新打开 | 普通入口取默认修订首方案。从价格页带 `fromPrices=1` 进入，按权限和链接取修订、方案。页面切换不会改写该链接 | 普通入口取默认修订首方案 |

复制会保留关联组，生成新的成本行 ID，清空复制来的确认。只允许在有明确来源的复制时补组。最后一个方案不能删除，删至一个时余下方案名称会归一为「基础价格」。[复制](../../../features/quote-center/model/quote-calculations.ts#L149-L169) · [版本命令](../../../server/quotes/version-workflows.ts#L35-L61) · [单方案归一](../../../features/quote-center/model/quote-view-model.ts#L195-L203)

<details>
<summary>保存链路与证据</summary>

- [分区导航](../../../features/next-desk/boards.tsx#L595-L654)和[方案卡片](../../../features/quote-center/components/price-version-selector.tsx#L22-L34)同时挂在[明细页](../../../features/quote-center/components/quote-editor.tsx#L1404-L1417)。查看[初始方案](../../../features/quote-center/components/quote-editor.tsx#L184-L197)、[切换和持久化](../../../features/quote-center/components/quote-editor.tsx#L665-L718)、[保存及后续动作](../../../features/quote-center/components/quote-editor.tsx#L803-L902)、[客户确认](../../../features/quote-center/components/quote-editor.tsx#L975-L1092)与[修订及删除](../../../features/quote-center/components/quote-editor.tsx#L1106-L1165)。
- [Server 编辑器](../../../features/quote-center/server/quote-editor-persistence.ts#L17-L80)串行写入。[客户端](../../../features/quote-center/server/quote-server-client.ts#L96-L109)使用 `PUT /api/v1/quotes/:id` 和 `expectedVersion`，剔除估算字段，另用版本、估算、确认命令。[服务](../../../server/quotes/service.ts#L280-L331)检查身份、权限、确认不可替换和辅料用量等，不变可原样返回。[仓库](../../../server/quotes/repository.ts#L216-L229)事务内锁定报价并复查版本，有变化成功才推进版本。启用汇率台账时[已发布原价保护](../../../server/quotes/fx-ledger/calendar.ts#L243-L255)会检查整个材料行等内容，连标记改动也须防止误写锁定方案。
- [表约束](../../../database/migrations/0005_quote_foundation.sql#L42-L77)按修订和方案存成本快照，行按快照内 ID、位置约束。关联组和独立字段经[行元数据](../../../server/quotes/repository.ts#L37-L49)保存，见[读取](../../../server/quotes/repository.ts#L114-L135)。Browser 走[本地报价仓库](../../../features/quote-center/repository/mock-quote-repository.ts#L160-L178)。两条路径均与旧 ERP 隔离，Server 失败不回退 Browser。

</details>

## 优先处理的风险

下列是合成数据模型结果和源码观察。未查询真实报价，无法据此断言已有数据误改。

| 优先级 | 能复现的情形 | 影响 |
| --- | --- | --- |
| P0 | 同一方案同一组有两行 66、77，另一方案为 69。把第二行改 72，推荐仅当前 | 模型按组取首行，结果变为 **72、72**。必须按原行 ID 保留用户输入，组不唯一禁止传播 |
| P0 | 两方案原来同为 66，另一方案草稿已手填 88，活动方案改 72 | 推荐全部会把 88 改为 72。Browser 可连续切换，Server 的[校验定位](../../../features/quote-center/components/quote-editor.tsx#L831-L841)也可能切走。若活动方案未动，前一个方案的变化又可能不提示 |
| P0 | 两方案数字同为 66，一个按 kg、一个按米，或目标已标独立 | 仍推荐全部，可能写出 72 元/米或清除独立标记。切单位时现有[提示](../../../features/quote-center/components/quote-editor.tsx#L549-L556)明确不换算 |
| P1 | 三方案中有不同值，手动改选全部 | [弹窗](../../../features/quote-center/components/price-version-cost-sync-modal.tsx#L31-L81)仍按推荐生成「保留已有差异」说明。逐行修改后批量下拉也不反映实际选择 |
| P1 | 0.011 改为 0.012 | 两边都显示 ¥0.01，难以判断是否应覆盖 |
| P1 | 保存前切换，先答应保存又要确认同步 | 多一步确认，完成后仍停在来源方案。仅当前按钮也容易让人误认为其他草稿不会保存 |

## 方案 v1 · 先让用户看清编辑对象

分区导航回答「跳到哪一段」，价格方案决定「下面改哪一套成本」。两者并排，再加一组大卡片，容易让人误以为切方案也会换掉品牌等共用资料。建议保留现有标题、操作、基本信息和成本区的顺序，让方案切换紧贴它会影响的内容。

### 推荐布局 A · 成本上方的方案条

```text
款式报价明细   报价版本 V2                    客户确认   更多   保存草稿
基本信息    面料    辅料    加工费    其他费用    客户确认    附件    报价历史
─────────────────────────────────────────────────────────────────
基本信息     款号 · 品牌 · 业务员 · 交期                       共用资料

价格方案     [ 素色  10,000 件 ] [ ✓ 彩条  8,000 件 ]    对比方案   管理方案
彩条         单件成本  …          测算单价  …           客户确认  未确认
─────────────────────────────────────────────────────────────────
面料         面料甲             采购单位 kg              单价  72.00
```

- 去掉分区栏左侧下拉和重复的「价格版本」锚点。用紧凑方案条替代两张大卡片，取消「可切换」「暂无说明」等占位。继续使用原单件成本构成和正式计算结果，保留成本版本入口。方案条滚过顶部后，在现有吸顶区同位接替它，屏幕和键盘始终只有一个可操作的方案入口。滚回时恢复原位。
- 一个方案时保留原数量编辑和「复制为新方案」，隐藏切换器。两三个短名称且能放下时并排，当前有勾和选中状态。更多、长名称或窄屏时换成「彩条 · 8,000 件 ▾」，展开显示完整名称、数量、制作方案和可见的确认状态。重名用序号及制作方案区分，写入始终用 ID。
- 对比只在需要时展开。每行一个方案，列出数量、制作方案、单件成本、测算单价、客户确认来源与金额，按权限展示。选中某行的「切换」才改变编辑对象。历史和已生效价格标只读，快照与已关联订单的当前共享条款区分，未知状态不推断。加工仅列原币工价等适用列。无权金额不进入预览、差额或可访问名称。
- 「管理方案」复用编辑、复制、删除入口。明确显示来源和新名称、数量，复制说明「复制成本与制作参数，不复制客户确认」。删除须显示对象和后果，删至一个提前提示将显示「基础价格」，保留最后一项及引用保护。Server 明示立即保存，Browser 标明待保存。切换与管理分开，避免点编辑时误切换。
- 键盘可按 Tab 到方案，Enter 或空格切换，方向键浏览不触发保存。切换保留当前业务分区，优先定位对应唯一行，无法匹配回到分区首行并标明方案。进入弹窗时焦点在标题或首控件，Esc、关闭和取消均回到触发点。手机用单列选择和逐项预览，主操作可见，危险后果不靠悬停。

**备选 B** 在页头紧跟「报价版本 V2」放「价格方案 · 彩条 ▾」，下方只保留成本摘要。长名称、频繁翻看页面时更省高度，代价是两三个方案也要展开才能比较，且与共用资料的作用范围较难区分。优先 A，窄屏借用 B 的选择形式。

### 保存预览 · 以「彩条改价后点素色」为例

```text
保存草稿并切换到素色
面料甲 · 单价（元/kg）                          另有共用备注 1 项

方案                已保存        本次输入        保存后       处理
彩条 · 当前           66            72              72         手工修改
素色                  66             —              66         □ 同步至素色

                                           取消     保存并切换到素色
```

勾选后素色结果改成 72，按钮附近显示「将同步到素色」。若素色原为 70，必须点选明确写着「覆盖素色 70 → 72」的选项。**只有输入值和本次勾选才决定结果，推荐只提供快捷选择。** 一次选择只对本次字段生效。直接点保存时标题为「保存报价草稿」，主按钮改为「保存草稿」或「保存并同步至 1 个方案」。

1. 无候选的普通保存沿用现有流程。单一字段直接显示结果行，不显示「全部应用范围」或重叠的「仅保存当前版本」。来源手改始终保留。其他方案默认不勾。若当前手改涉及多个方案或基本信息，同屏列出各方案和共用变更摘要，允许展开核对。不能把「不复制」误解为「放弃其他输入」。
2. 多字段按材料和字段分组，批量动作仅提供「选中原值相同项」「取消同步」，对可选项生效。手改后显示实际勾选数、方案名和覆盖数，差异值逐项明确授权。取消同步只清本次复制勾选，关闭预览则不落库，保留原始手填。用可区分的有效小数和单位，空值、0、清空明确区分。单件成本变化沿用计算函数和权限，客户确认价独立展示。
3. 本次不复制不等于永久独立。建议只在用户明确选「保持独立」时新增独立标记，已有标记不随批量操作清掉。恢复参与同步需显式解除，显示后果。导出差异提醒继续区分待核对与已独立。这项会改变现有标记语义，**单独待批准**，不回填历史。

### 预览与实际写入共用一份结果

| 按顺序核对 | 建议处理 |
| --- | --- |
| 原始手改 | 对比已保存快照与整份草稿，逐方案按原行 ID 提取手改。用户输入是起点，禁止用首个同组行重写来源。只有用户改的字段可以作为来源，复制结果不再次传播 |
| 可写范围 | 同一报价、同一可编辑修订、同类别，来源与目标在基线和草稿中都能唯一定位且行 ID 稳定。缺组、重复组、增删行、仅同名时保留手工改动，不生成复制；给出原因，不自动补组 |
| 锁与权限 | 已发布保护、历史、无权或来源不明不写入，连独立标记也不动。来源本身禁止保存则明确阻止并引导有权者另建修订。不可凭「已确认」猜测锁定。以服务端校验为准，缺少锁定信息时不承诺成功 |
| 人工输入优先 | 目标有手改或已独立时不预选且禁止批量覆盖。不同来源提出不同新值时展示冲突，默认各留手改，由用户指定唯一来源后才可复制到未改目标。相同新值不重复写。草稿中已删的行不恢复 |
| 单位、来源 | 单位不同或变更时不跨方案复制单价、单位和关联用量，提示分别核价，不自动换算。制作预设专属运费不跨方案改，来源或人工覆盖规则不清的费用不提供批量复制。普通费用只同步允许的输入并重算 |
| 其余可选行 | 原值相同的可一键勾选。已有差异的逐项展示旧值和覆盖结果。提交前再次校验快照版本、目标身份和当前选择，重新计算有变则返回预览 |
| 保存与冲突 | 复用现有仓库和版本检查，报价只交一次。保存中锁定选择与重复提交，成功用服务端回包更新。409 或断网不切换、不重试、不降级。保留手工输入及本次选择供核对；分步失败明确哪一步已成功。读取核对前说明放弃草稿的后果 |

### 切换及其他入口

- 再点当前方案不做任何事。干净时立即切换，不写入。有改动时把「保存后去哪个方案」连同报价、修订、目标方案 ID 留在本次操作，合并两轮确认。只在保存明确成功、目标仍存在且有权时切一次。取消、失败或目标失效清除待切换意图，不擅自切到首项。后续普通保存不会接着跳。
- 通过校验提示去其他方案补录，不强迫用户先保存不合格的草稿。显示各方案未保存状态，补完后按整单重新预览。Browser 保留原有自由切换路径，同样以全草稿识别手工编辑。
- 打开客户确认先核实已保存来源，可继续打开表单，绝不自动确认、复制、删除或提交调价。版本命令、估算、保存并导出、保存并离开分别保留当前边界。Browser 的本地确认、创建修订若要带入未保存修改，建议同样先核对范围，取消不丢表单。保留导出已保存版本的选择。
- 重开仍遵守合法价格链接或默认修订首方案规则，不把最后查看写成团队默认。返回价格列表保留原位置。暂不引入跨会话偏好、自动保存、历史重新定价或新的共享模板。

## 实施顺序与验收建议

1. **先保护数据。** 在现有成本同步模型增加逐行差异与冲突测试，统一预览和提交输入。检查已发布锁标识是否足够，缺失则单列 API 评审。复用 Server 的版本、事务、权限、确认和审计逻辑，Browser 保留本地仓库和日志。核对未选项连元数据都不变。禁止改旧数据、换 key 或回填。
2. **再整合入口。** 在 QuoteEditor、QuoteRail、PriceVersionSelector 和现有 Modal/Drawer 内收敛入口、切换意图和范围预览。保留 [#249](https://github.com/clearisok/zhixu-erp/issues/249) 保存中布局、[#196](https://github.com/clearisok/zhixu-erp/issues/196) 工作台和 [#204](https://github.com/clearisok/zhixu-erp/issues/204) 多价与订单边界。与 [#257](https://github.com/clearisok/zhixu-erp/pull/257) 共享报价界面，实施前复核最新差异。按[发布基线](../../features/RELEASE_BASELINE_GUARD.md)先批线框及交互，再提交精确 UI 影响与新证据。
3. **隔离验证后再评审。** 在独立测试环境按下表操作，逐项比对预览、请求、回读、刷新和审计。检查桌面、窄屏、390px、键盘、触屏及无金额权限。回滚只撤对应界面与逻辑版本，保留已保存值及标记，不重写历史。无迁移或部署计划，实际发布另行授权。

| 验收动作 | 应观察到的 v1 结果 |
| --- | --- |
| 单方案、两方案、多方案、重名、长名称逐个打开 | 只有一个可操作切换入口，单方案隐藏选择。切换保留编辑分区，共用资料不变 |
| 彩条 66 → 72，同时改备注，点素色后分别取消、不勾、勾选 | 取消零写入且草稿保留。两次独立保存试验均保存备注，素色分别为 66、72，成功后均到素色。点当前方案零请求 |
| 66 / 66 / 70，选同值再改勾选 | 只额外选第二项，第三项仍为 70。明确覆盖才变 72。文案、目标数、实际结果一致 |
| 一行独立、另一行手填 88，或一行按米；同组重复和缺组 | 不被推荐覆盖，不错误打标。只改重复组第二行，第一行留 66。0.011 和 0.012 可辨 |
| 手改 A，校验跳到 B 补用量，打开预览 | A、B 手改都可核对。只授权某一字段复制，其他手改仍保存，取消不丢输入 |
| 复制、改数量、删到一个、历史打开、经销与加工互查 | 复制不带确认。显示立即保存或待保存状态和删除后果。历史、锁定、受限金额处理正确 |
| 模拟并发、超时、重复点击、报价成功后估算失败 | 不误跳、不静默重发，已写与未知分别呈现，保留核对依据。客户确认、调价和订单采用值未被成本复制修改 |

**需评审的取舍**　推荐 A、默认不跨方案复制、明确维持独立才写标记。保留当前同值预选能为经常联动改价的用户省一次操作，但必须展示将覆盖的目标，且同样排除以上不安全情况。若只接受界面整理，应保留原默认和标记规则并另列风险修复范围。以上建议均未生效。

## 复核基线

从干净的 main `c36fe5e616246002822944e1ead7a64f3a4b1e19` 建立 `chore/quote-price-plan-design-266`。与截图短号对应的仓库提交 `d5d7e099923ad8361559b24b1b0210d6910dfdd2` 对比，`features/quote-center`、`features/next-desk`、`server/quotes` 无差异。只说明源文件一致，不证明运行配置或具体记录。没有访问真实业务数据、操作浏览器业务页或连接数据库。

Node 24.24.0 下运行以下 7 个测试文件，57 项通过。包括同步推荐、确认隔离、版本复制和保存冲突。已有[浏览器集成用例](../../../server/integration/quote-server-ui.integration.test.mjs#L817-L859)覆盖两个保存按钮，本次只读其源码。

```sh
node --import tsx --test tests/price-version-cost-sync.test.mjs tests/price-version-manufacturing-preset.test.mjs tests/quote-calculations.test.mjs tests/quote-revision-management.test.mjs tests/quote-single-price-version.test.mjs features/quote-center/server/__tests__/quote-editor-persistence.test.ts features/quote-center/server/__tests__/quote-server-editor-adapter.test.ts
```

<details>
<summary>另有 8 个纯内存案例，在仓库根目录用 Node 24 按基线复现。断言描述旧行为，不是未来验收标准</summary>

```sh
node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import {createQuoteDraft, getDefaultRevision} from './features/quote-center/model/quote-view-model.ts'
import {createEmptyFabricCostLine} from './features/quote-center/model/quote-editor-state.ts'
import {copyPriceVersion} from './features/quote-center/model/quote-calculations.ts'
import {createCostSyncCandidates, applyCostSyncDecisions, formatCostSyncValue} from './features/quote-center/model/price-version-cost-sync.ts'

function check(prices, expected, scope, setup = () => {}, edit = () => {}) {
  const saved = getDefaultRevision(createQuoteDraft('sample','Q-1','2026-12-27'))
  const a = saved.priceVersions[0]
  a.fabrics = [{...createEmptyFabricCostLine('a'), name:'面料甲', unitPrice:prices[0]}]
  for (const [i, unitPrice] of prices.entries()) {
    if (!i) continue
    const b = copyPriceVersion(a, {id:'p'+i, name:'方案'+i, quantity:1, description:''})
    b.fabrics[0].unitPrice = unitPrice
    saved.priceVersions.push(b)
  }
  setup(saved.priceVersions)
  const draft = structuredClone(saved)
  draft.priceVersions[0].fabrics.at(-1).unitPrice = 72
  edit(draft.priceVersions)
  const list = createCostSyncCandidates(saved, draft, a.id)
  assert.equal(list.length, 1)
  assert.equal(list[0].recommendedScope, scope)
  const result = applyCostSyncDecisions(draft, list, {}).revision.priceVersions
  assert.deepEqual(result.flatMap(p => p.fabrics.map(f => f.unitPrice)), expected)
  return result
}

check([66,66], [72,72], 'all')
check([66,66,70], [72,72,70], 'matching')
check([66,69,70], [72,69,70], 'current')
const distinct = check([66,66], [72,72], 'all', p => p[1].fabrics[0].independentFields = ['unitPrice'])
assert.equal(distinct[1].fabrics[0].independentFields, undefined)
const units = check([66,66], [72,72], 'all', p => p[1].fabrics[0].purchaseUnit = 'meter')
assert.equal(units[1].fabrics[0].purchaseUnit, 'meter')
check([66,66], [72,72], 'all', undefined, p => p[1].fabrics[0].unitPrice = 88)
check([66,69], [72,72,69], 'current', p => {
  const rows = p[0].fabrics
  rows.push({...rows[0], id:'a2', unitPrice:77})
})
assert.equal(formatCostSyncValue('unitPrice', 0.011), formatCostSyncValue('unitPrice', 0.012))
console.log('8 个基线案例复现')
JS
```

</details>
