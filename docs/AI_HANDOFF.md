# Next 艾诺科个人连接

2027-01-01 · main **9719453d6a9cf90d32bd4608353f056895f4fd79** · `fix/332-keep-personal-session` · [#332 v1 与用户决定](https://github.com/clearisok/zhixu-erp/issues/332)

按 [D332](DECISION_LOG.md#d332--个人连接取消空闲清理) 仅移除内网个人进程的空闲清理。断网模拟满一小时及八小时仍复用原会话。上游到期和撤销连接仍会清除。保持原应用、公共采集、权限、存储与自动登录策略。合并、部署与用户验收另行确认。

[实现提交](https://github.com/clearisok/zhixu-erp/commit/931b55ab87d8e56156954f7897cd99f1eafe5c9e) 已核对远端。Python 3.12 配合已校验的测试引擎，桥接 298 项、内网 35 项和个人账号 6 项通过。默认回归 1,168 项、发布回归 192 项、源码基线检查通过。用例使用隔离数据和模拟时钟，未做个人真实登录。

[前一阶段接力](tasks/completed/2027-01-01-before-332/AI_HANDOFF.md) · [状态](CURRENT_STATE.md)
