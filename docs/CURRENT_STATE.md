# 织序 Next · 物料详情导出

2026-12-29 · main **ffc3399497d23825999254ba9b8921f5cc84a736** · [#292 方案与验证](tasks/active/issue292-material-page-excel.md) · [原 #289 状态](tasks/completed/2026-12-29-before-292/CURRENT_STATE.md)

物料追踪的「物料详情」列表可在「原核对」左侧点「导出数据」，下载当前页明细。导出沿用订单组、检索、排序、列选择和分页，分组时保留款号。筛选合计覆盖所有匹配页，未写入本页明细。

仅前端候选，未部署，待评审及岗位验收。无新增接口、采集、授权或数据库变更。保留 [#289 开票记录](tasks/active/issue289-plan-records.md) 的启用限制及 [#284 内网写入暂停](features/NEXT_EDGE.md)。

# 织序 Next · 历史签收与开票记录联合候选

2026-12-29 · main **2ca43a5840f8636c68792fd8113002c811a6c4bc** · [#283 历史签收](tasks/active/issue283-outbound.md) · [#289 开票记录](tasks/active/issue289-plan-records.md) · [联合发布授权](https://github.com/clearisok/zhixu-erp/issues/283#issuecomment-8171857179)

同步时 Next 网页为 `94ca5362`，个人工具为 `199b7a23`，0078、0080 已应用，0081 尚未应用。[内网接收、只读采集与 #284 边界](features/NEXT_EDGE.md)保持。实际版本以 [#283](https://github.com/clearisok/zhixu-erp/issues/283) 和 [#289](https://github.com/clearisok/zhixu-erp/issues/289) 的发布证据为准。

[出运 v3 隔离验证](tasks/active/issue283-outbound.md#v3-评审验证)中，七票原人工登记日期全部恢复，两票保持在途，历史签收全表未变。仍须匹配归档和当前整票，保留单位与数量限制。实际发布后须再次核验。

[#291](https://github.com/clearisok/zhixu-erp/pull/291) 已合入主线。0081 新增本人开票记录、申请事件和对应权限。保留仅保存不建单、管理规则与收票对账边界。专用内网付款草稿默认关闭，禁止自动重发。原上传、收票写入和旧公网继续停用。实际建单与业务验收均需独立确认。

[出运评审原文](https://github.com/clearisok/zhixu-erp/blob/dd1a471760838cc2cb7732afe66582e433217c6f/docs/CURRENT_STATE.md) · [开票评审原文](https://github.com/clearisok/zhixu-erp/blob/2ca43a5840f8636c68792fd8113002c811a6c4bc/docs/CURRENT_STATE.md)
