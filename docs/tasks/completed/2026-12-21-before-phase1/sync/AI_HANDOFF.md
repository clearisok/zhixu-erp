# 艾诺科可靠性修复：阶段2开发中

2026-12-06；本次成功fetch的main基线 **ab855176ee8721ed7e3e049a69850866b9be9269**，branch `fix/ainuoke-sync-reliability`，起点clean detached。Refs [Issue193](https://github.com/clearisok/zhixu-erp/issues/193)。

用户已明确批准第0–7节工程、隔离测试及独立会话的实时只读验证；不访问Production、不修改Junto、不部署、不恢复Worker、不启用清理、不删除历史或自动修正真实库。两次selected_source_invalid原始异常仍未知。

[统一计划及阶段结果](tasks/active/ainuoke-reliability-20261206.md)。阶段1集中500目标/50历史的统一分页配置、算术、断点代际及调用参数。Python214/214、Node定向4/4通过；Typecheck/Lint及阶段提交结果见任务末尾。完整采集证据、隔离、受控错误与审计工具仍在后续阶段，不宣称已修复全部可靠性或已实测支持500。

已请求独立会话配置路径，尚未发实时艾诺科请求。当前Junto应用只读声明190e452d、healthy；历史部署状态按原时点保留。下一步实现完整性双读/身份依据、单合同采集隔离和故障证据；每个Gate独立commit。

[旧main摘要逐字保全](tasks/completed/2026-12-06-before-ainuoke-reliability)。原#189部署工作及#192性能工作不由本任务改写。

阶段1内容已提交/安全push：`d2ac5328a8afe47f9b20d83ba09ff562269ede93`，远端精确核实。当前只补冻结文档前向版本；后续继续阶段2，最终Gate/PR尚未完成。


阶段2检查点见任务末尾和[可靠性协议](features/AINUOKE_SYNC_RELIABILITY.md)。新增v2读取/独立校验/Worker隔离、0068受控证据及隔离重放、只读审计/导出。Python229、Node17、新v2+合成PG5通过；旧catalogue测试夹具仍待迁移，全量根回归尚未完成。不得部署；继续手动/历史入口、诊断失败/重试等测试及最终交付。无新真实艾诺科请求、无Junto修改。
