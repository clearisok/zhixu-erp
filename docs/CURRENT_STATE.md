# 织序 Next · 本人原单只读回查

2026-12-30 · main **db55896c006914e7fe00cd9e95adcd8f7fb859e5** · [#289 v2.5 本人原单只读回查](tasks/active/issue289-readback.md) · [授权](https://github.com/clearisok/zhixu-erp/issues/289#issuecomment-8214282523)

[#317 已上线](https://github.com/clearisok/zhixu-erp/issues/289#issuecomment-8213972669)。本次只增加后台回查。按本人已知付款单号的历史记录，核实单头、状态、付款方式、逐行关联、分摊和金额。禁止代登、生成、补保存和改回执。回查不能释放原占用。界面和数据库不变。

完成 CI 后按批准范围合并、备份、隔离恢复、排空，再更新 Next 个人服务和应用。内网端使用原有只读协议，无需切换。通过本人连接只读查证，结果和用户验收分别记录。[上阶段](tasks/completed/2026-12-30-before-289-readback/CURRENT_STATE.md)
