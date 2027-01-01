# 织序 Next · #286 开票需求

2026-12-28 · main **1ef60e2b6fca468e78c80ac172d0c89aac73b4b4** · [v2 范围与验收](tasks/active/issue286-invoice-plan.md) · [前次接力](tasks/completed/2026-12-28-before-286/AI_HANDOFF.md)

[PR #287](https://github.com/clearisok/zhixu-erp/pull/287) 在 v1 基础上增加「供应商版」与「核对与调整」。先核对试算预览、确认后复制及打印，再验证修改金额或规则后旧稿失效。隔离 Chrome 已核对确认前后、移动端、未选组、内销与费用。对外文件仅留在本机供用户核实，未发送。

`feat/286-invoice-plan-limits` 从上述干净主线起步。[实现提交](https://github.com/clearisok/zhixu-erp/commit/c86bcefa5fb96f90bd77e0259549973a6225cefc) 已核对远端，候选构建、工具箱浏览器与接口、数据库和基线检查通过。D286 的决策证据取自该提交。原表只在本机验证。后续查看 [#286](https://github.com/clearisok/zhixu-erp/issues/286)，等待人工复核。未批准合并或部署。发布前须核实其他分支的迁移顺序、0080 及列授权，确保网页和私有服务同版。
