# 织序 Next · 建单前检查分项原因

2026-12-30 · main **9b28a0b0177ce714e10e5622ebf6ca9f796ebe62** · [#289 v2.3 分项原因](tasks/active/issue289-reasons.md) · [用户决定](https://github.com/clearisok/zhixu-erp/issues/289#issuecomment-8210172279)

[#310 已发布](https://github.com/clearisok/zhixu-erp/issues/289#issuecomment-8210087442)，当前增量在原异常区显示失败字段和影响行数，检查保持只读。不变更数据库、采集、接收、开票分摊或建单条件。

先核实 CI 和合并版本，配对备份和隔离恢复后切换网页与个人服务。由本人重新连接后只读复核，用户验收另记。[前序记录](tasks/completed/2026-12-30-before-289-reasons/CURRENT_STATE.md)

## 主线整合

[整合授权](https://github.com/clearisok/zhixu-erp/issues/289#issuecomment-8211795527) · [主线完整记录](tasks/completed/2026-12-30-before-289-reasons/after-308-CURRENT_STATE.md)。保留 [#311 经纬标志](tasks/active/issue311-jingwei.md) 与 [#275 报价恢复](tasks/active/issue275/quote-recovery-v39.md)。报价编辑恢复仍只限当前页面，保存或上传结果不明时先核对。#312 和 #308 均已独立发布。本次仅按原范围更新开票检查，使用整合后的 CI 结果。
