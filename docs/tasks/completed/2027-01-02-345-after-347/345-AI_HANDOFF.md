# Next 成本核算 · PR #345

2027-01-02 · main **4ecbfdbb3f5131225794f95832bf8d9ac76d48d9** · [PR #345](https://github.com/clearisok/zhixu-erp/pull/345) · [同步授权](https://github.com/clearisok/zhixu-erp/issues/335#issuecomment-8298009984) · [复测材料](tasks/active/issue335-cost.md)

`fix/335-cost-receipts` 上次同步后 #343 合入主线。从干净的 `e58a25c224382ccabe37da7cbbcddfd9ecf7a0aa` 同步最新版，保留 D342、D335 和前序决策。网页服务入口同时保留根地址的会话判断和退出时等待核算完成。以 `8adc39d64b9547df7c7c43ae88dfb51d544eda57` 绑定整合证据。原测试的文档批次超过 64 MiB，已在测试中按摘要首位重新分成两批，所有上限与校验保留。登录、核算、目录、附件和发布回归均通过。

仅交付原 PR 并回链 [#335](https://github.com/clearisok/zhixu-erp/issues/335)，不合入主线、不部署或操作真实业务。其他任务的授权以各自 Issue 为准。

[原主线](tasks/completed/2027-01-02-345-after-343/main-AI_HANDOFF.md) · [原分支](tasks/completed/2027-01-02-345-after-343/345-AI_HANDOFF.md)
