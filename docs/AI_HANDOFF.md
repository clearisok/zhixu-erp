# Next · #357 订单取消

2027-01-03 · main **d957991a4d8c2199ec66bde798d61ec537def6cf** · `feat/module-357` 从干净基线 `bb19c70fa2babb5e1825d23cd9161a2f97fc2965` 开工。[开发回执](https://github.com/clearisok/zhixu-erp/issues/357#issuecomment-8306940948) · [验证及交付边界](tasks/active/issue357-cancellation.md) · [原主线接力](tasks/completed/2027-01-02-357/AI_HANDOFF.md)

恢复时核对独立工作树和绑定。按 D357 检查目录、采集和接收一致性、不可变凭据、共用批次及关账版本。仅开发、隔离测试及 PR，禁止据此执行合并或部署。

工程检查点 `cb201f8bf575d07e7b269a8423ec46cb90a8b3e4` 已核实远端。本地全量测试 1,171 项、发布基线回归 192 项、同步 171 项、排单执行与关账 238 项、跨模块集成 100 项、Next 浏览器 8 项均通过。各套件独立计数，存在重叠。两份规则文档的冻结证据已从该提交向前追加，未改动历史截图或凭据。

[PR #363](https://github.com/clearisok/zhixu-erp/pull/363) 首轮来源 CI 在旧订单交期维护上失败。后续提交恢复原订单锁语句，按 D357 取消记录区分旧生命周期。交期及并发测试 42 项通过，完整交付结论与 CI 回链 #357。

第二轮来源 CI 在 `c12b6cba8bb386bff7d47cba198a48668bc4f1d3` 复现到料并发测试观察不到锁的问题。按数据库实际阻塞关系核对两段等待后，手工到料 44 项通过。详见上方验证记录。

[同步授权](https://github.com/clearisok/zhixu-erp/issues/357#issuecomment-8308538857)仅适用于在 #357 同步主线。首次将 [#360](https://github.com/clearisok/zhixu-erp/pull/360) 所在主线同步至 #357。同步前分支 `0c574d69c89288bf8b2fbfbd4ba813a0f715dedf`。保留[文件接收进度接力](tasks/completed/2027-01-02-357/main-360-AI_HANDOFF.md)及原验证材料，未授权本 PR 合入主线或部署。

同步提交 `05513bcf95a9b8a8512760184f717e80ab568017` 的父提交分别为原 #357 分支和核实的主线。两份 D357 文档逐字节复核一致，保留原始证据，追加该提交对应的新版本。复测结果回链 [#357](https://github.com/clearisok/zhixu-erp/issues/357)。

同步后本地复测通过。全量 1,174 项、发布基线 192 项、交期 42 项、手工到料 44 项、取消与关账等集成 19 项、Next 浏览器 8 项和上传断线恢复 1 项。不同套件存在重叠。远端以本次最终提交的检查为准。

分支 `27be616ea7c9762a8bbc0935f2ad2171445e5490` 随后与 [#361 主线](https://github.com/clearisok/zhixu-erp/pull/361) 同步。保留[连续浏览接力](tasks/completed/2027-01-02-357/main-361-AI_HANDOFF.md)及历史记录。核对取消过滤、写入保护、滚动和导出。

同步提交 `2d5a123699c71645c71ffaed71d2b66638ed6b83` 保留 D357 和 D358 两个决策分支及原业务规则。补充缓存时间不变时的连续滚动回归，核对取消后版本变化、合同集合、明细与导出。以 [#357](https://github.com/clearisok/zhixu-erp/issues/357) 回链的最终提交验证结果为准。

分支 `3864046c30e81ff558155ce6cd85dc8c7b124aaf` 随后与 [#364 主线](https://github.com/clearisok/zhixu-erp/pull/364) 同步。保留[物料规格换算接力](tasks/completed/2027-01-02-357/main-364-AI_HANDOFF.md)及历史记录。核对物料规格、取消过滤、平铺浏览与导出。

同步提交 `e32fd22e05515eaa819804abd06aaaf8b4abd319` 保留 D357、D358、D362 的完整决策历史和规则文本。取消过滤保留于物料需求和导出读取，规格限制保留于物料提交路径。以 [#357](https://github.com/clearisok/zhixu-erp/issues/357) 回链的最终提交复测结果为准。

分支 `ac164c93462afd313fa0d8211dbb35cbade4e910` 随后与 [#365 主线](https://github.com/clearisok/zhixu-erp/pull/365) 同步。保留[付款资料接力](tasks/completed/2027-01-02-357/main-365-AI_HANDOFF.md)及历史记录。两侧业务代码改动路径不重叠。

同步提交 `6f419b33a980af3e58917894ba6cd8cbf0d62cdf` 保留付款资料 D359 及上述决策的完整历史。#357 的非文档内容与此前三项 CI 通过的 `ac164c93462afd313fa0d8211dbb35cbade4e910` 一致。以 [#357](https://github.com/clearisok/zhixu-erp/issues/357) 最新记录核实交付。

分支 `f16704609717bcdf03c7f8622faf5d173384e28a` 随后与 [#372 主线](https://github.com/clearisok/zhixu-erp/pull/372) 同步。保留[演练治理接力](tasks/completed/2027-01-02-357/main-372-AI_HANDOFF.md)及历史记录。两侧业务代码改动路径不重叠。
