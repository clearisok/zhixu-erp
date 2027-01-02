# 织序 Next · 合同金额核对与待上传清单

2027-01-02 · main **c92caff17308eacd328d8a5668bdfb2b5a6ab998** · [#353 合同金额与统一确认](tasks/active/issue353-contract-queue.md) · [v1 用户授权](https://github.com/clearisok/zhixu-erp/issues/353#issuecomment-8299718091)

`fix/353-contract-review-queue` 从上述干净主线实施 D353。只调整 Next 的合同核对与本人确认，不改外部引擎或内网传输协议。网页与个人服务需配套更新。保留读写权限、时区挂载和每份回执。旧页面不得直接提交差异合同。

核对[隔离回归](tasks/active/issue353-contract-queue.md)与最新 CI 后才可合并。正式发布前确认双端当前版本、在途任务、备份与回退，发布后只读核验。本人重新核对并确认真实上传。

[合并与发布记录](https://github.com/clearisok/zhixu-erp/issues/353) · [上次主线原文](https://github.com/clearisok/zhixu-erp/blob/c92caff17308eacd328d8a5668bdfb2b5a6ab998/docs/AI_HANDOFF.md)
