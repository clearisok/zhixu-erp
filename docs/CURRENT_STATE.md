# 当前：艾诺科同步可靠性修复开发中

2026-12-06；main基线 **ab855176ee8721ed7e3e049a69850866b9be9269**（成功fetch核实），独立 `fix/ainuoke-sync-reliability` 从clean建立。[Issue193](https://github.com/clearisok/zhixu-erp/issues/193) / [实施计划与阶段证据](tasks/active/ainuoke-reliability-20261206.md)。

用户授权分页完整性、分层隔离、错误证据、恢复和只读历史审计工具的代码/隔离测试；禁止Production、Junto修改、真实业务写入、部署和Worker恢复，cleanup保持关闭。历史失败及证据保留，不重建两次已丢失的具体异常或补造4400差额。

阶段1已实现共享JSON分页目标500、历史50版本、边界算术和主要请求/校验/预算/断点/预检/Bridge/旧初始化参数接线。Python214/214、Node定向4/4通过；工程与实际500支持、全范围可靠性验收分开。新增v2完整性校验、合同隔离、受控证据/隔离重放及独立只读审计已接入开发执行路径；Python229、Node17、新协议及合成PG5通过。旧集成夹具/全量回归/手动历史入口补核仍在进行，不能用于真实恢复。

本轮只读inspect的Junto Staging应用声明190e452deae52f264474308458f83a41d5fe2d6e、healthy；本任务没有修改其服务。先前12/5审计记录Worker selected_source_invalid暂停，当前按用户要求保持暂停；没有用应用healthy替代Worker或业务验收。

实时验证等待独立会话配置；准备限定合同/报告50与500对照、保留行重数和身份/字段/数量差异。无真实结果不得宣称分页完整或历史漏同步。阶段完成后交付PR、影子/灰度/恢复/回滚门槛，等待发布授权。[旧摘要](tasks/completed/2026-12-06-before-ainuoke-reliability)保留原日期/版本/限制。
