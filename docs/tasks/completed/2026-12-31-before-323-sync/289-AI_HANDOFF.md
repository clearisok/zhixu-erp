# 织序 Next · 开票需求双入口

2026-12-31 · main **529a4bafb0681fb005a3557d83c598089f59895b** · [#289 v2.7 A 双入口与原草稿更新](../../../tasks/active/issue289-existing-pp.md) · [用户决定](https://github.com/clearisok/zhixu-erp/issues/289#issuecomment-8246216114)

[已上线版本](https://github.com/clearisok/zhixu-erp/issues/289#issuecomment-8216925958)仍为 #320。当前分支仅本机开发和隔离测试。开票需求对所有已登录用户提供表格与本人 PP 两种来源，内网核平后独立确认。已有 PP 仅更新原单，不能新建。原工具权限和真实数据不变。

已验证模拟上游、临时 PostgreSQL、浏览器和内网执行。未验证真实 ERP 权限、表单和回执。下一步为独立评审，合并和部署另行授权。与 #315 共享个人服务，合并时须保留双方独立能力和保护。[上阶段](../../../tasks/completed/2026-12-31-before-289-existing-pp/AI_HANDOFF.md)

[PR #323](https://github.com/clearisok/zhixu-erp/pull/323) 与 [PR #318](https://github.com/clearisok/zhixu-erp/pull/318) 在临时副本联测，已修复共享草稿传输对独立构造命令的兼容问题。断网执行 53 项与服务和浏览器 32 项通过。未合并分支。后合入的一方仍需按[整合说明](../../../tasks/active/issue289-existing-pp.md#与-315-的兼容性)复核授权和发布清单。
