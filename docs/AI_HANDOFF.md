# 织序 Next · 合同金额核对与待上传清单

2027-01-02 · main **cf92acd162f50259092ac0ae0d02a579f26c8fda** · [#353 合同金额与统一确认](tasks/active/issue353-contract-queue.md) · [v1 用户授权](https://github.com/clearisok/zhixu-erp/issues/353#issuecomment-8299718091)

`fix/353-contract-review-queue` 已同步上述主线并保留 D353。只调整 Next 的合同核对与本人确认，不改外部引擎或内网传输协议。网页与个人服务需配套更新。保留读写权限、时区挂载和每份回执。旧页面不得直接提交差异合同。

实现与 D353 冻结点 `ebaab42b7723ff9fdd05002ce561a0b12f07c841`。[隔离回归](tasks/active/issue353-contract-queue.md)已验证复核、撤销、刷新、取消均无上传，统一确认后每份仅提交一次。历史文档累计超过单批上限，测试改成沿用主线每批最多 64 条，原检查全部保留。所有最新 CI 通过后才可合并。正式发布前确认双端当前版本、在途任务、备份与回退，发布后只读核验。本人重新核对并确认真实上传。

保留 [#349 个人会话恢复](tasks/active/issue348-recovery.md) 和登录保护。本人启用且站内会话有效时可自动恢复或按需重连，暂停、解绑和停用均不恢复。恢复连接后需重新核对，旧的复核、上传和草稿确认不随连接恢复。接收端与内网个人端的发布由 [#348](https://github.com/clearisok/zhixu-erp/issues/348) 单独跟踪。

保留 [#356 逐单物料核对](https://github.com/clearisok/zhixu-erp/pull/356) 的完整报表拆合判定和缺失隔离，沿用已验证的旧行和时间，发布与真实核对见 [#354](https://github.com/clearisok/zhixu-erp/issues/354)。本次合同流程不改同步和采集。

保留 [#352 物料详情视图](https://github.com/clearisok/zhixu-erp/pull/352) 的自建视图优先与全部列置尾。#352 本次暂不发布。正式站只从核实的已发布版本加上 #353 的合同增量构建，核验源码与已合并差异一致，单独记录运行版本。

[合并与发布记录](https://github.com/clearisok/zhixu-erp/issues/353) · [同步前主线原文](https://github.com/clearisok/zhixu-erp/blob/cf92acd162f50259092ac0ae0d02a579f26c8fda/docs/AI_HANDOFF.md) · [同步前分支原文](https://github.com/clearisok/zhixu-erp/blob/816842ed490b47702c281db1bfe86ab2c58598d0/docs/AI_HANDOFF.md)
