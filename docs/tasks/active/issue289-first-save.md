# #289 v2.6 · 首次建单保存与回查

[用户决定](https://github.com/clearisok/zhixu-erp/issues/289#issuecomment-8215900620) · Codex 转录用户决定，2026-12-30 北京时间，省略账号及业务单号

> 批准修复首次建单没有自动选择电汇、填写分摊调整金额并保存的问题，同时兼容报关金额的小数精度差异，保存后自动回查核实。CI 全部通过后合并并部署到 Next 正式站
> 不送审、不付款。

沿用绑定的 `feat/module-289`，干净工作树从 fbcf03f2 快进至主线 79ced2a95990bfb4aeb9077ef556b0b69c08f6ae。仅限原单人名单、192 内网、本人主动确认的新申请。禁止补写、重建或释放既有单据。无 UI、数据库、内网协议或通用写权限变化。

## 行为

[此前的只读对照](https://github.com/clearisok/zhixu-erp/issues/289#issuecomment-8215824826)显示付款申请与待应付报表的报关金额精度不同。隔离复现时，旧版在生成后构造调整清单的精确比较处停止，尚未发出保存请求。

- [待应付及上限](../../../tools/ainuoke-bridge/ainuoke_bridge/plan_draft.py)保持原精度。仍需核实权限、重复、占用、历史规则、当前来源与每行分摊。只有新生成的唯一单号和主键才可进入保存。
- 付款明细按 DocumentID 对应待应付。BGAmount 只接受来源原值或以 Decimal 的 ROUND_HALF_UP 舍入到两位的值。不得舍入付款单返回值来掩盖其他精度的差异，数量、调整、付款和开票金额没有容差。
- [内网执行](../../../tools/ainuoke-bridge/ainuoke_bridge/edge_plan.py)沿用固定表单和当前会话，按明细主键构造调整，用电汇普通保存一次，禁用审批流程。保存回执及保存后动作完成后，重新查询同一单头和表单。核对未送审草拟、购销主体、备注、来源、数量、开票金额、每行调整与付款、合计及无额外费用。[历史回查](../../../tools/ainuoke-bridge/ainuoke_bridge/plan_readback.py)共用精度与状态判断。缺回执即使读回相符仍保留待核实，不重试。
- 仅按已核实的授权发布。两个站点备份、恢复、排空并验证版本、健康、单用户限制和通道。禁止在正式环境模拟建单，不自动更改旧回执或来源占用。

## 隔离验证

[桥接测试](../../../tools/ainuoke-bridge/tests/test_plan_draft.py) 295 项，覆盖进位、精确值、舍入边界、上限、同分不同原值及分以下结算差异。[内网模拟](../../../server/integration/edge-plan-check.py) 13 项，包含合成的 67 行反序明细、正负调整、电汇、唯一保存、自动回查、同额错位和重复拦截。内网与接口 28 项、[临时数据库及浏览器](../../../server/integration/toolbox-plan-records.integration.test.mjs) 11 项。验证用例存在交叉。实际新单验收由用户后续办理。
