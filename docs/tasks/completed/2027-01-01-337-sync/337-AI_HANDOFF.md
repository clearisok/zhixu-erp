# 织序 Next · 合同与发票上传批次核对

2027-01-01 · main **4bda2aee2c04236652af3d062c1afaf94f83ef19** · [#326 v1.1 上传批次核对](https://github.com/clearisok/zhixu-erp/issues/326#issuecomment-8278347894) · [授权与隔离验证](../../active/issue326-batch-review.md)

`feat/module-326` 由 #329 后的分支快进至 #322 合入后的主线。只改 Next 上传界面及个人服务的在线复核提示。交付结果回链 [#326](https://github.com/clearisok/zhixu-erp/issues/326)。后续合并、部署需另行授权，应用与个人服务须配套升级。不要改写附件标记或自动补传。

## 已合入的出运批次页头 v1

2027-01-01 · main **cdeb494d55e31be7f618a50083b83401ae4417ad** · [PR #322 · 出运批次页头 v1](https://github.com/clearisok/zhixu-erp/pull/322) · [整合与发布授权](https://github.com/clearisok/zhixu-erp/issues/321#issuecomment-8277646005)

`fix/321-transit-header` 在出运页头提交 `233e25c4` 上整合已发布的工具箱授权版。发布清单按当前主线校准，保留双方记录，不改业务代码和数据库。

核对直采全局与单合同的同步时间、窄屏告警、刷新与非直采切换。复测与 CI 结果回链 [#321](https://github.com/clearisok/zhixu-erp/issues/321)。合并后继续 #299、#316、#278，四项齐备再发布，用户自行验收。

[上次主线](../../completed/2027-01-01-322-main/AI_HANDOFF.md) · [原分支](../../completed/2027-01-01-322-pr/AI_HANDOFF.md)
