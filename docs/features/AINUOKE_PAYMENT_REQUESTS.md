## 2026-12-28 · [#274](https://github.com/clearisok/zhixu-erp/issues/274) 已有目标的单笔读取与发布

[准备、发布与读取](../../server/ainuoke-source/payment-request-store.ts)均按当前生效订单 ID 限定 `boundOrders`，继续核对该订单的全部可信关联与账号、合同、目标版本、归属、代次和时效。累计无关绑定超过 1,000 笔不应阻断原目标。发布沿用原锁与同内容幂等处理。[新启用与停止](../../server/ainuoke-source/payment-targets.ts)的双目标计划、授权和全量门槛不变。货款申请仍只表示来源观察，不推断银行付款。未改金额、币种、只读权限、快照格式或历史数据。[独立工程记录](../tasks/active/issue274-payment.md)

## 2026-10-26：累计Server CI调用者兼容核验

PR130首次来源CI因浏览器旧位置选择器超时而取消，非完整通过。最小修复只让现有测试选择具名事件按钮、依赖失败即停并核对实际编译来源；不改货款只读面板、金额/权限/DTO或20分钟上限。修后结果以[本阶段](../tasks/active/payment-panel-ci-recovery-2026-10-26.md)实际回执为准；下方2026-10-16的结果仍归原源码，不冒称本轮重跑。

# 艾诺科货款申请来源观察

核实2026-10-16；main064e3afaf7d08b3cb62907d4402f97d9c292f1e5。GitHub为实时事实源；源码、字段/业务含义、授权、真实验证或UI验收变化时更新。当前为D135–141隔离工程候选，未合并/部署、未正式接通财务来源。

## 显式操作入口（D142，工程进行中）

同一原工作树从已交付PR113@3896分出feat/ainuoke-payment-operator，依赖D141，不表示已进入main。新增DB-only计划/两目标原子启停及持久化一次命令回执；核心13项、完整CLI/私有文件/升级21项合成与一次性PG验证已通过，原财务112及PG261通过；干净入口/默认构建、root898/基线94及精确main守卫通过，独立草稿交付/CI另核。启用仅在重建历史过滤证明后允许，证明不是新来源数据；停用可在profile关闭或历史归属失效时执行，不依赖上游。停启版本前移使旧金额不能复活。started/终态重放都不重新调用worker；提交不确定时仅查技术回执，不能推断未写入或自动重采。详见[任务](../tasks/active/ainuoke-payment-operator.md)。真实读取许可已用完，不扩大真实迁移/写入/启用授权。

## 一次性受控采集协调（D141）

2026-10-16新增真实核验：已用一次明确许可执行既有工具48b，两个指定合同分别12/9行、完整两遍一致、5HTTP/4report；精确合同过滤和正向见证通过，原两确认见证完整行hash未变。详见[脱敏冻结证据](../tasks/active/evidence/ainuoke-payment-request-probe/real-two-contracts-2026-10-16.md)。本次没有DB写入/目标启用或持续读取，mappingVerified仍false；旧确认不自动传播到新capture/其他行。旧工程段落中的“真实过滤待核验”是核验前状态，由本新增结果仅在两合同范围内替代。一次许可已消费，不再重读。

内部plan只查DB，不启用目标或读取来源。范围hash绑定实际数据库和连接主机/端口、操作人、账号、两个已选合同对应SO、版本/有效归属及发布代际；不能用hash代替明确授权。执行前比对精确hash，任何一单不匹配都不启动worker。复用原固定6086941/两个合同/两遍/最多8报表和9HTTP，未增加API、CLI或scheduler入口。

原始JSON经既有可信校验器保留精确小数词元，再转换为完整v2页；两单均经快照验证后重新核对全范围，才逐SO调用D139事务。旧采集、缺页/混单/两遍变化/秘密反射和源中途失效都不会被当作成功。原单位/币种确认不自动迁移到新capture；无银行实付、求和、物料匹配或换汇。

两单不承诺整体原子；后项失败明确部分成功并停止余项，不删首单历史。COMMIT回执丢失用UNVERIFIED及候选snapshotId/预期代际标识，published只计已确认成功项，不将unresolved当作0写入。可用现有GET独立对照snapshotId/generation；空/过期/关闭/新代际不能证明从未提交，不能自动重试。当前只有内部协调服务；真实过滤、目标范围、操作CLI及任何真实写入/启用仍是后续Gate。恢复tasks/active/ainuoke-payment-controlled-collector.md。

## 业务边界

6086941是独立货款申请明细，不是银行实际付款或织序商业价格。Num采购量、OutStoreNum本次申请出运分配、bgNum报关量、kpNum开票量各自保留；不与6087050的同名出库字段混用。不同数量本身不是错误，同一采购量可能在分批记录中重复，不能逐行求和恢复采购总量。

金额均保持原始十进制文本，不用JS Number舍入、换汇、推默认币种或扩大样本公式。cgGoodsAmount、PayAmount、GoodsAmount的合同币种确认须绑定精确证据；其余字段不继承该币种。未知预付/审批日期、单位、币种不补0/个/CNY。首批旧两行确认不自动传播到新capture。

