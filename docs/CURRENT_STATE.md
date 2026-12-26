# 织序 Next · 当前状态

2026-12-26 · main **2fc11be02cf05ac1d5dc6ba1734baba15274d270** · [#261](https://github.com/clearisok/zhixu-erp/pull/261) · [#262](https://github.com/clearisok/zhixu-erp/pull/262) · [#260](https://github.com/clearisok/zhixu-erp/pull/260)

主线已纳入 [W18–W28](tasks/active/issue254-weaveops-ok.md)、[报价与关账 V5](features/QUOTE_FX_LEDGER.md)和[按开工跟进与四档出运风险](tasks/active/issue230-c1-shipping-risk.md)。[22:04 发布记录](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8094944888)指向 `d315fc1cb2f0bb114377abb4313a0bc9bd656c2c`，22:10 上海时间复查 Next 公开构建信息为 d315fc1c，健康检查正常。

本兼容分支保留[线上管理员成本核算](features/COST_TOOL.md)。与该发布提交逐文件核对，所有非 docs 路径及文件模式一致。本轮仅处理冲突，不重新发布，不改配置、业务口径或数据。目录日直接计价仍按[原发布范围](https://github.com/clearisok/zhixu-erp/issues/204#issuecomment-8093387099)关闭，0077 为已有迁移。

[成本核算 #245](https://github.com/clearisok/zhixu-erp/pull/245) 的自购面料状态增量和[出运入口 #259](https://github.com/clearisok/zhixu-erp/pull/259) 分别评审，未并入此分支。后续如主线或现网前进，先核对应用、成本读取、个人服务、采集和数据库版本，保留现网已启用的功能。

兼容分支已对齐本页所列 main，原始决策与两边的历史依据均已保留。独立本机构建、发布基线及回归通过，详见[工程核对](AI_HANDOFF.md)。

[同步前主线](tasks/completed/2026-12-26-before-261-current-sync/main-CURRENT_STATE.md) · [同步前兼容分支](tasks/completed/2026-12-26-before-261-current-sync/compat-CURRENT_STATE.md)
