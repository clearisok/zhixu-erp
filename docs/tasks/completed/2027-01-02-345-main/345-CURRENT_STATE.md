# 织序 Next · 托管成本核算

2027-01-02 · main **418778a833fa632f94588b9d93747387ab1285ba** · [#335](https://github.com/clearisok/zhixu-erp/issues/335) · [开发范围](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8297238261) · [证据及发布前提](tasks/active/issue335-cost.md)

此分支以本人请求号登记同步和汇率保存，复核原会话后同事务追加报告及回执。页面只重查原任务，已提交记录按编号校验回看。正常退服先等待核算和 HTTP 结束。换版保护与异常中断核实见[运行说明](features/COST_TOOL.md#托管版回执与换版保护)。

主线包含侧栏立即切换、国内领料、报价和月度核对。本轮不改动这些模块、成本公式、只读通道、公共采集或独立工具的账本。此前的上线记录和其他工作的授权边界见[上一轮状态](tasks/completed/2027-01-02-before-335/CURRENT_STATE.md)。

仅使用隔离合成样本。现场无旧回执，无法恢复当时未提交的结果。尚未合并、部署或完成业务验收。首发需另行授权并核实独占窗口、备份和回退条件。