原报表50字段（含id）在features/ainuoke-payment-requests/model.ts统一维护，旧server字段导出保持原顺序；字段名存在不是映射认可。当前没有可直接视为6087050需求ID的标识；不凭名称/规格给选中物料自动匹配财务行。API和页面是合同级来源观察，不是物料对账结论。

## 服务端

纯模型payment-request-snapshot校验精确账号/合同/三字段见证、最多200行/2页/完整两遍；旧首页v1/page1不扩大。0025仅新增逐SO默认关闭目标、不可变原页/投影和单调CAS发布指针，零回填；既有物料Source开启不启用财务目标。

内部prepare固定可信Source链接、原owner/有效SO、账号、归属与目标版本、预期发布代际及采集前时间；publish复制固定输入后重新检查数据库权限和范围。同一已接受内容重试返回原发布，不同内容竞争只能一方通过；不向旧别名发布、搬动历史身份或引用。读取从原页重建并检验完整投影，不只信一个hash。

GET /api/v1/sales-orders/:uuid/payment-requests仅Session/正式SO UUID；默认runtime不开启，独立ZHIXU_AINUOKE_PAYMENT_READ=snapshot还须已明确启用的精确DB目标。无HTTP写入/启用/读取凭据入口，不读CCT/报价内部成本，不调用上游、Browser或缓存回退。fresh DB权限沿order.view/ainuoke.view/style_progress.read；加工不适用、历史别名不重定向。D141内部协调已合成验证；真实过滤/分页、操作CLI/调度、具体目标启用和实际发布均仍有独立Gate。

显式wire v1包含观测时间、最早页到期和evaluatedAt。空状态不携带行；observed只是观测时点事实，不表示实时或银行付款。最早页十分钟失效后服务端隐藏明细。归一证据包含财务目标、原owner/当前SO引用快照和指针的全量hash，不把它们当生产执行/冻结账目，不省略外部覆盖或独立审批。

## 只读客户端与现有侧栏

客户端固定同源GET/no-store/redirect:error，32MiB流式上限，严格schema、SO/逐行合同、页/行/数量/单位一致性及不推付款状态。精确数字只作文本；不求和、不默认币种或单位，不使用Browser存储、重试、任何来源写入或凭据。

在既有对账tab内复用Foundation、原Drawer和只读表格，明确合同级/未关联当前物料/申请非实付；每页10行显示全部来源记录，逐行展开独立数量/金额/业务字段与本次来源页行。不能以该展示把重复行归并为稳定财务分录。物料列表、原四流、导航及正式数量不变。

只有打开该tab才读取DB；关闭/换tab取消，订单/身份/权限变化立即隔离旧响应；失败不保留旧金额。最早页剩余寿命根据服务端evaluatedAt和整段请求/解析延迟保守计算，使用浏览器单调时间；到期隐藏明细，恢复可见/焦点时清旧状态重新查DB，不触发上游采集。

## 验收与真实启用

2026-10-16 D141协调阶段：源码039e9f5d、冻结499edf54、前向绑定9efd500f。22/22新增、172/172相关、root898/898、基线94/94、类型/Server编译/完整源码lint及精确main守卫PASS（11页/42能力/56累计UI路径）。干净完整源码039e9f5d477c629a3e0134f1db21922aa59300c8默认Browser/build20261016-001315通过，订单来源仍disabled。首次未绑定新决策的root891/898和基线88/94原日志保留；新叶节点/新blob解决漂移，旧证据hash不改。此Phase无UI变化或新真实读取；下段面板与截图按各自旧阶段阅读。

恢复tasks/active/ainuoke-payment-read-panel.md。本阶段150项客户端/原探测与实际一次性PG/API回归通过，类型、Server/显式Server UI串行构建、完整源码lint通过；新财务UI9/原物料UI9项实际Chromium通过，六宽度/七角色、展开字段、过期/撤权/取消及精确数字已验。源码cefe951d、build20261015-231629；新截图及receipt另存，非像素人工验收。后续root898/898、发布基线94/94、默认Browser构建及精确main守卫已通过（11页/41能力/56累计UI路径）；当前dist最后是默认Browser（quote/master browser、orderRead disabled）。此前存储证据按c235ca6e/931492af/b75bc7a9原阶段阅读。

真实读取额度已用完，当前无新增真实查询许可；不得凭本地代码、wire complete、目标verification hash或自动Goal继续推定授权。需要单独核实真实过滤/分页、具体SO/合同清单、备份与迁移/写入/激活范围。UI功能范围已批准不等于新像素人工验收；不操作宁波18443/18444、真实账号/业务DB或现有演示，不自动合并部署。

实际修后终态：test source 01d112b98e02d8aaacb4af14b4fa4522d6d3c207 / actualParent 49ff169b09e22f3891beab17ed2b6b605d168e31 / phaseBase f8ed7f33c911cc1ec52cf3b3d9432912ac5aa80f，renderSource 6d27d1e7fa1079f1830511068ff070791df310ab；canonical 2983 tracked files/0 overlay，复用dist 1211字节匹配文件。实际9/9、23202ms、0 fail/cancel/skip/timeout/overflow；语法/lint/YAML/8原phase体校验通过，旧50/179/27元数据changes=[]。完整原件hash见[证明](../tasks/completed/2026-10-26-payment-panel-ci-validation.md)。下一步最终守卫/复审后仅更新原PR130，未交付新修，不称新CI通过。
