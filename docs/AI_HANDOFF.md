# Next · 登录前的信息保护

2027-01-02 · main **949da6ee67368e2b51edbc1329ba3114cf0bcced** · [#366](https://github.com/clearisok/zhixu-erp/issues/366) · [#369](https://github.com/clearisok/zhixu-erp/pull/369) · [同步授权](https://github.com/clearisok/zhixu-erp/issues/366#issuecomment-8309961956)

`fix/366-next-public-entry` 从干净的 `91d7aec18973629e43565efa9264b56c9cbc6375` 同步 #365 后的主线。保留付款资料、收票对账及物料追踪，核对独立登录页、工具权限和报价导出。D366、D359 和 D362 均适用。授权仅限更新修复分支、复测和交付 PR，禁止合入 main 或部署。复测条件见[任务记录](tasks/active/issue366-login.md)。

[主线接力](tasks/completed/2027-01-02-366-after-365/main-AI_HANDOFF.md) · [同步前接力](tasks/completed/2027-01-02-366-after-365/pr369-AI_HANDOFF.md)

同步提交 `f03fb492c6e2a73c655173e17ebaaaded13fc068` 已按两侧决策原文绑定发布证据。全量 1,174 项、发布基线 192 项和针对性验证通过。使用隔离数据确认付款与收票两个入口刷新登录后分别返回目标页。远端检查和审查状态见 [#366](https://github.com/clearisok/zhixu-erp/issues/366)。
