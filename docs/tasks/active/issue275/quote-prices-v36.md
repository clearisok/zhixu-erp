# Next 经销报价 v3.6 · 价格对照、报价删除与连续录入

[需求与授权](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8176925163) · [成本口径](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8177003942) · [报价页与保存补充](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8177151086) · [前序版本](adopt-revision.md)

2026-12-29 从已核实的 main `676542daff0fbd03bdf0091bbaf065b951b7a935` 和干净工作树开始，分支 `feat/quote-prices-275`。范围限本次报价中心反馈，沿用 Next 服务端报价、方案成本和订单来源。无数据库迁移。以下截图由本地隔离的 Next 使用模拟数据生成，角标为构建时的基线版本。

## 金额和查看入口

| 同一方案 | 成本价 | 报价 | 确认价 | 单件差额 |
| --- | ---: | ---: | ---: | ---: |
| 待确认 | ¥105.00 | ¥115.00 | — | — |
| 客户已确认 | ¥105.00 | ¥115.00 | ¥112.00 | +¥7.00 |

- [工作台](verification-v36/quote-1440.png)并列四项金额。成本价取相同修订、方案和汇率下成本页含加成金额。可计算但未单独复核的旧方案标明「未复核」，缺资料标为「待补」。确认价或成本缺失、来源待核时差额显示「—」。预览窗口仅显示试算差额。内部汇总逐方案算差额后再汇总，客户文件不带内部成本。
- [版本与价格](verification-v36/plan-price-comparison.png)在相同四项金额之外按权限补充目标价、汇率、报价工价、确认日期和在用订单。可进入成本明细、价格依据、报价单和[历史调价](verification-v36/history-overview.png)。客户确认与订单实际成交保持独立，部分确认不改变订单。
- [报价页](verification-v36/entry-price-1440.png)与[手机视图](verification-v36/entry-price-390.png)把成本价、报价、报价加成前金额和四项构成合为一区。在方案编辑左侧的「报价设置」调整报价加成率，不改方案已复核的成本加成。
- [删除确认](verification-v36/delete-quote.png)显示报价身份和整份移除的后果。有删除权限且不是只读状态才有入口。任一版本已确认或有关联订单均阻止删除，包含隐藏的历史记录。服务端在版本和权限检查后加锁复核，沿用逻辑删除与审计。

## 保存和附件 · [v3.6.1 自动续存](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8178776952)

[浏览器延迟测试](../../../../server/integration/next-quote-background-ui.integration.test.mjs)分别延迟真实草稿写入的回包和图片上传。等待时编辑备注、改工价并切换三个页签。点击一次「保存草稿」，第一轮等待期间的修改自动合并到第二次保存。若第二轮又有修改，第三次自动保存。没有新修改时显示「已最新」，不再发起请求。单独上传附件期间的表单修改仍由用户保存。刷新后核对备注、工价、原款式图及新增附件。

仅在上一次保存成功且报价、修订、方案和版本都匹配时继续。重新核对精度、用量和跨方案成本同步范围，不复用上轮选择。切换方案等待写入完成。若其他用户在两次保存之间抢先写入，续存收到 409 后停止，保留最后输入和对方已保存的数据，不自动覆盖或重试。

## 工程验证

隔离 PostgreSQL 用例涵盖[整份报价删除限制](../../../../server/integration/quote-delete.integration.test.ts)、[权限过滤](../../../../server/integration/quote-price-summary.integration.test.ts)与[成本和内部汇总](../../../../server/integration/plan-estimate-summary.integration.test.ts)。浏览器用例覆盖删除取消与提交、按颜色分别确认、金额与调价记录、报价设置、手机布局和写入冲突。未操作正式数据，等待用户业务验收。本次交付不含合并或部署。

程序提交 `bca5504c576171455624214c1484291ea6b3da3a`。本机类型检查、服务端构建、ESLint、标准与 Next 前端构建通过。通用测试 1,153 项、前端权限与会话 167 项、隔离 PostgreSQL 254 项、Next 浏览器 12 项通过。以当前 main 为基线核对 18 个界面相关路径，单独运行发布基线测试 192 项通过（与通用测试有重叠）。
