# 报价中心 · 内部打印方案待评审

2027-01-02 · main **86c6cabd96f541181f629bca32f3e89117808948** · [#367 方案 v2](tasks/active/issue367/README.md) · [两页样张](tasks/active/issue367/internal-print-v2.pdf) · [排版要求](https://github.com/clearisok/zhixu-erp/issues/367#issuecomment-8309491725)

内部打印方案把基础资料、报价和完整成本明细合为一页，后续按上传顺序每页展示一张原图和对应图名。样张未嵌入实际排料图。客户导出、附件类型与模板维护范围见方案。源文件格式、款式图对客规则仍待评审。未改功能、权限或数据，未授权实施、合并或部署。

# Next · 物料追踪紧凑平铺与连续浏览

2027-01-02 · main **3f1560333baf1f02ce0082479e5cb1f2c28ef813** · [#362 紧凑平铺与规格换算](tasks/active/issue362-material-layout-spec.md) · [#361 连续浏览](https://github.com/clearisok/zhixu-erp/issues/358#issuecomment-8308877377) · [同步、复测与合入授权](https://github.com/clearisok/zhixu-erp/issues/362#issuecomment-8308881091) · [接力](AI_HANDOFF.md)

物料详情固定平铺，右上角可编辑订单组、配置字段、调整设置、导出和刷新。保留订单组、查询、跟进、个人视图和末尾的「全部列」。物料详情与出运建议每批最多读取 25 条物料，继续向下滚动时加载。筛选合计和 Excel 覆盖完整结果。版本变化时停止拼接，需重新读取。跟进和出运批次保留各自分页。

原核对链接、逐行确认、历史和出运口径保留。涤纶线码与个仅按明确一致的每筒规格换算，缺失或冲突待核。其他换算、原始记录、权限及 [#360 文件传输](tasks/active/issue353-upload-progress.md)不变。

[主线原状态](tasks/completed/2027-01-02-362-after-361/main-CURRENT_STATE.md) · [#364 同步前](tasks/completed/2027-01-02-362-after-361/pr364-CURRENT_STATE.md)。本机验证只用隔离样本。合入 #364 以前须确认该提交所有 CI 通过。未授权部署、线上设置变更或代替业务验收。
