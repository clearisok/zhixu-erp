# Next 经销报价 v3.4 · 在版本与价格页逐方案确认

2026-12-29 · [用户要求](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8174296709) · [草稿 PR #276](https://github.com/clearisok/zhixu-erp/pull/276) · [新修订初始状态](revision-confirmation.md)

从干净的 `chore/quote-preview-design-275` 分支 `3b4e5550e0ccb6ccdc51971e52df77900c140b0b` 继续。原先在「报价版本与价格」只能查看依据或进入报价单。按本轮标注，在每个可确认方案的「价格依据」左侧增加「确认价格」。确认成功后该行显示客户确认价，隐藏确认按钮。沿用工作台的权限、确认依据和版本校验，不增加批量确认。

## 本机模拟验收

1. 创建新版，两个方案均待确认。点素色的「确认价格」，填写客户确认价与依据，点「确认并留档」。核对[部分确认](verification-per-plan/plan-confirm-partial.png)和[手机视图](verification-per-plan/plan-confirm-phone.png)。素色显示已确认，彩条仍可确认。刷新后保留当前修订。
2. 打开[彩条确认弹窗](verification-per-plan/plan-confirm-review.png)，核对款号、修订、方案、数量、工价与单件差额。取消后彩条仍待确认。切换历史修订或只读账号，均没有确认入口。
3. 在另一新版先确认彩条再确认素色。[全部确认](verification-per-plan/plan-confirm-done.png)后两行均没有确认按钮。两次留档均不会自动替换已有订单的逐色成交价。要改变成交依据仍须在订单上预览并确认。

沿用 D275-V3.1 的整版明细锁定。报价版本页使用当前方案的估算版本校验，首次确认后清除已被替换的临时价格定位。接口区分经销与加工，只有经销报价显示此入口。无数据库结构、确认写入或订单计价规则变更。

## 工程验证

本机类型检查、服务端构建、lint、前端构建通过。单元测试 1,153 项、发布基线测试 192 项、隔离 PostgreSQL 测试 17 项、Next 报价与汇率浏览器回归 11 项通过。以主线 `67667661787497482d7fc5a32dd9eab7acb0a4cc` 核对本 PR 的 42 个界面文件。

截图来自隔离数据库和本机 Next 浏览器回归。构建标识为本轮修改的起点。仅供核对，待用户验收，未合并、未部署。
