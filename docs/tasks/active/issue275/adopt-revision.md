# Next 经销报价 v3.5 · 关联订单采用新版价格

[用户决定](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8174621650) · [草稿 PR #276](https://github.com/clearisok/zhixu-erp/pull/276) · [前序按方案确认](per-plan-confirm.md)

从干净的 `chore/quote-preview-design-275` 分支 `d9943848214fa012b143664d725b90dc672ee9e7` 继续。客户对价格方案的确认与跟单员更新订单分开操作。以下金额与截图均使用隔离的模拟数据。

## 本机验收

1. 同一合同中，粉色 1,000 件用素色，藏青×奶白 500 件用彩条。只确认一个方案时保留原成交。两个方案都确认后，在[关联订单](verification-adoption/follow-up-ready.png)点「采用新版价格」。本单未用到的方案不影响操作。
2. [核对价格](verification-adoption/follow-up-compare.png)时，粉色由 ¥31.00 变为 ¥32.00，增加 ¥1,000.00。彩条由 ¥36.00 变为 ¥33.70，减少 ¥1,150.00。整单 ¥49,000.00 → ¥48,850.00，减少 ¥150.00。[手机](verification-adoption/follow-up-compare-mobile.png)可逐色查看。取消时成交不变。点击「确认采用」后[仅此订单更新](verification-adoption/follow-up-applied.png)，保留以前的成交记录。
3. 有单独议价时，[每个议价颜色都要选择](verification-adoption/follow-up-choices.png)，初始不预选，选择齐全才可提交。以原确认 ¥31、实际 ¥30、新确认 ¥32 为例，可按新版 ¥32 成交，也可保留每件减 ¥1 的差额，按 ¥31 成交。不同颜色可以选不同方式。[混合选择](verification-adoption/follow-up-chosen.png) · [手机](verification-adoption/follow-up-chosen-mobile.png)。

## 实现与验证

沿用订单商业依据的预览与确认接口。服务端核实跟进关系、颜色映射、数量、计价交期、锁定状态与采用权限，读取适用的新版确认价。客户端仅传选择，确认时服务端重新校验预览与订单版本。价格或订单变化时整单停止，须重新预览。重试原请求不会重复采用。历史依据、手工改配及同修订汇率调价规则保留，无需数据库结构变更。

类型检查、服务端构建、lint、普通与 Next 前端构建通过。隔离 PostgreSQL 回归 96 项，Next 浏览器回归 11 项通过。相关测试见 [服务端](../../../../server/integration/quote-follow-up-adoption.integration.test.ts)与[逐色浏览器操作](../../../../server/integration/next-quote-color-ui.integration.test.mjs)。本次核对主线 `67667661787497482d7fc5a32dd9eab7acb0a4cc`，未操作真实订单，未合并或部署。

普通订单页附加回归运行 25 项，24 项通过。旧脚本 `order-commercial-ui.integration.test.mjs` 等待「订单商业依据」超时，在本次改动前的 `d9943848` 独立构建同样复现。当前页面使用「维护来源」，本次未修改旧版界面或该脚本。

功能提交 `50be4bf66cdff9b315205e9b46b96fdb9fd120e3`。单元测试 1,153 项和发布基线测试 192 项通过。发布基线检查覆盖 44 个界面文件。

## 2026-12-29 · 合并前核验

[发布授权](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8175562403)。正式 Next 的保存提示维持 v3.5 文案，其他 Server 界面沿用原有提示。加工报价浏览器回归在修改前复现旧提示超时，修复后原脚本 8 项全过，覆盖仅工价账号保存、金额隐藏与既有成交不变。

合并前同步 #295 的主线 `ab5fef121e78ab5993fc3625f3f912720a44089c`，双亲提交 `aeb573282f4df1446c12482bc5f4fa6ea2079816`。保留双方记录和全部旧证据。同步后类型检查、lint、服务端及前端构建、单元 1,153 项、基线 192 项、隔离 PostgreSQL 96 项、Next 浏览器 11 项通过。普通服务器构建复测加工确认 8 项和后续订单、物料、出运、付款及关账回归 81 项通过。
