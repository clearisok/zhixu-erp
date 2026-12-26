# 织序 Next · 接力

2026-12-26 · main **2fc11be02cf05ac1d5dc6ba1734baba15274d270** · [#261](https://github.com/clearisok/zhixu-erp/pull/261) · [#262](https://github.com/clearisok/zhixu-erp/pull/262) · [#260](https://github.com/clearisok/zhixu-erp/pull/260)

2026-12-26 22:10 上海时间，用户在当前会话要求「先解决冲突」。从干净的 `chore/261-next-cost-compatibility`、`889f507707d8fd458c733716ff37cea73a51ea6d` 同步上列主线。共同祖先为 `0369a311a7228b809b0d79e70a8960d59ba3c7f8`。保留双方决策及发布证据，档案见下。仅当前状态、接力、索引和基线清单需要人工解冲突。成本页面影响记录沿用原有审批和精确路径。

[现网来源](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8094944888)是本机发布提交 `d315fc1cb2f0bb114377abb4313a0bc9bd656c2c`。它沿用原兼容分支，再按发布顺序纳入 #262 与 #260 的非文档文件。通过 Git 对象与模式核对范围，不改其他发布分支。以核实的 main 为源码检查基线，保留[历史浏览器证据](tasks/active/issue254-weaveops-ok.md)。本轮未部署，未代替人工业务验收。

合并点 `cfd1000f03fbb32b96d3615d39d5475160287f8d`。非文档文件与 d315fc1c 的 2,107 条路径、内容和模式全部一致。对上列主线、原兼容分支及发布提交试合并，均无冲突且文件树不变。两边共 795 条历史依据保留原值，新增一条决策合并记录。

本机类型检查、lint、普通构建、Junto 应用与服务端构建和源码发布基线通过。常规 1,130 项，基线自测 192 项，报价、物料、出运和成本回归 89 项，汇率、关账与开工跟进 33 项，成本合成测试 13 项，侧栏与成本授权专项 1 项，均通过。使用隔离 PostgreSQL 和 Chromium，未访问线上业务数据。

[同步前主线](tasks/completed/2026-12-26-before-261-current-sync/main-AI_HANDOFF.md) · [同步前兼容分支](tasks/completed/2026-12-26-before-261-current-sync/compat-AI_HANDOFF.md)
