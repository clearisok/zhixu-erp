# 织序 Next · 面辅料国内领料与跨日冲销

2027-01-01 · main **4a1b2e22c2f493934e931bee2cb92ebb5342fe17** · [PR #313](https://github.com/clearisok/zhixu-erp/pull/313) · [第三批整合授权](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8284024317) · [#309 v1](../../active/issue309-domestic.md)

仅已核实的面辅料国内领料从未出运和未关联出运待核中排除。超出单页时，须用候选日期覆盖整款明细，避免遗漏其他日期的冲销。缺少完整依据继续待核。普通和含多余仓分别计算，原出库数、成本、需求与到厂不变。

保留主线的成衣需求计算、订单同步、批次核对、已上传发票对账及按人分项授权。额外补读默认关闭。本次整合仅使用隔离数据，远端检查、合并与统一发布由整合对话负责，用户验收。

[整合复测](../../active/issue309-domestic.md#整合复测)通过。

[整合前主线](../../completed/2027-01-01-313-sync/main-CURRENT_STATE.md) · [原分支](../../completed/2027-01-01-313-sync/313-CURRENT_STATE.md) · [操作](../../../features/NEXT_DESK.md) · [内网权限](../../../features/NEXT_EDGE.md)
