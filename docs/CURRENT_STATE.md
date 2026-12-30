# 织序 Next · 报价编辑恢复

2026-12-30 · main **63114b38fadbd5ad1f308b1d17ff2714fe22bc8b** · [#275 v3.9](tasks/active/issue275/quote-recovery-v39.md) · `feat/quote-edit-recovery-275`

本次交付限报价明细。同一报价并发保存时，保留当前页的输入，按字段核对后手动保存。品牌汇率和空辅料用量可在原页纠正，切换方案可取消。多文件上传按文件反馈，只有明确未上传的文件可以重试。

沿用 v3.8 的报价计算、确认锁版及订单规则。无数据库变更。恢复只限当前页面，刷新或关闭将丢失未提交输入和待传文件。仅用本机隔离测试数据，待 PR 审核和人工验收，未合并或发布 v3.9。

[主线开票、报价和订单限制](tasks/completed/2026-12-30-before-quote-275-v39/CURRENT_STATE.md) · [本次验收步骤](tasks/active/issue275/quote-recovery-v39.md)

同步 [#305](https://github.com/clearisok/zhixu-erp/pull/305) 后保留[手机主屏幕名称、图标及前序交接](tasks/completed/2026-12-30-before-quote-275-v39/after-305-CURRENT_STATE.md)。本次恢复交互限 Next，原 Server 退出时保存结果不明仍停留在原确认框。
