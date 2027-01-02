# Next · 出运批次 #341 v4

2027-01-03 · main **d957991a4d8c2199ec66bde798d61ec537def6cf** · [范围与验证](tasks/active/issue341-freight.md) · [主线原文](tasks/completed/2027-01-02-341-v4/main372-AI_HANDOFF.md) · [同步前原文](tasks/completed/2027-01-02-341-v4/before372-AI_HANDOFF.md)

原分支 `feat/module-341` 已保留 #358 连续浏览和 #341 同船多票、分批实收。物料分页版本同时考虑新登记，避免翻页中途混用两个收货范围。保留双方决策记录。整合提交 `cd69d62e` 的基线、项目测试及发布回归已通过。到厂按本次所选明细的出库日与已登记到港日校验，预约出运不得签收。业务代码 `326ce8c3`、同步 #364 的 `33b41876` 及同步 #365 的 `4343ab6a` 均通过项目测试和 Next 专项回归。[操作截图和结果](tasks/active/issue341-freight.md#验收入口与结果)覆盖同船两票、分批数量和移动端。

已同步 [#364 物料追踪](tasks/active/issue362-material-layout-spec.md)，保留紧凑平铺、连续浏览、涤纶线按规格换算与出运分批实收。已同步 [#365 付款资料核对](tasks/active/issue359-payment-materials.md)。出运代码无交叉，付款验收及发布单独记录。保留 [#372 演练管理](features/NEXT_DRILL.md) 的运行边界，无正式环境操作。核查 [PR #368](https://github.com/clearisok/zhixu-erp/pull/368) 最新提交的检查结果，待用户验收。未合入主线，未上线，未在真实环境执行 0087。保留旧签收、到货事件和兼容读取。
