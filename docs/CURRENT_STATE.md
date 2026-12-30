# 织序 Next · 报价编辑恢复

2026-12-30 · main **45d18e72404f773425f6a88b5b88016ea207b596** · [#275 v3.9](tasks/active/issue275/quote-recovery-v39.md) · `feat/quote-edit-recovery-275`

本次交付限报价明细。同一报价并发保存时，保留当前页的输入，按字段核对后手动保存。品牌汇率和空辅料用量可在原页纠正，切换方案可取消。多文件上传按文件反馈，只有明确未上传的文件可以重试。

沿用 v3.8 的报价计算、确认锁版及订单规则。无数据库变更。恢复只限当前页面，刷新或关闭将丢失未提交输入和待传文件。开发验证仅使用本机隔离数据，正式 Next 发布结果和人工验收分别记录。

[主线开票、报价和订单限制](tasks/completed/2026-12-30-before-quote-275-v39/CURRENT_STATE.md) · [本次验收步骤](tasks/active/issue275/quote-recovery-v39.md)

同步 [#305](https://github.com/clearisok/zhixu-erp/pull/305) 后保留[手机主屏幕名称、图标及前序交接](tasks/completed/2026-12-30-before-quote-275-v39/after-305-CURRENT_STATE.md)。本次恢复交互限 Next，原 Server 退出时保存结果不明仍停留在原确认框。

[本次授权](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8209988523)包括合并 #308 和发布正式 Next。已同步 [#310 建单前检查](tasks/completed/2026-12-30-before-quote-275-v39/after-310-CURRENT_STATE.md)。独立保留个人服务版本，报价恢复只需切换网页应用。发布和验证结果见 [#275](https://github.com/clearisok/zhixu-erp/issues/275)。

[同步 #312 后的品牌和开票交接](tasks/completed/2026-12-30-before-quote-275-v39/after-312-CURRENT_STATE.md)。保留新标志、个人服务和原主屏幕配置，报价编辑功能范围不变。
